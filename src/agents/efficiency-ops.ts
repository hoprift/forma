/**
 * Token-efficient ops for agents that create many props:
 *   assets_outline  compact editable summary (part IDs, types, groups, colour slots) instead of full recipes
 *   assets_family   many independent assets from one base: shared delta + small per-variant deltas (uses runBatch)
 *   assets_similar  local, deterministic ranking of reusable assets (names, tags, type, size, primitive mix)
 *   assets_check    batch audit (geometry, grounding, budgets, all three LODs, GLB round trip); only problems by default
 *   assets_sheet    one labeled multi-view contact sheet PNG with the studio light and materials
 * Registered in ops.ts, so browser API, CLI and MCP share them.
 */
import path from "node:path"
import fs from "node:fs"
import { z } from "zod"
import type { Op } from "./ops"
import { kinds, preset, type Asset, type Entry } from "../../catalog"
import { build, stats, partId } from "../../model"
import { list } from "../../library"
import { resolveRef, type Resolved } from "./refs"
import { aliasIndex, aliasOf, factsOf, latestEntries, listMeta, readMeta, statsOf } from "../library/store"
import { classify, budgetOverride } from "../core/budgets"
import { auditAsset } from "../quality/audit"
import { runBatch } from "./batch-ops"
import { FormaError, toErrorPayload } from "../core/errors"
import { withRenderPage, dataUrlToBuffer } from "./browser"
import { round } from "./shape"

const outDir = () => process.env.FORMA_OUTPUT ?? "output"
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-")
const ref = z.string().min(1).max(80)
const patch = z.record(z.string(), z.unknown())
const approvedOf = (id: string) => readMeta(id).approvedRevision
const resolveAll = (refs: string[], entries = list()) => refs.map((r) => resolveRef(r, entries, approvedOf, aliasOf))
const r2 = (v: number) => +v.toFixed(2)

function measureAsset(r: Resolved) {
    if (!r.preset && r.revision) return statsOf({ id: r.id, revision: r.revision, asset: r.asset } as Entry)
    const m = build(r.asset)
    try {
        const s = stats(m)
        return { triangles: s.triangles, size: s.size }
    } finally {
        m.geometry.dispose()
        m.material.dispose()
    }
}

// ---------- outline ----------
export function partRuns(parts: NonNullable<Asset["parts"]>) {
    const out: string[] = []
    let run: { from: number; to: number; type: string; group?: string } | undefined
    const flush = () => {
        if (run) out.push("p" + run.from + (run.to > run.from ? "-" + run.to : "") + " " + run.type + (run.group ? "@" + run.group : ""))
        run = undefined
    }
    parts.forEach((p, i) => {
        const type = p.snapshot ? "ref:" + (p.origin ?? p.type) : p.type
        if (p.id) {
            flush()
            out.push(p.id + " " + type + (p.group ? "@" + p.group : ""))
        } else if (run && run.to === i - 1 && run.type === type && run.group === p.group) run.to = i
        else {
            flush()
            run = { from: i, to: i, type, group: p.group }
        }
    })
    flush()
    return out
}
export function outline(r: Resolved, opts: { parts?: string[]; partFields?: string[]; full?: boolean; alias?: string } = {}) {
    const a = r.asset
    const s = measureAsset(r)
    const parts = a.parts ?? []
    const out: Record<string, unknown> = {
        id: r.id,
        ...(r.revision ? { rev: r.revision } : { preset: true }),
        name: a.name,
        kind: a.kind,
        ...(opts.alias ? { alias: opts.alias } : {}),
        size: s.size.map(r2),
        tris: s.triangles,
        dims: [a.width, a.height, a.depth, a.count, a.seed],
        colors: a.colors,
        ...(a.style ? { style: a.style } : {}),
        ...(a.surface ? { surface: a.surface } : {}),
        ...(a.groups?.length ? { groups: a.groups.map((g) => [g.id, g.name]) } : {}),
        // "id type[@group]"; runs of implicit IDs with the same type and group collapse to "p0-7 cylinder".
        // Snapshot parts show their source as type "ref:<origin>".
        ...(parts.length ? { parts: partRuns(parts) } : {}),
    }
    if (opts.parts?.length) {
        const wanted = new Set(opts.parts)
        const detail: Record<string, unknown> = {}
        parts.forEach((p, i) => {
            const pid = partId(p, i)
            if (!wanted.has(pid)) return
            const { snapshot: _s, ...rest } = p as Record<string, unknown>
            detail[pid] = opts.partFields?.length ? Object.fromEntries(Object.entries(rest).filter(([k]) => opts.partFields!.includes(k))) : rest
        })
        const missing = opts.parts.filter((p) => !(p in detail))
        if (missing.length) out.missingParts = missing
        out.partDetail = detail
    }
    if (opts.full) out.asset = a
    return round(out, 3)
}

