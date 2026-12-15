/**
 * Surface operations used by the modifier stack: Catmull-Clark / simple subdivision, quadric decimation and solidify.
 */
import { type PolyMesh, type V3, add, sub, mul, dot, cross, avg, ekey, edgeFaces, vertexNormals, cleanup, triangulated, faceNormal, clone } from "./mesh"

/**
 * Catmull-Clark subdivision with boundary rules (creased open borders stay put like Blender's default).
 * simple=true only splits faces (Blender: Simple), useful for adding density before displacement or proportional edits.
 */
export function subdivide(m: PolyMesh, levels = 1, simple = false): PolyMesh {
    let cur = m
    for (let l = 0; l < levels; l++) cur = subdivideOnce(cur, simple)
    return cur
}
function subdivideOnce(m: PolyMesh, simple: boolean): PolyMesh {
    const ef = edgeFaces(m)
    const fp = m.f.map((f) => avg(f.map((i) => m.v[i])))
    const v: V3[] = []
    const edgePoint = new Map<string, number>()
    const isBoundaryV = new Set<number>()
    for (const [k, fs] of ef) {
        const [a, b] = k.split("_").map(Number)
        const mid = mul(add(m.v[a], m.v[b]), 0.5)
        if (fs.length !== 2) {
            isBoundaryV.add(a)
            isBoundaryV.add(b)
        }
        const p = simple || fs.length !== 2 ? mid : mul(add(add(m.v[a], m.v[b]), add(fp[fs[0]], fp[fs[1]])), 0.25)
        edgePoint.set(k, m.v.length + v.length)
        v.push(p)
    }
    // Move original vertices.
    const moved: V3[] = m.v.map((p) => [...p] as V3)
    if (!simple) {
        const vf: number[][] = m.v.map(() => [])
        m.f.forEach((f, i) => f.forEach((x) => vf[x].push(i)))
        const ve: string[][] = m.v.map(() => [])
        for (const k of ef.keys()) {
            const [a, b] = k.split("_").map(Number)
            ve[a].push(k)
            ve[b].push(k)
        }
        m.v.forEach((p, i) => {
            if (!vf[i].length) return
            if (isBoundaryV.has(i)) {
                const border = ve[i].filter((k) => ef.get(k)!.length !== 2)
                if (border.length === 2) {
                    const mids = border.map((k) => {
                        const [a, b] = k.split("_").map(Number)
                        return mul(add(m.v[a], m.v[b]), 0.5)
                    })
                    moved[i] = add(mul(p, 0.5), mul(add(mids[0], mids[1]), 0.25))
                }
                return
            }
            const n = vf[i].length
            const F = avg(vf[i].map((f) => fp[f]))
            const R = avg(
                ve[i].map((k) => {
                    const [a, b] = k.split("_").map(Number)
                    return mul(add(m.v[a], m.v[b]), 0.5)
                })
            )
            moved[i] = mul(add(add(F, mul(R, 2)), mul(p, n - 3)), 1 / n)
        })
    }
    const all = [...moved, ...v]
    const faces: number[][] = []
    m.f.forEach((f, fi) => {
        const c = all.length
        all.push(fp[fi])
        for (let i = 0; i < f.length; i++) {
            const prev = f[(i + f.length - 1) % f.length],
                cur = f[i],
                next = f[(i + 1) % f.length]
            faces.push([cur, edgePoint.get(ekey(cur, next))!, c, edgePoint.get(ekey(prev, cur))!])
        }
    })
    return { v: all, f: faces }
}

/**
 * Quadric error decimation (Garland-Heckbert) on the triangulated mesh. ratio = share of triangles to keep.
 * Boundary edges get a penalty plane so open borders keep their shape; collapses that flip a face are rejected.
 */
