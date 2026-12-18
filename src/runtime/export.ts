/**
 * Runtime packages for games: forma.json manifest + one GLB per asset revision and LOD + runtime.js + forma-runtime.js.
 *
 * The package is self-contained. A game loads it with createForma() from forma-runtime.js and never talks to the editor.
 * Every asset revision is written once, however many names (alias, UUID, preset kind), clusters or tracks refer to it.
 *
 * Exports are incremental: <dir>/.forma-cache.json stores an input hash (generator fingerprint + recipe + LOD) and a
 * content hash per written file. Unchanged GLBs are not generated again. The report lists added, changed, unchanged and
 * obsolete files; obsolete files are deleted only with prune, and only files this exporter wrote before (listed in the
 * cache). Unrelated files in the folder are never touched.
 *
 * Track packs (trackPackPlan) export only the assets of the given racing tracks, from the mapping registry, with
 * deterministic manifests (sorted keys, no timestamps). Production packs pin approved revisions.
 */
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { list } from "../../library"
import { glb } from "../../glb"
import type { Asset, Entry } from "../../catalog"
import { resolveRef } from "../agents/refs"
import { aliasIndex, aliasOf, readMeta, statsOf } from "../library/store"
import { getCluster, memberRef } from "../library/clusters"
import { FormaError } from "../core/errors"
import { isUuid } from "../core/alias"
import { readMappings, type Mapping } from "../racing/mappings"
import { build, stats } from "../../model"

export const RUNTIME_FORMAT = "forma.runtime"
export type ManifestAsset = { name: string; id: string; revision?: number; alias?: string; lods: string[]; triangles: number; size: number[] }
export type ManifestCluster = {
    name: string
    revision: number
    members: { asset: string; position: number[]; rotation: number[]; scale: number[] }[]
}
/** A game prop from the racing mapping registry: spawn(key) places the asset or cluster with the transform applied. */
export type ManifestProp = {
    asset?: string
    cluster?: string
    track?: string
    transform?: { position: number[]; rotation: number[]; scale: number[] }
    classes?: string[]
}
export type ManifestTrack = { manifest?: string; assets: string[]; clusters: string[]; props: Record<string, ManifestProp> }
export type RuntimeManifest = {
    format: typeof RUNTIME_FORMAT
    version: 1
    /** Omitted in deterministic exports (track packs). */
    createdAt?: string
    /** LOD switch distances in metres: LOD1 from near, LOD2 from far, hidden beyond cutoff (as in runtime.js). */
    lod: { near: number; far: number; cutoff: number }
    /** Asset key ("<uuid>@<rev>" or preset kind) -> files. */
    assets: Record<string, ManifestAsset>
    /** Cluster ID -> members with transforms relative to the cluster origin. */
    clusters: Record<string, ManifestCluster>
    /** Every accepted spawn name (alias, UUID, UUID@rev, preset kind) -> asset key. Cluster IDs live in clusters. */
    names: Record<string, string>
    /** Game prop keys of a single-track pack. */
    props?: Record<string, ManifestProp>
    /** Track index of a multi-track pack: preloadTrack(track) loads exactly these assets. */
    tracks?: Record<string, ManifestTrack>
}

const safe = (key: string) => key.replace("@", "-v").replace(/[^A-Za-z0-9_-]+/g, "_")
const approvedOf = (id: string) => readMeta(id).approvedRevision
export const trackSlug = (t: string) =>
    t
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "track"

export type RuntimeExportInput = {
    assets?: string[]
    clusters?: string[]
    lods?: number[]
    lod?: { near?: number; far?: number; cutoff?: number }
    /** "approved": saved assets without an explicit @revision resolve to their approved revision. */
    pin?: "approved"
}
type PlanAsset = { asset: Asset; id: string; revision?: number; requested: string[] }
export type Plan = {
    assets: Map<string, PlanAsset>
    clusters: Record<string, ManifestCluster>
    aliases: Map<string, string>
    props?: Record<string, ManifestProp>
    tracks?: Record<string, ManifestTrack>
    errors: { ref: string; error: string }[]
}

