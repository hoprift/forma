/**
 * Road, path, rail and river splines over the terrain.
 *
 * A road stores control points, a curve type and a few numbers. From them and the terrain below the roads layer we
 * derive a dense centre line with width, height profile (smoothed ground, pinned control heights, junctions, bridge
 * spans) and flags. compose.ts grades the terrain to that profile (non-destructive: it is a layer), meshes.ts builds
 * the visible surfaces, edges, bridges and rivers from the same samples.
 */
import * as T from "three"
import { smoothstep } from "./noise"
import type { Rect } from "./shapes"
import type { Road, RoadKind } from "./schema"

export type RoadDefaults = { width: number; blend: number; offset: number; material: string; grade: boolean; depth: number; color: string }
export const ROAD_DEFAULTS: Record<RoadKind, RoadDefaults> = {
    asphalt: { width: 7, blend: 6, offset: 0.06, material: "asphalt", grade: true, depth: 0, color: "#4a4c50" },
    dirt: { width: 4, blend: 4, offset: 0.03, material: "dirt", grade: true, depth: 0, color: "#8a6a48" },
    footpath: { width: 2, blend: 2, offset: 0.04, material: "gravel", grade: true, depth: 0, color: "#c3b49a" },
    cobble: { width: 4, blend: 3, offset: 0.05, material: "cobblestone", grade: true, depth: 0, color: "#b39d82" },
    forest: { width: 2.5, blend: 2.5, offset: 0.02, material: "forest_floor", grade: true, depth: 0, color: "#6e5a3c" },
    rail: { width: 4, blend: 5, offset: 0.3, material: "gravel", grade: true, depth: 0, color: "#8f8a82" },
    curb: { width: 0.4, blend: 0, offset: 0.15, material: "concrete", grade: false, depth: 0, color: "#c9c6bf" },
    guardrail: { width: 0.4, blend: 0, offset: 0, material: "concrete", grade: false, depth: 0, color: "#b7c3cc" },
    fence: { width: 0.3, blend: 0, offset: 0, material: "dirt", grade: false, depth: 0, color: "#a8743f" },
    river: { width: 8, blend: 6, offset: 0, material: "mud", grade: true, depth: 2.2, color: "#3f7fa3" },
}
export const roadWidth = (r: Road) => r.width ?? ROAD_DEFAULTS[r.kind].width
export const roadBlend = (r: Road) => r.blend ?? ROAD_DEFAULTS[r.kind].blend
export const roadOffset = (r: Road) => r.offset ?? ROAD_DEFAULTS[r.kind].offset

export type RoadSample = { x: number; z: number; s: number; u: number; w: number; y: number; bridge: boolean; tx: number; tz: number }
export type RoadProfile = {
    id: string
    kind: RoadKind
    samples: RoadSample[]
    bounds: Rect
    half: number
    blend: number
    depth: number
    offset: number
    grade: boolean
    length: number
    junctions: [number, number, number][]
}

const v3 = (p: number[]) => new T.Vector3(p[0], 0, p[1])
/** Dense centre line: [x, z, u] with u = control-point parameter (0 .. points-1). */
export function centreLine(r: Road, spacing: number): [number, number, number][] {
    const pts = r.points
    const out: [number, number, number][] = []
    const push = (p: T.Vector3, u: number) => out.push([p.x, p.z, u])
    if (r.curve === "linear" || pts.length === 2) {
        const n = r.closed ? pts.length : pts.length - 1
        for (let i = 0; i < n; i++) {
            const a = pts[i],
                b = pts[(i + 1) % pts.length]
            const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / spacing))
            for (let k = 0; k < steps; k++) push(new T.Vector3(a[0] + ((b[0] - a[0]) * k) / steps, 0, a[1] + ((b[1] - a[1]) * k) / steps), i + k / steps)
        }
        const last = r.closed ? pts[0] : pts[pts.length - 1]
        push(v3(last), r.closed ? pts.length : pts.length - 1)
        return out
    }
    if (r.curve === "bezier" && (pts.length - 1) % 3 === 0 && !r.closed) {
        for (let i = 0; i + 3 < pts.length; i += 3) {
            const c = new T.CubicBezierCurve3(v3(pts[i]), v3(pts[i + 1]), v3(pts[i + 2]), v3(pts[i + 3]))
            const steps = Math.max(2, Math.ceil(c.getLength() / spacing))
            for (let k = 0; k < steps; k++) push(c.getPoint(k / steps), i + (3 * k) / steps)
        }
        push(v3(pts[pts.length - 1]), pts.length - 1)
        return out
    }
    const curve = new T.CatmullRomCurve3(pts.map(v3), r.closed, "centripetal")
    const spans = r.closed ? pts.length : pts.length - 1
    for (let i = 0; i < spans; i++) {
        const a = pts[i],
            b = pts[(i + 1) % pts.length]
        const steps = Math.max(2, Math.ceil((Math.hypot(b[0] - a[0], b[1] - a[1]) * 1.15) / spacing))
        for (let k = 0; k < steps; k++) push(curve.getPoint((i + k / steps) / spans), i + k / steps)
    }
    push(curve.getPoint(1), spans)
    return out
}
/** Linear interpolation of per-control values at parameter u. */
const atU = (vals: number[], u: number) => {
    const i = Math.max(0, Math.min(vals.length - 1, Math.floor(u)))
    const j = Math.min(vals.length - 1, i + 1)
    return vals[i] + (vals[j] - vals[i]) * (u - i)
}

