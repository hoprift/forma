import fs from "node:fs"
import path from "node:path"
import { createHash } from "node:crypto"
import { z } from "zod"
import { entry, families, schema, type Asset, type Entry } from "../../catalog"
import { listAt, save } from "../../library"
import { build, stats } from "../../model"
import { dispose } from "../../quality"
import { match } from "../../tools3d"
import { sizeScore } from "../agents/efficiency-ops"
import { resolveRef } from "../agents/refs"
import { worldReadOps } from "../agents/world-ops"
import { isUuid } from "../core/alias"
import { assetMeta } from "../core/meta"
import { auditAsset } from "../quality/audit"
import { similarity, vector } from "./embedding"
import { latestEntries } from "./store"

export type LibraryContext = { projectId: string; project: string; shared: string }
const dimension = z.number().positive()
const request = z.strictObject({
    query: z.string().trim().min(1).max(100),
    category: z.string().trim().min(1).optional(),
    size: z.tuple([dimension, dimension, dimension]).optional(),
    color: z
        .string()
        .regex(/^#[0-9a-f]{6}$/i)
        .optional(),
})
export type PropRequest = z.input<typeof request>
type Hit = Pick<Entry, "id" | "revision"> & { source: "project" | "shared"; name: string; reason: string }
export type Resolution =
    | { status: "exact" | "variant"; hit: Hit }
    | { status: "ambiguous"; candidates: Hit[] }
    | { status: "missing" }
    | { status: "search_error"; message: string }
    | { status: "created"; hit: Hit; audit: Awaited<ReturnType<typeof auditAsset>> }

export function metadata(dir: string, id: string) {
    try {
        const meta = assetMeta.parse(JSON.parse(fs.readFileSync(path.join(dir, "meta", id + ".json"), "utf8")))
        if (meta.id !== id) throw Error("Inconsistent metadata")
        return meta
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    }
}

// One visibility rule for search, direct reads and world dependencies.
export type StoredLibrary = {
    projectId: string
    shared: string
    sharedIds?: string[]
    entries: Entry[]
    save?: (asset: Asset, id: string, base: number) => Entry
}
type Source = LibraryContext | StoredLibrary

export function snapshot(ctx: Source) {
    const shared = fs.realpathSync.native(ctx.shared)
    if (!ctx.projectId.trim()) throw Error("Invalid library context")
    const aliases = new Map<string, string>()
    const approvals = new Map<string, number>()
    let entries: Entry[], persist: StoredLibrary["save"]
    if ("entries" in ctx) {
        entries = [...ctx.entries].sort((a, b) => b.revision - a.revision)
        persist = ctx.save
    } else {
        const project = fs.realpathSync.native(ctx.project)
        if (!path.relative(project, shared)) throw Error("Invalid library context")
        entries = listAt(project)
        persist = (asset, id, base) => save(asset, id, base, project)
        for (const id of new Set(entries.map((e) => e.id))) {
            const alias = metadata(project, id)?.alias
            if (alias) aliases.set(id, alias)
        }
    }
    const local = new Set(entries.map((e) => e.id))
    const selected = "sharedIds" in ctx ? ctx.sharedIds : undefined
    const revisions = new Map((selected ? [] : listAt(shared)).map((e) => [e.id + "@" + e.revision, e]))
    const metaDir = path.join(shared, "meta")
    const files = selected ? [...new Set(selected)].map((id) => id + ".json") : fs.readdirSync(shared).includes("meta") ? fs.readdirSync(metaDir) : []
    for (const file of files) {
        const id = file.slice(0, -5)
        if (!file.endsWith(".json") || !isUuid(id)) continue
        const meta = metadata(shared, id)
        if (!meta?.approvedRevision || meta.status === "Archived") continue
        const e = selected
            ? entry.parse(JSON.parse(fs.readFileSync(path.join(shared, id + "." + meta.approvedRevision + ".json"), "utf8")))
            : revisions.get(id + "@" + meta.approvedRevision)
        if (e && (e.id !== id || e.revision !== meta.approvedRevision)) throw Error("Inconsistent approval")
        if (!e || local.has(id)) throw Error("Missing approval or conflicting asset ID " + id)
        entries.push(e)
        if (meta.alias) aliases.set(id, meta.alias)
        approvals.set(id, e.revision)
    }
    return { persist, entries, local, aliases, approved: (id: string) => approvals.get(id) }
}

export function loadProp(ctx: Source, id: string, revision?: number) {
    const s = snapshot(ctx)
    const ref = z.string().uuid().parse(id) + (revision === undefined ? "" : "@" + z.number().int().positive().parse(revision))
    return structuredClone(resolveRef(ref, s.entries, s.approved))
}

export function projectWorldOps(ctx: LibraryContext) {
    return worldReadOps(snapshot(ctx))
}

const normalize = (s: string) =>
    s
        .toLowerCase()
        .trim()
        .replace(/[-_\s]+/g, " ")
        .replace(/\blaterne\b/g, "lantern")
function fits(a: Asset, q: PropRequest) {
    if (q.category && ![families[a.kind][1], a.kind].some((c) => normalize(c) === q.category)) return false
    if (!q.size) return true
    const mesh = build(a)
    try {
        const size = stats(mesh).size
        return sizeScore(size, q.size) >= 0.8 && size.every((n, i) => Math.abs(n / q.size![i] - 1) <= 0.2)
    } finally {
        dispose(mesh)
    }
}

// Stable request identity also pins the first draft after later manual revisions.
function draftId(projectId: string, q: PropRequest) {
    const hex = createHash("sha256")
        .update(JSON.stringify([projectId, q.query, q.category, q.size, q.color]))
        .digest("hex")
    return [hex.slice(0, 8), hex.slice(8, 12), "8" + hex.slice(13, 16), "a" + hex.slice(17, 20), hex.slice(20, 32)].join("-")
}

function search(s: ReturnType<typeof snapshot>, q: PropRequest, id: string): Resolution {
    const previous = s.entries.find((e) => e.id === id && e.revision === 1 && s.local.has(id))
    if (previous) return { status: "exact", hit: { source: "project", id, revision: 1, name: previous.asset.name, reason: "same request" } }
    const exact: Hit[] = [],
        variants: Hit[] = [],
        uncertain: Hit[] = []
    const v = vector(q.query)
    for (const e of latestEntries(s.entries)) {
        const a = e.asset,
            alias = s.aliases.get(e.id) ?? ""
        const identity = [a.name, alias, e.id].find((value) => normalize(value) === q.query)
        const score = similarity(v, vector(a.name + " " + a.kind))
        if (!identity && !match(a, q.query, alias) && score < 0.65) continue
        if (!fits(a, q)) continue
        const hit: Hit = {
            source: s.local.has(e.id) ? "project" : "shared",
            id: e.id,
            revision: e.revision,
            name: a.name,
            reason: identity ? "matched " + identity : "similar only (" + score.toFixed(2) + ")",
        }
        if (!identity) uncertain.push(hit)
        else if (q.color && a.colors[0].toLowerCase() !== q.color) variants.push({ ...hit, reason: hit.reason + ", change colors[0] to " + q.color })
        else exact.push(hit)
    }
    for (const [status, hits] of [
        ["exact", exact],
        ["variant", variants],
    ] as const) {
        const local = hits.filter((h) => h.source === "project")
        const candidates = local.length ? local : hits
        if (candidates.length > 1) return { status: "ambiguous", candidates }
        if (candidates.length) return { status, hit: candidates[0] }
    }
    return uncertain.length ? { status: "ambiguous", candidates: uncertain } : { status: "missing" }
}

export async function auditDraft(asset: Asset) {
    const audit = await auditAsset(asset)
    if (!audit.roundTrip?.ok || audit.lods.length !== 3 || audit.lodFindings.flat().some((f) => f.severity === "error"))
        throw Error("Asset audit failed")
    return audit
}

/** The optional modeller is invoked only on a successful, empty search. Creation failures reject. */
export async function resolveProp(ctx: Source, input: PropRequest, model?: () => Asset | Promise<Asset>): Promise<Resolution> {
    const parsed = request.parse(input)
    const q = {
        ...parsed,
        query: normalize(parsed.query),
        category: parsed.category && normalize(parsed.category),
        color: parsed.color?.toLowerCase(),
    }
    const id = draftId(ctx.projectId, q)
    let s, result
    try {
        s = snapshot(ctx)
        result = search(s, q, id)
    } catch (error) {
        return { status: "search_error", message: String(error) }
    }
    if (result.status !== "missing" || !model) return result
    const asset = schema.parse(await model())
    if (!fits(asset, q) || (q.color && asset.colors[0].toLowerCase() !== q.color)) throw Error("Recipe does not meet requested constraints")
    const audit = await auditDraft(asset)
    if (!s.persist) throw Error("Read-only library")
    const saved = s.persist(asset, id, 0)
    return { status: "created", hit: { source: "project", id, revision: saved.revision, name: asset.name, reason: "new project draft" }, audit }
}
