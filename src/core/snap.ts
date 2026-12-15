/**
 * Snapping math. Pure functions plus a spatial hash for vertex and edge snapping on large meshes.
 */
import * as T from "three"

export const GRID_STEPS = [0.01, 0.05, 0.1, 0.25, 0.5, 1] as const
export const ANGLE_STEPS = [1, 5, 15, 30, 45, 90] as const
export const SCALE_STEPS = [0.01, 0.05, 0.1, 0.25] as const

export type SnapMode = "grid" | "vertex" | "edge" | "surface" | "bbox" | "ground"
export type SnapSettings = {
    enabled: boolean
    modes: SnapMode[]
    grid: number
    angle: number
    scale: number
}
export const defaultSnap: SnapSettings = { enabled: false, modes: ["grid"], grid: 0.1, angle: 15, scale: 0.1 }

export function snapValue(v: number, step: number) {
    if (!(step > 0)) return v
    return +(Math.round(v / step) * step).toFixed(6)
}
export function snapVector(v: T.Vector3, step: number) {
    return v.set(snapValue(v.x, step), snapValue(v.y, step), snapValue(v.z, step))
}
export function snapAngle(radians: number, degrees: number) {
    const step = (degrees * Math.PI) / 180
    return step > 0 ? Math.round(radians / step) * step : radians
}
/** Scale factors snap to multiples of the step, never to zero. */
export function snapScale(factor: number, step: number) {
    return Math.max(step, snapValue(factor, step))
}

/** The 8 corners, 6 face centres and centre of a box. Used for bounding-box snapping. */
export function boxAnchors(b: T.Box3) {
    const out: T.Vector3[] = []
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) out.push(new T.Vector3(x, y, z))
    const c = b.getCenter(new T.Vector3())
    out.push(c.clone())
    for (const k of [0, 1, 2])
        for (const v of [b.min.getComponent(k), b.max.getComponent(k)]) {
            const p = c.clone()
            p.setComponent(k, v)
            out.push(p)
        }
    return out
}

/** Uniform grid over triangle soup positions. Finds nearby vertices and edges without scanning the whole mesh. */
export class PointIndex {
    private cells = new Map<string, number[]>()
    constructor(
        private positions: ArrayLike<number>,
        private cell: number,
        private accept: (triangle: number) => boolean = () => true
    ) {
        for (let i = 0; i < positions.length / 3; i++) {
            if (!accept(Math.floor(i / 3))) continue
            const key = this.key(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])
            let list = this.cells.get(key)
            if (!list) this.cells.set(key, (list = []))
            list.push(i)
        }
    }
    private key(x: number, y: number, z: number) {
        return Math.floor(x / this.cell) + "," + Math.floor(y / this.cell) + "," + Math.floor(z / this.cell)
    }
    private near(p: T.Vector3, fn: (vertex: number) => void) {
        const cx = Math.floor(p.x / this.cell),
            cy = Math.floor(p.y / this.cell),
            cz = Math.floor(p.z / this.cell)
        for (let x = cx - 1; x <= cx + 1; x++)
            for (let y = cy - 1; y <= cy + 1; y++) for (let z = cz - 1; z <= cz + 1; z++) for (const i of this.cells.get(x + "," + y + "," + z) ?? []) fn(i)
    }
    vertex(p: T.Vector3, max: number) {
        let best: T.Vector3 | undefined,
            dist = max
        const v = new T.Vector3()
        this.near(p, (i) => {
            v.fromArray(this.positions as number[], i * 3)
            const d = v.distanceTo(p)
            if (d < dist) {
                dist = d
                best = v.clone()
            }
        })
        return best && { point: best, distance: dist }
    }
    edge(p: T.Vector3, max: number) {
        let best: { point: T.Vector3; distance: number; a: T.Vector3; b: T.Vector3 } | undefined
        const seen = new Set<number>()
        const line = new T.Line3(),
            q = new T.Vector3()
        this.near(p, (i) => {
            const tri = Math.floor(i / 3)
            if (seen.has(tri)) return
            seen.add(tri)
            for (let e = 0; e < 3; e++) {
                line.start.fromArray(this.positions as number[], (tri * 3 + e) * 3)
                line.end.fromArray(this.positions as number[], (tri * 3 + ((e + 1) % 3)) * 3)
                line.closestPointToPoint(p, true, q)
                const d = q.distanceTo(p)
                if (d < (best?.distance ?? max)) best = { point: q.clone(), distance: d, a: line.start.clone(), b: line.end.clone() }
            }
        })
        return best
    }
}

export type SnapHit = { mode: SnapMode; point: T.Vector3; delta: T.Vector3; guide?: [T.Vector3, T.Vector3] }
/**
 * Best snap for a set of moving anchor points against static targets. Returns the translation that moves the closest
 * anchor onto its target. Grid snapping is handled separately on the pivot.
 */
export function snapAnchors(
    anchors: T.Vector3[],
    targets: { vertex?: PointIndex; boxes?: T.Box3[]; ground?: number; edge?: boolean },
    modes: SnapMode[],
    threshold: number
): SnapHit | undefined {
    let best: SnapHit | undefined
    let dist = threshold
    const consider = (mode: SnapMode, from: T.Vector3, to: T.Vector3, guide?: [T.Vector3, T.Vector3]) => {
        const d = from.distanceTo(to)
        if (d < dist) {
            dist = d
            best = { mode, point: to.clone(), delta: to.clone().sub(from), guide }
        }
    }
    for (const a of anchors) {
        if (modes.includes("vertex") && targets.vertex) {
            const hit = targets.vertex.vertex(a, threshold)
            if (hit) consider("vertex", a, hit.point)
        }
        if (modes.includes("edge") && targets.vertex) {
            const hit = targets.vertex.edge(a, threshold)
            if (hit) consider("edge", a, hit.point, [hit.a, hit.b])
        }
        if (modes.includes("bbox"))
            for (const b of targets.boxes ?? []) for (const t of boxAnchors(b)) consider("bbox", a, t)
    }
    if (modes.includes("ground") && targets.ground !== undefined) {
        const low = anchors.reduce((m, a) => (a.y < m.y ? a : m), anchors[0])
        if (low) consider("ground", low, new T.Vector3(low.x, targets.ground, low.z))
    }
    return best
}
