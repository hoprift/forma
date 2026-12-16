/**
 * Asset recognition for the Three.js map importer. Each GLB file of a capture is matched to a Forma library asset
 * revision in this order:
 *
 *   1 forma-id      userData of the placed object names a Forma asset (asset/formaId/assetId, "id@rev")
 *   2 manifest      a Forma pack or runtime manifest of the game lists the file
 *   3 documented    the game's own records (MOMIJI.md, FROSTWERK.md, props/sources.json) name id and revision
 *   4 glb-hash      the SHA-256 of the GLB equals a GLB that Forma exported (export folders with <id>-v<rev>/lod0.glb)
 *   5 fingerprint   the order-independent triangle fingerprint equals the LOD0 build of a library revision
 *   6 similar       same triangle count and bounds within 2 %: candidates only, never assigned automatically
 *
 * Steps 1 to 4 are confirmed against the geometry (fingerprint) when possible: verified: true. A documented ID whose
 * revision differs geometrically is corrected to the revision that matches, else the file stays unresolved.
 * Unresolved and ambiguous files are reported; the importer never creates library assets from them.
 */
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import type * as T from "three"
import type { Entry } from "../../catalog"
import { optimized } from "../../quality"
import { readMeta } from "../library/store"
import type { Capture } from "./capture"

export type MatchStep = "forma-id" | "manifest" | "documented" | "glb-hash" | "fingerprint" | "similar" | "manual"
export type AssetMatch = {
    file: string
    status: "matched" | "unresolved" | "ambiguous" | "skipped"
    id?: string
    revision?: number
    alias?: string
    name?: string
    via?: MatchStep
    /** Geometry of the GLB equals the LOD0 build of the assigned revision. */
    verified: boolean
    candidates?: { id: string; revision: number; alias?: string; name: string; score: number }[]
    note?: string
    instances: number
    triangles: number
}
/** Manual decisions: file -> "id@rev" (assign), "skip" (leave out) or "auto". */
export type MappingOverrides = Record<string, string>

const cacheDir = () => path.join(process.env.FORMA_OUTPUT ?? "output", ".cache")
let fpCache: Record<string, { fp: string; tris: number; size: [number, number, number] }> | undefined
function loadCache() {
    if (fpCache) return fpCache
    try {
        fpCache = JSON.parse(fs.readFileSync(path.join(cacheDir(), "fingerprints.json"), "utf8"))
    } catch {
        fpCache = {}
    }
    return fpCache!
}
function saveCache() {
    try {
        fs.mkdirSync(cacheDir(), { recursive: true })
        fs.writeFileSync(path.join(cacheDir(), "fingerprints.json"), JSON.stringify(fpCache))
    } catch {
        /* cache only */
    }
}
/** Same fingerprint as the recorder: sorted hashes of triangles with corners quantised to millimetres. */
export function geometryFingerprint(g: T.BufferGeometry): string {
    const p = g.attributes.position
    const idx = g.index
    const n = idx ? idx.count : p.count
    const q = (i: number) => {
        const j = idx ? idx.getX(i) : i
        return Math.round(p.getX(j) * 1e3) + "," + Math.round(p.getY(j) * 1e3) + "," + Math.round(p.getZ(j) * 1e3)
    }
    const tri: string[] = []
    for (let i = 0; i + 2 < n; i += 3) tri.push([q(i), q(i + 1), q(i + 2)].sort().join(";"))
    tri.sort()
    return crypto.createHash("sha256").update(tri.join("|")).digest("hex").slice(0, 32)
}
/** Fingerprint, triangles and size of a library revision's LOD0 (cached on disk; revisions are immutable). */
export async function revisionFingerprint(e: Entry) {
    const key = e.id + "@" + e.revision
    const cache = loadCache()
    if (cache[key]) return cache[key]
    const m = await optimized(e.asset, 0)
    try {
        m.geometry.computeBoundingBox()
        const b = m.geometry.boundingBox!
        const tris = (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3
        cache[key] = { fp: geometryFingerprint(m.geometry), tris, size: [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z] }
        return cache[key]
    } finally {
        m.geometry.dispose()
        ;(m.material as T.Material).dispose()
    }
}
const aliasOf = (id: string) => {
    try {
        return readMeta(id).alias
    } catch {
        return undefined
    }
}
/** GLB hashes of Forma exports: folders named <uuid>-v<revision> containing lod0.glb (runtime exports, track packs). */
export function exportHashIndex(roots: string[]): Map<string, { id: string; revision: number }> {
    const out = new Map<string, { id: string; revision: number }>()
    const re = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-v(\d+)$/
    const walk = (dir: string, depth: number) => {
        if (depth > 6 || !fs.existsSync(dir)) return
        for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
            if (!d.isDirectory() || d.name === "node_modules" || d.name.startsWith(".")) continue
            const full = path.join(dir, d.name)
            const m = re.exec(d.name)
            const lod0 = path.join(full, "lod0.glb")
            if (m && fs.existsSync(lod0)) out.set(crypto.createHash("sha256").update(fs.readFileSync(lod0)).digest("hex"), { id: m[1], revision: Number(m[2]) })
            else walk(full, depth + 1)
        }
    }
    for (const r of roots) walk(r, 0)
    return out
}

