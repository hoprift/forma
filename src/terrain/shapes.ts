/**
 * Parametric terrain shapes (non-destructive): flatten, plateau, ramp, stamp, terrace, noise, raise, smooth, hole.
 * A shape stores a few numbers; compose.ts evaluates it per vertex. Masks use the same footprint maths.
 */
import { fractal, smoothstep, lerp } from "./noise"
import type { Mask, Shape } from "./schema"

export type Rect = { x0: number; z0: number; x1: number; z1: number }
export const rectUnion = (a: Rect | undefined, b: Rect): Rect => (a ? { x0: Math.min(a.x0, b.x0), z0: Math.min(a.z0, b.z0), x1: Math.max(a.x1, b.x1), z1: Math.max(a.z1, b.z1) } : { ...b })
export const rectsOverlap = (a: Rect, b: Rect) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.z0 <= b.z1 && b.z0 <= a.z1
export const grow = (r: Rect, d: number): Rect => ({ x0: r.x0 - d, z0: r.z0 - d, x1: r.x1 + d, z1: r.z1 + d })

const STAMP_ASPECT: Record<string, number> = { ridge: 0.28, valley: 0.3, dune: 0.6, cliff: 1 }
/** Footprint extent of a shape (without blend). */
function extent(s: Shape) {
    if (s.kind === "ramp") return undefined
    if (s.size) return { hx: s.size[0] / 2, hz: s.size[1] / 2, circle: false }
    const r = s.radius ?? 10
    return { hx: r, hz: r * (s.kind === "stamp" && s.stamp ? (STAMP_ASPECT[s.stamp] ?? 1) : 1), circle: true }
}
/** World-space bounds of everything a shape can change. */
export function shapeBounds(s: Shape): Rect {
    if (s.kind === "ramp") {
        const to = s.to ?? s.at
        const pad = (s.width ?? 6) / 2 + s.blend
        return { x0: Math.min(s.at[0], to[0]) - pad, z0: Math.min(s.at[1], to[1]) - pad, x1: Math.max(s.at[0], to[0]) + pad, z1: Math.max(s.at[1], to[1]) + pad }
    }
    const e = extent(s)!
    const r = Math.hypot(e.hx, e.hz) + s.blend + (s.kind === "stamp" ? Math.max(e.hx, e.hz) * 0.25 : 0)
    return { x0: s.at[0] - r, z0: s.at[1] - r, x1: s.at[0] + r, z1: s.at[1] + r }
}
/** Distance outside a footprint (0 inside) and the normalised radius q (0 centre .. 1 edge) in shape space. */
export function footprint(at: [number, number], yaw: number, hx: number, hz: number, circle: boolean, x: number, z: number) {
    const dx = x - at[0],
        dz = z - at[1]
    const c = Math.cos(-yaw),
        sn = Math.sin(-yaw)
    const lx = dx * c - dz * sn,
        lz = dx * sn + dz * c
    if (circle) {
        const q = Math.hypot(lx / hx, lz / hz)
        return { d: Math.max(0, (q - 1) * Math.min(hx, hz)), q, lx, lz }
    }
    const ex = Math.abs(lx) - hx,
        ez = Math.abs(lz) - hz
    return { d: Math.hypot(Math.max(ex, 0), Math.max(ez, 0)), q: Math.max(Math.abs(lx) / hx, Math.abs(lz) / hz), lx, lz }
}
/** Stamp profile in [-1, 1] at normalised radius q (and local coordinates for directional stamps). */
function stampProfile(kind: string, q: number, lx: number, lz: number, hx: number, noise: (x: number, z: number) => number): number {
    if (q >= 1.25) return 0
    const fall = 1 - smoothstep(0, 1, q)
    switch (kind) {
        case "hill":
            return fall
        case "mountain":
            return Math.pow(Math.max(0, 1 - q), 1.5) * (0.75 + 0.5 * noise(lx * 0.08, lz * 0.08))
        case "crater": {
            const bowl = q < 0.85 ? -(1 - (q / 0.85) ** 2) * 0.8 : 0
            const rim = Math.exp(-(((q - 0.88) / 0.12) ** 2)) * 0.35
            return bowl + rim
        }
        case "mesa":
            return 1 - smoothstep(0.78, 1, q)
        case "ridge":
        case "valley":
            return (kind === "valley" ? -1 : 1) * fall * (0.85 + 0.3 * noise(lx * 0.05, 0))
        case "volcano": {
            const cone = Math.pow(Math.max(0, 1 - q), 1.2)
            const top = q < 0.18 ? (1 - q / 0.18) * 0.35 : 0
            return cone - top
        }
        case "dune": {
            // Gentle windward side (lx < 0), steep lee side.
            const side = lx < 0 ? 1 - smoothstep(0, 1, q) : 1 - smoothstep(0, 0.45, Math.abs(lx) / hx)
            return Math.max(0, side) * (1 - smoothstep(0.6, 1, Math.abs(lz) / (hx * 0.6)))
        }
        case "basin":
            return -fall
        case "cliff":
            return lx > 0 ? 1 - smoothstep(0.7, 1.2, q) : 0
        default:
            return fall
    }
}

export type ShapeEval = (x: number, z: number, h: number) => number
/**
 * Evaluator for one shape: returns the new height at (x, z) given the height below. smooth needs the neighbourhood
 * and is handled by compose.ts (returns h unchanged here); hole affects holes only.
 */
