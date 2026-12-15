/**
 * Forma polygon mesh kernel. Plain, serialisable data (vertex list + polygon loops) so a mesh can live inside a recipe.
 * Faces are counter-clockwise loops seen from outside. Every operation is pure: it returns a new mesh.
 *
 * Edit operations here: extrude, inset, loop cut, bridge, merge, dissolve, proportional move, plus conversion
 * from and to three.js geometry with welding, quad merging, degenerate removal and T-junction repair.
 */
import * as T from "three"

export type V3 = [number, number, number]
export type PolyMesh = { v: V3[]; f: number[][] }
export type Edge = [number, number]

export const EPS = 1e-6
export const clone = (m: PolyMesh): PolyMesh => ({ v: m.v.map((p) => [...p] as V3), f: m.f.map((f) => [...f]) })
export const ekey = (a: number, b: number) => (a < b ? a + "_" + b : b + "_" + a)
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s]
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2])
export const dist = (a: V3, b: V3) => len(sub(a, b))
export const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
export const norm = (a: V3): V3 => {
    const l = len(a)
    return l < 1e-12 ? [0, 0, 0] : mul(a, 1 / l)
}
export const avg = (ps: V3[]): V3 => mul(ps.reduce(add, [0, 0, 0] as V3), 1 / Math.max(1, ps.length))

/** Newell normal: robust for concave and slightly non-planar polygons. */
export function faceNormal(m: PolyMesh, f: number[]): V3 {
    const n: V3 = [0, 0, 0]
    for (let i = 0; i < f.length; i++) {
        const a = m.v[f[i]],
            b = m.v[f[(i + 1) % f.length]]
        n[0] += (a[1] - b[1]) * (a[2] + b[2])
        n[1] += (a[2] - b[2]) * (a[0] + b[0])
        n[2] += (a[0] - b[0]) * (a[1] + b[1])
    }
    return norm(n)
}
export function faceArea(m: PolyMesh, f: number[]) {
    const n: V3 = [0, 0, 0]
    for (let i = 0; i < f.length; i++) {
        const c = cross(m.v[f[i]], m.v[f[(i + 1) % f.length]])
        n[0] += c[0]
        n[1] += c[1]
        n[2] += c[2]
    }
    return len(n) / 2
}
export const faceCenter = (m: PolyMesh, f: number[]) => avg(f.map((i) => m.v[i]))

/** Undirected edges with the faces that use them. */
export function edgeFaces(m: PolyMesh) {
    const map = new Map<string, number[]>()
    m.f.forEach((f, fi) => {
        for (let i = 0; i < f.length; i++) {
            const k = ekey(f[i], f[(i + 1) % f.length])
            const list = map.get(k)
            if (list) list.push(fi)
            else map.set(k, [fi])
        }
    })
    return map
}
export function edges(m: PolyMesh): Edge[] {
    return [...edgeFaces(m).keys()].map((k) => k.split("_").map(Number) as Edge)
}
export function vertexFaces(m: PolyMesh) {
    const out: number[][] = m.v.map(() => [])
    m.f.forEach((f, fi) => f.forEach((v) => out[v].push(fi)))
    return out
}
/** Area-weighted vertex normals. */
export function vertexNormals(m: PolyMesh): V3[] {
    const n: V3[] = m.v.map(() => [0, 0, 0])
    for (const f of m.f) {
        const fn = mul(faceNormal(m, f), faceArea(m, f) + 1e-9)
        for (const v of f) n[v] = add(n[v], fn)
    }
    return n.map(norm)
}
export function boundaryEdges(m: PolyMesh): Edge[] {
    const out: Edge[] = []
    for (const f of m.f)
        for (let i = 0; i < f.length; i++) {
            const a = f[i],
                b = f[(i + 1) % f.length]
            if (!m.f.some((g) => g !== f && g.some((x, j) => x === b && g[(j + 1) % g.length] === a))) out.push([a, b])
        }
    return out
}
/** Closed (watertight) when every edge is used by exactly two faces in opposite directions. */
export function isClosed(m: PolyMesh) {
    const directed = new Map<string, number>()
    for (const f of m.f)
        for (let i = 0; i < f.length; i++) {
            const k = f[i] + ">" + f[(i + 1) % f.length]
            directed.set(k, (directed.get(k) ?? 0) + 1)
        }
    for (const [k, n] of directed) {
        const [a, b] = k.split(">")
        if (n !== 1 || directed.get(b + ">" + a) !== 1) return false
    }
    return m.f.length > 0
}
/** Signed volume (positive for outward-facing closed meshes). */
export function volume(m: PolyMesh) {
    let vol = 0
    for (const tri of triangulate(m).tris) vol += dot(m.v[tri[0]], cross(m.v[tri[1]], m.v[tri[2]])) / 6
    return vol
}
export function bounds(m: PolyMesh) {
    const min: V3 = [Infinity, Infinity, Infinity],
        max: V3 = [-Infinity, -Infinity, -Infinity]
    for (const p of m.v)
        for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], p[k])
            max[k] = Math.max(max[k], p[k])
        }
    return { min, max }
}

