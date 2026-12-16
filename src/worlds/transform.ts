/**
 * Full transforms for world elements (library props, blocks, editable meshes, groups and colliders).
 *
 * Old documents store a bottom-centre position, a yaw angle (radians around +y), optional pitch/roll from terrain
 * alignment and a uniform scale. Since 1.1.0 an element may additionally carry
 *
 *   scale       number (uniform) or [x, y, z]; a negative component mirrors the element
 *   rotation    Euler angles [x, y, z] in radians, order XYZ (Object3D.rotation)
 *   quaternion  [x, y, z, w]
 *   pivot       local point [x, y, z] (before scaling) around which rotation and scale act; position is where the
 *               pivot ends up. Default: the element origin
 *   parent      ID of an entry in world.groups; the element's transform is then local to that group
 *
 * Priority of the rotation fields: quaternion > rotation > yaw/pitch/roll. Writers keep the simplest form that is exact
 * (toFields): yaw only, uniform scale and no pivot produce exactly the pre-1.1 fields.
 *
 * Matrix of an element: M = parentWorld * T(position) * R * S * T(-pivot). Group chains are resolved with cycle
 * detection. Shear can only arise from a non-uniformly scaled parent with a rotated child. Exports and the runtime use
 * full matrices, so rendering stays exact; decompose() reports the shear so tools can warn about it.
 */
import * as T from "three"

export type Vec3 = [number, number, number]
export type Quat = [number, number, number, number]
export type ScaleField = number | Vec3
export type TransformFields = {
    position: Vec3
    yaw?: number
    pitch?: number
    roll?: number
    rotation?: Vec3
    quaternion?: Quat
    scale?: ScaleField
    pivot?: Vec3
    parent?: string
}
export type GroupLike = TransformFields & { id: string }

const EPS = 1e-6
const round = (v: number, d = 1e6) => {
    const r = Math.round(v * d) / d
    return Object.is(r, -0) ? 0 : r
}

export function scaleVec(s: ScaleField | undefined): Vec3 {
    if (s === undefined) return [1, 1, 1]
    return typeof s === "number" ? [s, s, s] : [s[0], s[1], s[2]]
}
/** Largest absolute scale factor (budgets, warnings). */
export const maxScale = (s: ScaleField | undefined) => Math.max(...scaleVec(s).map(Math.abs))
export const minScale = (s: ScaleField | undefined) => Math.min(...scaleVec(s).map(Math.abs))
export const isUniform = (s: ScaleField | undefined) => {
    const [x, y, z] = scaleVec(s)
    return Math.abs(x - y) < EPS && Math.abs(y - z) < EPS
}
export const isMirrored = (s: ScaleField | undefined) => scaleVec(s).reduce((a, b) => a * b, 1) < 0

const tmpE = new T.Euler()
/** Local rotation of an element. */
export function localQuaternion(t: Pick<TransformFields, "yaw" | "pitch" | "roll" | "rotation" | "quaternion">, out = new T.Quaternion()): T.Quaternion {
    if (t.quaternion) return out.set(t.quaternion[0], t.quaternion[1], t.quaternion[2], t.quaternion[3]).normalize()
    if (t.rotation) return out.setFromEuler(tmpE.set(t.rotation[0], t.rotation[1], t.rotation[2], "XYZ"))
    // Same convention as terrain alignment (tiltEuler): yaw first, then pitch around local x and roll around local z.
    return out.setFromEuler(tmpE.set(t.pitch ?? 0, t.yaw ?? 0, t.roll ?? 0, "YXZ"))
}
/** Local matrix T(position) * R * S * T(-pivot). */
export function localMatrix(t: TransformFields, out = new T.Matrix4()): T.Matrix4 {
    const q = localQuaternion(t)
    const [sx, sy, sz] = scaleVec(t.scale)
    out.compose(new T.Vector3(t.position[0], t.position[1], t.position[2]), q, new T.Vector3(sx, sy, sz))
    if (t.pivot && (t.pivot[0] || t.pivot[1] || t.pivot[2])) out.multiply(new T.Matrix4().makeTranslation(-t.pivot[0], -t.pivot[1], -t.pivot[2]))
    return out
}

/** Resolves group chains once per world (memoised, cycle safe). */
export class TransformResolver {
    private groups: Map<string, GroupLike>
    private cache = new Map<string, T.Matrix4>()
    constructor(groups: readonly GroupLike[] = []) {
        this.groups = new Map(groups.map((g) => [g.id, g]))
    }
    /** World matrix of a group (identity for unknown IDs). */
    group(id: string | undefined, seen = new Set<string>()): T.Matrix4 {
        if (!id) return new T.Matrix4()
        const hit = this.cache.get(id)
        if (hit) return hit.clone()
        const g = this.groups.get(id)
        if (!g || seen.has(id)) return new T.Matrix4()
        seen.add(id)
        const m = this.group(g.parent, seen).multiply(localMatrix(g))
        this.cache.set(id, m.clone())
        return m
    }
    /** World matrix of an element. */
    world(t: TransformFields): T.Matrix4 {
        const local = localMatrix(t)
        return t.parent ? this.group(t.parent).multiply(local) : local
    }
}
/** Group cycles and unknown parents (validation). */
export function hierarchyIssues(groups: readonly GroupLike[], items: readonly { id: string; parent?: string }[]) {
    const byId = new Map(groups.map((g) => [g.id, g]))
    const issues: { id: string; code: "PARENT_UNKNOWN" | "PARENT_CYCLE"; message: string }[] = []
    for (const g of groups) {
        const seen = new Set<string>([g.id])
        let p = g.parent
        while (p) {
            if (seen.has(p)) {
                issues.push({ id: g.id, code: "PARENT_CYCLE", message: "Group " + g.id + " is its own ancestor" })
                break
            }
            seen.add(p)
            p = byId.get(p)?.parent
        }
    }
    for (const x of [...groups, ...items]) if (x.parent && !byId.has(x.parent)) issues.push({ id: x.id, code: "PARENT_UNKNOWN", message: x.id + " has unknown parent group " + x.parent })
    return issues
}

