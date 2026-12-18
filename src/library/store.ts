/**
 * Node-side metadata and collection store. Revision files stay untouched; everything here lives in library/meta/.
 * Writes are optimistic: callers may pass the etag they read, a mismatch throws a conflict.
 */
import fs from "node:fs"
import path from "node:path"
import { entriesForId, list, libraryDir, revisionTime } from "../../library"
import type { Entry } from "../../catalog"
import {
    assetMeta,
    collectionsFile,
    collection as collectionSchema,
    metaPatch,
    applyMetaPatch,
    defaultMeta,
    deriveTrack,
    matchesRule,
    collectionCycle,
    descendants,
    STARTER_COLLECTIONS,
    type AssetMeta,
    type CollectionsFile,
    type Collection,
    type MetaPatch,
    type Facts,
} from "../core/meta"
import { classify } from "../core/budgets"
import { stats, build } from "../../model"
import { FormaError } from "../core/errors"
import { aliasProblem, expandRef, isUuid } from "../core/alias"
import { kinds } from "../../catalog"

const metaDir = () => path.join(libraryDir(), "meta")
const metaFile = (id: string) => path.join(metaDir(), id + ".json")
const collectionsPath = () => path.join(metaDir(), "collections.json")
const now = () => new Date().toISOString()

function writeAtomic(file: string, data: unknown) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = file + "." + process.pid + "." + Date.now() + ".tmp"
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
    fs.renameSync(tmp, file)
}
export function latestEntries(entries = list()) {
    return entries.filter((e, i) => entries.findIndex((o) => o.id === e.id) === i)
}
export function revisionsOf(id: string, entries = entriesForId(id)) {
    return entries.filter((e) => e.id === id).sort((a, b) => a.revision - b.revision)
}
function requireAsset(id: string, entries = entriesForId(id)) {
    if (!entries.some((e) => e.id === id)) throw new FormaError("NOT_FOUND", "Unknown asset ID " + id + ". Use assets_search.")
}

// ---------- Asset metadata ----------

export function readMeta(id: string): AssetMeta {
    try {
        return assetMeta.parse(JSON.parse(fs.readFileSync(metaFile(id), "utf8")))
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") {
            const created = revisionTime(id, 1)
            return { ...defaultMeta(id), ...(created ? { createdAt: created } : {}) }
        }
        throw e
    }
}
export function listMeta(entries = list()): Record<string, AssetMeta> {
    const out: Record<string, AssetMeta> = {}
    for (const e of latestEntries(entries)) out[e.id] = readMeta(e.id)
    return out
}
// ---------- Aliases ----------
// Alias -> UUID index over library/meta/*.json. Files are re-read only when their mtime or size changes.
const aliasCache = new Map<string, { stamp: string; id: string; alias?: string }>()
/** Every alias in the library: alias -> asset UUID. */
export function aliasIndex(): Map<string, string> {
    const dir = metaDir()
    const out = new Map<string, string>()
    let files: string[] = []
    try {
        files = fs.readdirSync(dir).filter((f) => f.endsWith(".json") && isUuid(f.slice(0, -5)))
    } catch {
        return out
    }
    const seen = new Set<string>()
    for (const f of files) {
        const file = path.join(dir, f)
        seen.add(file)
        let st: fs.Stats
        try {
            st = fs.statSync(file)
        } catch {
            continue
        }
        const stamp = st.mtimeMs + ":" + st.size
        let hit = aliasCache.get(file)
        if (hit?.stamp !== stamp) {
            try {
                const raw = JSON.parse(fs.readFileSync(file, "utf8"))
                hit = { stamp, id: f.slice(0, -5), alias: typeof raw.alias === "string" ? raw.alias : undefined }
            } catch {
                hit = { stamp, id: f.slice(0, -5) }
            }
            aliasCache.set(file, hit)
        }
        if (hit.alias) out.set(hit.alias, hit.id)
    }
    for (const k of aliasCache.keys()) if (k.startsWith(dir) && !seen.has(k)) aliasCache.delete(k)
    return out
}
/** Asset UUID for an alias, undefined if unknown. */
export const aliasOf = (name: string) => aliasIndex().get(name)
/** Expand "alias", "alias@3", "alias@approved" to the UUID form. Presets, UUIDs and unknown names stay as they are. */
export const expandAlias = (ref: string) => {
    const index = aliasIndex()
    return index.size ? expandRef(ref, (n) => index.get(n)) : ref
}
/** Names that aliases may not take: cluster IDs share the namespace (set by src/library/clusters.ts). */
let reservedNames: () => Set<string> = () => new Set()
export function setReservedNames(fn: () => Set<string>) {
    reservedNames = fn
}
/** Throws INVALID or CONFLICT when the alias cannot be given to asset id. */
export function checkAlias(alias: string, id: string) {
    const problem = aliasProblem(alias, kinds)
    if (problem) throw new FormaError("INVALID", problem, { field: "alias" })
    const owner = aliasOf(alias)
    if (owner && owner !== id) throw new FormaError("CONFLICT", 'Alias "' + alias + '" already belongs to asset ' + owner, { owner })
    if (reservedNames().has(alias)) throw new FormaError("CONFLICT", 'Alias "' + alias + '" is already used by a cluster')
}