// ---------- Triangulation ----------

/** Ear clipping in the polygon's own plane. Handles concave polygons; falls back to a fan on failure. */
export function triangulateFace(m: PolyMesh, f: number[]): [number, number, number][] {
    if (f.length === 3) return [[f[0], f[1], f[2]]]
    const n = faceNormal(m, f)
    const ax = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2
    const [u, w] = ax === 0 ? [1, 2] : ax === 1 ? [2, 0] : [0, 1]
    const flip = n[ax] < 0 ? -1 : 1
    const p = f.map((i) => [m.v[i][u], m.v[i][w] * flip])
    const area2 = (a: number[], b: number[], c: number[]) => (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
    const idx = f.map((_, i) => i)
    const out: [number, number, number][] = []
    let guard = idx.length * idx.length
    while (idx.length > 3 && guard-- > 0) {
        let clipped = false
        for (let i = 0; i < idx.length; i++) {
            const a = idx[(i + idx.length - 1) % idx.length],
                b = idx[i],
                c = idx[(i + 1) % idx.length]
            if (area2(p[a], p[b], p[c]) <= 1e-14) continue
            let inside = false
            for (const o of idx) {
                if (o === a || o === b || o === c) continue
                if (area2(p[a], p[b], p[o]) >= 0 && area2(p[b], p[c], p[o]) >= 0 && area2(p[c], p[a], p[o]) >= 0) {
                    inside = true
                    break
                }
            }
            if (inside) continue
            out.push([f[a], f[b], f[c]])
            idx.splice(i, 1)
            clipped = true
            break
        }
        if (!clipped) break
    }
    if (idx.length === 3) out.push([f[idx[0]], f[idx[1]], f[idx[2]]])
    else for (let i = 1; i + 1 < idx.length; i++) out.push([f[idx[0]], f[idx[i]], f[idx[i + 1]]])
    return out
}
export function triangulate(m: PolyMesh) {
    const tris: [number, number, number][] = [],
        face: number[] = []
    m.f.forEach((f, fi) => {
        for (const t of triangulateFace(m, f)) {
            tris.push(t)
            face.push(fi)
        }
    })
    return { tris, face }
}
export function triangulated(m: PolyMesh): PolyMesh {
    return { v: m.v.map((p) => [...p] as V3), f: triangulate(m).tris.map((t) => [...t]) }
}

// ---------- Conversion ----------

/** Flat-shaded, non-indexed geometry. userData.faceOf maps each triangle to its polygon. */
export function toGeometry(m: PolyMesh) {
    const { tris, face } = triangulate(m)
    const pos = new Float32Array(tris.length * 9)
    tris.forEach((t, i) => t.forEach((v, j) => pos.set(m.v[v], i * 9 + j * 3)))
    const g = new T.BufferGeometry()
    g.setAttribute("position", new T.BufferAttribute(pos, 3))
    g.computeVertexNormals()
    g.userData.faceOf = face
    return g
}
/** Weld a three.js geometry into a polygon mesh. Coplanar triangle pairs become quads so loop cuts work on primitives. */
export function fromGeometry(geo: T.BufferGeometry, opts: { tolerance?: number; quads?: boolean } = {}): PolyMesh {
    const pos = geo.attributes.position
    const tol = opts.tolerance ?? 1e-5
    const v: V3[] = []
    const map = new Map<string, number>()
    const remap: number[] = []
    for (let i = 0; i < pos.count; i++) {
        const p: V3 = [pos.getX(i), pos.getY(i), pos.getZ(i)]
        const k = p.map((x) => Math.round(x / tol)).join(",")
        let id = map.get(k)
        if (id === undefined) {
            id = v.length
            v.push(p)
            map.set(k, id)
        }
        remap.push(id)
    }
    const f: number[][] = []
    const index = geo.index
    const count = index ? index.count : pos.count
    for (let i = 0; i + 2 < count; i += 3) {
        const t = [0, 1, 2].map((j) => remap[index ? index.getX(i + j) : i + j])
        f.push(t)
    }
    const m = cleanup({ v, f })
    return opts.quads === false ? m : quadify(m)
}
/** Merge pairs of coplanar triangles into convex quads (greedy, best pairs first). */
export function quadify(m: PolyMesh, angle = 1e-3): PolyMesh {
    const ef = edgeFaces(m)
    const used = new Set<number>()
    const out: number[][] = []
    const normals = m.f.map((f) => faceNormal(m, f))
    const pairs: [number, number, number, number][] = []
    for (const [k, fs] of ef) {
        if (fs.length !== 2) continue
        const [a, b] = fs
        if (m.f[a].length !== 3 || m.f[b].length !== 3) continue
        if (1 - dot(normals[a], normals[b]) > angle) continue
        const [p, q] = k.split("_").map(Number)
        pairs.push([a, b, p, q])
    }
    // Prefer the longest shared edge (the diagonal of the quad).
    pairs.sort((x, y) => dist(m.v[y[3]], m.v[y[2]]) - dist(m.v[x[3]], m.v[x[2]]))
    for (const [a, b, p, q] of pairs) {
        if (used.has(a) || used.has(b)) continue
        const fa = m.f[a],
            fb = m.f[b]
        const oa = fa.find((x) => x !== p && x !== q)!,
            ob = fb.find((x) => x !== p && x !== q)!
        // fa = [.., x, y, ..] in its winding; insert ob between the shared edge vertices.
        const i = fa.indexOf(oa)
        const quad = [oa, fa[(i + 1) % 3], ob, fa[(i + 2) % 3]]
        if (!convex(m, quad)) continue
        used.add(a)
        used.add(b)
        out.push(quad)
    }
    m.f.forEach((f, i) => used.has(i) || out.push(f))
    return { v: m.v, f: out }
}
function convex(m: PolyMesh, f: number[]) {
    const n = faceNormal(m, f)
    for (let i = 0; i < f.length; i++) {
        const a = m.v[f[i]],
            b = m.v[f[(i + 1) % f.length]],
            c = m.v[f[(i + 2) % f.length]]
        if (dot(cross(sub(b, a), sub(c, b)), n) <= 1e-12) return false
    }
    return true
}
/** Remove repeated vertices inside loops, faces with < 3 corners or zero area, and unused vertices. */
export function cleanup(m: PolyMesh, areaEps = 1e-12): PolyMesh {
    const faces: number[][] = []
    for (const f of m.f) {
        const g = f.filter((v, i) => v !== f[(i + 1) % f.length])
        if (g.length < 3 || new Set(g).size !== g.length) {
            // Split out a loop that touches itself only when it still has an area. Otherwise drop it.
            if (new Set(g).size >= 3 && new Set(g).size === g.length) faces.push(g)
            continue
        }
        if (faceArea(m, g) <= areaEps) continue
        faces.push(g)
    }
    const used = new Map<number, number>()
    const v: V3[] = []
    const f = faces.map((g) =>
        g.map((i) => {
            let j = used.get(i)
            if (j === undefined) {
                j = v.length
                v.push([...m.v[i]] as V3)
                used.set(i, j)
            }
            return j
        })
    )
    return { v, f }
}
/** Merge vertices closer than distance (Blender: Merge by Distance). */
export function weld(m: PolyMesh, distance = 1e-4): PolyMesh {
    const cell = Math.max(distance, 1e-9)
    const grid = new Map<string, number[]>()
    const target: number[] = []
    const v: V3[] = []
    m.v.forEach((p) => {
        const c = p.map((x) => Math.floor(x / cell))
        let found = -1
        for (let dx = -1; dx <= 1 && found < 0; dx++)
            for (let dy = -1; dy <= 1 && found < 0; dy++)
                for (let dz = -1; dz <= 1 && found < 0; dz++)
                    for (const j of grid.get(c[0] + dx + "," + (c[1] + dy) + "," + (c[2] + dz)) ?? [])
                        if (dist(v[j], p) <= distance) {
                            found = j
                            break
                        }
        if (found < 0) {
            found = v.length
            v.push([...p] as V3)
            const k = c.join(",")
            grid.set(k, [...(grid.get(k) ?? []), found])
        }
        target.push(found)
    })
    return cleanup({ v, f: m.f.map((f) => f.map((i) => target[i])) })
}
/**
 * Insert vertices that lie on another face's edge into that edge (T-junction repair). Needed after booleans so the
 * result is watertight and later operations (solidify, subdivision) see shared edges.
 */
export function fixTJunctions(m: PolyMesh, tol = 1e-5): PolyMesh {
    const b = bounds(m)
    const size = Math.max(...sub(b.max, b.min), 1e-6)
    const cell = size / Math.max(4, Math.cbrt(m.v.length) * 2)
    const grid = new Map<string, number[]>()
    const key = (x: number, y: number, z: number) => x + "," + y + "," + z
    m.v.forEach((p, i) => {
        const k = key(...(p.map((x) => Math.floor(x / cell)) as V3))
        grid.set(k, [...(grid.get(k) ?? []), i])
    })
    const f = m.f.map((face) => {
        const out: number[] = []
        for (let i = 0; i < face.length; i++) {
            const a = face[i],
                c = face[(i + 1) % face.length]
            out.push(a)
            const pa = m.v[a],
                pc = m.v[c],
                d = sub(pc, pa),
                L = len(d)
            if (L < tol) continue
            const lo = pa.map((x, k) => Math.floor((Math.min(x, pc[k]) - tol) / cell)),
                hi = pa.map((x, k) => Math.floor((Math.max(x, pc[k]) + tol) / cell))
            const found: [number, number][] = []
            if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > 4096) continue
            for (let x = lo[0]; x <= hi[0]; x++)
                for (let y = lo[1]; y <= hi[1]; y++)
                    for (let z = lo[2]; z <= hi[2]; z++)
                        for (const j of grid.get(key(x, y, z)) ?? []) {
                            if (j === a || j === c) continue
                            const t = dot(sub(m.v[j], pa), d) / (L * L)
                            if (t <= 1e-6 || t >= 1 - 1e-6) continue
                            if (dist(lerp(pa, pc, t), m.v[j]) < tol) found.push([t, j])
                        }
            found.sort((x, y) => x[0] - y[0])
            for (const [, j] of found) if (out.at(-1) !== j) out.push(j)
        }
        return out
    })
    return cleanup({ v: m.v, f })
}