export type Decomposed = {
    position: Vec3
    quaternion: Quat
    scale: Vec3
    /** Largest |cos| between two basis axes (0 = orthogonal). Above SHEAR_TOLERANCE the matrix is sheared. */
    shear: number
    mirrored: boolean
}
export const SHEAR_TOLERANCE = 1e-4
/** Matrix into position, rotation and scale. Mirroring is moved into a negative x scale (det < 0). */
export function decompose(m: T.Matrix4): Decomposed {
    const e = m.elements
    const ax = new T.Vector3(e[0], e[1], e[2]),
        ay = new T.Vector3(e[4], e[5], e[6]),
        az = new T.Vector3(e[8], e[9], e[10])
    const lx = ax.length(),
        ly = ay.length(),
        lz = az.length()
    const cos = (a: T.Vector3, b: T.Vector3, la: number, lb: number) => (la > EPS && lb > EPS ? Math.abs(a.dot(b)) / (la * lb) : 0)
    const shear = Math.max(cos(ax, ay, lx, ly), cos(ax, az, lx, lz), cos(ay, az, ly, lz))
    const p = new T.Vector3(),
        q = new T.Quaternion(),
        s = new T.Vector3()
    // Matrix4.decompose already negates sx when the determinant is negative.
    m.decompose(p, q, s)
    return {
        position: [round(p.x), round(p.y), round(p.z)],
        quaternion: [round(q.x, 1e9), round(q.y, 1e9), round(q.z, 1e9), round(q.w, 1e9)],
        scale: [round(s.x), round(s.y), round(s.z)],
        shear: round(shear, 1e9),
        mirrored: m.determinant() < 0,
    }
}
/** Rotation about +y only? Returns the yaw angle or undefined. */
export function yawOf(q: Quat | T.Quaternion): number | undefined {
    const [x, y, z, w] = Array.isArray(q) ? q : [q.x, q.y, q.z, q.w]
    if (Math.abs(x) > 1e-7 || Math.abs(z) > 1e-7) return undefined
    return round(2 * Math.atan2(y, w), 1e9)
}
/**
 * Simplest exact fields for a local matrix: yaw instead of a quaternion when the rotation is about +y, a number for
 * uniform scale. The matrix must be free of shear (check decompose().shear first).
 */
export function toFields(m: T.Matrix4): Pick<TransformFields, "position" | "yaw" | "quaternion" | "scale"> {
    const d = decompose(m)
    const yaw = yawOf(d.quaternion)
    const [sx, sy, sz] = d.scale
    const scale: ScaleField = Math.abs(sx - sy) < EPS && Math.abs(sy - sz) < EPS ? sx : [sx, sy, sz]
    return { position: d.position, ...(yaw !== undefined ? { yaw: normAngle(yaw) } : { quaternion: d.quaternion }), scale }
}
export const normAngle = (a: number) => {
    let r = a % (Math.PI * 2)
    if (r > Math.PI) r -= Math.PI * 2
    if (r <= -Math.PI) r += Math.PI * 2
    return round(r, 1e9)
}
/** Has the element any field beyond the pre-1.1 set (yaw + uniform scale)? */
export const isExtended = (t: TransformFields) => !!(t.rotation || t.quaternion || t.parent || (t.pivot && t.pivot.some((v) => v)) || (t.scale !== undefined && typeof t.scale !== "number"))

/** Transform an axis-aligned local box by a matrix: the 8 corners in world space. */
export function boxCorners(min: Vec3, max: Vec3, m: T.Matrix4): Vec3[] {
    const out: Vec3[] = []
    const v = new T.Vector3()
    for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) {
        v.set(x, y, z).applyMatrix4(m)
        out.push([v.x, v.y, v.z])
    }
    return out
}
/** World AABB of a transformed local box. */
export function transformedBounds(min: Vec3, max: Vec3, m: T.Matrix4): { min: Vec3; max: Vec3 } {
    const pts = boxCorners(min, max, m)
    const lo: Vec3 = [Infinity, Infinity, Infinity],
        hi: Vec3 = [-Infinity, -Infinity, -Infinity]
    for (const p of pts)
        for (let i = 0; i < 3; i++) {
            lo[i] = Math.min(lo[i], p[i])
            hi[i] = Math.max(hi[i], p[i])
        }
    return { min: lo, max: hi }
}
/** Stable short hash of a transform (reimport: detect changes on either side). */
export function transformHash(m: T.Matrix4 | number[]): string {
    const e = Array.isArray(m) ? m : m.elements
    let h = 2166136261
    for (const v of e) {
        const s = String(Math.round(v * 1e4))
        for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
        h = Math.imul(h ^ 44, 16777619)
    }
    return (h >>> 0).toString(36)
}