export function decimate(m: PolyMesh, ratio: number): PolyMesh {
    const tri = triangulated(m)
    const target = Math.max(4, Math.floor(tri.f.length * Math.max(0.01, Math.min(1, ratio))))
    if (target >= tri.f.length) return tri
    const v = tri.v.map((p) => [...p] as V3)
    let faces = tri.f.map((f) => [...f])
    const alive = faces.map(() => true)
    const Q = v.map(() => new Float64Array(10))
    const addQ = (q: Float64Array, n: V3, d: number, w: number) => {
        const [a, b, c] = n
        const e = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d]
        for (let i = 0; i < 10; i++) q[i] += e[i] * w
    }
    const planeOfTri = (f: number[]) => {
        const n = cross(sub(v[f[1]], v[f[0]]), sub(v[f[2]], v[f[0]]))
        const l = Math.hypot(...n)
        return l < 1e-14 ? null : { n: mul(n, 1 / l) as V3, area: l / 2 }
    }
    faces.forEach((f) => {
        const p = planeOfTri(f)
        if (!p) return
        const d = -dot(p.n, v[f[0]])
        for (const i of f) addQ(Q[i], p.n, d, p.area)
    })
    const ef = edgeFaces(tri)
    for (const [k, fs] of ef) {
        if (fs.length !== 1) continue
        const [a, b] = k.split("_").map(Number)
        const p = planeOfTri(tri.f[fs[0]])
        if (!p) continue
        const n = cross(sub(v[b], v[a]), p.n)
        const l = Math.hypot(...n)
        if (l < 1e-12) continue
        const nn = mul(n, 1 / l) as V3
        for (const i of [a, b]) addQ(Q[i], nn, -dot(nn, v[i]), 1e3)
    }
    const err = (q: Float64Array, p: V3) => {
        const [x, y, z] = p
        return (
            q[0] * x * x +
            2 * q[1] * x * y +
            2 * q[2] * x * z +
            2 * q[3] * x +
            q[4] * y * y +
            2 * q[5] * y * z +
            2 * q[6] * y +
            q[7] * z * z +
            2 * q[8] * z +
            q[9]
        )
    }
    const parent = v.map((_, i) => i)
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
    const vfaces: Set<number>[] = v.map(() => new Set())
    faces.forEach((f, i) => f.forEach((x) => vfaces[x].add(i)))
    let count = faces.length
    for (let pass = 0; pass < 64 && count > target; pass++) {
        // Candidate list per pass, cheapest first.
        const cand: [number, number, number, V3][] = []
        const seen = new Set<string>()
        faces.forEach((f, fi) => {
            if (!alive[fi]) return
            for (let i = 0; i < 3; i++) {
                const a = find(f[i]),
                    b = find(f[(i + 1) % 3])
                if (a === b) continue
                const k = ekey(a, b)
                if (seen.has(k)) continue
                seen.add(k)
                const q = Q[a].map((x, j) => x + Q[b][j]) as Float64Array
                const mid = mul(add(v[a], v[b]), 0.5)
                let best: V3 = mid,
                    e = err(q, mid)
                for (const p of [v[a], v[b]]) {
                    const pe = err(q, p)
                    if (pe < e) [best, e] = [p, pe]
                }
                cand.push([e, a, b, [...best] as V3])
            }
        })
        cand.sort((x, y) => x[0] - y[0])
        const touched = new Set<number>()
        let progress = false
        for (const [, a, b, p] of cand) {
            if (count <= target) break
            if (touched.has(a) || touched.has(b) || find(a) !== a || find(b) !== b) continue
            // Reject collapses that flip any surviving face.
            const around = new Set([...vfaces[a], ...vfaces[b]])
            let ok = true
            for (const fi of around) {
                if (!alive[fi]) continue
                const f = faces[fi].map(find)
                if (f.includes(a) && f.includes(b)) continue
                const before = cross(sub(v[f[1]], v[f[0]]), sub(v[f[2]], v[f[0]]))
                const g = f.map((x) => (x === a || x === b ? p : v[x]))
                const after = cross(sub(g[1], g[0]), sub(g[2], g[0]))
                if (dot(before, after) <= 1e-14) {
                    ok = false
                    break
                }
            }
            if (!ok) continue
            v[a] = p
            parent[b] = a
            for (let i = 0; i < 10; i++) Q[a][i] += Q[b][i]
            for (const fi of vfaces[b]) vfaces[a].add(fi)
            for (const fi of around) {
                if (!alive[fi]) continue
                const f = faces[fi].map(find)
                if (new Set(f).size < 3) {
                    alive[fi] = false
                    count--
                }
            }
            touched.add(a)
            for (const x of around) for (const y of faces[x]) touched.add(find(y))
            progress = true
        }
        if (!progress) break
    }
    faces = faces.flatMap((f, i) => (alive[i] ? [f.map(find)] : []))
    return cleanup({ v, f: faces })
}