// ---------- Selection helpers ----------

/** Vertices of selected faces / edges, deduplicated. */
export const vertsOfFaces = (m: PolyMesh, faces: number[]) => [...new Set(faces.flatMap((f) => m.f[f]))]
export const vertsOfEdges = (es: Edge[]) => [...new Set(es.flat())]
/** Faces whose every vertex is selected. */
export const facesOfVerts = (m: PolyMesh, verts: number[]) => {
    const s = new Set(verts)
    return m.f.flatMap((f, i) => (f.every((v) => s.has(v)) ? [i] : []))
}

// ---------- Edit operations ----------

/**
 * Extrude a face region along its average normal (individual=false) or each face along its own normal.
 * Returns the moved top faces so a following step (inset, extrude) can act on them.
 */
export function extrude(m: PolyMesh, faces: number[], distance: number, individual = false): { mesh: PolyMesh; faces: number[] } {
    const out = clone(m)
    const groups = individual ? faces.map((f) => [f]) : [faces]
    const top: number[] = []
    for (const region of groups) {
        const dir = norm(region.reduce((n, f) => add(n, mul(faceNormal(m, m.f[f]), faceArea(m, m.f[f]) + 1e-9)), [0, 0, 0] as V3))
        const verts = vertsOfFaces(m, region)
        const copy = new Map<number, number>()
        for (const v of verts) {
            copy.set(v, out.v.length)
            out.v.push(add(m.v[v], mul(dir, distance)))
        }
        // Boundary edges of the region: directed edges whose twin is not inside the region.
        const inside = new Set<string>()
        for (const f of region) {
            const g = m.f[f]
            for (let i = 0; i < g.length; i++) inside.add(g[i] + ">" + g[(i + 1) % g.length])
        }
        for (const f of region) {
            const g = m.f[f]
            for (let i = 0; i < g.length; i++) {
                const a = g[i],
                    b = g[(i + 1) % g.length]
                if (inside.has(b + ">" + a)) continue
                out.f.push([a, b, copy.get(b)!, copy.get(a)!])
            }
            out.f[f] = g.map((v) => copy.get(v)!)
            top.push(f)
        }
    }
    return { mesh: out, faces: top }
}
/**
 * Inset faces individually (Blender: Inset Faces, Individual). thickness in metres, depth moves the inner face along
 * its normal. The inner face keeps the original index; rim quads are appended.
 */