function planner(pin?: "approved") {
    const entries = list()
    const aliases = new Map([...aliasIndex()].map(([alias, id]) => [id, alias]))
    const assets = new Map<string, PlanAsset>()
    const pinned = (ref: string) => {
        if (pin !== "approved" || ref.includes("@")) return ref
        const head = isUuid(ref) ? ref : aliasOf(ref)
        return head ? head + "@approved" : ref
    }
    const add = (ref: string) => {
        const r = resolveRef(pinned(ref), entries, approvedOf, aliasOf)
        const key = r.preset ? r.id : r.id + "@" + r.revision
        const hit = assets.get(key) ?? { asset: r.asset, id: r.id, revision: r.revision, requested: [] }
        if (!hit.requested.includes(ref)) hit.requested.push(ref)
        assets.set(key, hit)
        return key
    }
    const cluster = (c: string) => {
        const [id, rev] = c.split("@")
        const cl = getCluster(id, rev ? Number(rev) : undefined)
        const out: ManifestCluster = {
            name: cl.name,
            revision: cl.revision,
            members: cl.members.map((m) => ({ asset: add(memberRef(m)), position: m.position, rotation: m.rotation, scale: m.scale })),
        }
        return [id, out] as const
    }
    return { entries, aliases, assets, add, cluster }
}

/** Resolve what to export. Pure planning, writes nothing. */
export function runtimePlan(input: RuntimeExportInput): Plan {
    const p = planner(input.pin)
    for (const ref of input.assets ?? []) p.add(ref)
    const clusters: Record<string, ManifestCluster> = {}
    for (const c of input.clusters ?? []) {
        const [id, cl] = p.cluster(c)
        clusters[id] = cl
    }
    if (!p.assets.size) throw new FormaError("INVALID", "Nothing to export. Pass assets and/or clusters.")
    return { assets: p.assets, clusters, aliases: p.aliases, errors: [] }
}

/**
 * Plan a pack for racing tracks from the mapping registry. Mappings with status legacy-removed or without a target
 * are skipped (reported). production pins every saved asset, cluster members included, to its approved revision;
 * missing approvals are errors.
 */
export function trackPackPlan(input: {
    tracks: string[]
    production?: boolean
    statuses?: Mapping["status"][]
}): Plan & { skipped: { key: string; track?: string; reason: string }[] } {
    const p = planner(input.production ? "approved" : undefined)
    const all = readMappings().mappings
    const wanted = new Set(input.tracks)
    const unknown = input.tracks.filter((t) => !all.some((m) => m.track === t))
    if (unknown.length) throw new FormaError("NOT_FOUND", "No mappings for track(s) " + unknown.join(", "))
    const tracks: Record<string, ManifestTrack> = {}
    const clusters: Record<string, ManifestCluster> = {}
    const errors: { ref: string; error: string }[] = []
    const skipped: { key: string; track?: string; reason: string }[] = []
    for (const m of all) {
        if (!m.track || !wanted.has(m.track)) continue
        if (input.statuses && !input.statuses.includes(m.status)) {
            skipped.push({ key: m.key, track: m.track, reason: "status " + m.status })
            continue
        }
        if (m.status === "legacy-removed") continue
        if (!m.asset && !m.cluster) {
            skipped.push({ key: m.key, track: m.track, reason: "unresolved" })
            continue
        }
        const t = (tracks[m.track] ??= { manifest: "track-" + trackSlug(m.track) + ".json", assets: [], clusters: [], props: {} })
        try {
            const prop: ManifestProp = {
                track: m.track,
                ...(m.classes.length ? { classes: m.classes } : {}),
                ...(m.transform ? { transform: m.transform } : {}),
            }
            if (m.asset) {
                // Production: approved revision (planner pins). Otherwise the mapping's pinned revision or the latest.
                const ref = m.asset + (m.revision && !input.production ? "@" + m.revision : "")
                prop.asset = p.add(ref)
                if (!t.assets.includes(prop.asset)) t.assets.push(prop.asset)
            } else {
                const [id, cl] = p.cluster(m.cluster! + (m.revision ? "@" + m.revision : ""))
                clusters[id] = cl
                prop.cluster = id
                if (!t.clusters.includes(id)) t.clusters.push(id)
                for (const mem of cl.members) if (!t.assets.includes(mem.asset)) t.assets.push(mem.asset)
            }
            t.props[m.key] = prop
        } catch (e) {
            errors.push({ ref: m.track + "/" + m.key, error: (e as Error).message })
        }
    }
    for (const t of Object.values(tracks)) {
        t.assets.sort()
        t.clusters.sort()
    }
    return { assets: p.assets, clusters, aliases: p.aliases, tracks, errors, skipped }
}

