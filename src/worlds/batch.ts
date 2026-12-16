/**
 * Automatic batching for world.glb (Forma 1.3). The editor keeps every block and editable mesh as its own element;
 * only the export bundles them:
 *   - blocks: one mesh per level, material and cover (colours as vertex colours, unchanged since 1.2), large buckets
 *     split into spatial chunks so frustum culling still works;
 *   - editable meshes with identical geometry, material and shadow flags: one InstancedMesh per chunk (per-instance
 *     colours), mirrored instances in their own batch with flipped winding;
 *   - other static meshes: merged per material and shadow flags (vertex colours), also in chunks;
 *   - dynamic elements (dynamic: true, or named by a marker's data.block / data.mesh) are never batched.
 * IDs survive in glTF extras: merged meshes list their mesh IDs, instanced meshes list them in instance order.
 * A world whose export would not change (no repetition, no large bucket) exports byte-identical to Forma 1.2.
 * The plan is pure data: statistics and world_performance use it without building geometry.
 */
import * as T from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { solidTriangles, type Compiled, type Solid } from "./kit"
import { mat as materialOf, type World, type EditableMesh } from "./schema"
import { TransformResolver } from "./transform"
import { meshGeometry, meshTriangles, meshDataBounds } from "./meshdata"
import { projectUV } from "./mesh"

export type BatchMode = "auto" | "off"
export type BatchOptions = { batching?: BatchMode; instanceMin?: number; chunkTriangles?: number; chunkSize?: number }
/** instanceMin: copies of one geometry before it is instanced. chunkTriangles: split a batch above this. chunkSize: no chunk narrower than this (m). */
export const BATCH_DEFAULTS = { instanceMin: 8, chunkTriangles: 16384, chunkSize: 32, maxDepth: 3 } as const

export type MeshBatch =
    | { kind: "single"; id: string; tris: number }
    | { kind: "instanced" | "merged"; name: string; material: string; ids: string[]; cast: boolean; receive: boolean; mirrored: boolean; tris: number }
export type BatchPlan = {
    mode: BatchMode
    /** Something differs from one node per block bucket and per mesh. */
    batched: boolean
    /** Partition suffix per solid index: "" (bucket), "#k" (chunk k), "block:<id>" (dynamic block) or "group:<id>" (in a dynamic group). */
    solidPart: string[]
    blockNodes: number
    meshes: MeshBatch[]
    dynamic: { blocks: string[]; meshes: string[]; /** Block and mesh ID → dynamic group it is exported with (node "group:<id>"). */ groups?: Record<string, string> }
    /** Draw calls of world.glb (one per mesh node; shadow passes not counted). */
    drawCalls: number
    stats: { blockBuckets: number; blockChunks: number; instancedBatches: number; instances: number; mergedBatches: number; mergedMeshes: number; singleMeshes: number }
}

const COVER = new Set(["ceiling", "roof"])
export const solidBucket = (s: Solid) => s.level + "|" + s.mat + "|" + (COVER.has(s.role) ? 1 : 0) + (s.sh ? "|s" + s.sh : "")

/** Element IDs that markers name in data.block / data.mesh (string or list): animated at runtime, never batched. */
function markerTargets(w: World, key: "block" | "mesh" | "group"): Set<string> {
    const out = new Set<string>()
    for (const m of w.markers) {
        const v = (m.data as Record<string, unknown> | undefined)?.[key]
        for (const x of Array.isArray(v) ? v : [v]) if (typeof x === "string") out.add(x)
    }
    return out
}

type Item = { i: number; x: number; z: number; tris: number }
/** Balanced k-d split on element centres: elements stay whole, chunks hold at most maxTris where possible. */
function kdSplit(items: Item[], o: { chunkTriangles: number; chunkSize: number; maxDepth: number }, depth = 0): Item[][] {
    const tris = items.reduce((s, x) => s + x.tris, 0)
    if (items.length < 2 || tris <= o.chunkTriangles || depth >= o.maxDepth) return [items]
    let x0 = Infinity,
        x1 = -Infinity,
        z0 = Infinity,
        z1 = -Infinity
    for (const it of items) {
        x0 = Math.min(x0, it.x)
        x1 = Math.max(x1, it.x)
        z0 = Math.min(z0, it.z)
        z1 = Math.max(z1, it.z)
    }
    const axis = x1 - x0 >= z1 - z0 ? "x" : "z"
    if (Math.max(x1 - x0, z1 - z0) < 2 * o.chunkSize) return [items]
    const sorted = [...items].sort((a, b) => a[axis] - b[axis] || a.i - b.i)
    let acc = 0,
        cut = 1
    for (; cut < sorted.length - 1; cut++) {
        acc += sorted[cut - 1].tris
        if (acc >= tris / 2) break
    }
    return [...kdSplit(sorted.slice(0, cut), o, depth + 1), ...kdSplit(sorted.slice(cut), o, depth + 1)]
}