export function inset(m: PolyMesh, faces: number[], thickness: number, depth = 0): { mesh: PolyMesh; faces: number[] } {
    const out = clone(m)
    for (const fi of faces) {
        const f = m.f[fi],
            n = faceNormal(m, f),
            k = f.length
        const inner: number[] = []
        for (let i = 0; i < k; i++) {
            const p = m.v[f[i]],
                prev = m.v[f[(i + k - 1) % k]],
                next = m.v[f[(i + 1) % k]]
            const d1 = norm(sub(p, prev)),
                d2 = norm(sub(next, p))
            // Inward normals of both edges inside the face plane.
            const in1 = cross(n, d1),
                in2 = cross(n, d2)
            const bis = norm(add(in1, in2))
            const s = Math.max(0.2, dot(bis, in1))
            inner.push(out.v.length)
            out.v.push(add(add(p, mul(bis, thickness / s)), mul(n, depth)))
        }
        for (let i = 0; i < k; i++) out.f.push([f[i], f[(i + 1) % k], inner[(i + 1) % k], inner[i]])
        out.f[fi] = inner
    }
    return { mesh: out, faces }
}
/**
 * Loop cut: walk the edge ring through quads starting at edge [a, b] and split it with `cuts` new loops.
 * factor (0..1) slides a single cut towards a (0) or b (1). Faces next to the ring get the new vertices inserted.
 */
