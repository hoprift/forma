/**
 * Geometry helpers that connect the merged mesh with editable parts.
 * Recipe space = coordinates of part.at. Mesh space = vertices of the built, ground-centred geometry.
 */
import * as T from "three"
import type { Range } from "../../model"

type Built = { geometry: T.BufferGeometry; userData: Record<string, unknown> }
export function rangesOf(m: Built) {
    return (m.userData.ranges as Range[] | undefined) ?? []
}
/** Matrix from recipe space to mesh space. */
export function frameOf(m: Built) {
    const f = m.userData.frame as number[] | undefined
    return f ? new T.Matrix4().fromArray(f) : new T.Matrix4()
}
/** Offset that places the centred mesh back into the recipe frame (scaled). */
export function displayOffset(m: Built) {
    const f = frameOf(m)
    const scaleRot = f.clone().setPosition(0, 0, 0)
    // frame = Tcenter * G. Without translation we get G, the remaining translation is the centring offset.
    const centring = new T.Vector3().setFromMatrixPosition(f)
    const gTranslation = new T.Vector3().setFromMatrixPosition(scaleRot)
    return gTranslation.sub(centring)
}
/** Part bounding boxes in recipe space. */
export function partBounds(m: Built, space: "recipe" | "mesh" = "recipe") {
    const inv = space === "recipe" ? frameOf(m).invert() : undefined
    const p = m.geometry.attributes.position
    const v = new T.Vector3()
    const out = new Map<string, T.Box3>()
    for (const r of rangesOf(m)) {
        const box = out.get(r.part) ?? new T.Box3()
        for (let i = r.start * 3; i < (r.start + r.count) * 3; i++) {
            v.fromBufferAttribute(p, i)
            if (inv) v.applyMatrix4(inv)
            box.expandByPoint(v)
        }
        out.set(r.part, box)
    }
    return out
}
/** Triangle ranges of the given parts. */
export function trianglesOf(m: Built, parts: Set<string>) {
    return rangesOf(m).filter((r) => parts.has(r.part))
}
/** Part owning a triangle (binary search). */
export function partAt(m: Built, tri: number) {
    const ranges = rangesOf(m)
    let lo = 0,
        hi = ranges.length - 1
    while (lo <= hi) {
        const mid = (lo + hi) >> 1,
            r = ranges[mid]
        if (tri < r.start) hi = mid - 1
        else if (tri >= r.start + r.count) lo = mid + 1
        else return r.part
    }
    return undefined
}
/** Sub-geometry with only the given triangle ranges (for outlines, hover and isolation overlays). */
export function subGeometry(m: Built, ranges: { start: number; count: number }[]) {
    const src = m.geometry.attributes.position.array as Float32Array
    const total = ranges.reduce((n, r) => n + r.count, 0)
    const pos = new Float32Array(total * 9)
    let o = 0
    for (const r of ranges) {
        pos.set(src.subarray(r.start * 9, (r.start + r.count) * 9), o)
        o += r.count * 9
    }
    const g = new T.BufferGeometry()
    g.setAttribute("position", new T.BufferAttribute(pos, 3))
    g.computeBoundingBox()
    g.computeBoundingSphere()
    return g
}
/**
 * Display-only exploded positions: every part range moves away from the model centre by factor × its centre offset.
 * Returns a new position array; the stored geometry is never modified.
 */
export function explodedPositions(m: Built, factor: number) {
    const src = m.geometry.attributes.position.array as Float32Array
    const out = new Float32Array(src)
    if (!factor) return out
    m.geometry.computeBoundingBox()
    const centre = m.geometry.boundingBox!.getCenter(new T.Vector3())
    const boxes = partBounds(m, "mesh")
    const ranges = rangesOf(m)
    const shift = new T.Vector3()
    for (const r of ranges) {
        if (ranges.length < 2) break
        boxes.get(r.part)!.getCenter(shift).sub(centre).multiplyScalar(factor)
        for (let i = r.start * 3; i < (r.start + r.count) * 3; i++) {
            out[i * 3] += shift.x
            out[i * 3 + 1] += shift.y
            out[i * 3 + 2] += shift.z
        }
    }
    return out
}
