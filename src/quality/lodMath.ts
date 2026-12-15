/**
 * Pure LOD helpers for the Quality workspace (no WebGL, testable in Node).
 * Distance rules mirror runtime.js batchLevels(meshes, matrices, near = 24, far = 65, cutoff = 210).
 */

export type Thresholds = { near: number; far: number; cutoff: number }
/** Defaults of runtime.js batchLevels. */
export const RUNTIME_THRESHOLDS: Thresholds = { near: 24, far: 65, cutoff: 210 }
/** Camera distances (m) offered as presets and used by the distance sweep. */
export const DISTANCE_PRESETS = [5, 15, 24, 40, 65, 100, 150] as const
/** Silhouette IoU below this value at a switch distance counts as a noticeable pop. */
export const NOTICEABLE_IOU = 0.85
/** Reference screen for silhouette measurements (game window height in px). */
export const SCREEN_HEIGHT = 1080
export const SCREEN_ASPECT = 16 / 9

/** LOD the runtime picks at a distance: 0 / 1 / 2, or -1 when culled beyond the cutoff. */
export function lodForDistance(d: number, t: Thresholds = RUNTIME_THRESHOLDS): -1 | 0 | 1 | 2 {
    if (d > t.cutoff) return -1
    return d < t.near ? 0 : d < t.far ? 1 : 2
}
/** Problem with a threshold set, or undefined when near < far <= cutoff and all positive. */
export function thresholdError(t: Thresholds): string | undefined {
    if (![t.near, t.far, t.cutoff].every((v) => Number.isFinite(v) && v > 0)) return "Distances must be positive numbers"
    if (!(t.near < t.far)) return "LOD 1 switch must be closer than the LOD 2 switch"
    if (!(t.far <= t.cutoff)) return "Cutoff must not be closer than the LOD 2 switch"
    return undefined
}

/** Binary mask (1 = covered) from RGBA bytes, red channel > 127. */
export function maskFromRGBA(rgba: ArrayLike<number>, pixels: number) {
    const out = new Uint8Array(pixels)
    for (let i = 0; i < pixels; i++) out[i] = rgba[i * 4] > 127 ? 1 : 0
    return out
}
export function coverage(mask: ArrayLike<number>) {
    let n = 0
    for (let i = 0; i < mask.length; i++) if (mask[i]) n++
    return n
}
/** Intersection over union of two equally sized masks. Two empty masks count as identical (1). */
export function maskIoU(a: ArrayLike<number>, b: ArrayLike<number>) {
    if (a.length !== b.length) throw Error("Mask sizes differ: " + a.length + " vs " + b.length)
    let inter = 0,
        union = 0
    for (let i = 0; i < a.length; i++) {
        const x = !!a[i],
            y = !!b[i]
        if (x && y) inter++
        if (x || y) union++
    }
    return union ? inter / union : 1
}

/** Share of LOD0 triangles removed by a level (0..1). */
export function reduction(lod0: number, triangles: number) {
    return lod0 > 0 ? 1 - triangles / lod0 : 0
}

export type TransitionSample = { from: number; to: number; distance: number; azimuth: number; iou: number; pixels: [number, number] }
export type TransitionVerdict = {
    from: number
    to: number
    distance: number
    min: number
    mean: number
    noticeable: boolean
    samples: TransitionSample[]
}
/** Groups samples per switch and flags switches whose worst view falls below the threshold. */
export function judgeTransitions(samples: TransitionSample[], threshold = NOTICEABLE_IOU): TransitionVerdict[] {
    const groups = new Map<string, TransitionSample[]>()
    for (const s of samples) {
        const k = s.from + ">" + s.to + "@" + s.distance
        const list = groups.get(k) ?? []
        list.push(s)
        groups.set(k, list)
    }
    return [...groups.values()].map((list) => {
        const ious = list.map((s) => s.iou)
        const min = Math.min(...ious)
        return {
            from: list[0].from,
            to: list[0].to,
            distance: list[0].distance,
            min,
            mean: ious.reduce((a, b) => a + b, 0) / ious.length,
            noticeable: min < threshold,
            samples: list,
        }
    })
}

/**
 * Orbit radius r along unit direction `dir` from `target` so that the camera ends up exactly `d` metres from the
 * model pivot (origin, bottom centre), which is what runtime.js measures. Falls back to the closest point when
 * d is smaller than reachable.
 */
export function orbitRadiusForPivotDistance(target: [number, number, number], dir: [number, number, number], d: number) {
    const td = target[0] * dir[0] + target[1] * dir[1] + target[2] * dir[2]
    const tt = target[0] ** 2 + target[1] ** 2 + target[2] ** 2
    const disc = td * td - tt + d * d
    if (disc < 0) return Math.max(0.01, -td)
    return Math.max(0.01, -td + Math.sqrt(disc))
}

/** Position of a value on the switch-distance bar (0..1), square-root scale so the near range stays readable. */
export function barPosition(d: number, max: number) {
    if (max <= 0) return 0
    return Math.min(1, Math.max(0, Math.sqrt(Math.max(0, d) / max)))
}