/** FNV-1a over the mesh data strings: equal geometry, equal key (the strings are compared as well). */
function dataKey(d: EditableMesh["data"]): string {
    let h = 0x811c9dc5
    for (const s of [d.positions, d.index ?? "", d.normals ?? "", d.colors ?? ""]) {
        for (let i = 0; i < s.length; i += Math.max(1, (s.length / 4096) | 0)) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
        h = Math.imul(h ^ s.length, 0x01000193)
    }
    return (h >>> 0).toString(36) + ":" + d.positions.length
}
const sameData = (a: EditableMesh["data"], b: EditableMesh["data"]) => a.positions === b.positions && a.index === b.index && a.normals === b.normals && a.colors === b.colors

export function planBatches(w: World, c: Compiled, opts: BatchOptions = {}): BatchPlan {
    const mode: BatchMode = opts.batching ?? w.settings.export?.batching ?? "auto"
    const o = {
        instanceMin: opts.instanceMin ?? w.settings.export?.instanceMin ?? BATCH_DEFAULTS.instanceMin,
        chunkTriangles: opts.chunkTriangles ?? w.settings.export?.chunkTriangles ?? BATCH_DEFAULTS.chunkTriangles,
        chunkSize: opts.chunkSize ?? BATCH_DEFAULTS.chunkSize,
        maxDepth: BATCH_DEFAULTS.maxDepth,
    }
    const dynBlocks = new Set([...w.blocks.filter((b) => b.dynamic).map((b) => b.id), ...markerTargets(w, "block")])
    const dynMeshes = new Set([...w.meshes.filter((m) => m.dynamic).map((m) => m.id), ...markerTargets(w, "mesh")])
    // Dynamic groups (dynamic: true or a marker's data.group): everything under the outermost one moves as one node.
    const groupById = new Map(w.groups.map((g) => [g.id, g]))
    const dynGroups = new Set([...w.groups.filter((g) => g.dynamic).map((g) => g.id), ...markerTargets(w, "group")])
    const outerDynamic = (parent?: string) => {
        let found: string | undefined
        const seen = new Set<string>()
        for (let p = parent; p && !seen.has(p); p = groupById.get(p)?.parent) {
            seen.add(p)
            if (dynGroups.has(p)) found = p
        }
        return found
    }
    const groupOf: Record<string, string> = {}
    if (dynGroups.size) {
        for (const b of w.blocks) {
            const g = outerDynamic(b.parent)
            if (g) (groupOf[b.id] = g), dynBlocks.add(b.id)
        }
        for (const m of w.meshes) {
            const g = outerDynamic(m.parent)
            if (g) (groupOf[m.id] = g), dynMeshes.add(m.id)
        }
    }
    const stats = { blockBuckets: 0, blockChunks: 0, instancedBatches: 0, instances: 0, mergedBatches: 0, mergedMeshes: 0, singleMeshes: 0 }
    // ---------- Blocks ----------
    const solidPart: string[] = new Array(c.solids.length).fill("")
    const buckets = new Map<string, Item[]>()
    const dynParts = new Set<string>()
    c.solids.forEach((s, i) => {
        if (s.role === "block" && dynBlocks.has(s.src)) {
            solidPart[i] = groupOf[s.src] ? "group:" + groupOf[s.src] : "block:" + s.src
            dynParts.add(solidPart[i] + "|" + solidBucket(s))
            return
        }
        const k = solidBucket(s)
        let b = buckets.get(k)
        if (!b) buckets.set(k, (b = []))
        b.push({ i, x: s.c[0], z: s.c[2], tris: solidTriangles(s) })
    })
    let blockNodes = dynParts.size
    for (const items of buckets.values()) {
        const chunks = mode === "off" ? [items] : kdSplit(items, o)
        stats.blockBuckets++
        stats.blockChunks += chunks.length
        blockNodes += chunks.length
        if (chunks.length > 1) chunks.forEach((ch, k) => ch.forEach((it) => (solidPart[it.i] = "#" + k)))
    }
    // ---------- Editable meshes ----------
    const meshes: MeshBatch[] = []
    const tr = new TransformResolver(w.groups)
    const info = new Map<string, { m: EditableMesh; x: number; z: number; tris: number; mirrored: boolean; cast: boolean; receive: boolean }>()
    for (const m of w.meshes) {
        const mx = tr.world(m)
        const b = meshDataBounds(m.data)
        const ctr = new T.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2).applyMatrix4(mx)
        info.set(m.id, { m, x: ctr.x, z: ctr.z, tris: meshTriangles(m.data), mirrored: mx.determinant() < 0, cast: m.shadow?.cast !== false, receive: m.shadow?.receive !== false })
    }
    const statics = w.meshes.filter((m) => !dynMeshes.has(m.id))
    if (mode === "off") for (const m of w.meshes) meshes.push({ kind: "single", id: m.id, tris: info.get(m.id)!.tris })
    else {
        // Identical geometry → instancing candidates (same material, shadow flags and handedness).
        const groups = new Map<string, EditableMesh[]>()
        for (const m of statics) {
            const f = info.get(m.id)!
            const k = dataKey(m.data) + "|" + m.material + "|" + f.cast + "|" + f.receive + "|" + f.mirrored
            let g = groups.get(k)
            if (!g) groups.set(k, (g = []))
            // Hash collision guard: a different geometry under the same key starts its own group.
            if (g.length && !sameData(g[0].data, m.data)) {
                let n = 2
                while (groups.has(k + "#" + n) && !sameData(groups.get(k + "#" + n)![0].data, m.data)) n++
                const k2 = k + "#" + n
                if (!groups.has(k2)) groups.set(k2, [])
                groups.get(k2)!.push(m)
            } else g.push(m)
        }
        const loose: EditableMesh[] = []
        for (const g of groups.values()) {
            // Textured materials map by world position: every copy needs its own UVs, so they merge instead.
            if (g.length < o.instanceMin || materialOf(w, g[0].material).texture) {
                loose.push(...g)
                continue
            }
            const f0 = info.get(g[0].id)!
            const items = g.map((m, i) => ({ i, x: info.get(m.id)!.x, z: info.get(m.id)!.z, tris: f0.tris }))
            for (const ch of kdSplit(items, o)) {
                const ids = ch.map((it) => g[it.i].id)
                stats.instancedBatches++
                stats.instances += ids.length
                meshes.push({ kind: "instanced", name: "", material: g[0].material, ids, cast: f0.cast, receive: f0.receive, mirrored: f0.mirrored, tris: f0.tris * ids.length })
            }
        }
        // Remaining static meshes: merged per material, shadow flags and handedness, in chunks.
        const pools = new Map<string, EditableMesh[]>()
        for (const m of loose) {
            const f = info.get(m.id)!
            const k = m.material + "|" + f.cast + "|" + f.receive
            let p = pools.get(k)
            if (!p) pools.set(k, (p = []))
            p.push(m)
        }
        const order = new Map(w.meshes.map((m, i) => [m.id, i]))
        for (const p of pools.values()) {
            p.sort((a, b) => order.get(a.id)! - order.get(b.id)!)
            const items = p.map((m, i) => ({ i, x: info.get(m.id)!.x, z: info.get(m.id)!.z, tris: info.get(m.id)!.tris }))
            for (const ch of p.length < 2 ? [items] : kdSplit(items, o)) {
                if (ch.length === 1) {
                    meshes.push({ kind: "single", id: p[ch[0].i].id, tris: ch[0].tris })
                    continue
                }
                const f0 = info.get(p[ch[0].i].id)!
                const ids = ch.map((it) => p[it.i].id)
                stats.mergedBatches++
                stats.mergedMeshes += ids.length
                meshes.push({ kind: "merged", name: "", material: p[0].material, ids, cast: f0.cast, receive: f0.receive, mirrored: false, tris: ch.reduce((s, it) => s + it.tris, 0) })
            }
        }
        for (const m of w.meshes) if (dynMeshes.has(m.id)) meshes.push({ kind: "single", id: m.id, tris: info.get(m.id)!.tris })
        // Stable order: singles in world order first (as before 1.3), then batches by material and first ID.
        const rank = (b: MeshBatch) => (b.kind === "single" ? order.get(b.id)! : 1e9)
        meshes.sort((a, b) => rank(a) - rank(b) || (a.kind === "single" || b.kind === "single" ? 0 : a.material.localeCompare(b.material) || a.kind.localeCompare(b.kind) || order.get(a.ids[0])! - order.get(b.ids[0])!))
        let n = 0
        for (const b of meshes) if (b.kind !== "single") b.name = "batch:" + b.kind + ":" + b.material + ":" + n++
    }
    stats.singleMeshes = meshes.filter((b) => b.kind === "single").length
    const batched = dynParts.size > 0 || stats.blockChunks > stats.blockBuckets || stats.instancedBatches > 0 || stats.mergedBatches > 0
    return { mode, batched, solidPart, blockNodes, meshes, dynamic: { blocks: [...dynBlocks], meshes: [...dynMeshes], ...(Object.keys(groupOf).length ? { groups: groupOf } : {}) }, drawCalls: blockNodes + meshes.length, stats }
}