export function loopCut(m: PolyMesh, start: Edge, cuts = 1, factor = 0.5): { mesh: PolyMesh; loops: number[][]; closed: boolean } {
    const ef = edgeFaces(m)
    if (!ef.has(ekey(...start))) throw Error("Edge " + start.join("-") + " does not exist")
    const out = clone(m)
    // Ring: list of oriented edges (u, v) where every u lies on the same side.
    const ring: Edge[] = [start]
    const quads = new Map<number, [Edge, Edge]>()
    const seen = new Set([ekey(...start)])
    const other = (f: number[], v: number, not: number) => {
        const i = f.indexOf(v),
            k = f.length
        return f[(i + 1) % k] === not ? f[(i + k - 1) % k] : f[(i + 1) % k]
    }
    for (const dirSign of [1, -1]) {
        let [u, v] = start
        let from = -1
        if (dirSign < 0) from = quads.size ? [...quads.keys()][0] : -1
        for (let guard = 0; guard < 10000; guard++) {
            const fs = (ef.get(ekey(u, v)) ?? []).filter((f) => f !== from && !quads.has(f))
            const f = fs.find((x) => m.f[x].length === 4)
            if (f === undefined) break
            const u2 = other(m.f[f], u, v),
                v2 = other(m.f[f], v, u)
            quads.set(f, [
                [u, v],
                [u2, v2],
            ])
            const k = ekey(u2, v2)
            if (seen.has(k)) break
            seen.add(k)
            if (dirSign > 0) ring.push([u2, v2])
            else ring.unshift([u2, v2])
            ;[u, v, from] = [u2, v2, f]
        }
    }
    const fractions = cuts === 1 ? [factor] : Array.from({ length: cuts }, (_, i) => (i + 1) / (cuts + 1))
    const split = new Map<string, number[]>() // key "u>v" -> new vertices from u to v
    for (const [u, v] of ring) {
        const ids = fractions.map((t) => {
            out.v.push(lerp(m.v[u], m.v[v], t))
            return out.v.length - 1
        })
        split.set(u + ">" + v, ids)
        split.set(v + ">" + u, [...ids].reverse())
    }
    const newFaces: number[][] = []
    const replaced = new Set<number>()
    for (const [fi, [[u, v], [u2, v2]]] of quads) {
        const P = [u, ...split.get(u + ">" + v)!, v],
            Q = [u2, ...split.get(u2 + ">" + v2)!, v2]
        const f = m.f[fi],
            forward = f[(f.indexOf(u) + 1) % 4] === v
        for (let i = 0; i + 1 < P.length; i++) newFaces.push(forward ? [P[i], P[i + 1], Q[i + 1], Q[i]] : [P[i], Q[i], Q[i + 1], P[i + 1]])
        replaced.add(fi)
    }
    // Faces outside the ring that share a split edge get the new vertices to stay watertight.
    out.f = m.f.flatMap((f, fi) => {
        if (replaced.has(fi)) return []
        const g: number[] = []
        for (let i = 0; i < f.length; i++) {
            const a = f[i],
                b = f[(i + 1) % f.length]
            g.push(a, ...(split.get(a + ">" + b) ?? []))
        }
        return [g]
    })
    out.f.push(...newFaces)
    const loops = fractions.map((_, j) => ring.map(([u, v]) => split.get(u + ">" + v)![j]))
    // A closed ring crosses as many quads as it has edges; an open one has one edge more.
    return { mesh: out, loops, closed: quads.size === ring.length }
}
/**
 * Bridge two faces (removes both and joins their loops with quads) or two open vertex loops.
 * Loops must have the same number of vertices; the best rotation and direction is chosen automatically.
 */