export function shapeEval(s: Shape, sample?: (x: number, z: number) => number): ShapeEval {
    const str = s.strength
    if (s.kind === "ramp") {
        const to = s.to ?? s.at
        const ax = s.at[0],
            az = s.at[1]
        const vx = to[0] - ax,
            vz = to[1] - az
        const len2 = vx * vx + vz * vz || 1e-9
        const half = (s.width ?? 6) / 2
        const h0 = s.height ?? (sample ? sample(ax, az) : 0),
            h1 = s.heightTo ?? (sample ? sample(to[0], to[1]) : h0)
        return (x, z, h) => {
            let t = ((x - ax) * vx + (z - az) * vz) / len2
            const tc = Math.min(1, Math.max(0, t))
            const px = ax + vx * tc,
                pz = az + vz * tc
            const d = Math.hypot(x - px, z - pz)
            const w = d <= half ? 1 : 1 - smoothstep(half, half + s.blend, d)
            if (w <= 0) return h
            t = tc
            return lerp(h, lerp(h0, h1, t), w * str)
        }
    }
    const e = extent(s)!
    const circle = e.circle
    const n = fractal(s.seed ?? 1, { octaves: 4, persistence: 0.5, lacunarity: 2, ridged: 0, warp: 0, scale: Math.max(4, Math.max(e.hx, e.hz) / 2) })
    const weight = (x: number, z: number) => {
        const f = footprint(s.at, s.yaw, e.hx, e.hz, circle, x, z)
        return { f, w: f.d <= 0 ? 1 : 1 - smoothstep(0, Math.max(1e-6, s.blend), f.d) }
    }
    switch (s.kind) {
        case "flatten": {
            const target = s.height ?? (sample ? sample(s.at[0], s.at[1]) : 0)
            return (x, z, h) => {
                const { w } = weight(x, z)
                return w > 0 ? lerp(h, target, w * str) : h
            }
        }
        case "plateau": {
            const target = s.height ?? (sample ? sample(s.at[0], s.at[1]) : 0)
            return (x, z, h) => {
                const { f } = weight(x, z)
                // Smoother (cosine) shoulders than flatten; only raises.
                const w = f.d <= 0 ? 1 : f.d >= s.blend ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * f.d) / Math.max(1e-6, s.blend))
                return w > 0 && target > h ? lerp(h, target, w * str) : h
            }
        }
        case "stamp": {
            const amp = s.height ?? 20
            const kind = s.stamp ?? "hill"
            return (x, z, h) => {
                const f = footprint(s.at, s.yaw, e.hx, e.hz, circle, x, z)
                const p = stampProfile(kind, f.q, f.lx, f.lz, e.hx, n) * amp * str
                if (p === 0 && s.mode !== "set") return h
                if (s.mode === "max") return Math.max(h, h + p)
                if (s.mode === "min") return Math.min(h, h + p)
                if (s.mode === "set") {
                    const w = f.q < 1 ? 1 : 1 - smoothstep(1, 1.25, f.q)
                    return lerp(h, p, w)
                }
                return h + p
            }
        }
        case "terrace": {
            const steps = s.steps ?? 6
            const span = Math.abs(s.height ?? 30) || 30
            const sh = span / steps
            return (x, z, h) => {
                const { w } = weight(x, z)
                if (w <= 0) return h
                const q = h / sh
                const fq = q - Math.floor(q)
                return lerp(h, (Math.floor(q) + smoothstep(0.7, 1, fq)) * sh, w * str)
            }
        }
        case "noise": {
            const amp = s.height ?? 3
            return (x, z, h) => {
                const { w } = weight(x, z)
                return w > 0 ? h + (n(x, z) - 0.5) * 2 * amp * w * str : h
            }
        }
        case "raise": {
            const amp = s.height ?? 2
            return (x, z, h) => {
                const { w } = weight(x, z)
                return w > 0 ? h + amp * w * str : h
            }
        }
        default:
            return (_x, _z, h) => h
    }
}
/** Weight 0..1 of a shape footprint (used by smooth and hole shapes). */
export function shapeWeight(s: Shape) {
    const e = extent(s) ?? { hx: 1, hz: 1, circle: true }
    return (x: number, z: number) => {
        const f = footprint(s.at, s.yaw, e.hx, e.hz, e.circle, x, z)
        return f.d <= 0 ? 1 : 1 - smoothstep(0, Math.max(1e-6, s.blend), f.d)
    }
}

/** Layer mask weight (0..1) for geometric masks. painted/height/slope masks are resolved in compose.ts. */
export function maskShapeWeight(m: Mask, x: number, z: number, terrainRect: Rect): number {
    let w = 1
    if (m.kind === "rect" && m.min && m.max) {
        const hx = Math.abs(m.max[0] - m.min[0]) / 2,
            hz = Math.abs(m.max[1] - m.min[1]) / 2
        const f = footprint([(m.min[0] + m.max[0]) / 2, (m.min[1] + m.max[1]) / 2], 0, hx, hz, false, x, z)
        w = f.d <= 0 ? 1 : 1 - smoothstep(0, Math.max(1e-6, m.falloff), f.d)
    } else if (m.kind === "circle" && m.center) {
        const d = Math.hypot(x - m.center[0], z - m.center[1]) - (m.radius ?? 50)
        w = d <= 0 ? 1 : 1 - smoothstep(0, Math.max(1e-6, m.falloff), d)
    } else if (m.kind === "edge") {
        // Band along the terrain border: range = [inner distance, outer distance] from the border in metres.
        const d = Math.min(x - terrainRect.x0, terrainRect.x1 - x, z - terrainRect.z0, terrainRect.z1 - z)
        const [a, b] = m.range ?? [0, 80]
        w = 1 - smoothstep(Math.min(a, b), Math.max(a, b) + m.falloff, d)
    }
    return m.invert ? 1 - w : w
}