export function writeMeta(id: string, patch: MetaPatch, expectedEtag?: number, dryRun = false): AssetMeta {
    requireAsset(id)
    const prev = readMeta(id)
    if (typeof patch.alias === "string") checkAlias(patch.alias, id)
    if (expectedEtag !== undefined && prev.etag !== expectedEtag)
        throw new FormaError("CONFLICT", "Metadata changed since etag " + expectedEtag + ". Current etag " + prev.etag + ".", { current: prev.etag })
    const clean = metaPatch.parse(patch) as MetaPatch
    if (clean.tags) clean.tags = [...new Set(clean.tags.map((t) => t.trim()).filter(Boolean))]
    if (clean.collections) clean.collections = [...new Set(clean.collections)]
    const next = applyMetaPatch(prev, { ...clean, etag: prev.etag + 1, createdAt: prev.createdAt ?? revisionTime(id, 1) ?? now(), updatedAt: now() } as MetaPatch)
    if (!dryRun) writeAtomic(metaFile(id), next)
    return next
}
/** Same patch for many assets. Each asset is written independently; failures are reported per ID. */
export function batchMeta(ids: string[], patch: MetaPatch | ((m: AssetMeta) => MetaPatch), dryRun = false) {
    const ok: AssetMeta[] = [],
        failed: { id: string; error: string }[] = []
    for (const id of ids)
        try {
            ok.push(writeMeta(id, typeof patch === "function" ? patch(readMeta(id)) : patch, undefined, dryRun))
        } catch (e) {
            failed.push({ id, error: String((e as Error).message ?? e) })
        }
    return { ok, failed }
}
export function addTags(ids: string[], tags: string[], dryRun = false) {
    return batchMeta(ids, (m) => ({ tags: [...m.tags, ...tags] }), dryRun)
}
export function removeTags(ids: string[], tags: string[], dryRun = false) {
    return batchMeta(ids, (m) => ({ tags: m.tags.filter((t) => !tags.includes(t)) }), dryRun)
}
export function archive(ids: string[], dryRun = false) {
    return batchMeta(ids, (m) => (m.status === "Archived" ? {} : { status: "Archived", previousStatus: m.status }), dryRun)
}
export function unarchive(ids: string[], dryRun = false) {
    return batchMeta(ids, (m) => (m.status === "Archived" ? { status: m.previousStatus ?? "Draft", previousStatus: null } : {}), dryRun)
}
/**
 * Explicitly approve one concrete revision. Saving a newer revision later never moves this pointer.
 */