// ---------- family ----------
export type FamilyInput = {
    base: string
    baseRevision?: number
    shared?: Record<string, unknown>
    variants?: { name?: string; alias?: string; patch?: Record<string, unknown> }[]
    axes?: Record<string, unknown[]>
    nameTemplate?: string
    aliasPrefix?: string
    tags?: string[]
    budget?: number
    dryRun?: boolean
    detail?: boolean
}
/** "colors.1" -> {colors: {1: v}}, "width" -> {width: v}. */
function axisDelta(field: string, value: unknown): Record<string, unknown> {
    const m = /^colors\.(\d)$/.exec(field)
    if (m) return { colors: { [m[1]]: value } }
    if (field.includes(".")) throw new FormaError("INVALID", "Axis " + field + ": use a top-level recipe field or colors.N")
    return { [field]: value }
}
const mergeDelta = (a: Record<string, unknown>, b: Record<string, unknown>) => {
    const out = { ...a, ...b }
    if (a.colors && b.colors && !Array.isArray(a.colors) && !Array.isArray(b.colors)) out.colors = { ...(a.colors as object), ...(b.colors as object) }
    return out
}
/** Expand explicit variants and the cartesian product of axes into batch create items. */
export function familyPlan(i: FamilyInput) {
    const rows: { name?: string; alias?: string; patch: Record<string, unknown>; values: Record<string, [unknown, number]> }[] = (i.variants ?? []).map(
        (v) => ({
            name: v.name,
            alias: v.alias,
            patch: v.patch ?? {},
            values: {},
        })
    )
    const axes = Object.entries(i.axes ?? {})
    if (axes.length) {
        let combos: Record<string, [unknown, number]>[] = [{}]
        for (const [field, values] of axes) combos = combos.flatMap((c) => values.map((v, k) => ({ ...c, [field]: [v, k + 1] as [unknown, number] })))
        if (rows.length + combos.length > 50) throw new FormaError("INVALID", rows.length + combos.length + " variants, at most 50 per family call")
        for (const c of combos)
            rows.push({ patch: Object.entries(c).reduce((d, [f, [v]]) => mergeDelta(d, axisDelta(f, v)), {} as Record<string, unknown>), values: c })
    }
    if (!rows.length) throw new FormaError("INVALID", "Give variants and/or axes")
    const fill = (t: string, n: number, values: Record<string, [unknown, number]>) =>
        t.replace(/\{([\w.]+)(#?)\}/g, (_m, key: string, hash: string) =>
            key === "i" ? String(n) : values[key] ? String(hash ? values[key][1] : values[key][0]) : "{" + key + hash + "}"
        )
    return {
        create: rows.map((v, k) => {
            const name =
                v.name ??
                (i.nameTemplate
                    ? fill(i.nameTemplate, k + 1, v.values)
                          .trim()
                          .slice(0, 48)
                    : undefined)
            return {
                from: i.base,
                patches: [i.shared ?? {}, { ...v.patch, ...(name ? { name } : {}) }],
                alias: v.alias ?? (i.aliasPrefix ? i.aliasPrefix + "-" + (k + 1) : undefined),
            }
        }),
    }
}

// ---------- selection by tag ----------
/** Latest saved assets carrying every given tag, as UUID refs (sorted by name for stable answers). */
export function idsByTags(tags: string[]) {
    const entries = list()
    const metas = listMeta(entries)
    return latestEntries(entries)
        .filter((e) => tags.every((t) => metas[e.id]?.tags.includes(t)))
        .sort((a, b) => a.asset.name.localeCompare(b.asset.name) || a.id.localeCompare(b.id))
        .map((e) => e.id)
}

// ---------- similar ----------
const STOP = new Set(["the", "and", "of", "a", "with", "mini", "small", "large", "big"])
const words = (s: string) =>
    s
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length > 1 && !STOP.has(w))
const jaccard = (a: Set<string>, b: Set<string>) => {
    if (!a.size || !b.size) return 0
    let n = 0
    for (const x of a) if (b.has(x)) n++
    return n / (a.size + b.size - n)
}
const composition = (a: Asset) => {
    const m = new Map<string, number>()
    for (const p of a.parts ?? [{ type: a.kind }]) m.set(p.type, (m.get(p.type) ?? 0) + 1)
    return m
}
function cosine(a: Map<string, number>, b: Map<string, number>) {
    let dot = 0,
        na = 0,
        nb = 0
    for (const [k, v] of a) {
        dot += v * (b.get(k) ?? 0)
        na += v * v
    }
    for (const v of b.values()) nb += v * v
    return na && nb ? dot / Math.sqrt(na * nb) : 0
}
export const sizeScore = (a: number[], b: number[]) => {
    const d = a.reduce((n, v, i) => n + Math.abs(Math.log(Math.max(v, 0.01) / Math.max(b[i], 0.01))), 0) / 3
    return Math.exp(-d * 1.5)
}
type Features = {
    id: string
    name: string
    alias?: string
    words: Set<string>
    tags: Set<string>
    type: string
    track?: string
    kind: string
    comp: Map<string, number>
    /** Built from parts (assemblies), not a preset generator. */
    built: boolean
    size: number[]
    preset: boolean
}
export const SIMILAR_WEIGHTS = { name: 0.25, size: 0.25, composition: 0.2, type: 0.1, tags: 0.1, kind: 0.05, track: 0.05 }
export function similarityScore(t: Partial<Features>, c: Features) {
    const parts: [keyof typeof SIMILAR_WEIGHTS, number][] = []
    if (t.words?.size) parts.push(["name", jaccard(t.words, c.words)])
    if (t.size) parts.push(["size", sizeScore(t.size, c.size)])
    // Part mix only compares like with like: a preset generator has no parts to compare.
    if (t.comp?.size && t.built && c.built) parts.push(["composition", cosine(t.comp, c.comp)])
    if (t.type) parts.push(["type", t.type === c.type ? 1 : 0])
    if (t.tags?.size) parts.push(["tags", jaccard(t.tags, c.tags)])
    // "assembly" only says the asset is built from parts; it carries no similarity.
    if (t.kind && t.kind !== "assembly") parts.push(["kind", t.kind === c.kind ? 1 : 0])
    if (t.track) parts.push(["track", t.track === c.track ? 1 : 0])
    const weight = parts.reduce((n, [k]) => n + SIMILAR_WEIGHTS[k], 0)
    const score = weight ? parts.reduce((n, [k, v]) => n + SIMILAR_WEIGHTS[k] * v, 0) / weight : 0
    return { score: +score.toFixed(3), parts: Object.fromEntries(parts.map(([k, v]) => [k, +v.toFixed(2)])) }
}
function candidates(entries: Entry[]): Features[] {
    const metas = listMeta(entries)
    const aliases = new Map([...aliasIndex()].map(([a, id]) => [id, a]))
    const saved = latestEntries(entries)
        .filter((e) => metas[e.id]?.status !== "Archived")
        .map((e) => {
            const m = metas[e.id]
            const s = statsOf(e)
            const f = factsOf(e, m, s.size)
            return {
                id: e.id,
                name: e.asset.name,
                alias: aliases.get(e.id),
                words: new Set([...words(e.asset.name), ...words(aliases.get(e.id) ?? "")]),
                tags: new Set(m.tags.map((t) => t.toLowerCase())),
                type: f.assetType,
                track: f.track,
                kind: e.asset.kind,
                comp: composition(e.asset),
                built: !!e.asset.parts?.length,
                size: s.size,
                preset: false,
            }
        })
    const presets = kinds
        .filter((k) => k !== "assembly")
        .map((k) => {
            const a = preset(k)
            const m = build(a)
            const s = stats(m)
            m.geometry.dispose()
            m.material.dispose()
            return {
                id: k,
                name: a.name,
                words: new Set([...words(a.name), k]),
                tags: new Set<string>(),
                type: classify({ kind: k, name: a.name, size: s.size }),
                kind: k,
                comp: composition(a),
                built: false,
                size: s.size,
                preset: true,
            }
        })
    return [...saved, ...presets]
}

// ---------- check ----------
type Issue = [string, string, string]
const LOD_WARNINGS = new Set(["ground", "floating", "bounds"])
export async function checkOne(r: Resolved, budget?: z.infer<typeof budgetOverride>) {
    const meta = r.preset ? undefined : readMeta(r.id)
    const audit = await auditAsset(r.asset, { assetType: meta?.assetType, budget: budget ?? meta?.budget })
    const bad = (sev: string) => sev === "error" || sev === "warning"
    const issues: Issue[] = audit.findings.filter((f) => bad(f.severity)).map((f) => [f.id, f.severity, (f.detail ?? f.title).slice(0, 120)])
    // Findings that only appear in the simplified levels (budget per LOD is already folded in by auditAsset).
    audit.lodFindings.forEach((list, lod) => {
        if (!lod) return
        // Simplified levels: errors, plus warnings that matter in game (grounding, bounds). Coincident faces and similar
        // heuristics are expected side effects of simplification and only reported for LOD 0.
        for (const f of list)
            if ((f.severity === "error" || (f.severity === "warning" && LOD_WARNINGS.has(f.id))) && f.id !== "budget" && !issues.some((x) => x[0] === f.id))
                issues.push(["lod" + lod + ":" + f.id, f.severity, (f.detail ?? f.title).slice(0, 120)])
    })
    const status = issues.some((x) => x[1] === "error") ? "error" : issues.length ? "warning" : "passed"
    return {
        ref: r.ref,
        id: r.id,
        rev: r.revision ?? null,
        name: r.asset.name,
        status,
        issues,
        lods: audit.lods.map((l) => l.triangles),
        usage: audit.usage.map((u) => u.ratio),
        assetType: audit.assetType,
        roundTrip: audit.roundTrip?.ok ?? null,
    }
}

export const efficiencyOps: Record<string, Op> = {
    assets_outline: {
        description:
            "Compact editable summary per asset: size, tris, dims [w,h,d,count,seed], colour slots, groups, parts [[id,type,group?]]. " +
            "parts=[ids] adds those parts' fields (partFields filters). full=true adds the recipe.",
        input: z.object({
            ids: z.array(ref).min(1).max(50).describe("Preset kinds, UUIDs or aliases, optionally @revision"),
            parts: z.array(z.string().max(40)).max(48).optional(),
            partFields: z.array(z.string().max(24)).max(24).optional(),
            fields: z.array(z.string().max(24)).max(16).optional().describe("Only these outline fields"),
            full: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: { ids: string[]; parts?: string[]; partFields?: string[]; fields?: string[]; full?: boolean }) => {
            const aliases = new Map([...aliasIndex()].map(([a, id]) => [id, a]))
            const items = resolveAll(i.ids).map((r) => {
                const o = outline(r, { parts: i.parts, partFields: i.partFields, full: i.full, alias: aliases.get(r.id) })
                if (!i.fields?.length) return o
                const keep = new Set(["id", "rev", "partDetail", "missingParts", ...i.fields])
                return Object.fromEntries(Object.entries(o).filter(([k]) => keep.has(k)))
            })
            return items.length === 1 ? items[0] : items
        },
    },
    assets_family: {
        description:
            "Create independent assets from one base (preset, UUID or alias): shared delta for all, then per variant. " +
            "Variants explicit and/or axes {field|colors.N: [values]} (cartesian product). nameTemplate placeholders {i} {field} {field#}. " +
            "aliasPrefix gives aliases <prefix>-<i>. Delta rules as assets_batch. All-or-nothing. Answers [{id, revision, triangles, alias?}].",
        input: z.object({
            base: ref,
            baseRevision: z.number().int().positive().optional().describe("Saved base must still be at this revision (CONFLICT otherwise)"),
            shared: patch.optional(),
            variants: z
                .array(z.object({ name: z.string().max(48).optional(), alias: z.string().max(48).optional(), patch: patch.optional() }))
                .max(50)
                .optional(),
            axes: z.record(z.string().max(24), z.array(z.unknown()).min(1).max(50)).optional(),
            nameTemplate: z.string().max(64).optional(),
            aliasPrefix: z.string().max(40).optional(),
            tags: z.array(z.string().max(32)).max(8).optional().describe("Tags for every new asset"),
            budget: z.number().int().positive().optional(),
            dryRun: z.boolean().optional(),
            detail: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: FamilyInput) =>
            runBatch({ ...familyPlan(i), baseRevision: i.baseRevision, budget: i.budget, tags: i.tags, dryRun: i.dryRun, detail: i.detail }),
    },
    assets_similar: {
        description:
            "Rank reusable assets and presets by local deterministic similarity (name, size, primitive mix, type, tags, kind, track). " +
            "Give to (a ref) and/or query, size [w,h,d], tags. Answers [[id, name, score, alias?]].",
        input: z.object({
            to: ref.optional(),
            query: z.string().max(80).optional(),
            size: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]).optional().describe("Metres w,h,d"),
            tags: z.array(z.string().max(32)).max(8).optional(),
            track: z.string().max(48).optional().describe("Only this track"),
            assetType: z.string().max(32).optional().describe("Only this type"),
            presets: z.boolean().optional().describe("Include presets (default true)"),
            limit: z.number().int().min(1).max(50).optional(),
            detail: z.boolean().optional().describe("Add score breakdown"),
        }),
        mcp: true,
        browser: true,
        run: (i: {
            to?: string
            query?: string
            size?: number[]
            tags?: string[]
            track?: string
            assetType?: string
            presets?: boolean
            limit?: number
            detail?: boolean
        }) => {
            if (!i.to && !i.query && !i.size && !i.tags?.length) throw new FormaError("INVALID", "Give to, query, size or tags")
            const entries = list()
            const all = candidates(entries)
            const target: Partial<Features> = {}
            let selfId: string | undefined
            if (i.to) {
                const r = resolveRef(i.to, entries, approvedOf, aliasOf)
                selfId = r.id
                const own = all.find((c) => c.id === r.id)
                const s = measureAsset(r)
                Object.assign(target, {
                    words: new Set(words(r.asset.name)),
                    size: s.size,
                    comp: composition(r.asset),
                    built: !!r.asset.parts?.length,
                    type: own?.type ?? classify({ kind: r.asset.kind, name: r.asset.name, size: s.size }),
                    kind: r.asset.kind,
                    tags: own?.tags,
                    track: own?.track,
                })
            }
            if (i.query) target.words = new Set([...(target.words ?? []), ...words(i.query)])
            if (i.size) target.size = i.size
            if (i.tags?.length) target.tags = new Set(i.tags.map((t) => t.toLowerCase()))
            const ranked = all
                .filter((c) => c.id !== selfId && ((i.presets ?? true) ? true : !c.preset))
                .filter((c) => (!i.track || c.track === i.track) && (!i.assetType || c.type === i.assetType))
                .map((c) => ({ c, s: similarityScore(target, c) }))
                .sort((a, b) => b.s.score - a.s.score || a.c.id.localeCompare(b.c.id))
                .slice(0, i.limit ?? 8)
            if (i.detail)
                return ranked.map(({ c, s }) => ({
                    id: c.id,
                    name: c.name,
                    alias: c.alias,
                    score: s.score,
                    parts: s.parts,
                    type: c.type,
                    track: c.track,
                    size: c.size.map(r2),
                }))
            return ranked.map(({ c, s }) => (c.alias ? [c.id, c.name, s.score, c.alias] : [c.id, c.name, s.score]))
        },
    },
    assets_check: {
        description:
            "Batch quality check: geometry audit, grounding, budgets, all three LODs and GLB round trip. " +
            "Default answer: counts plus problems grouped by finding as [findingId, severity, example detail, [assets]]. detail=true lists every asset.",
        input: z.object({
            ids: z.array(ref).max(100).optional(),
            tags: z.array(z.string().max(32)).max(4).optional().describe("Also check every asset with all these tags"),
            budget: budgetOverride.optional().describe("Override the budget of the asset type, e.g. {triangles: [600, 320, 130]}"),
            detail: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run: async (i: { ids?: string[]; tags?: string[]; budget?: z.infer<typeof budgetOverride>; detail?: boolean }) => {
            const refs = [...new Set([...(i.ids ?? []), ...(i.tags?.length ? idsByTags(i.tags) : [])])]
            if (!refs.length) throw new FormaError("INVALID", "Give ids or tags that match assets")
            if (refs.length > 200) throw new FormaError("INVALID", refs.length + " assets, at most 200 per check")
            const entries = list()
            const aliases = new Map([...aliasIndex()].map(([a, id]) => [id, a]))
            const rows: Awaited<ReturnType<typeof checkOne>>[] = []
            const unresolved: { ref: string; error: string }[] = []
            for (const ref of refs) {
                let r: Resolved
                try {
                    r = resolveRef(ref, entries, approvedOf, aliasOf)
                } catch (e) {
                    unresolved.push({ ref, error: toErrorPayload(e).error.message })
                    continue
                }
                rows.push(await checkOne(r, i.budget))
            }
            const count = (s: string) => rows.filter((r) => r.status === s).length
            const summary = { checked: rows.length, passed: count("passed"), warnings: count("warning"), errors: count("error") + unresolved.length }
            if (i.detail) return round({ ...summary, items: rows, ...(unresolved.length ? { unresolved } : {}) }, 3)
            // Group by finding so twenty similar assets with the same warning cost one line, not twenty.
            const groups = new Map<string, [string, string, string, string[]]>()
            for (const r of rows)
                for (const [id, severity, detail] of r.issues) {
                    const key = id + "|" + severity
                    const g = groups.get(key) ?? [id, severity, detail, []]
                    g[3].push(aliases.get(r.id) ?? r.ref)
                    groups.set(key, g)
                }
            const issues = [...groups.values()].sort((a, b) => (a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1] === "error" ? -1 : 1))
            return { ...summary, ...(issues.length ? { issues } : {}), ...(unresolved.length ? { unresolved } : {}) }
        },
    },
    assets_sheet: {
        description:
            "Render one labeled contact sheet PNG (rows = assets, columns = views) with the studio light and materials into output/. " +
            "references are shown first and marked REF. Answers {file, rows, views}.",
        input: z.object({
            refs: z.array(ref).min(1).max(48),
            references: z.array(ref).max(8).optional(),
            views: z
                .array(z.enum(["angle", "front", "side", "top"]))
                .min(1)
                .max(4)
                .optional(),
            cell: z.number().int().min(96).max(384).optional(),
            lod: z.number().int().min(0).max(2).optional(),
            normalize: z.boolean().optional().describe("Fill each cell instead of keeping one physical scale"),
            file: z
                .string()
                .regex(/^[A-Za-z0-9_-]{1,64}$/)
                .optional()
                .describe("File name without extension"),
        }),
        mcp: true,
        run: async (i: { refs: string[]; references?: string[]; views?: string[]; cell?: number; lod?: number; normalize?: boolean; file?: string }) => {
            const entries = list()
            const aliases = new Map([...aliasIndex()].map(([a, id]) => [id, a]))
            const row = (r: Resolved, reference: boolean) => {
                const s = measureAsset(r)
                return {
                    asset: r.asset,
                    reference,
                    lod: i.lod ?? 0,
                    label: r.asset.name + (r.revision ? " · v" + r.revision : " · preset") + " · " + s.triangles + " tris",
                    sub: (aliases.get(r.id) ? aliases.get(r.id) + " · " : "") + r.id.slice(0, 8) + " · " + s.size.map((v) => v.toFixed(2)).join(" × ") + " m",
                }
            }
            const items = [...resolveAll(i.references ?? [], entries).map((r) => row(r, true)), ...resolveAll(i.refs, entries).map((r) => row(r, false))]
            const views = i.views ?? ["angle"]
            const png = await withRenderPage((page) =>
                page.evaluate(
                    ([items, views, cell, normalize]) =>
                        (window as unknown as { labeledSheet: (...a: unknown[]) => string }).labeledSheet(items, views, cell, normalize),
                    [items, views, i.cell ?? 224, !!i.normalize] as const
                )
            )
            fs.mkdirSync(outDir(), { recursive: true })
            const file = path.join(outDir(), (i.file ?? "sheet-" + stamp()) + ".png")
            fs.writeFileSync(file, dataUrlToBuffer(png))
            return { file: file.replaceAll("\\", "/"), rows: items.length, views }
        },
    },
}