export function bridge(m: PolyMesh, a: number[] | number, b: number[] | number, segments = 1, closedLoops = true): PolyMesh {
    const out = clone(m)
    const isFace = typeof a === "number" && typeof b === "number"
    let A = typeof a === "number" ? [...m.f[a]] : [...a],
        B = typeof b === "number" ? [...m.f[b]] : [...b]
    if (A.length !== B.length) throw Error(`Bridge needs loops of equal length (${A.length} vs ${B.length})`)
    const n = A.length
    // Faces face each other: walk the second loop backwards to keep the tube's winding consistent.
    let best = { cost: Infinity, shift: 0, rev: false }
    for (const rev of [false, true]) {
        const C = rev ? [...B].reverse() : B
        for (let s = 0; s < n; s++) {
            let cost = 0
            for (let i = 0; i < n; i++) cost += dist(m.v[A[i]], m.v[C[(i + s) % n]])
            if (cost < best.cost - 1e-9) best = { cost, shift: s, rev }
        }
    }
    const C = best.rev ? [...B].reverse() : B
    B = A.map((_, i) => C[(i + best.shift) % n])
    if (isFace) out.f = out.f.filter((_, i) => i !== a && i !== b)
    const rows: number[][] = [A]
    for (let s = 1; s < segments; s++)
        rows.push(
            A.map((v, i) => {
                out.v.push(lerp(m.v[v], m.v[B[i]], s / segments))
                return out.v.length - 1
            })
        )
    rows.push(B)
    const closed = isFace || closedLoops
    // Orient the tube against the faces that still use loop A: an existing A[i]->A[i+1] needs A[i+1]->A[i] here.
    const used = new Set<string>()
    for (const f of out.f) for (let i = 0; i < f.length; i++) used.add(f[i] + ">" + f[(i + 1) % f.length])
    const flipTube = used.has(A[0] + ">" + A[1 % n]) || (!isFace && used.has(B[1 % n] + ">" + B[0]))
    for (let r = 0; r + 1 < rows.length; r++)
        for (let i = 0; i < (closed ? n : n - 1); i++) {
            const j = (i + 1) % n
            out.f.push(flipTube ? [rows[r][j], rows[r][i], rows[r + 1][i], rows[r + 1][j]] : [rows[r][i], rows[r][j], rows[r + 1][j], rows[r + 1][i]])
        }
    return cleanup(out)
}
/** Merge vertices at their center, at the first / last selected vertex, or by distance. */
export function merge(m: PolyMesh, verts: number[], mode: "center" | "first" | "last" | "distance" = "center", distance = 1e-4): PolyMesh {
    if (mode === "distance") {
        const out = clone(m)
        const ids = verts.length ? verts : m.v.map((_, i) => i)
        const target = new Map<number, number>()
        for (const i of ids) {
            if (target.has(i)) continue
            for (const j of ids) if (j > i && !target.has(j) && dist(m.v[i], m.v[j]) <= distance) target.set(j, i)
        }
        out.f = out.f.map((f) => f.map((v) => target.get(v) ?? v))
        return cleanup(out)
    }
    if (verts.length < 2) return clone(m)
    const out = clone(m)
    const to = mode === "first" ? verts[0] : mode === "last" ? verts.at(-1)! : verts[0]
    if (mode === "center") out.v[to] = avg(verts.map((v) => m.v[v]))
    const set = new Set(verts)
    out.f = out.f.map((f) => f.map((v) => (set.has(v) ? to : v)))
    return cleanup(out)
}
/** Union of a connected face set into one polygon (boundary of the region). Null if the region has holes. */
export function mergeFaces(m: PolyMesh, faces: number[]): number[] | null {
    const directed = new Map<number, number[]>()
    const all = new Set<string>()
    for (const fi of faces) {
        const f = m.f[fi]
        for (let i = 0; i < f.length; i++) all.add(f[i] + ">" + f[(i + 1) % f.length])
    }
    let count = 0
    for (const k of all) {
        const [a, b] = k.split(">").map(Number)
        if (all.has(b + ">" + a)) continue
        directed.set(a, [...(directed.get(a) ?? []), b])
        count++
    }
    if (!count) return null
    const startV = directed.keys().next().value!
    const loop = [startV]
    let at = startV
    for (let guard = 0; guard <= count; guard++) {
        const next = directed.get(at)
        if (!next?.length) return null
        const b = next.shift()!
        if (b === startV) break
        loop.push(b)
        at = b
    }
    return loop.length === count ? loop : null
}
/** Dissolve faces into one polygon per connected region. */
export function dissolveFaces(m: PolyMesh, faces: number[]): PolyMesh {
    const loop = mergeFaces(m, faces)
    if (!loop) throw Error("Dissolve needs a connected face region without holes")
    const set = new Set(faces)
    const out = clone(m)
    out.f = out.f.filter((_, i) => !set.has(i))
    out.f.push(loop)
    return dissolveDegree2(cleanup(out))
}
/** Dissolve edges: merge the two faces of each edge. */
export function dissolveEdges(m: PolyMesh, es: Edge[]): PolyMesh {
    let out = clone(m)
    for (const [a, b] of es) {
        const ef = edgeFaces(out)
        const fs = ef.get(ekey(a, b))
        if (!fs || fs.length !== 2) continue
        const loop = mergeFaces(out, fs)
        if (!loop) continue
        out = { v: out.v, f: [...out.f.filter((_, i) => !fs.includes(i)), loop] }
    }
    return dissolveDegree2(cleanup(out))
}
/** Dissolve vertices: remove each vertex and merge the faces around it into one. */
export function dissolveVerts(m: PolyMesh, verts: number[]): PolyMesh {
    let out = clone(m)
    for (const v of verts) {
        const fs = out.f.flatMap((f, i) => (f.includes(v) ? [i] : []))
        if (!fs.length) continue
        if (fs.length === 1) {
            out.f[fs[0]] = out.f[fs[0]].filter((x) => x !== v)
            continue
        }
        const loop = mergeFaces(out, fs)
        if (!loop) continue
        out = { v: out.v, f: [...out.f.filter((_, i) => !fs.includes(i)), loop.filter((x) => x !== v)] }
    }
    return cleanup(out)
}
/** Remove vertices that only connect two collinear edges and belong to at most two faces. */
export function dissolveDegree2(m: PolyMesh): PolyMesh {
    const nb = m.v.map(() => new Set<number>())
    for (const f of m.f)
        for (let i = 0; i < f.length; i++) {
            nb[f[i]].add(f[(i + 1) % f.length])
            nb[f[(i + 1) % f.length]].add(f[i])
        }
    const drop = new Set<number>()
    nb.forEach((s, v) => {
        if (s.size !== 2) return
        const [a, b] = [...s]
        const d1 = norm(sub(m.v[v], m.v[a])),
            d2 = norm(sub(m.v[b], m.v[v]))
        if (dot(d1, d2) > 1 - 1e-9) drop.add(v)
    })
    return cleanup({ v: m.v, f: m.f.map((f) => f.filter((v) => !drop.has(v))) })
}
export type Falloff = "smooth" | "linear" | "sharp" | "root" | "sphere" | "constant"
export function falloff(kind: Falloff, t: number) {
    // t = 0 at the selection, 1 at the radius
    const x = Math.max(0, Math.min(1, 1 - t))
    switch (kind) {
        case "linear":
            return x
        case "sharp":
            return x * x
        case "root":
            return Math.sqrt(x)
        case "sphere":
            return Math.sqrt(Math.max(0, 1 - t * t))
        case "constant":
            return t < 1 ? 1 : 0
        default:
            return 3 * x * x - 2 * x * x * x
    }
}
/**
 * Move vertices with proportional editing: neighbours within radius follow with a falloff (Blender: O key).
 * radius 0 moves only the selection.
 */