export function approve(id: string, revision: number, by?: string, expectedEtag?: number, dryRun = false) {
    if (!revisionsOf(id).some((e) => e.revision === revision)) throw new FormaError("NOT_FOUND", "Asset " + id + " has no revision " + revision)
    return writeMeta(id, { status: "Approved", approvedRevision: revision, approvedAt: now(), ...(by ? { approvedBy: by } : {}) }, expectedEtag, dryRun)
}
/** Revisions with timestamps and a compact geometry summary. */
export function history(id: string, entries = list()) {
    const meta = readMeta(id)
    const revs = revisionsOf(id, entries)
    if (!revs.length) throw new FormaError("NOT_FOUND", "Unknown asset ID " + id)
    return {
        id,
        latest: revs.at(-1)!.revision,
        approvedRevision: meta.approvedRevision,
        status: meta.status,
        revisions: revs.map((e) => {
            const m = build(e.asset)
            try {
                const s = stats(m)
                return {
                    revision: e.revision,
                    name: e.asset.name,
                    savedAt: revisionTime(id, e.revision),
                    parts: e.asset.parts?.length ?? 0,
                    triangles: s.triangles,
                    size: s.size,
                    approved: e.revision === meta.approvedRevision,
                }
            } finally {
                m.geometry.dispose()
                m.material.dispose()
            }
        }),
    }
}

// ---------- Collections ----------

export function readCollections(): CollectionsFile {
    try {
        return collectionsFile.parse(JSON.parse(fs.readFileSync(collectionsPath(), "utf8")))
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT")
            return collectionsFile.parse({ collections: STARTER_COLLECTIONS.map((c) => ({ ...c, createdAt: undefined })).map(stripUndef) })
        throw e
    }
}
function stripUndef<O extends object>(o: O): O {
    for (const k of Object.keys(o) as (keyof O)[]) if (o[k] === undefined) delete o[k]
    return o
}
function writeCollections(file: CollectionsFile, expectedEtag: number | undefined, dryRun: boolean, fn: (list: Collection[]) => Collection[]) {
    if (expectedEtag !== undefined && file.etag !== expectedEtag)
        throw new FormaError("CONFLICT", "Collections changed since etag " + expectedEtag + ". Current etag " + file.etag + ".", { current: file.etag })
    const next = collectionsFile.parse({ ...file, etag: file.etag + 1, collections: fn(file.collections) })
    if (!dryRun) writeAtomic(collectionsPath(), next)
    return next
}
const slug = (name: string) =>
    name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 40) || "collection"

export type CollectionOp =
    | { action: "create"; name: string; parent?: string; rule?: Collection["rule"] }
    | { action: "rename"; id: string; name: string }
    | { action: "move"; id: string; parent?: string }
    | { action: "rule"; id: string; rule?: Collection["rule"] }
    | { action: "delete"; id: string }
    | { action: "assign"; id: string; assets: string[] }
    | { action: "unassign"; id: string; assets: string[] }
    | { action: "list" }

export function collectionOp(op: CollectionOp, expectedEtag?: number, dryRun = false) {
    const file = readCollections()
    const known = (cid: string) => {
        if (!file.collections.some((c) => c.id === cid)) throw new FormaError("NOT_FOUND", "Unknown collection " + cid)
    }
    switch (op.action) {
        case "list":
            return { collections: resolveCollections(), etag: file.etag }
        case "create": {
            if (op.parent) known(op.parent)
            let cid = slug(op.name)
            for (let n = 2; file.collections.some((c) => c.id === cid); n++) cid = slug(op.name).slice(0, 36) + "-" + n
            const c = collectionSchema.parse(stripUndef({ id: cid, name: op.name, parent: op.parent, rule: op.rule, createdAt: now() }))
            const next = writeCollections(file, expectedEtag, dryRun, (l) => [...l, c])
            return { collection: c, etag: next.etag, dryRun }
        }
        case "rename":
            known(op.id)
            return { etag: writeCollections(file, expectedEtag, dryRun, (l) => l.map((c) => (c.id === op.id ? { ...c, name: op.name } : c))).etag, dryRun }
        case "rule":
            known(op.id)
            return {
                etag: writeCollections(file, expectedEtag, dryRun, (l) => l.map((c) => (c.id === op.id ? stripUndef({ ...c, rule: op.rule }) : c))).etag,
                dryRun,
            }
        case "move":
            known(op.id)
            if (op.parent) known(op.parent)
            if (op.parent === op.id || collectionCycle(file.collections, op.id, op.parent)) throw new FormaError("INVALID", "Collections cannot contain themselves")
            return {
                etag: writeCollections(file, expectedEtag, dryRun, (l) => l.map((c) => (c.id === op.id ? stripUndef({ ...c, parent: op.parent }) : c))).etag,
                dryRun,
            }
        case "delete": {
            known(op.id)
            const target = file.collections.find((c) => c.id === op.id)!
            // Children move up one level. Assets are never deleted, only their membership is removed.
            const next = writeCollections(file, expectedEtag, dryRun, (l) =>
                l.filter((c) => c.id !== op.id).map((c) => (c.parent === op.id ? stripUndef({ ...c, parent: target.parent }) : c))
            )
            const members = Object.values(listMeta()).filter((m) => m.collections.includes(op.id))
            batchMeta(
                members.map((m) => m.id),
                (m) => ({ collections: m.collections.filter((c) => c !== op.id) }),
                dryRun
            )
            return { etag: next.etag, unassigned: members.length, dryRun }
        }
        case "assign":
        case "unassign": {
            known(op.id)
            const r = batchMeta(
                op.assets,
                (m) => ({ collections: op.action === "assign" ? [...m.collections, op.id] : m.collections.filter((c) => c !== op.id) }),
                dryRun
            )
            return { updated: r.ok.length, failed: r.failed, dryRun }
        }
    }
}

