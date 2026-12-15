/**
 * Curves and profile-based generators: cubic Bezier splines, lathe, sweep (profile along a path) and loft.
 * All return polygon meshes (quads where possible) so the result can enter the modifier stack.
 */
import { type PolyMesh, type V3, add, sub, mul, dot, cross, norm, len, dist, lerp, cleanup } from "./mesh"

export type Handle = { in?: V3; out?: V3 }
/**
 * Sample a cubic Bezier spline through anchors. Missing handles are generated like Blender's "Auto" handles
 * (Catmull-Rom tangents scaled by tension). Handles are offsets relative to their anchor.
 */
export function bezier(anchors: V3[], opts: { handles?: (Handle | undefined)[]; closed?: boolean; resolution?: number; tension?: number } = {}): V3[] {
    const n = anchors.length
    if (n < 2) return anchors.map((p) => [...p] as V3)
    const closed = !!opts.closed,
        res = Math.max(1, Math.min(64, Math.round(opts.resolution ?? 8))),
        k = (opts.tension ?? 1) / 6
    const at = (i: number) => anchors[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]
    const auto = (i: number) => mul(sub(at(i + 1), at(i - 1)), k)
    const outH = (i: number) => opts.handles?.[i]?.out ?? auto(i)
    const inH = (i: number) => opts.handles?.[i]?.in ?? mul(auto(i), -1)
    const pts: V3[] = []
    const segs = closed ? n : n - 1
    for (let s = 0; s < segs; s++) {
        const p0 = at(s),
            p3 = at(s + 1)
        const p1 = add(p0, outH(s)),
            p2 = add(p3, inH((s + 1) % n))
        for (let i = 0; i < res; i++) {
            const t = i / res,
                u = 1 - t
            pts.push(add(add(mul(p0, u * u * u), mul(p1, 3 * u * u * t)), add(mul(p2, 3 * u * t * t), mul(p3, t * t * t))))
        }
    }
    if (!closed) pts.push([...anchors[n - 1]] as V3)
    return pts
}
export function circle(radius: number, sides: number): [number, number][] {
    return Array.from({ length: sides }, (_, i) => {
        const t = (i / sides) * Math.PI * 2
        return [Math.cos(t) * radius, Math.sin(t) * radius]
    })
}
/** Rotation minimising frames (double reflection, Wang et al. 2008). */
export function frames(path: V3[], closed = false) {
    const n = path.length
    const tangent = path.map((_, i) => {
        const a = path[closed ? (i - 1 + n) % n : Math.max(0, i - 1)],
            b = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]
        return norm(sub(b, a))
    })
    const t0 = tangent[0]
    const helper: V3 = Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
    let r = norm(cross(helper, t0))
    const normals: V3[] = [r]
    for (let i = 0; i + 1 < n; i++) {
        const v1 = sub(path[i + 1], path[i])
        const c1 = dot(v1, v1)
        if (c1 < 1e-18) {
            normals.push(r)
            continue
        }
        const rL = sub(r, mul(v1, (2 / c1) * dot(v1, r)))
        const tL = sub(tangent[i], mul(v1, (2 / c1) * dot(v1, tangent[i])))
        const v2 = sub(tangent[i + 1], tL)
        const c2 = dot(v2, v2)
        r = c2 < 1e-18 ? rL : sub(rL, mul(v2, (2 / c2) * dot(v2, rL)))
        normals.push(norm(r))
    }
    return { tangent, normal: normals, binormal: normals.map((nn, i) => cross(tangent[i], nn)) }
}
export type SweepOptions = {
    closedPath?: boolean
    caps?: boolean
    twist?: number // degrees over the whole path
    taper?: [number, number] // profile scale at start and end
}
/** Sweep a closed 2D profile along a 3D path (Blender: curve with bevel object / taper). */
export function sweep(path: V3[], profile: [number, number][], o: SweepOptions = {}): PolyMesh {
    const closed = !!o.closedPath
    const pts = closed && dist(path[0], path.at(-1)!) < 1e-9 ? path.slice(0, -1) : path
    const F = frames(pts, closed)
    const n = pts.length,
        k = profile.length
    // Close the frame drift on closed paths by distributing the residual angle.
    let drift = 0
    if (closed && n > 2) {
        const last = F.normal[n - 1],
            first = F.normal[0]
        drift = Math.atan2(dot(cross(last, first), F.tangent[0]), dot(last, first))
    }
    const total = (o.twist ?? 0) * (Math.PI / 180)
    const L: number[] = [0]
    for (let i = 1; i < n; i++) L.push(L[i - 1] + dist(pts[i], pts[i - 1]))
    const length = L[n - 1] || 1
    const v: V3[] = []
    for (let i = 0; i < n; i++) {
        const u = L[i] / length
        const scale = o.taper ? o.taper[0] + (o.taper[1] - o.taper[0]) * u : 1
        const a = total * u + (closed ? (drift * i) / n : 0)
        const c = Math.cos(a),
            s = Math.sin(a)
        const N = add(mul(F.normal[i], c), mul(F.binormal[i], s)),
            B = add(mul(F.binormal[i], c), mul(F.normal[i], -s))
        for (const [x, y] of profile) v.push(add(pts[i], add(mul(N, x * scale), mul(B, y * scale))))
    }
    const f: number[][] = []
    const rows = closed ? n : n - 1
    // Profile winding decides whether quads face outwards; fix it with the signed profile area.
    let area = 0
    for (let j = 0; j < k; j++) area += profile[j][0] * profile[(j + 1) % k][1] - profile[(j + 1) % k][0] * profile[j][1]
    const ccw = area > 0
    for (let i = 0; i < rows; i++)
        for (let j = 0; j < k; j++) {
            const a = i * k + j,
                b = i * k + ((j + 1) % k),
                c = ((i + 1) % n) * k + ((j + 1) % k),
                d = ((i + 1) % n) * k + j
            f.push(ccw ? [a, b, c, d] : [a, d, c, b])
        }
    if (o.caps !== false && !closed) {
        const start = Array.from({ length: k }, (_, j) => j),
            end = Array.from({ length: k }, (_, j) => (n - 1) * k + j)
        f.push(ccw ? [...start].reverse() : start, ccw ? end : [...end].reverse())
    }
    return cleanup({ v, f })
}
/** Tube along a Bezier spline: the classic cable / pipe / railing. */
export function tube(
    anchors: V3[],
    radius: number,
    sides = 8,
    opts: { closed?: boolean; resolution?: number; handles?: (Handle | undefined)[]; caps?: boolean; taper?: [number, number] } = {}
) {
    const path = bezier(anchors, { closed: opts.closed, resolution: opts.resolution, handles: opts.handles })
    return sweep(path, circle(radius, Math.max(3, sides)), { closedPath: opts.closed, caps: opts.caps, taper: opts.taper })
}
/**
 * Lathe a 2D profile [radius, height] around the Y axis. Points on the axis collapse into one vertex.
 * arc < 360 leaves an open wedge; caps closes open profile ends with flat discs.
 */
