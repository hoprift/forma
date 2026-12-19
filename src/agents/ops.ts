/**
 * Operation registry: the single business layer behind the browser API (/api/forma/<op>), the CLI and MCP.
 * Every op validates its input with Zod, returns compact JSON and throws FormaError for structured failures.
 * Writing ops accept dryRun and an expected revision or etag for conflict detection.
 */
import { dispatch } from "./telemetry"
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import { schema, families, kinds, preset, type Asset } from "../../catalog"
import { build, stats } from "../../model"
import { list, save, revisionTime } from "../../library"
import { glb } from "../../glb"
import { zipSync, strToU8 } from "three/addons/libs/fflate.module.js"
import { FormaError } from "../core/errors"
import { recipeDiff } from "../core/diff"
import { STATUSES } from "../core/meta"
import { ASSET_TYPES, DEFAULT_BUDGETS, budgetOverride } from "../core/budgets"
import {
    listMeta,
    readMeta,
    writeMeta,
    batchMeta,
    addTags,
    removeTags,
    archive,
    unarchive,
    approve,
    history,
    collectionOp,
    resolveCollections,
    latestEntries,
    factsOf,
    sizeOf,
    summaries,
    aliasIndex,
    aliasOf,
} from "../library/store"
import { auditAsset } from "../quality/audit"
import { resolveRef } from "./refs"
import { expandRef, isUuid } from "../core/alias"
import { paginate, pick, round, paging, shaping } from "./shape"
import { withRenderPage, dataUrlToBuffer } from "./browser"
import { metaPatch } from "../core/meta"
import { measure } from "../quality/checks"
import { level, ready, dispose } from "../../quality"
import { variantOps } from "./variant-ops"
import { sceneOps } from "./scene-ops"
import { runtimeOps } from "./runtime-ops"
import { batchOps } from "./batch-ops"
import { efficiencyOps } from "./efficiency-ops"
import { racingOps } from "./racing-ops"
import { workflowOps } from "./workflow-ops"
import { modelingOps } from "./modeling-ops"
import { graphOps } from "./graph-ops"
import { worldOps } from "./world-ops"
import { studioOps } from "./studio-ops"
import { terrainOps } from "./terrain-ops"
import { importOps } from "./import-ops"
import { gameOps } from "./game-ops"
import { textureOps } from "./texture-ops"
import { mediaOps } from "./media-ops"

export type Op = {
    description: string
    input: z.ZodObject<z.ZodRawShape>
    /** Exposed as MCP tool (assets_* / scene_*). Internal ops serve the browser only. */
    mcp?: boolean
    /** Callable from the local editor through the dev server. Ops that launch browsers are not. */
    browser?: boolean
    /** Input fields that name saved assets ("ids.*" for arrays). call() expands aliases there and requires a UUID. */
    refs?: string[]
    run(input: never): Promise<unknown> | unknown
}
const outDir = () => process.env.FORMA_OUTPUT ?? "output"
const ref = z.string().min(1).max(80).describe("Preset kind, asset UUID or alias, optionally @revision or @approved")
/** Saved asset: UUID or alias. Aliases are expanded to UUIDs in call() (see Op.refs). */
const assetId = z.string().regex(/^[A-Za-z0-9-]{2,64}$/, "Asset UUID or alias").describe("Asset UUID or alias")
const approvedOf = (id: string) => readMeta(id).approvedRevision
const resolve = (r: string) => resolveRef(r, list(), approvedOf, aliasOf)
function metrics(a: Asset) {
    const m = build(a)
    try {
        const s = stats(m)
        return { triangles: s.triangles, size: s.size }
    } finally {
        m.geometry.dispose()
        m.material.dispose()
    }
}
async function lodMetrics(a: Asset, lods = [0, 1, 2]) {
    await ready
    const base = build(a)
    try {
        return lods.map((lod) => {
            const m = lod ? level(base, lod) : base
            const s = measure(m)
            if (lod) dispose(m)
            return { lod, triangles: s.triangles, vertices: s.vertices, size: s.size, bytes: s.geometryBytes }
        })
    } finally {
        dispose(base)
    }
}
function writeOut(name: string, data: Buffer | string) {
    fs.mkdirSync(outDir(), { recursive: true })
    const file = path.join(outDir(), name)
    fs.writeFileSync(file, data)
    return file.replaceAll("\\", "/")
}
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-")

