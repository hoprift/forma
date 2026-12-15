/**
 * Boolean operations (union, difference, intersection) on closed polygon meshes with a BSP tree
 * (after the classic csg.js algorithm), followed by geometry cleanup: welding, T-junction repair,
 * degenerate removal and merging of coplanar fragments back into larger polygons.
 */
import { type PolyMesh, type V3, add, sub, mul, dot, cross, norm, lerp, weld, fixTJunctions, cleanup, triangulateFace, edgeFaces, faceNormal } from "./mesh"

const EPS = 1e-5
type Poly = { pts: V3[]; n: V3; w: number; tag: number }
type Plane = { n: V3; w: number }

function planeOf(pts: V3[]): Plane | null {
    // Newell normal, robust for slightly non-planar input polygons.
    const n: V3 = [0, 0, 0]
    for (let i = 0; i < pts.length; i++) {
        const a = pts[i],
            b = pts[(i + 1) % pts.length]
        n[0] += (a[1] - b[1]) * (a[2] + b[2])
        n[1] += (a[2] - b[2]) * (a[0] + b[0])
        n[2] += (a[0] - b[0]) * (a[1] + b[1])
    }
    const u = norm(n)
    if (!u[0] && !u[1] && !u[2]) return null
    const c = mul(pts.reduce(add, [0, 0, 0] as V3), 1 / pts.length)
    return { n: u, w: dot(u, c) }
}
const flipPoly = (p: Poly): Poly => ({ pts: [...p.pts].reverse(), n: mul(p.n, -1), w: -p.w, tag: p.tag })

function splitPolygon(plane: Plane, p: Poly, cf: Poly[], cb: Poly[], f: Poly[], b: Poly[]) {
    const COPLANAR = 0,
        FRONT = 1,
        BACK = 2,
        SPANNING = 3
    let type = 0
    const types: number[] = []
    for (const v of p.pts) {
        const t = dot(plane.n, v) - plane.w
        const k = t < -EPS ? BACK : t > EPS ? FRONT : COPLANAR
        type |= k
        types.push(k)
    }
    if (type === COPLANAR) (dot(plane.n, p.n) > 0 ? cf : cb).push(p)
    else if (type === FRONT) f.push(p)
    else if (type === BACK) b.push(p)
    else {
        const fr: V3[] = [],
            bk: V3[] = []
        for (let i = 0; i < p.pts.length; i++) {
            const j = (i + 1) % p.pts.length
            const ti = types[i],
                tj = types[j],
                vi = p.pts[i],
                vj = p.pts[j]
            if (ti !== BACK) fr.push(vi)
            if (ti !== FRONT) bk.push(ti !== BACK ? [...vi] : vi)
            if ((ti | tj) === SPANNING) {
                const t = (plane.w - dot(plane.n, vi)) / dot(plane.n, sub(vj, vi))
                const v = lerp(vi, vj, t)
                fr.push(v)
                bk.push([...v] as V3)
            }
        }
        if (fr.length >= 3) f.push({ pts: fr, n: p.n, w: p.w, tag: p.tag })
        if (bk.length >= 3) b.push({ pts: bk, n: p.n, w: p.w, tag: p.tag })
    }
}

class Node {
    plane?: Plane
    front?: Node
    back?: Node
    polys: Poly[] = []
    constructor(polys?: Poly[]) {
        if (polys) this.build(polys)
    }
    invert() {
        this.polys = this.polys.map(flipPoly)
        if (this.plane) this.plane = { n: mul(this.plane.n, -1), w: -this.plane.w }
        this.front?.invert()
        this.back?.invert()
        ;[this.front, this.back] = [this.back, this.front]
    }
    clipPolygons(polys: Poly[]): Poly[] {
        if (!this.plane) return [...polys]
        let f: Poly[] = [],
            b: Poly[] = []
        for (const p of polys) splitPolygon(this.plane, p, f, b, f, b)
        if (this.front) f = this.front.clipPolygons(f)
        b = this.back ? this.back.clipPolygons(b) : []
        return f.concat(b)
    }
    clipTo(bsp: Node) {
        this.polys = bsp.clipPolygons(this.polys)
        this.front?.clipTo(bsp)
        this.back?.clipTo(bsp)
    }
    all(): Poly[] {
        return this.polys.concat(this.front?.all() ?? [], this.back?.all() ?? [])
    }
    build(polys: Poly[]) {
        // Iterative to keep deep trees off the call stack.
        const stack: [Node, Poly[]][] = [[this, polys]]
        while (stack.length) {
            const [node, list] = stack.pop()!
            if (!list.length) continue
            if (!node.plane) node.plane = { n: list[0].n, w: list[0].w }
            const f: Poly[] = [],
                b: Poly[] = []
            for (const p of list) splitPolygon(node.plane, p, node.polys, node.polys, f, b)
            if (f.length) stack.push([(node.front ??= new Node()), f])
            if (b.length) stack.push([(node.back ??= new Node()), b])
        }
    }
}