/** Three.js node for one mesh batch (instanced or merged), with glTF extras { batch, meshes, cast, receive }. */
export function buildMeshBatch(w: World, b: Extract<MeshBatch, { kind: "instanced" | "merged" }>, materialFor: (w: World, name: string, color?: string, vertexColors?: boolean) => T.Material): T.Mesh {
    const byId = new Map(w.meshes.map((m) => [m.id, m]))
    const tr = new TransformResolver(w.groups)
    const members = b.ids.map((id) => byId.get(id)!)
    const base = materialOf(w, b.material).color
    const colorOf = (m: EditableMesh) => m.color ?? base
    const hasVc = !!members[0].data.colors
    let node: T.Mesh
    if (b.kind === "instanced") {
        let g = meshGeometry(members[0].data)
        if (b.mirrored) g = flipped(g)
        const colours = new Set(members.map((m) => (m.data.colors ? "#ffffff" : colorOf(m))))
        const perInstance = colours.size > 1
        const im = new T.InstancedMesh(g, materialFor(w, b.material, perInstance ? "#ffffff" : members[0].color, hasVc) as T.MeshStandardMaterial, members.length)
        const col = new T.Color()
        members.forEach((m, i) => {
            im.setMatrixAt(i, tr.world(m))
            if (perInstance) im.setColorAt(i, col.set(m.data.colors ? "#ffffff" : colorOf(m)))
        })
        im.computeBoundingBox()
        im.computeBoundingSphere()
        node = im
    } else {
        const parts: T.BufferGeometry[] = []
        const colours = new Set(members.map((m) => (m.data.colors ? "vc" : colorOf(m))))
        const mixed = colours.size > 1 || hasVc
        for (const m of members) {
            let g = meshGeometry(m.data)
            if (g.index) g = g.toNonIndexed()
            const mx = tr.world(m)
            g.applyMatrix4(mx)
            if (mx.determinant() < 0) g = flipped(g)
            for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "color") g.deleteAttribute(k)
            const tex = materialOf(w, m.material).texture
            if (tex) g.setAttribute("uv", new T.BufferAttribute(projectUV(g.getAttribute("position").array, tex), 2))
            if (mixed && !g.getAttribute("color")) {
                const c = new T.Color(colorOf(m))
                const a = new Float32Array(g.getAttribute("position").count * 3)
                for (let i = 0; i < a.length; i += 3) c.toArray(a, i)
                g.setAttribute("color", new T.BufferAttribute(a, 3))
            }
            if (!mixed) g.deleteAttribute("color")
            parts.push(g)
        }
        const g = mergeGeometries(parts)!
        g.computeBoundingBox()
        g.computeBoundingSphere()
        node = new T.Mesh(g, materialFor(w, b.material, mixed ? undefined : members[0].color, mixed) as T.MeshStandardMaterial)
    }
    node.name = b.name
    node.userData = { batch: b.kind, meshes: b.ids, cast: b.cast, receive: b.receive }
    return node
}
function flipped(g: T.BufferGeometry): T.BufferGeometry {
    const c = g.clone()
    if (c.index) {
        const a = c.index.array
        for (let i = 0; i + 2 < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]]
        return c
    }
    for (const attr of Object.values(c.attributes) as T.BufferAttribute[]) {
        const a = attr.array,
            n = attr.itemSize
        for (let t = 0; t + 3 * n <= a.length; t += 3 * n)
            for (let k = 0; k < n; k++) [a[t + n + k], a[t + 2 * n + k]] = [a[t + 2 * n + k], a[t + n + k]]
    }
    return c
}