/**
 * Height profile of a road over the ground. groundAt samples the terrain below the roads layer; earlier profiles
 * (roads listed before this one) provide junction heights.
 */
export function roadProfile(r: Road, groundAt: (x: number, z: number) => number, cell: number, earlier: RoadProfile[] = []): RoadProfile {
    const d = ROAD_DEFAULTS[r.kind]
    const spacing = Math.max(0.5, Math.min(cell, 2))
    const line = centreLine(r, spacing)
    const n = line.length
    const s = new Float64Array(n)
    for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1])
    const ground = line.map((p) => groundAt(p[0], p[1]))
    // Moving average over the smoothing window (prefix sums over arc length).
    const prof = new Float64Array(n)
    const win = r.smooth / 2
    if (win > 0) {
        const pre = new Float64Array(n + 1)
        for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + ground[i]
        let a = 0,
            b = 0
        for (let i = 0; i < n; i++) {
            while (s[i] - s[a] > win) a++
            while (b + 1 < n && s[b + 1] - s[i] <= win) b++
            prof[i] = (pre[b + 1] - pre[a]) / (b - a + 1)
        }
    } else for (let i = 0; i < n; i++) prof[i] = ground[i]
    // Pins: explicit control heights and junctions with earlier roads.
    const pins: { s: number; y: number }[] = []
    const sAtU = (u: number) => {
        let k = 0
        while (k + 1 < n && line[k + 1][2] <= u) k++
        return s[k]
    }
    r.points.forEach((p, i) => {
        if (p.length === 3) pins.push({ s: sAtU(i), y: (p as number[])[2] })
    })
    const junctions: [number, number, number][] = []
    if (r.connect)
        for (const end of [0, n - 1]) {
            const [x, z] = line[end]
            let best: { y: number; d: number } | undefined
            for (const o of earlier)
                for (const q of o.samples) {
                    const dd = Math.hypot(q.x - x, q.z - z)
                    if (dd < q.w / 2 + 1.5 && (!best || dd < best.d)) best = { y: q.y - o.offset, d: dd }
                }
            if (best && !pins.some((p) => Math.abs(p.s - s[end]) < 1e-6)) {
                pins.push({ s: s[end], y: best.y })
                junctions.push([x, z, best.y])
            }
        }
    if (pins.length) {
        pins.sort((a, b) => a.s - b.s)
        const corr = (si: number, base: (k: number) => number) => {
            const k = pins.findIndex((p) => p.s >= si)
            if (k <= 0) return pins[k < 0 ? pins.length - 1 : 0].y - base(k < 0 ? pins.length - 1 : 0)
            const a = pins[k - 1],
                b = pins[k]
            const t = (si - a.s) / (b.s - a.s || 1)
            return a.y - base(k - 1) + (b.y - base(k) - (a.y - base(k - 1))) * t
        }
        const baseAtPin = pins.map((p) => {
            let k = 0
            while (k + 1 < n && s[k + 1] <= p.s) k++
            return prof[k]
        })
        for (let i = 0; i < n; i++) prof[i] += corr(s[i], (k) => baseAtPin[k])
    }
    if (r.kind === "river" && n > 1) {
        // Water flows downhill: the bed never rises along the flow direction.
        if (prof[0] >= prof[n - 1]) for (let i = 1; i < n; i++) prof[i] = Math.min(prof[i], prof[i - 1])
        else for (let i = n - 2; i >= 0; i--) prof[i] = Math.min(prof[i], prof[i + 1])
    }
    // Bridges: straight between the span ends.
    const bridge = new Uint8Array(n)
    for (const [a0, b0] of r.bridges) {
        const a = Math.min(a0, b0),
            b = Math.max(a0, b0)
        const ia = line.findIndex((p) => p[2] >= a)
        let ib = -1
        for (let i = n - 1; i >= 0; i--) if (line[i][2] <= b) ((ib = i), (i = -1))
        if (ia < 0 || ib <= ia) continue
        for (let i = ia; i <= ib; i++) {
            const t = (s[i] - s[ia]) / (s[ib] - s[ia] || 1)
            prof[i] = prof[ia] + (prof[ib] - prof[ia]) * t
            if (i > ia && i < ib) bridge[i] = 1
        }
    }
    const widths = r.widths && r.widths.length === r.points.length ? r.widths : undefined
    const w0 = roadWidth(r)
    const off = roadOffset(r)
    const samples: RoadSample[] = line.map((p, i) => {
        const a = line[Math.max(0, i - 1)],
            b = line[Math.min(n - 1, i + 1)]
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        return { x: p[0], z: p[1], s: s[i], u: p[2], w: widths ? atU(widths, p[2]) : w0, y: prof[i] + off, bridge: bridge[i] === 1, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l }
    })
    const half = Math.max(...samples.map((q) => q.w / 2))
    const blend = roadBlend(r)
    let x0 = Infinity,
        z0 = Infinity,
        x1 = -Infinity,
        z1 = -Infinity
    for (const q of samples) {
        x0 = Math.min(x0, q.x)
        z0 = Math.min(z0, q.z)
        x1 = Math.max(x1, q.x)
        z1 = Math.max(z1, q.z)
    }
    const pad = half + blend + 1
    return {
        id: r.id,
        kind: r.kind,
        samples,
        bounds: { x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad },
        half,
        blend,
        depth: r.depth ?? d.depth,
        offset: off,
        grade: r.conform && d.grade,
        length: s[n - 1],
        junctions,
    }
}

