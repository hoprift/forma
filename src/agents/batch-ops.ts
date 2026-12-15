/**
 * assets_batch: create several assets and apply delta updates in one call, with minimal answers.
 * All items are validated first (schema, budget, revision, alias); only if every item passes is anything written.
 */
import { z } from "zod"
import type { Op } from "./ops"
import { schema, type Asset } from "../../catalog"
import { build, stats } from "../../model"
import { list, save } from "../../library"
import { resolveRef } from "./refs"
import { addTags, aliasOf, checkAlias, readMeta, writeMeta } from "../library/store"
import { applyDelta } from "../core/delta"
import { FormaError, toErrorPayload } from "../core/errors"
import { isUuid } from "../core/alias"

const patch = z.record(z.string(), z.unknown())
type Item = { index: number; kind: "create" | "update"; asset: Asset; id?: string; base?: number; alias?: string; triangles: number }
export type BatchCreate = {
    from: string
    patch?: Record<string, unknown>
    alias?: string
    /** Applied in order after patch (assets_family: shared, then variant). */ patches?: Record<string, unknown>[]
}
export type BatchInput = {
    create?: BatchCreate[]
    update?: { id: string; patch: Record<string, unknown>; expectedRevision?: number }[]
    budget?: number
    dryRun?: boolean
    detail?: boolean
    /** Tags added to every created asset (metadata only). */
    tags?: string[]
    /** Pin create bases: { from ref -> expected latest revision } (CONFLICT when the base moved on). */
    baseRevision?: number
}
export type BatchResult = { id?: string; revision?: number; alias?: string; triangles: number; asset?: Asset; op?: string; index?: number }

function measure(a: Asset) {
    const m = build(a)
    try {
        return stats(m)
    } finally {
        m.geometry.dispose()
        m.material.dispose()
    }
}

export const batchOps: Record<string, Op> = {
    assets_batch: {
        description:
            "Create and update several assets in one call. create: new assets from a preset, UUID or alias plus patch. " +
            "update: delta patch on the latest revision (parts merge by part id, {id, remove:true} deletes, colors {index: hex}). " +
            "All-or-nothing. Answers [{id, revision, triangles}] unless detail=true.",
        input: z.object({
            create: z
                .array(
                    z.object({
                        from: z.string().min(1).max(80).describe("Preset kind, UUID or alias"),
                        patch: patch.optional(),
                        alias: z.string().max(48).optional(),
                    })
                )
                .max(50)
                .optional(),
            update: z
                .array(
                    z.object({
                        id: z.string().min(2).max(64).describe("UUID or alias"),
                        patch,
                        expectedRevision: z.number().int().positive().optional().describe("Omit to patch the latest revision"),
                    })
                )
                .max(50)
                .optional(),
            budget: z.number().int().positive().optional().describe("Max LOD0 triangles per asset"),
            dryRun: z.boolean().optional(),
            detail: z.boolean().optional().describe("Return full recipes"),
        }),
        mcp: true,
        browser: true,
        run: (i: BatchInput) => runBatch(i),
    },
}

/** Validate every item, then write all or nothing. Shared by assets_batch and assets_family. */
export function runBatch(i: BatchInput): BatchResult[] | { dryRun: true; items: BatchResult[] } {
    const entries = list()
    const approved = (id: string) => readMeta(id).approvedRevision
    const items: Item[] = []
    const errors: { index: number; op: string; error: unknown }[] = []
    const aliasesTaken = new Set<string>()
    const check = (index: number, kind: Item["kind"], fn: () => Omit<Item, "index" | "kind" | "triangles">) => {
        try {
            const it = fn()
            const s = measure(it.asset)
            if (i.budget && s.triangles > i.budget) throw new FormaError("BUDGET", s.triangles + " triangles exceed budget " + i.budget)
            items.push({ index, kind, triangles: s.triangles, ...it })
        } catch (e) {
            errors.push({ index, op: kind, error: toErrorPayload(e).error })
        }
    }
    ;(i.create ?? []).forEach((c, index) =>
        check(index, "create", () => {
            const base = resolveRef(c.from, entries, approved, aliasOf)
            if (i.baseRevision !== undefined && !base.preset && base.revision !== i.baseRevision)
                throw new FormaError("CONFLICT", "Base " + c.from + " is at revision " + base.revision + ", expected " + i.baseRevision, {
                    current: base.revision,
                })
            let recipe = applyDelta(base.asset as unknown as Record<string, unknown>, c.patch ?? {})
            for (const p of c.patches ?? []) recipe = applyDelta(recipe, p)
            const asset = schema.parse(recipe)
            if (c.alias) {
                checkAlias(c.alias, "")
                if (aliasesTaken.has(c.alias)) throw new FormaError("CONFLICT", 'Alias "' + c.alias + '" used twice in this batch')
                aliasesTaken.add(c.alias)
            }
            return { asset, alias: c.alias }
        })
    )
    ;(i.update ?? []).forEach((u, index) =>
        check(index, "update", () => {
            const id = isUuid(u.id) ? u.id : aliasOf(u.id)
            if (!id) throw new FormaError("NOT_FOUND", "Unknown asset ID or alias " + u.id)
            const latest = resolveRef(id, entries)
            if (u.expectedRevision !== undefined && u.expectedRevision !== latest.revision)
                throw new FormaError("CONFLICT", "Asset " + u.id + " is at revision " + latest.revision + ", expected " + u.expectedRevision, {
                    current: latest.revision,
                })
            if (items.some((x) => x.id === id)) throw new FormaError("CONFLICT", "Asset " + u.id + " updated twice in this batch")
            return { id, base: latest.revision, asset: schema.parse(applyDelta(latest.asset as unknown as Record<string, unknown>, u.patch)) }
        })
    )
    if (errors.length) {
        const first = errors[0]
        const why = (first.error as { message?: string }).message ?? ""
        throw new FormaError("INVALID", errors.length + " batch item(s) failed, nothing was written. First: " + first.op + " " + first.index + ": " + why, {
            errors,
        })
    }
    const out = items.map((it) => {
        if (i.dryRun) return { op: it.kind, index: it.index, ...(it.id ? { id: it.id, revision: (it.base ?? 0) + 1 } : {}), triangles: it.triangles }
        const saved = save(it.asset, it.id, it.base ?? 0)
        if (it.alias) writeMeta(saved.id, { alias: it.alias })
        if (it.kind === "create" && i.tags?.length) addTags([saved.id], i.tags)
        return {
            id: saved.id,
            revision: saved.revision,
            ...(it.alias ? { alias: it.alias } : {}),
            triangles: it.triangles,
            ...(i.detail ? { asset: saved.asset } : {}),
        }
    })
    return i.dryRun ? { dryRun: true, items: out } : out
}