// ---------- incremental writing ----------
let fingerprint: string | undefined
/** Hash of everything that shapes a GLB besides the recipe: geometry sources and library versions. */
export function generatorFingerprint() {
    if (fingerprint) return fingerprint
    const h = crypto.createHash("sha256")
    for (const f of ["model.ts", "glb.ts", "quality.ts", "tools3d.ts", "originals.js", "vegetation.js", "catalog.ts"]) h.update(f + "\0" + fs.readFileSync(f))
    for (const pkg of ["three", "meshoptimizer"])
        h.update(pkg + "@" + JSON.parse(fs.readFileSync(path.join("node_modules", pkg, "package.json"), "utf8")).version)
    return (fingerprint = h.digest("hex").slice(0, 16))
}
const sha = (data: string | Uint8Array) => crypto.createHash("sha256").update(data).digest("hex")
type Cache = { format: "forma.export-cache"; version: 1; generator: string; files: Record<string, { input?: string; sha: string; bytes: number }> }
export type ExportReport = { added: string[]; changed: string[]; unchanged: string[]; obsolete: string[]; removed: string[] }
const CACHE = ".forma-cache.json"

/** Sort object keys recursively so equal manifests serialize identically. */
function sorted<T>(v: T): T {
    if (Array.isArray(v)) return v.map(sorted) as T
    if (v && typeof v === "object")
        return Object.fromEntries(
            Object.keys(v)
                .sort()
                .map((k) => [k, sorted((v as Record<string, unknown>)[k])])
        ) as T
    return v
}