/**
 * Nearest centre-line point of a profile for every vertex of a window (min-distance rasterisation).
 * Calls visit(k, distance, profileHeight, halfWidth) once per vertex within half + blend of the road.
 */
export function rasterRoad(
    p: RoadProfile,
    nx: number,
    origin: [number, number],
    cell: number,
    win: { i0: number; j0: number; i1: number; j1: number },
    visit: (k: number, d: number, y: number, half: number) => void
) {
    const reach = p.half + p.blend
    const i0 = Math.max(win.i0, Math.floor((p.bounds.x0 - origin[0]) / cell)),
        i1 = Math.min(win.i1, Math.ceil((p.bounds.x1 - origin[0]) / cell))
    const j0 = Math.max(win.j0, Math.floor((p.bounds.z0 - origin[1]) / cell)),
        j1 = Math.min(win.j1, Math.ceil((p.bounds.z1 - origin[1]) / cell))
    if (i1 < i0 || j1 < j0) return
    const W = i1 - i0 + 1,
        H = j1 - j0 + 1
    const best = new Float32Array(W * H).fill(Infinity)
    const by = new Float32Array(W * H),
        bh = new Float32Array(W * H)
    const S = p.samples
    for (let q = 0; q + 1 < S.length; q++) {
        const a = S[q],
            b = S[q + 1]
        if (a.bridge && b.bridge) continue
        const reachQ = Math.max(a.w, b.w) / 2 + p.blend
        const ia = Math.max(i0, Math.floor((Math.min(a.x, b.x) - reachQ - origin[0]) / cell)),
            ib = Math.min(i1, Math.ceil((Math.max(a.x, b.x) + reachQ - origin[0]) / cell))
        const ja = Math.max(j0, Math.floor((Math.min(a.z, b.z) - reachQ - origin[1]) / cell)),
            jb = Math.min(j1, Math.ceil((Math.max(a.z, b.z) + reachQ - origin[1]) / cell))
        const vx = b.x - a.x,
            vz = b.z - a.z
        const len2 = vx * vx + vz * vz || 1e-9
        for (let j = ja; j <= jb; j++) {
            const z = origin[1] + j * cell
            for (let i = ia; i <= ib; i++) {
                const x = origin[0] + i * cell
                let t = ((x - a.x) * vx + (z - a.z) * vz) / len2
                t = t < 0 ? 0 : t > 1 ? 1 : t
                const d = Math.hypot(x - a.x - vx * t, z - a.z - vz * t)
                const o = (j - j0) * W + (i - i0)
                if (d < best[o]) {
                    best[o] = d
                    by[o] = a.y + (b.y - a.y) * t - p.offset
                    bh[o] = (a.w + (b.w - a.w) * t) / 2
                }
            }
        }
    }
    for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
            const o = (j - j0) * W + (i - i0)
            if (best[o] <= reach) visit(j * nx + i, best[o], by[o], bh[o])
        }
}
/** Terrain target and weight for a road at distance d (ground graded flat across, rivers carve a bed). */
export function roadGrade(p: RoadProfile, d: number, y: number, half: number): { target: number; w: number } {
    if (p.kind === "river") {
        const q = Math.min(1, d / Math.max(0.1, half))
        const target = y - p.depth * (1 - q * q)
        return { target, w: d <= half ? 1 : 1 - smoothstep(half, half + p.blend, d) }
    }
    return { target: y, w: d <= half ? 1 : 1 - smoothstep(half, half + p.blend, d) }
}