export function proportionalMove(m: PolyMesh, verts: number[], delta: V3, radius = 0, kind: Falloff = "smooth"): PolyMesh {
    const out = clone(m)
    const sel = new Set(verts)
    for (let i = 0; i < m.v.length; i++) {
        let w = 0
        if (sel.has(i)) w = 1
        else if (radius > 0) {
            let d = Infinity
            for (const s of verts) d = Math.min(d, dist(m.v[i], m.v[s]))
            if (d < radius) w = falloff(kind, d / radius)
        }
        if (w) out.v[i] = add(m.v[i], mul(delta, w))
    }
    return out
}
/** Weights per vertex for an overlay preview of proportional editing. */
export function proportionalWeights(m: PolyMesh, verts: number[], radius: number, kind: Falloff = "smooth") {
    const sel = new Set(verts)
    return m.v.map((p, i) => {
        if (sel.has(i)) return 1
        if (radius <= 0) return 0
        let d = Infinity
        for (const s of verts) d = Math.min(d, dist(p, m.v[s]))
        return d < radius ? falloff(kind, d / radius) : 0
    })
}
export function transformMesh(m: PolyMesh, mat: T.Matrix4): PolyMesh {
    const v = new T.Vector3()
    const out = {
        v: m.v.map(
            (p) =>
                v
                    .set(...p)
                    .applyMatrix4(mat)
                    .toArray() as V3
        ),
        f: m.f.map((f) => [...f]),
    }
    if (mat.determinant() < 0) out.f = out.f.map((f) => [...f].reverse())
    return out
}
export function deleteFaces(m: PolyMesh, faces: number[]): PolyMesh {
    const s = new Set(faces)
    return cleanup({ v: m.v, f: m.f.filter((_, i) => !s.has(i)) })
}
export function flip(m: PolyMesh, faces?: number[]): PolyMesh {
    const s = faces ? new Set(faces) : undefined
    return { v: m.v.map((p) => [...p] as V3), f: m.f.map((f, i) => (!s || s.has(i) ? [...f].reverse() : [...f])) }
}
/** Round to 5 decimals for storage in a recipe. */
export function compact(m: PolyMesh): PolyMesh {
    return { v: m.v.map((p) => p.map((x) => +x.toFixed(5)) as V3), f: m.f.map((f) => [...f]) }
}