/** Facts for rule matching: explicit metadata first, derived values as fallback. */
export function factsOf(e: Entry, meta: AssetMeta, size?: number[]): Facts {
    const track = meta.track ?? deriveTrack(e.asset.name)
    const assetType = classify({ kind: e.asset.kind, name: e.asset.name, size, explicit: meta.assetType })
    return {
        id: e.id,
        name: e.asset.name,
        track,
        assetType,
        tags: meta.tags,
        status: meta.status,
        text: [e.asset.name, e.asset.kind, ...meta.tags, meta.description ?? "", ...(e.asset.parts ?? []).map((p) => p.type)].join(" "),
    }
}
const statsCache = new Map<string, { triangles: number; size: number[] }>()
/** Triangles and size of a revision, cached per id@revision (revisions are immutable). */
export function statsOf(e: Entry) {
    const key = e.id + "@" + e.revision
    let s = statsCache.get(key)
    if (!s) {
        try {
            const m = build(e.asset)
            const st = stats(m)
            s = { triangles: st.triangles, size: st.size }
            m.geometry.dispose()
            m.material.dispose()
        } catch {
            s = { triangles: 0, size: [0, 0, 0] }
        }
        statsCache.set(key, s)
    }
    return s
}
export const sizeOf = (e: Entry) => statsOf(e).size
/** Compact per-asset summary for the library UI (latest revision). */
export function summaries(entries = list(), metas = listMeta(entries)) {
    const out: Record<string, { triangles: number; size: number[]; assetType: string; track?: string; updatedAt?: string }> = {}
    for (const e of latestEntries(entries)) {
        const st = statsOf(e)
        const f = factsOf(e, metas[e.id], st.size)
        out[e.id] = { triangles: st.triangles, size: st.size, assetType: f.assetType, track: f.track, updatedAt: metas[e.id]?.updatedAt ?? revisionTime(e.id, e.revision) }
    }
    return out
}
/** Collections with resolved members (manual + rule) and counts, including nested children. */
export function resolveCollections(entries = list()) {
    const file = readCollections()
    const metas = listMeta(entries)
    const latest = latestEntries(entries)
    const facts = latest.map((e) => factsOf(e, metas[e.id], sizeOf(e)))
    const direct = new Map<string, Set<string>>()
    for (const c of file.collections) {
        const set = new Set<string>()
        for (const m of Object.values(metas)) if (m.collections.includes(c.id)) set.add(m.id)
        if (c.rule) for (const f of facts) if (matchesRule(c.rule, f)) set.add(f.id)
        direct.set(c.id, set)
    }
    return file.collections.map((c) => {
        const all = new Set<string>()
        for (const d of descendants(file.collections, c.id)) for (const id of direct.get(d) ?? []) all.add(id)
        return { ...c, auto: !!c.rule, count: all.size, direct: direct.get(c.id)!.size, members: [...all] }
    })
}