export type MatchOptions = {
    entries: Entry[]
    overrides?: MappingOverrides
    /** GLB hash -> asset revision (step 4). Default: Forma's demo and output export folders. */
    exportHashes?: Map<string, { id: string; revision: number }>
    /** Limit for library builds in steps 5 and 6 (fingerprints are cached). */
    maxBuilds?: number
}
export async function matchAssets(cap: Capture, opts: MatchOptions): Promise<AssetMatch[]> {
    const byId = new Map<string, Entry[]>()
    for (const e of opts.entries) byId.set(e.id, [...(byId.get(e.id) ?? []), e])
    const rev = (id: string, r?: number) => {
        const list = byId.get(id) ?? []
        return r === undefined ? list.sort((a, b) => b.revision - a.revision)[0] : list.find((e) => e.revision === r)
    }
    const exportHashes = opts.exportHashes ?? exportHashIndex(["demo", process.env.FORMA_OUTPUT ?? "output"])
    // Instances per GLB file (roots of loaded glTF scenes placed in the map).
    const instances = new Map<number, number>()
    const userIds = new Map<number, string>()
    for (const o of cap.objects)
        if (o.glb !== undefined && o.parent >= 0) {
            instances.set(o.glb, (instances.get(o.glb) ?? 0) + 1)
            const u = o.userData ?? {}
            const v = [u.asset, u.formaId, u.assetId].find((x) => typeof x === "string") as string | undefined
            if (v) userIds.set(o.glb, v)
        }
    let builds = 0
    const fpOf = async (e: Entry) => {
        builds++
        return revisionFingerprint(e)
    }
    const out: AssetMatch[] = []
    for (const [i, a] of cap.assets.entries()) {
        const m0 = a.meshes[0]
        const base: AssetMatch = { file: a.file, status: "unresolved", verified: false, instances: instances.get(i) ?? 0, triangles: a.meshes.reduce((s, m) => s + m.triangles, 0) }
        const single = a.meshes.length === 1 && m0?.fingerprint
        const confirm = async (e: Entry) => (single ? (await fpOf(e)).fp === m0.fingerprint : false)
        const assign = async (id: string, revision: number | undefined, via: MatchStep, note?: string): Promise<AssetMatch | undefined> => {
            const e = rev(id, revision)
            if (!e) return { ...base, status: "unresolved", via, note: "Forma has no asset " + id + (revision ? "@" + revision : "") + (note ? "; " + note : "") }
            if (await confirm(e)) return { ...base, status: "matched", id, revision: e.revision, alias: aliasOf(id), name: e.asset.name, via, verified: true, ...(note ? { note } : {}) }
            if (single) {
                // Documented ID, other revision: take the revision whose geometry matches.
                for (const o of (byId.get(id) ?? []).filter((x) => x.revision !== e.revision))
                    if (await confirm(o)) return { ...base, status: "matched", id, revision: o.revision, alias: aliasOf(id), name: o.asset.name, via, verified: true, note: "Revision corrected from " + e.revision + " to " + o.revision + " by geometry" }
                return { ...base, status: "ambiguous", id, revision: e.revision, alias: aliasOf(id), name: e.asset.name, via, note: "Named by " + via + " but no revision of " + id + " has the same geometry. Confirm with world_import_mapping." }
            }
            return { ...base, status: "matched", id, revision: e.revision, alias: aliasOf(id), name: e.asset.name, via, verified: false, note: "GLB has " + a.meshes.length + " meshes; geometry not compared" }
        }
        const ov = opts.overrides?.[a.file]
        if (ov === "skip") {
            out.push({ ...base, status: "skipped", via: "manual", note: "Left out by mapping" })
            continue
        }
        if (ov && ov !== "auto") {
            const [id, r] = ov.split("@")
            const e = rev(id, r ? Number(r) : undefined)
            out.push(e ? { ...base, status: "matched", id, revision: e.revision, alias: aliasOf(id), name: e.asset.name, via: "manual", verified: await confirm(e) } : { ...base, status: "unresolved", via: "manual", note: "Mapping names unknown asset " + ov })
            continue
        }
        let r: AssetMatch | undefined
        // 1 Forma ID on the placed objects.
        const uid = userIds.get(i)
        if (uid) {
            const [id, rv] = uid.split("@")
            r = await assign(id, rv ? Number(rv) : undefined, "forma-id")
        }
        // 2 / 3 Manifests and the project's records.
        if (!r || r.status !== "matched") {
            const hint = cap.hints.find((h) => h.file === a.file && /manifest|forma\.json/i.test(h.via)) ?? cap.hints.find((h) => h.file === a.file)
            if (hint) r = (await assign(hint.id, hint.revision, /manifest|forma\.json/i.test(hint.via) ? "manifest" : "documented", "from " + hint.via)) ?? r
        }
        // 4 GLB hash of a Forma export.
        if (!r || r.status !== "matched") {
            const h = exportHashes.get(a.sha256)
            if (h) r = (await assign(h.id, h.revision, "glb-hash")) ?? r
        }
        // 5 / 6 Geometry over the library (same triangle count first).
        if ((!r || r.status === "unresolved") && single && builds < (opts.maxBuilds ?? 1500)) {
            const cands: AssetMatch["candidates"] = []
            for (const e of opts.entries) {
                if (builds >= (opts.maxBuilds ?? 1500)) break
                const f = await fpOf(e)
                if (f.fp === m0.fingerprint) {
                    r = { ...base, status: "matched", id: e.id, revision: e.revision, alias: aliasOf(e.id), name: e.asset.name, via: "fingerprint", verified: true }
                    break
                }
                if (f.tris === m0.triangles && m0.bounds) {
                    const s = [0, 1, 2].map((k) => m0.bounds!.max[k] - m0.bounds!.min[k])
                    const diff = Math.max(...s.map((v, k) => Math.abs(v - f.size[k]) / Math.max(0.01, v)))
                    if (diff < 0.02) cands.push({ id: e.id, revision: e.revision, alias: aliasOf(e.id), name: e.asset.name, score: Math.round((1 - diff) * 1000) / 1000 })
                }
            }
            if (!r || r.status !== "matched") {
                if (cands.length) r = { ...base, status: "ambiguous", via: "similar", candidates: cands.sort((x, y) => y.score - x.score).slice(0, 5), note: "Similar library assets found; assign one explicitly or create the asset in Forma" }
                else r = r ?? { ...base, status: "unresolved", note: "No Forma asset matches this GLB" }
            }
        }
        out.push(r ?? { ...base, note: "No Forma asset matches this GLB" + (single ? "" : " (multi-mesh GLB)") })
    }
    if (builds) saveCache()
    return out
}