function toPolys(m: PolyMesh, tag: number): Poly[] {
    const out: Poly[] = []
    for (const f of m.f) {
        // Non-planar n-gons are triangulated so every BSP polygon is planar.
        const pieces = f.length > 3 && !planar(m, f) ? triangulateFace(m, f) : [f]
        for (const g of pieces) {
            const pts = g.map((i) => [...m.v[i]] as V3)
            const pl = planeOf(pts)
            if (pl) out.push({ pts, n: pl.n, w: pl.w, tag })
        }
    }
    return out
}
function planar(m: PolyMesh, f: number[]) {
    const n = faceNormal(m, f),
        w = dot(n, m.v[f[0]])
    return f.every((i) => Math.abs(dot(n, m.v[i]) - w) < EPS)
}
function fromPolys(polys: Poly[]): PolyMesh {
    const v: V3[] = []
    const f: number[][] = []
    for (const p of polys) {
        f.push(p.pts.map((pt) => v.push(pt) - 1))
    }
    return { v, f }
}

export type BooleanOp = "union" | "difference" | "intersect"
/**
 * Boolean of two closed meshes. Result is welded, T-junction free and coplanar pieces from the same source face are
 * merged again (Blender's "limited dissolve" after an exact boolean).
 */
export function boolean(a: PolyMesh, b: PolyMesh, op: BooleanOp, opts: { cleanup?: boolean } = {}): PolyMesh {
    const A = new Node(toPolys(a, 0)),
        B = new Node(toPolys(b, 1))
    if (op === "union") {
        A.clipTo(B)
        B.clipTo(A)
        B.invert()
        B.clipTo(A)
        B.invert()
        A.build(B.all())
    } else if (op === "difference") {
        A.invert()
        A.clipTo(B)
        B.clipTo(A)
        B.invert()
        B.clipTo(A)
        B.invert()
        A.build(B.all())
        A.invert()
    } else {
        A.invert()
        B.clipTo(A)
        B.invert()
        A.clipTo(B)
        B.clipTo(A)
        A.build(B.all())
        A.invert()
    }
    const raw = fromPolys(A.all())
    return opts.cleanup === false ? raw : repair(raw)
}
/** Weld, repair T-junctions, merge coplanar neighbours and drop slivers. */
export function repair(m: PolyMesh, tol = 1e-5): PolyMesh {
    let out = weld(m, tol)
    out = fixTJunctions(out, tol * 2)
    out = mergeCoplanar(out)
    return cleanup(out, 1e-12)
}
/** Merge adjacent faces with the same plane into one polygon when the union is a simple loop. */
export function mergeCoplanar(m: PolyMesh, angle = 1e-5): PolyMesh {
    const normals = m.f.map((f) => faceNormal(m, f))
    const parent = m.f.map((_, i) => i)
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
    const ef = edgeFaces(m)
    for (const fs of ef.values()) {
        if (fs.length !== 2) continue
        const [x, y] = fs
        if (1 - dot(normals[x], normals[y]) > angle) continue
        if (Math.abs(dot(normals[x], m.v[m.f[x][0]]) - dot(normals[y], m.v[m.f[y][0]])) > 1e-5) continue
        parent[find(x)] = find(y)
    }
    const groups = new Map<number, number[]>()
    m.f.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]))
    const f: number[][] = []
    for (const g of groups.values()) {
        if (g.length === 1) {
            f.push(m.f[g[0]])
            continue
        }
        const loop = boundaryLoop(m, g)
        if (loop) f.push(loop)
        else for (const i of g) f.push(m.f[i])
    }
    // Remove collinear in-between vertices only when no other face uses them.
    const users = new Map<number, number>()
    for (const face of f) for (const v of face) users.set(v, (users.get(v) ?? 0) + 1)
    const trimmed = f.map((face) =>
        face.length <= 3
            ? face
            : face.filter((v, i) => {
                  if ((users.get(v) ?? 0) > 1) return true
                  const a = m.v[face[(i + face.length - 1) % face.length]],
                      b = m.v[face[(i + 1) % face.length]]
                  return Math.abs(dot(norm(sub(m.v[v], a)), norm(sub(b, m.v[v]))) - 1) > 1e-9
              })
    )
    return { v: m.v, f: trimmed.filter((face) => face.length >= 3) }
}
function boundaryLoop(m: PolyMesh, faces: number[]): number[] | null {
    const all = new Set<string>()
    for (const fi of faces) {
        const f = m.f[fi]
        for (let i = 0; i < f.length; i++) all.add(f[i] + ">" + f[(i + 1) % f.length])
    }
    const next = new Map<number, number>()
    let count = 0
    for (const k of all) {
        const [a, b] = k.split(">").map(Number)
        if (all.has(b + ">" + a)) continue
        if (next.has(a)) return null // pinched loop
        next.set(a, b)
        count++
    }
    if (!count) return null
    const start = next.keys().next().value!
    const loop = [start]
    for (let at = next.get(start)!; at !== start; at = next.get(at)!) {
        if (at === undefined || loop.length > count) return null
        loop.push(at)
    }
    if (loop.length !== count) return null
    // A merged region must stay convex-ish enough for flat shading: reject self-overlapping loops.
    const n = faceNormal(m, faces.length ? m.f[faces[0]] : loop)
    let turn = 0
    for (let i = 0; i < loop.length; i++) {
        const a = m.v[loop[i]],
            b = m.v[loop[(i + 1) % loop.length]],
            c = m.v[loop[(i + 2) % loop.length]]
        turn += Math.sign(dot(cross(sub(b, a), sub(c, b)), n))
    }
    return turn > 0 ? loop : null
}
