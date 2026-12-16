/**
 * Gizmo and inspector edits of element transforms. The viewport works in world space (translate, rotate about +y,
 * scale along the element's local axes); this module turns such a world-space change into the element's own fields,
 * respecting parents (groups), pivots, quaternions and per-axis scale. Elements with plain yaw/scalar scale and no
 * parent keep exactly the fields they had before (backwards compatible documents).
 */
import * as T from "three"
import { decompose, localQuaternion, normAngle, scaleVec, SHEAR_TOLERANCE, toFields, TransformResolver, yawOf, type Quat, type ScaleField, type TransformFields } from "./transform"
import type { Collection, Vec3, World, WorldEdit } from "./schema"

const mm = (v: number) => Math.round(v * 1000) / 1000
const r6 = (v: number) => {
    const r = Math.round(v * 1e6) / 1e6
    return Object.is(r, -0) ? 0 : r
}
export type GizmoChange = { delta?: Vec3; yaw?: number; scale?: Vec3 }
type El = TransformFields & { id: string; size?: Vec3 }

/** Collections whose elements carry a full transform (position, rotation, scale, parent). */
export const TRANSFORM_COLLECTIONS = ["props", "blocks", "meshes", "groups", "colliders", "markers", "modules", "lights"] as const
const SCALE_BY_SIZE = new Set<Collection>(["blocks", "colliders", "modules"])
const HAS_SCALE = new Set<Collection>(["props", "meshes", "groups"])

/** True when the element needs quaternion form for its rotation (not a plain yaw). */
export function needsQuaternion(el: Partial<TransformFields>): boolean {
    return !!(el.quaternion || el.rotation || el.pitch || el.roll)
}
/** World-space change -> patch of the element's own fields. */
export function transformPatch(w: World, coll: Collection, el: El, change: GizmoChange): Record<string, unknown> {
    const tr = new TransformResolver(w.groups)
    const parent = el.parent ? tr.group(el.parent) : undefined
    const patch: Record<string, unknown> = {}
    if (change.delta && change.delta.some((v) => Math.abs(v) > 1e-9)) {
        const d = new T.Vector3(...change.delta)
        // Parent space: remove the parent's rotation and scale from the world delta.
        if (parent) d.copy(new T.Vector3(...change.delta).applyMatrix3(new T.Matrix3().setFromMatrix4(parent).invert()))
        patch.position = [mm(el.position[0] + d.x), mm(el.position[1] + d.y), mm(el.position[2] + d.z)]
    }
    if (change.yaw && Math.abs(change.yaw) > 1e-9) {
        if (!parent && !needsQuaternion(el)) patch.yaw = mm(normAngle((el.yaw ?? 0) + change.yaw))
        else {
            // q' = P^-1 * Ry * P * q  (P: parent world rotation)
            const pq = new T.Quaternion()
            if (parent) parent.decompose(new T.Vector3(), pq, new T.Vector3())
            const ry = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), change.yaw)
            const q = pq.clone().invert().multiply(ry).multiply(pq).multiply(localQuaternion(el)).normalize()
            const yaw = yawOf(q)
            if (yaw !== undefined && !el.pitch && !el.roll) {
                patch.yaw = mm(normAngle(yaw))
                patch.quaternion = undefined
                patch.rotation = undefined
            } else {
                patch.quaternion = [r6(q.x), r6(q.y), r6(q.z), r6(q.w)] as Quat
                patch.rotation = undefined
                patch.yaw = undefined
                patch.pitch = undefined
                patch.roll = undefined
            }
        }
    }
    if (change.scale && change.scale.some((v) => Math.abs(v - 1) > 1e-6)) {
        const s = change.scale
        if (SCALE_BY_SIZE.has(coll) && el.size) patch.size = el.size.map((v, i) => Math.max(0.001, mm(v * Math.abs(s[i])))) as Vec3
        else if (HAS_SCALE.has(coll)) patch.scale = scaleField(scaleVec(el.scale as ScaleField | undefined).map((v, i) => r6(v * s[i])) as Vec3)
    }
    return patch
}
/** A number for uniform scale (the old form), otherwise [x, y, z]. */
export function scaleField(v: Vec3): ScaleField {
    return Math.abs(v[0] - v[1]) < 1e-9 && Math.abs(v[1] - v[2]) < 1e-9 ? v[0] : v
}
export function gizmoEdits(w: World, coll: Collection, id: string, change: GizmoChange): WorldEdit[] {
    const el = (w[coll] as unknown as El[]).find((x) => x.id === id)
    if (!el || !el.position) return []
    const patch = transformPatch(w, coll, el, change)
    return Object.keys(patch).length ? [{ op: "update", coll, id, patch }] : []
}
/** World matrix of an element for the gizmo proxy (position, rotation, scale in world space). */
export function worldMatrixOf(w: World, el: TransformFields): T.Matrix4 {
    return new TransformResolver(w.groups).world(el)
}
/** Inspector: Euler XYZ in degrees for display/edit of any rotation form. */
export function eulerDegrees(el: Partial<TransformFields>): Vec3 {
    const e = new T.Euler().setFromQuaternion(localQuaternion(el as TransformFields), "XYZ")
    return [e.x, e.y, e.z].map((r) => Math.round(((r * 180) / Math.PI) * 1000) / 1000) as Vec3
}
/** Inspector: rotation fields for Euler XYZ degrees (yaw only when x and z are 0). */
export function rotationPatch(deg: Vec3): Record<string, unknown> {
    const rad = deg.map((d) => (d * Math.PI) / 180) as Vec3
    if (Math.abs(rad[0]) < 1e-9 && Math.abs(rad[2]) < 1e-9) return { yaw: mm(rad[1]), rotation: undefined, quaternion: undefined, pitch: undefined, roll: undefined }
    return { rotation: rad.map(r6) as Vec3, quaternion: undefined, yaw: undefined, pitch: undefined, roll: undefined }
}
/**
 * Move an element under another group (or to the top level) without moving it in the world: the new local fields
 * are inverse(new parent) * current world matrix. Refused when the result would need shear (non-uniform parent scale
 * with a rotated child), since forma.world fields cannot express it.
 */