/**
 * Solidify: give a surface a wall thickness. offset -1 grows inwards, 1 outwards, 0 centred (Blender semantics).
 * Open borders are closed with rim quads, so an open shell becomes a closed solid.
 */
export function solidify(m: PolyMesh, thickness: number, offset = -1, rim = true): PolyMesh {
    const n = vertexNormals(m)
    // Shell thickness compensation for sharp corners (Blender: Even Thickness).
    const vf: number[][] = m.v.map(() => [])
    m.f.forEach((f, i) => f.forEach((x) => vf[x].push(i)))
    const fn = m.f.map((f) => faceNormal(m, f))
    const scale = m.v.map((_, i) => {
        if (!vf[i].length) return 1
        const c = Math.min(...vf[i].map((f) => Math.abs(dot(fn[f], n[i]))))
        return 1 / Math.max(0.3, c)
    })
    const outer = (offset + 1) / 2,
        inner = (offset - 1) / 2
    const N = m.v.length
    const v: V3[] = [
        ...m.v.map((p, i) => add(p, mul(n[i], thickness * outer * scale[i]))),
        ...m.v.map((p, i) => add(p, mul(n[i], thickness * inner * scale[i]))),
    ]
    const f: number[][] = [...m.f.map((g) => [...g]), ...m.f.map((g) => [...g].reverse().map((x) => x + N))]
    if (rim) {
        const directed = new Set<string>()
        for (const g of m.f) for (let i = 0; i < g.length; i++) directed.add(g[i] + ">" + g[(i + 1) % g.length])
        for (const g of m.f)
            for (let i = 0; i < g.length; i++) {
                const a = g[i],
                    b = g[(i + 1) % g.length]
                if (!directed.has(b + ">" + a)) f.push([b, a, a + N, b + N])
            }
    }
    return cleanup({ v, f })
}

/** Mirror across a plane through `offset` on `axis`; vertices on the plane are welded (Blender: Mirror + Merge). */
export function mirror(m: PolyMesh, axis: 0 | 1 | 2, offset = 0, mergeDistance = 1e-4): PolyMesh {
    const N = m.v.length
    const v: V3[] = [...m.v.map((p) => [...p] as V3), ...m.v.map((p) => p.map((x, k) => (k === axis ? 2 * offset - x : x)) as V3)]
    const f = [...m.f.map((g) => [...g]), ...m.f.map((g) => [...g].reverse().map((x) => x + N))]
    const remap = v.map((_, i) => i)
    for (let i = 0; i < N; i++) if (Math.abs(m.v[i][axis] - offset) <= mergeDistance) remap[i + N] = i
    return cleanup({ v, f: f.map((g) => g.map((x) => remap[x])) })
}
/** Linear array with a constant offset between copies. */
export function array(m: PolyMesh, count: number, offset: V3): PolyMesh {
    const out: PolyMesh = { v: [], f: [] }
    for (let c = 0; c < count; c++) {
        const base = out.v.length
        out.v.push(...m.v.map((p) => add(p, mul(offset, c))))
        out.f.push(...m.f.map((g) => g.map((x) => x + base)))
    }
    return out
}
/** Laplacian smoothing (Blender: Smooth modifier). Border vertices stay fixed. */
export function smooth(m: PolyMesh, factor = 0.5, iterations = 1): PolyMesh {
    let cur = clone(m)
    const ef = edgeFaces(m)
    const nb: Set<number>[] = m.v.map(() => new Set())
    const border = new Set<number>()
    for (const [k, fs] of ef) {
        const [a, b] = k.split("_").map(Number)
        nb[a].add(b)
        nb[b].add(a)
        if (fs.length !== 2) (border.add(a), border.add(b))
    }
    for (let it = 0; it < iterations; it++) {
        const next = cur.v.map((p, i) => {
            if (border.has(i) || !nb[i].size) return p
            const c = avg([...nb[i]].map((j) => cur.v[j]))
            return add(p, mul(sub(c, p), factor))
        })
        cur = { v: next, f: cur.f }
    }
    return cur
}