export function lathe(profile: [number, number][], segments = 24, arc = 360, caps = false): PolyMesh {
    const full = arc >= 359.999
    const steps = Math.max(3, segments),
        cols = full ? steps : steps + 1
    const v: V3[] = []
    const ids: number[][] = []
    for (const [r, y] of profile) {
        const row: number[] = []
        if (Math.abs(r) < 1e-9) {
            const id = v.push([0, y, 0]) - 1
            for (let j = 0; j < cols; j++) row.push(id)
        } else
            for (let j = 0; j < cols; j++) {
                const t = ((j / steps) * (arc * Math.PI)) / 180
                row.push(v.push([Math.sin(t) * r, y, Math.cos(t) * r]) - 1)
            }
        ids.push(row)
    }
    const f: number[][] = []
    for (let i = 0; i + 1 < profile.length; i++)
        for (let j = 0; j < steps; j++) {
            const j2 = full ? (j + 1) % steps : j + 1
            f.push([ids[i][j], ids[i + 1][j], ids[i + 1][j2], ids[i][j2]])
        }
    if (caps && full) {
        const first = ids[0],
            last = ids.at(-1)!
        if (new Set(first).size > 1) f.push([...first])
        if (new Set(last).size > 1) f.push([...last].reverse())
    }
    const m = cleanup({ v, f })
    // Profiles drawn top-down produce inward faces: flip when the signed volume is negative.
    return orientOutward(m)
}
/** Resample a closed ring to `count` points evenly by arc length. */
export function resample(ring: V3[], count: number): V3[] {
    const n = ring.length
    const L: number[] = [0]
    for (let i = 1; i <= n; i++) L.push(L[i - 1] + dist(ring[i - 1], ring[i % n]))
    const total = L[n]
    const out: V3[] = []
    let seg = 0
    for (let i = 0; i < count; i++) {
        const d = (i / count) * total
        while (seg < n - 1 && L[seg + 1] < d) seg++
        const t = (d - L[seg]) / Math.max(1e-12, L[seg + 1] - L[seg])
        out.push(lerp(ring[seg], ring[(seg + 1) % n], t))
    }
    return out
}
/** Loft through closed section rings (e.g. a bottle from round to square). Rings are resampled and aligned. */
export function loft(sections: V3[][], opts: { caps?: boolean; closed?: boolean; samples?: number } = {}): PolyMesh {
    if (sections.length < 2) throw Error("Loft needs at least two sections")
    const count = opts.samples ?? Math.max(...sections.map((s) => s.length))
    const rings = sections.map((s) => (s.length === count ? s.map((p) => [...p] as V3) : resample(s, count)))
    // Align each ring's start point and direction to the previous ring.
    for (let r = 1; r < rings.length; r++) {
        let best = { cost: Infinity, shift: 0, rev: false }
        for (const rev of [false, true]) {
            const R = rev ? [...rings[r]].reverse() : rings[r]
            for (let s = 0; s < count; s++) {
                let cost = 0
                for (let i = 0; i < count; i++) cost += dist(rings[r - 1][i], R[(i + s) % count])
                if (cost < best.cost) best = { cost, shift: s, rev }
            }
        }
        const R = best.rev ? [...rings[r]].reverse() : rings[r]
        rings[r] = R.map((_, i) => R[(i + best.shift) % count])
    }
    const v = rings.flat()
    const f: number[][] = []
    const n = rings.length
    const rows = opts.closed ? n : n - 1
    for (let r = 0; r < rows; r++)
        for (let i = 0; i < count; i++) {
            const a = r * count + i,
                b = r * count + ((i + 1) % count),
                c = ((r + 1) % n) * count + ((i + 1) % count),
                d = ((r + 1) % n) * count + i
            f.push([a, b, c, d])
        }
    if (opts.caps !== false && !opts.closed) {
        f.push(Array.from({ length: count }, (_, i) => count - 1 - i))
        f.push(Array.from({ length: count }, (_, i) => (n - 1) * count + i))
    }
    return orientOutward(cleanup({ v, f }))
}
/** Flip all faces when a closed-ish mesh points inwards (negative signed volume around its centroid). */
export function orientOutward(m: PolyMesh): PolyMesh {
    const c = m.v.reduce((s, p) => add(s, p), [0, 0, 0] as V3).map((x) => x / Math.max(1, m.v.length)) as V3
    let vol = 0
    for (const f of m.f) for (let i = 1; i + 1 < f.length; i++) vol += dot(sub(m.v[f[0]], c), cross(sub(m.v[f[i]], c), sub(m.v[f[i + 1]], c)))
    return vol < 0 ? { v: m.v, f: m.f.map((f) => [...f].reverse()) } : m
}
export const pathLength = (pts: V3[]) => pts.reduce((s, p, i) => (i ? s + len(sub(p, pts[i - 1])) : 0), 0)