export type WriteOptions = {
    dryRun?: boolean
    deterministic?: boolean
    prune?: boolean
    lods?: number[]
    lod?: { near?: number; far?: number; cutoff?: number }
}
/** Write a planned package into dir. Returns the manifest, every package file and the change report. */
export async function writePackage(dir: string, plan: Plan, opts: WriteOptions = {}) {
    const lods = [...new Set(opts.lods ?? [0, 1, 2])].sort()
    const dryRun = !!opts.dryRun
    let cache: Cache = { format: "forma.export-cache", version: 1, generator: generatorFingerprint(), files: {} }
    let previous: Cache["files"] = {}
    try {
        const c = JSON.parse(fs.readFileSync(path.join(dir, CACHE), "utf8")) as Cache
        if (c.format === "forma.export-cache") previous = c.files
    } catch {
        // first export into this folder
    }
    const report: ExportReport = { added: [], changed: [], unchanged: [], obsolete: [], removed: [] }
    const files: string[] = []
    const record = (rel: string, state: "added" | "changed" | "unchanged") => {
        report[state].push(rel)
        files.push(path.join(dir, rel).replaceAll("\\", "/"))
    }
    /** Write rel unless its content is identical; data may be produced lazily (skipped when the input hash matches). */
    const put = async (rel: string, input: string | undefined, data: () => Promise<string | Uint8Array> | string | Uint8Array) => {
        const file = path.join(dir, rel)
        const prev = previous[rel]
        const exists = fs.existsSync(file)
        if (input && prev?.input === input && exists && fs.statSync(file).size === prev.bytes) {
            cache.files[rel] = prev
            return record(rel, "unchanged")
        }
        if (dryRun) return record(rel, exists ? "changed" : "added")
        const bytes = await data()
        const hash = sha(bytes)
        const same = exists && (prev?.sha === hash || sha(fs.readFileSync(file)) === hash)
        if (!same) {
            fs.mkdirSync(path.dirname(file), { recursive: true })
            fs.writeFileSync(file, bytes)
        }
        cache.files[rel] = { ...(input ? { input } : {}), sha: hash, bytes: typeof bytes === "string" ? Buffer.byteLength(bytes) : bytes.byteLength }
        record(rel, same ? "unchanged" : exists ? "changed" : "added")
    }
    const manifest: RuntimeManifest = {
        format: RUNTIME_FORMAT,
        version: 1,
        ...(opts.deterministic ? {} : { createdAt: new Date().toISOString() }),
        lod: { near: opts.lod?.near ?? 24, far: opts.lod?.far ?? 65, cutoff: opts.lod?.cutoff ?? 210 },
        assets: {},
        clusters: plan.clusters,
        names: {},
    }
    // Latest exported revision wins for the bare UUID and alias names.
    const byRevision = [...plan.assets.entries()].sort((a, b) => (a[1].revision ?? 0) - (b[1].revision ?? 0) || a[0].localeCompare(b[0]))
    for (const [key, a] of byRevision) {
        const s = a.revision ? statsOf({ id: a.id, revision: a.revision, asset: a.asset } as Entry) : measurePreset(a.asset)
        const alias = a.revision ? plan.aliases.get(a.id) : undefined
        const lodFiles = lods.map((lod) => "assets/" + safe(key) + "/lod" + lod + ".glb")
        const recipe = JSON.stringify(a.asset)
        for (let i = 0; i < lods.length; i++) {
            const lod = lods[i]
            await put(lodFiles[i], sha(cache.generator + "\0" + recipe + "\0" + lod), async () => new Uint8Array(await glb(a.asset, lod)))
        }
        manifest.assets[key] = {
            name: a.asset.name,
            id: a.id,
            ...(a.revision ? { revision: a.revision } : {}),
            ...(alias ? { alias } : {}),
            lods: lodFiles,
            triangles: s.triangles,
            size: s.size.map((v: number) => +v.toFixed(3)),
        }
        manifest.names[key] = key
        manifest.names[a.id] = key
        if (alias) manifest.names[alias] = key
        for (const r of a.requested) manifest.names[r] = key
    }
    if (plan.tracks) {
        const ids = Object.keys(plan.tracks)
        if (ids.length === 1) manifest.props = plan.tracks[ids[0]].props
        manifest.tracks = plan.tracks
        // One manifest per track with only its assets, for games that load a single track.
        for (const [track, t] of Object.entries(plan.tracks)) {
            const own: RuntimeManifest = {
                ...manifest,
                assets: Object.fromEntries(t.assets.map((k) => [k, manifest.assets[k]])),
                clusters: Object.fromEntries(t.clusters.map((c) => [c, plan.clusters[c]])),
                names: Object.fromEntries(Object.entries(manifest.names).filter(([, k]) => t.assets.includes(k))),
                props: t.props,
                tracks: { [track]: { ...t, manifest: undefined } as ManifestTrack },
            }
            await put(t.manifest!, undefined, () => JSON.stringify(sorted(own), null, 2))
        }
    }
    const final = opts.deterministic ? sorted(manifest) : manifest
    await put("forma.json", undefined, () => JSON.stringify(final, null, 2))
    await put("runtime.js", undefined, () => fs.readFileSync("runtime.js", "utf8"))
    await put("forma-runtime.js", undefined, () => fs.readFileSync("forma-runtime.js", "utf8"))
    for (const file of ["game-cache.js", "forma-game.js"]) await put(file, undefined, () => fs.readFileSync("src/runtime/" + file, "utf8"))
    // Obsolete: written by an earlier export into this folder, not part of this one.
    for (const rel of Object.keys(previous).sort()) {
        if (rel in cache.files || report.added.includes(rel) || report.changed.includes(rel) || report.unchanged.includes(rel)) continue
        report.obsolete.push(rel)
        if (opts.prune && !dryRun) {
            fs.rmSync(path.join(dir, rel), { force: true })
            report.removed.push(rel)
        } else cache.files[rel] = previous[rel] // stays tracked until pruned
    }
    if (!dryRun) {
        if (opts.prune) removeEmptyDirs(path.join(dir, "assets"))
        cache = { ...cache, files: sorted(cache.files) }
        fs.writeFileSync(path.join(dir, CACHE), JSON.stringify(cache, null, 2))
    }
    return { manifest: final, files, report }
}
function measurePreset(a: Asset) {
    const m = build(a)
    try {
        const s = stats(m)
        return { triangles: s.triangles, size: s.size }
    } finally {
        m.geometry.dispose()
        m.material.dispose()
    }
}
function removeEmptyDirs(dir: string) {
    if (!fs.existsSync(dir)) return
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!d.isDirectory()) continue
        const sub = path.join(dir, d.name)
        removeEmptyDirs(sub)
        if (!fs.readdirSync(sub).length) fs.rmdirSync(sub)
    }
}

/** Plan and write a runtime package (runtime_export). */
export async function writeRuntimePackage(dir: string, input: RuntimeExportInput & { prune?: boolean }, dryRun = false) {
    return writePackage(dir, runtimePlan(input), { dryRun, lods: input.lods, lod: input.lod, prune: input.prune })
}
