/**
 * Edge bevel on polygon meshes: individual edges, per-edge widths, segment count and profile shape.
 *
 * Each beveled edge becomes a strip of `segments` faces. At every vertex the adjacent faces are cut back
 * (offset lines intersect for two beveled edges, otherwise the corner slides along the unbeveled edge) and the
 * remaining gap is closed with one corner patch. Works on manifold vertices; edges touching open borders are skipped.
 *
 * profile: 0 = straight chamfer, 0.5 = circular, towards 1 = nearly square.
 */
import { type PolyMesh, type V3, add, sub, mul, dot, cross, norm, len, ekey, edgeFaces, faceNormal, avg, cleanup } from "./mesh"

export type BevelEdge = { a: number; b: number; width?: number }
export type BevelOptions = { width: number; segments?: number; profile?: number }

export function bevelEdges(m: PolyMesh, input: (BevelEdge | [number, number])[], opts: BevelOptions): { mesh: PolyMesh; skipped: string[] } {
    const segments = Math.max(1, Math.min(12, Math.round(opts.segments ?? 1)))
    const profile = Math.max(0.01, Math.min(0.99, opts.profile ?? 0.5))
    const ef = edgeFaces(m)
    const widths = new Map<string, number>()
    const skipped: string[] = []
    for (const e of input) {
        const [a, b, w] = Array.isArray(e) ? [e[0], e[1], opts.width] : [e.a, e.b, e.width ?? opts.width]
        const k = ekey(a, b)
        if (ef.get(k)?.length !== 2 || !(w > 0)) skipped.push(k)
        else widths.set(k, w)
    }
    // Ordered face fan around each affected vertex.
    type Fan = { faces: number[]; prev: number[]; next: number[] }
    const fans = new Map<number, Fan>()
    const fanOf = (v: number): Fan | null => {
        const around = m.f.flatMap((f, i) => (f.includes(v) ? [i] : []))
        if (!around.length) return null
        const info = (fi: number) => {
            const f = m.f[fi],
                i = f.indexOf(v)
            return { prev: f[(i + f.length - 1) % f.length], next: f[(i + 1) % f.length] }
        }
        const fan: Fan = { faces: [], prev: [], next: [] }
        let at = around[0]
        for (let guard = 0; guard <= around.length; guard++) {
            const { prev, next } = info(at)
            fan.faces.push(at)
            fan.prev.push(prev)
            fan.next.push(next)
            const nextFace = around.find((g) => g !== at && info(g).prev === next)
            if (nextFace === undefined) return null
            if (nextFace === fan.faces[0]) break
            at = nextFace
        }
        return fan.faces.length === around.length ? fan : null
    }
    for (const k of [...widths.keys()]) {
        const [a, b] = k.split("_").map(Number)
        for (const v of [a, b]) {
            if (fans.has(v)) continue
            const fan = fanOf(v)
            if (fan) fans.set(v, fan)
        }
        if (!fans.has(a) || !fans.has(b)) {
            widths.delete(k)
            skipped.push(k)
        }
    }
    const out: PolyMesh = { v: m.v.map((p) => [...p] as V3), f: [] }
    const newV = (p: V3) => out.v.push(p) - 1
    const dir = (v: number, u: number) => norm(sub(m.v[u], m.v[v]))
    const sinAt = (v: number, a: number, b: number) => len(cross(dir(v, a), dir(v, b)))
    // Replacement corner per (vertex, face), ordered from the incoming edge side to the outgoing edge side.
    const corner = new Map<string, number[]>()
    const strip = new Map<string, number[]>() // "v|edgekey" -> points from face X to face Y (X = fan face before the edge)
    const stripFaces = new Map<string, [number, number]>()
    const patches: number[][] = []
    for (const [v, fan] of fans) {
        if (![...fan.next].some((u) => widths.has(ekey(v, u)))) continue
        const k = fan.faces.length
        const w = (u: number) => widths.get(ekey(v, u)) ?? 0
        // Slide amount along every unbeveled edge.
        const slide = new Map<number, number>()
        for (let i = 0; i < k; i++) {
            const u = fan.next[i]
            if (w(u)) continue
            let d = 0
            // Faces on both sides of edge (v,u): fan face i (other edge = prev[i]) and i+1 (other edge = next[i+1]).
            for (const other of [fan.prev[i], fan.next[(i + 1) % k]]) {
                const wo = w(other)
                if (wo) d = Math.max(d, wo / Math.max(0.05, sinAt(v, u, other)))
            }
            d = Math.min(d, len(sub(m.v[u], m.v[v])) * 0.49)
            slide.set(u, d)
        }
        const slidePoint = new Map<number, number>()
        const s = (u: number) => {
            const d = slide.get(u) ?? 0
            if (d <= 1e-9) return v
            let id = slidePoint.get(u)
            if (id === undefined) slidePoint.set(u, (id = newV(add(m.v[v], mul(dir(v, u), d)))))
            return id
        }
        for (let i = 0; i < k; i++) {
            const p = fan.prev[i],
                q = fan.next[i],
                wi = w(p),
                wo = w(q)
            let list: number[]
            if (wi && wo) {
                const sn = Math.max(0.05, sinAt(v, p, q))
                const lim = Math.min(len(sub(m.v[p], m.v[v])), len(sub(m.v[q], m.v[v]))) * 0.49
                const off = add(mul(dir(v, p), Math.min(lim, wo / sn)), mul(dir(v, q), Math.min(lim, wi / sn)))
                list = [newV(add(m.v[v], off))]
            } else if (wi) list = [s(q)]
            else if (wo) list = [s(p)]
            else list = [s(p), s(q)].filter((x, j, arr) => j === 0 || x !== arr[j - 1])
            corner.set(v + "|" + fan.faces[i], list)
        }
        // Strips across beveled edges (with profile points) and the corner patch that closes the gap at v.
        const final: number[] = []
        const shared = new Map<string, number[]>()
        for (let i = 0; i < k; i++) {
            final.push(...corner.get(v + "|" + fan.faces[i])!)
            const q = fan.next[i]
            if (!w(q)) continue
            const key = v + "|" + ekey(v, q)
            const A = corner.get(v + "|" + fan.faces[i])!.at(-1)!
            const B = corner.get(v + "|" + fan.faces[(i + 1) % k])![0]
            // Two strips that end on the same pair of corner points share one profile (one seam, no crack).
            const pk = Math.min(A, B) + "_" + Math.max(A, B)
            let inner = shared.get(pk)
            if (inner) inner = A < B ? inner : [...inner].reverse()
            else {
                inner = profilePoints(out.v[A], out.v[B], m.v[v], segments, profile).map(newV)
                shared.set(pk, A < B ? inner : [...inner].reverse())
            }
            strip.set(key, [A, ...inner, B])
            stripFaces.set(key, [fan.faces[i], fan.faces[(i + 1) % k]])
            final.push(...inner)
        }
        const ring = final.filter((x, j) => x !== final[(j + 1) % final.length])
        if (new Set(ring).size >= 3) {
            const vn = avg(fan.faces.map((f) => faceNormal(m, m.f[f])))
            patches.push(orient(out, ring, vn))
        }
    }
    // Original faces with corners replaced.
    m.f.forEach((f, fi) => {
        const g: number[] = []
        for (const v of f) g.push(...(corner.get(v + "|" + fi) ?? [v]))
        out.f.push(g.filter((x, j) => x !== g[(j + 1) % g.length]))
    })
    // Strip faces.
    for (const k of widths.keys()) {
        const [a, b] = k.split("_").map(Number)
        const sa = strip.get(a + "|" + k),
            sb = strip.get(b + "|" + k)
        if (!sa || !sb) continue
        const [fa] = stripFaces.get(a + "|" + k)!
        const [fb] = stripFaces.get(b + "|" + k)!
        const rowB = fa === fb ? sb : [...sb].reverse()
        const [f1, f2] = ef.get(k)!
        const vn = norm(add(faceNormal(m, m.f[f1]), faceNormal(m, m.f[f2])))
        for (let j = 0; j + 1 < sa.length; j++) out.f.push(orient(out, [sa[j], sa[j + 1], rowB[j + 1], rowB[j]], vn))
    }
    out.f.push(...patches)
    return { mesh: cleanup(out), skipped }
}
/** Interior profile points between A and B, bulging towards the original corner C (rational quadratic Bezier). */
function profilePoints(A: V3, B: V3, C: V3, segments: number, profile: number): V3[] {
    const ca = norm(sub(A, C)),
        cb = norm(sub(B, C))
    const theta = Math.acos(Math.max(-1, Math.min(1, dot(ca, cb))))
    const circle = Math.sin(theta / 2)
    const w = circle * (profile / (1 - profile))
    const out: V3[] = []
    for (let i = 1; i < segments; i++) {
        const t = i / segments,
            a = (1 - t) * (1 - t),
            b = 2 * t * (1 - t) * w,
            c = t * t
        out.push(mul(add(add(mul(A, a), mul(C, b)), mul(B, c)), 1 / (a + b + c)))
    }
    return out
}
function orient(m: PolyMesh, loop: number[], want: V3) {
    return dot(faceNormal(m, loop), want) < 0 ? [...loop].reverse() : loop
}
/** All edges whose dihedral angle exceeds `angle` degrees (Blender: bevel limit method Angle). */
export function sharpEdges(m: PolyMesh, angle = 30): [number, number][] {
    const ef = edgeFaces(m)
    const limit = Math.cos((angle * Math.PI) / 180)
    const out: [number, number][] = []
    for (const [k, fs] of ef) {
        if (fs.length !== 2) continue
        if (dot(faceNormal(m, m.f[fs[0]]), faceNormal(m, m.f[fs[1]])) < limit) out.push(k.split("_").map(Number) as [number, number])
    }
    return out
}