export const ops: Record<string, Op> = {
    // ---------- Library state for the editor ----------
    library_state: {
        description: "Revisions, metadata and collections in one call.",
        input: z.object({}),
        browser: true,
        run: () => {
            const entries = list()
            const meta = listMeta(entries)
            return { entries, meta, collections: resolveCollections(entries), summary: summaries(entries, meta) }
        },
    },
    assets_meta: {
        description: "Read or update management metadata of one or many assets (tags, status, favourite, description, track, type, style).",
        input: z.object({
            ids: z.array(assetId).min(1).max(1000),
            patch: metaPatch.optional(),
            addTags: z.array(z.string().max(32)).max(32).optional(),
            removeTags: z.array(z.string().max(32)).max(32).optional(),
            archive: z.boolean().optional().describe("true archives, false restores"),
            expectedEtag: z.number().int().nonnegative().optional().describe("Only with a single id"),
            dryRun: z.boolean().optional(),
        }),
        browser: true,
        refs: ["ids.*"],
        run: (i: { ids: string[]; patch?: z.infer<typeof metaPatch>; addTags?: string[]; removeTags?: string[]; archive?: boolean; expectedEtag?: number; dryRun?: boolean }) => {
            if (!i.patch && !i.addTags && !i.removeTags && i.archive === undefined) return { meta: i.ids.map(readMeta) }
            if (i.expectedEtag !== undefined && i.ids.length === 1 && i.patch) return { ok: [writeMeta(i.ids[0], i.patch, i.expectedEtag, i.dryRun)], failed: [] }
            let result = { ok: [] as unknown[], failed: [] as unknown[] }
            const merge = (r: { ok: unknown[]; failed: unknown[] }) => (result = { ok: r.ok, failed: [...result.failed, ...r.failed] })
            if (i.patch) merge(batchMeta(i.ids, i.patch, i.dryRun))
            if (i.addTags) merge(addTags(i.ids, i.addTags, i.dryRun))
            if (i.removeTags) merge(removeTags(i.ids, i.removeTags, i.dryRun))
            if (i.archive !== undefined) merge(i.archive ? archive(i.ids, i.dryRun) : unarchive(i.ids, i.dryRun))
            return { ...result, dryRun: !!i.dryRun }
        },
    },

    // ---------- New MCP tools ----------
    assets_collection: {
        description: "Create, rename, move, delete collections and assign assets. Deleting never deletes assets. action=list shows counts.",
        input: z.object({
            action: z.enum(["list", "create", "rename", "move", "rule", "delete", "assign", "unassign"]),
            id: z.string().max(64).optional().describe("Collection ID"),
            name: z.string().max(48).optional(),
            parent: z.string().max(64).optional(),
            rule: z
                .object({
                    track: z.string().max(48).optional(),
                    assetType: z.enum(ASSET_TYPES).optional(),
                    tag: z.string().max(32).optional(),
                    status: z.enum(STATUSES).optional(),
                    query: z.string().max(80).optional(),
                })
                .optional(),
            assets: z.array(assetId).max(1000).optional(),
            members: z.boolean().optional().describe("list: include member IDs"),
            expectedEtag: z.number().int().nonnegative().optional(),
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        refs: ["assets.*"],
        run: (i: {
            action: "list" | "create" | "rename" | "move" | "rule" | "delete" | "assign" | "unassign"
            id?: string
            name?: string
            parent?: string
            rule?: Record<string, string>
            assets?: string[]
            members?: boolean
            expectedEtag?: number
            dryRun?: boolean
        }) => {
            const need = <T>(v: T | undefined, what: string): T => {
                if (v === undefined) throw new FormaError("INVALID", what + " is required for action " + i.action)
                return v
            }
            if (i.action === "list") {
                const r = collectionOp({ action: "list" }) as { collections: ReturnType<typeof resolveCollections>; etag: number }
                return { etag: r.etag, collections: r.collections.map(({ members, ...c }) => (i.members ? { ...c, members } : c)) }
            }
            const op =
                i.action === "create"
                    ? { action: "create" as const, name: need(i.name, "name"), parent: i.parent, rule: i.rule }
                    : i.action === "rename"
                      ? { action: "rename" as const, id: need(i.id, "id"), name: need(i.name, "name") }
                      : i.action === "move"
                        ? { action: "move" as const, id: need(i.id, "id"), parent: i.parent }
                        : i.action === "rule"
                          ? { action: "rule" as const, id: need(i.id, "id"), rule: i.rule }
                          : i.action === "delete"
                            ? { action: "delete" as const, id: need(i.id, "id") }
                            : { action: i.action, id: need(i.id, "id"), assets: need(i.assets, "assets") }
            return collectionOp(op, i.expectedEtag, i.dryRun)
        },
    },
    assets_history: {
        description: "List revisions of an asset with timestamps, triangle counts and the approved revision.",
        input: z.object({ id: assetId }).merge(paging),
        mcp: true,
        browser: true,
        refs: ["id"],
        run: (i: { id: string; page?: number; limit?: number }) => {
            const h = history(i.id)
            return { ...h, revisions: paginate([...h.revisions].reverse(), i.page, i.limit ?? 50) }
        },
    },
    assets_approve: {
        description: "Mark one concrete revision as approved. Later revisions never replace it automatically.",
        input: z.object({
            id: assetId,
            revision: z.number().int().positive(),
            by: z.string().max(80).optional(),
            expectedEtag: z.number().int().nonnegative().optional(),
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        refs: ["id"],
        run: (i: { id: string; revision: number; by?: string; expectedEtag?: number; dryRun?: boolean }) => {
            const m = approve(i.id, i.revision, i.by, i.expectedEtag, i.dryRun)
            return { id: i.id, approvedRevision: m.approvedRevision, status: m.status, etag: m.etag, dryRun: !!i.dryRun }
        },
    },
    assets_revise: {
        description: "Create a new revision of a saved asset. expectedRevision must match the latest revision, otherwise CONFLICT.",
        input: z.object({
            id: assetId,
            expectedRevision: z.number().int().positive(),
            // Opaque in the tool schema (keeps MCP discovery small); validated against the full recipe schema in run().
            patch: z.record(z.string(), z.unknown()).optional().describe("Recipe fields to change, as returned by assets_describe"),
            asset: z.record(z.string(), z.unknown()).optional().describe("Full replacement recipe instead of patch"),
            budget: z.number().int().positive().optional(),
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        refs: ["id"],
        run: (i: { id: string; expectedRevision: number; patch?: Partial<Asset>; asset?: Asset; budget?: number; dryRun?: boolean }) => {
            const revs = list().filter((e) => e.id === i.id)
            if (!revs.length) throw new FormaError("NOT_FOUND", "Unknown asset ID " + i.id)
            const latest = revs.reduce((a, b) => (b.revision > a.revision ? b : a))
            if (latest.revision !== i.expectedRevision)
                throw new FormaError("CONFLICT", "Latest revision is " + latest.revision + ", expected " + i.expectedRevision + ". Read assets_history and retry.", {
                    latest: latest.revision,
                })
            const next = schema.parse(i.asset ?? { ...latest.asset, ...i.patch, kind: latest.asset.kind })
            const m = metrics(next)
            if (i.budget && m.triangles > i.budget) throw new FormaError("BUDGET", "Triangle budget exceeded: " + m.triangles + " > " + i.budget)
            const diff = recipeDiff(latest.asset, next)
            if (diff.identical) throw new FormaError("INVALID", "No changes against revision " + latest.revision)
            if (i.dryRun) return { dryRun: true, id: i.id, revision: latest.revision + 1, ...m, diff: compactDiff(diff) }
            const e = save(next, i.id, i.expectedRevision)
            return { id: e.id, revision: e.revision, ...m, diff: compactDiff(diff) }
        },
    },
    assets_diff: {
        description: "Compare two recipes (refs or inline) and their geometry metrics per LOD.",
        input: z.object({
            a: ref.optional(),
            b: ref.optional(),
            assetA: z.record(z.string(), z.unknown()).optional().describe("Inline recipe instead of a"),
            assetB: z.record(z.string(), z.unknown()).optional().describe("Inline recipe instead of b"),
        }),
        mcp: true,
        browser: true,
        run: async (i: { a?: string; b?: string; assetA?: unknown; assetB?: unknown }) => {
            const A = i.assetA ? schema.parse(i.assetA) : i.a ? resolve(i.a).asset : undefined
            const B = i.assetB ? schema.parse(i.assetB) : i.b ? resolve(i.b).asset : undefined
            if (!A || !B) throw new FormaError("INVALID", "Provide a/b refs or assetA/assetB recipes")
            const [ma, mb] = [await lodMetrics(A), await lodMetrics(B)]
            return {
                recipe: compactDiff(recipeDiff(A, B)),
                metrics: ma.map((x, lod) => ({
                    lod,
                    triangles: [x.triangles, mb[lod].triangles],
                    delta: mb[lod].triangles - x.triangles,
                    size: [x.size, mb[lod].size],
                })),
            }
        },
    },
    assets_compare: {
        description: "Compare up to 4 models, revisions or LODs. Metrics always; image=true renders one side-by-side PNG to output/.",
        input: z.object({
            items: z
                .array(z.object({ ref, lod: z.number().int().min(0).max(2).optional() }))
                .min(2)
                .max(4),
            image: z.boolean().optional(),
            view: z.enum(["angle", "front", "side", "top"]).optional(),
            normalize: z.boolean().optional().describe("Scale to equal largest extent in the image (default: same physical scale)"),
        }),
        mcp: true,
        run: async (i: { items: { ref: string; lod?: number }[]; image?: boolean; view?: string; normalize?: boolean }) => {
            const rows: { ref: string; name: string; revision: number | string; lod: number; triangles: number; size: number[] }[] = []
            for (const it of i.items) {
                const r = resolve(it.ref)
                const [l] = await lodMetrics(r.asset, [it.lod ?? 0])
                rows.push({ ref: it.ref, name: r.asset.name, revision: r.revision ?? "preset", lod: it.lod ?? 0, triangles: l.triangles, size: l.size })
            }
            const base = rows[0]
            const out: Record<string, unknown> = {
                items: rows.map((r) => ({ ...r, triangleRatio: +(r.triangles / base.triangles).toFixed(3) })),
            }
            if (i.image) {
                const png = await withRenderPage((page) =>
                    page.evaluate(
                        ([items, view, normalize]) =>
                            (window as unknown as { contactSheet: (...a: unknown[]) => string }).contactSheet(items, view, 384, items.length, normalize),
                        [i.items.map((it, k) => ({ asset: resolve(it.ref).asset, label: rows[k].name + " · " + rows[k].revision + " · LOD " + rows[k].lod, lod: it.lod ?? 0 })), i.view ?? "angle", !!i.normalize] as const
                    )
                )
                out.file = writeOut("compare-" + stamp() + ".png", dataUrlToBuffer(png))
            }
            return out
        },
    },
    assets_batch_preview: {
        description: "Render one contact sheet PNG for several assets to output/. Returns the file path, no image data.",
        input: z.object({
            refs: z.array(ref).min(1).max(64),
            view: z.enum(["angle", "front", "side", "top"]).optional(),
            columns: z.number().int().min(1).max(8).optional(),
            cell: z.number().int().min(96).max(512).optional(),
            lod: z.number().int().min(0).max(2).optional(),
        }),
        mcp: true,
        run: async (i: { refs: string[]; view?: string; columns?: number; cell?: number; lod?: number }) => {
            const items = i.refs.map((r) => {
                const x = resolve(r)
                return { asset: x.asset, label: x.asset.name + (x.revision ? " v" + x.revision : ""), lod: i.lod ?? 0 }
            })
            const png = await withRenderPage((page) =>
                page.evaluate(
                    ([items, view, cell, cols]) => (window as unknown as { contactSheet: (...a: unknown[]) => string }).contactSheet(items, view, cell, cols, true),
                    [items, i.view ?? "angle", i.cell ?? 256, i.columns ?? Math.min(4, items.length)] as const
                )
            )
            return { file: writeOut("contact-" + stamp() + ".png", dataUrlToBuffer(png)), count: items.length }
        },
    },
    assets_batch_export: {
        description: "Export several assets as GLB per LOD, recipe JSON or ZIP (3 LODs + runtime.js) into output/batch-<time>/.",
        input: z.object({
            refs: z.array(ref).min(1).max(200),
            lods: z.array(z.number().int().min(0).max(2)).min(1).max(3).optional(),
            formats: z.array(z.enum(["glb", "json", "zip"])).min(1).max(3).optional(),
            budget: z.number().int().positive().optional().describe("Skip assets above this LOD0 triangle count"),
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run: async (i: { refs: string[]; lods?: number[]; formats?: ("glb" | "json" | "zip")[]; budget?: number; dryRun?: boolean }) => {
            const dir = path.join(outDir(), "batch-" + stamp())
            const lods = i.lods ?? [0]
            const formats = i.formats ?? ["glb"]
            const files: string[] = [],
                skipped: { ref: string; reason: string }[] = []
            const runtime = fs.readFileSync("runtime.js", "utf8")
            if (!i.dryRun) fs.mkdirSync(dir, { recursive: true })
            for (const r of i.refs) {
                let x
                try {
                    x = resolve(r)
                } catch (e) {
                    skipped.push({ ref: r, reason: (e as Error).message })
                    continue
                }
                const m = metrics(x.asset)
                if (i.budget && m.triangles > i.budget) {
                    skipped.push({ ref: r, reason: "over budget " + m.triangles })
                    continue
                }
                const base = (x.asset.name.replace(/[^\w-]+/g, "_") + "-" + (x.revision ? "v" + x.revision : x.id)).slice(0, 80)
                const put = (name: string, data: Buffer | Uint8Array | string) => {
                    const f = path.join(dir, name)
                    if (!i.dryRun) fs.writeFileSync(f, data)
                    files.push(f.replaceAll("\\", "/"))
                }
                if (formats.includes("json")) put(base + ".json", JSON.stringify(x.asset, null, 2))
                if (formats.includes("glb")) for (const lod of lods) put(base + "-lod" + lod + ".glb", i.dryRun ? "" : Buffer.from(await glb(x.asset, lod)))
                if (formats.includes("zip")) {
                    const zip: Record<string, Uint8Array> = { "runtime.js": strToU8(runtime), "recipe.json": strToU8(JSON.stringify(x.asset, null, 2)) }
                    if (!i.dryRun) for (let lod = 0; lod < 3; lod++) zip["lod" + lod + ".glb"] = new Uint8Array(await glb(x.asset, lod))
                    put(base + ".zip", i.dryRun ? "" : Buffer.from(zipSync(zip)))
                }
            }
            return { dir: dir.replaceAll("\\", "/"), files, skipped, dryRun: !!i.dryRun }
        },
    },
    assets_audit: {
        description: "Full technical quality report: LOD stats, budget usage, geometry checks (heuristics marked), GLB round trip. format=html|json writes a file.",
        input: z.object({
            id: ref,
            format: z.enum(["none", "json", "html"]).optional(),
            images: z.boolean().optional().describe("Render preview images into the HTML/JSON report (starts a browser)"),
            budget: budgetOverride.optional(),
        }).merge(shaping),
        mcp: true,
        browser: true,
        run: async (i: { id: string; format?: "none" | "json" | "html"; images?: boolean; budget?: z.infer<typeof budgetOverride>; mode?: "summary" | "detail"; fields?: string[] }) => {
            const r = resolve(i.id)
            const meta = r.preset ? undefined : readMeta(r.id)
            const audit = await auditAsset(r.asset, { assetType: meta?.assetType, budget: i.budget ?? meta?.budget })
            const report = {
                format: "forma.quality-report",
                version: 1,
                assetId: r.id,
                revision: r.revision ?? null,
                name: r.asset.name,
                source: meta?.source ?? (r.preset ? "Forma preset" : "Forma library"),
                checkedAt: new Date().toISOString(),
                assetType: audit.assetType,
                dimensions: audit.lods[0]?.size,
                lods: audit.lods,
                budget: audit.budget,
                usage: audit.usage,
                summary: audit.summary,
                findings: audit.findings,
                roundTrip: audit.roundTrip,
                manualReview: meta?.visualReview ?? null,
                approvedRevision: meta?.approvedRevision ?? null,
            }
            const { qualityReportHtml } = await import("../quality/report")
            const { renderReportImages } = await import("../quality/report-images")
            let file: string | undefined
            if (i.format && i.format !== "none") {
                const images = i.images ? await renderReportImages(r.asset) : undefined
                const name = "report-" + r.asset.name.replace(/[^\w-]+/g, "_") + "-" + stamp()
                file =
                    i.format === "html"
                        ? writeOut(name + ".html", qualityReportHtml(report, images))
                        : writeOut(name + ".json", JSON.stringify({ ...report, images: images ? Object.keys(images) : undefined }, null, 2))
            }
            if (i.mode === "detail") return round({ ...report, file })
            const compact = {
                assetId: report.assetId,
                revision: report.revision,
                status: report.summary.status,
                summary: report.summary,
                lods: report.lods.map((l) => ({ triangles: l.triangles, reduction: l.reduction })),
                usage: report.usage.map((u) => u.ratio),
                issues: report.findings
                    .filter((f) => f.severity === "error" || f.severity === "warning")
                    .map((f) => ({ id: f.id, severity: f.severity, heuristic: f.heuristic, detail: f.detail, parts: f.parts?.slice(0, 8) })),
                roundTrip: report.roundTrip?.ok,
                file,
            }
            return round(pick(compact, i.fields))
        },
    },
    budgets: {
        description: "Central budget table per asset type and LOD.",
        input: z.object({}),
        browser: true,
        run: () => ({ budgets: DEFAULT_BUDGETS }),
    },
    assets_list: {
        description: "Paginated library listing with metadata filters. Summary mode returns id, name, revision, status.",
        input: z
            .object({
                query: z.string().max(80).optional(),
                status: z.enum(STATUSES).optional(),
                track: z.string().max(48).optional(),
                assetType: z.enum(ASSET_TYPES).optional(),
                tag: z.string().max(32).optional(),
                collection: z.string().max(64).optional(),
                favorite: z.boolean().optional(),
                includeArchived: z.boolean().optional(),
                sort: z.enum(["name", "updated", "status", "triangles"]).optional(),
            })
            .merge(paging)
            .merge(shaping),
        mcp: true,
        browser: true,
        run: (i: {
            query?: string
            status?: string
            track?: string
            assetType?: string
            tag?: string
            collection?: string
            favorite?: boolean
            includeArchived?: boolean
            sort?: string
            page?: number
            limit?: number
            fields?: string[]
            mode?: string
        }) => {
            const entries = list()
            const metas = listMeta(entries)
            const members = i.collection ? new Set(resolveCollections(entries).find((c) => c.id === i.collection)?.members ?? []) : undefined
            const rows = latestEntries(entries)
                .map((e) => {
                    const m = metas[e.id]
                    const f = factsOf(e, m, sizeOf(e))
                    return { e, m, f }
                })
                .filter(({ e, m, f }) => {
                    if (!i.includeArchived && i.status !== "Archived" && m.status === "Archived") return false
                    if (i.status && m.status !== i.status) return false
                    if (i.track && f.track !== i.track) return false
                    if (i.assetType && f.assetType !== i.assetType) return false
                    if (i.tag && !m.tags.includes(i.tag)) return false
                    if (i.favorite !== undefined && m.favorite !== i.favorite) return false
                    if (members && !members.has(e.id)) return false
                    if (i.query && !f.text.toLowerCase().includes(i.query.toLowerCase()) && !e.id.startsWith(i.query)) return false
                    return true
                })
                .map(({ e, m, f }) => ({
                    id: e.id,
                    name: e.asset.name,
                    revision: e.revision,
                    status: m.status,
                    approvedRevision: m.approvedRevision,
                    track: f.track,
                    assetType: f.assetType,
                    tags: m.tags,
                    favorite: m.favorite,
                    updatedAt: m.updatedAt ?? revisionTime(e.id, e.revision),
                    triangles: i.sort === "triangles" || i.mode === "detail" ? metrics(e.asset).triangles : undefined,
                }))
            const key = i.sort ?? "name"
            rows.sort((a, b) =>
                key === "updated"
                    ? String(b.updatedAt).localeCompare(String(a.updatedAt))
                    : key === "status"
                      ? STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || a.name.localeCompare(b.name)
                      : key === "triangles"
                        ? (a.triangles ?? 0) - (b.triangles ?? 0)
                        : a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
            )
            const p = paginate(rows, i.page, i.limit)
            const fields = i.fields ?? (i.mode === "detail" ? undefined : ["id", "name", "revision", "status"])
            return { ...p, items: p.items.map((r) => pick(JSON.parse(JSON.stringify(r)), fields)) }
        },
    },
}
export function compactDiff(d: ReturnType<typeof recipeDiff>) {
    return {
        identical: d.identical,
        fields: d.fields.map((f) => f.field),
        partsAdded: d.parts.added,
        partsRemoved: d.parts.removed,
        partsChanged: d.parts.changed,
        reordered: d.parts.reordered,
        groups: d.groups,
        edits: d.edits,
    }
}
// Feature modules register their ops here so every surface (browser, CLI, MCP) sees one registry.
Object.assign(ops, variantOps, sceneOps, runtimeOps, batchOps, efficiencyOps, racingOps, workflowOps, modelingOps, graphOps, worldOps, terrainOps, importOps, gameOps, textureOps)
Object.assign(ops,studioOps,mediaOps)

/** Call an op by name with validation. Used by the dev server API, CLI and MCP. */
/**
 * Run an op by name: the single entry point of browser API, CLI and MCP.
 * Aliases are expanded to UUIDs before validation, in the declared Op.refs fields and in every {ref: {asset}} object
 * (scene instances, path and scatter assets, cluster members), so stored documents always keep UUIDs.
 */
export async function call(name: string, input: unknown, traceparent?: string) {
    return dispatch(ops, name, () => {
        const op = ops[name]
        if (!Object.hasOwn(ops, name)) throw new FormaError("NOT_FOUND", "Unknown operation " + name + ". Known: " + Object.keys(ops).join(", "))
        return op.run(op.input.parse(expandInput(input ?? {}, op.refs ?? [])) as never)
    }, traceparent)
}
export function expandInput(input: unknown, paths: string[]): unknown {
    let cache: ReturnType<typeof aliasIndex> | undefined
    const index = () => (cache ??= aliasIndex())
    const lookup = (n: string) => index().get(n)
    const walkRefs = (v: unknown): unknown => {
        if (Array.isArray(v)) return v.map(walkRefs)
        if (!v || typeof v !== "object") return v
        const out: Record<string, unknown> = {}
        for (const [k, x] of Object.entries(v)) {
            if (k === "ref" && x && typeof x === "object" && typeof (x as { asset?: unknown }).asset === "string") {
                const r = x as { asset: string }
                out[k] = { ...r, asset: index().size ? expandRef(r.asset, lookup) : r.asset }
            } else out[k] = walkRefs(x)
        }
        return out
    }
    const strict = (value: unknown) => {
        if (typeof value !== "string") return value
        const id = index().size ? expandRef(value, lookup) : value
        if (!isUuid(id)) throw new FormaError("NOT_FOUND", "Unknown asset ID or alias " + value + ". Use assets_search.")
        return id
    }
    const apply = (node: unknown, keys: string[]): unknown => {
        if (!keys.length) return strict(node)
        const [k, ...rest] = keys
        if (k === "*") return Array.isArray(node) ? node.map((x) => apply(x, rest)) : node
        if (!node || typeof node !== "object" || !(k in node)) return node
        return { ...(node as object), [k]: apply((node as Record<string, unknown>)[k], rest) }
    }
    let out = walkRefs(input)
    for (const p of paths) out = apply(out, p.split("."))
    return out
}
export const presetCount = () => kinds.length
export { families }