export function reparentPatch(w: World, el: TransformFields & { id: string }, parent: string | undefined): Record<string, unknown> {
    const tr = new TransformResolver(w.groups)
    // A group may not become its own descendant.
    for (let p = parent; p; p = w.groups.find((g) => g.id === p)?.parent) if (p === el.id) throw Error("A group cannot be moved into its own subtree")
    const world = tr.world(el)
    const pivot = el.pivot && el.pivot.some((v) => v) ? el.pivot : undefined
    // Pivot stays a local offset: fold it back in after solving for T*R*S.
    const withoutPivot = pivot ? world.clone().multiply(new T.Matrix4().makeTranslation(...pivot)) : world
    const local = (parent ? tr.group(parent).invert() : new T.Matrix4()).multiply(withoutPivot)
    const d = decompose(local)
    if (d.shear > SHEAR_TOLERANCE) throw Error("The new parent's non-uniform scale would shear this element")
    const f = toFields(local)
    const out: Record<string, unknown> = { parent, position: f.position.map(mm) as Vec3, yaw: f.yaw, quaternion: f.quaternion, rotation: undefined, pitch: undefined, roll: undefined, scale: f.scale }
    // Blocks and colliders have a size instead of a scale: fold the factor into the size.
    const size = (el as { size?: Vec3 }).size
    if (size) {
        const s = scaleVec(f.scale)
        if (s.some((v) => v < 0)) throw Error("Mirroring cannot be expressed by a size; keep the current parent")
        out.size = size.map((v, i) => mm(v * s[i])) as Vec3
        delete out.scale
    }
    return out
}
