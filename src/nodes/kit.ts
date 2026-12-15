/**
 * Shared vocabulary of the node system: socket types, node definitions, deterministic randomness and small
 * part helpers. Node implementations compile to normal recipe parts (box, cylinder, lathe, ...), so a generated
 * model stays editable in the Model workspace and in Forma Script.
 */
import * as T from "three"
import type { Asset, Group } from "../../catalog"

export type Part = NonNullable<Asset["parts"]>[number]
export type Vec3 = [number, number, number]
/** Geometry flowing through geo sockets: recipe parts plus their groups. */
export type Geo = { parts: Part[]; groups: Group[] }
/** One placement of a points socket. yaw in degrees. */
export type Pt = { at: Vec3; yaw: number; s: number }
export type Color = number | string

export type SocketType = "num" | "int" | "bool" | "enum" | "color" | "vec" | "geo" | "pts" | "str"
export type Socket = {
    t: SocketType
    d?: number | string | boolean | number[]
    min?: number
    max?: number
    opts?: readonly string[]
    /** geo only: accepts a list of links (join). */
    multi?: boolean
    doc?: string
}
export type Inputs = Record<string, any>
export type Ctx = {
    id: string
    /** Deterministic generator for this node: graph seed + node id + salt. */
    rand(salt?: number): () => number
    note(message: string): void
    seed: number
    /** Evaluate another saved or built-in graph (subgraph node). */
    subgraph?(name: string, version: number | undefined, params: Record<string, unknown>): Geo
}
export type NodeCategory = "input" | "math" | "primitive" | "geometry" | "points" | "component" | "building" | "vehicle" | "vegetation" | "infrastructure" | "detail" | "output"
export type NodeDef = {
    cat: NodeCategory
    label: string
    doc: string
    in: Record<string, Socket>
    out: Record<string, SocketType>
    /** Produces new parts: the evaluator prefixes their IDs with the node id and wraps them in a group. */
    fresh?: boolean
    /** Accepts inputs that are not declared (subgraph parameters). */
    open?: boolean
    run(i: Inputs, ctx: Ctx): Record<string, unknown>
}

export const r5 = (v: number) => +v.toFixed(5)
export const v5 = (v: readonly number[]): Vec3 => [r5(v[0]), r5(v[1]), r5(v[2])]
export const rad = (deg: number) => +((deg * Math.PI) / 180).toFixed(6)
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
export const QUARTER = rad(90)
export const empty = (): Geo => ({ parts: [], groups: [] })
export const geo = (...parts: (Part | false | undefined | null)[]): Geo => ({ parts: parts.filter(Boolean) as Part[], groups: [] })
export function join(...items: Geo[]): Geo {
    return { parts: items.flatMap((g) => g.parts), groups: items.flatMap((g) => g.groups) }
}

/** mulberry32 with a string-salted seed. */
export function rng(seed: number, salt = ""): () => number {
    let h = seed >>> 0
    for (let i = 0; i < salt.length; i++) h = Math.imul(h ^ salt.charCodeAt(i), 2654435761)
    let a = h + 0x6d2b79f5
    return () => {
        a = (a + 0x6d2b79f5) | 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}
export const range = (r: () => number, lo: number, hi: number) => lo + (hi - lo) * r()

/** Colour helpers: shade a hex colour; slot numbers pass through unchanged. */
export function shade(c: Color, f: number): Color {
    if (typeof c === "number") return c
    const col = new T.Color(c).multiplyScalar(f)
    return "#" + col.getHexString()
}
export function mix(a: Color, b: string, t: number): Color {
    if (typeof a === "number") return a
    return "#" + new T.Color(a).lerp(new T.Color(b), t).getHexString()
}

// ---------- Part constructors (all values in metres, angles in degrees) ----------

type Extra = Partial<Part>
const rot = (e: { yaw?: number; pitch?: number; roll?: number }) => ({
    ...(e.yaw ? { yaw: rad(e.yaw) } : {}),
    ...(e.pitch ? { pitch: rad(e.pitch) } : {}),
    ...(e.roll ? { roll: rad(e.roll) } : {}),
})
export type Turn = { yaw?: number; pitch?: number; roll?: number }
export const box = (id: string, color: Color, at: number[], size: number[], extra: Extra & Turn = {}): Part => {
    const { yaw, pitch, roll, ...rest } = extra as Extra & Turn
    return { id, type: "box", at: v5(at), size: v5(size.map((s) => Math.max(0.002, s))), color, ...rot({ yaw, pitch, roll }), ...rest } as Part
}
export const rbox = (id: string, color: Color, at: number[], size: number[], radius: number, extra: Extra & Turn = {}): Part => {
    const p = box(id, color, at, size, extra)
    return { ...p, type: "bevel", radius: r5(Math.max(0.002, Math.min(radius, ...size.map((s) => s / 2 - 0.001)))), segments: p.segments ?? 1 }
}
/** Cylinder along y with diameter 2r. */
export const cyl = (id: string, color: Color, at: number[], r: number, h: number, extra: Extra & Turn = {}): Part =>
    ({ ...box(id, color, at, [2 * r, h, 2 * r], extra), type: "cylinder" }) as Part
export const cone = (id: string, color: Color, at: number[], r: number, h: number, extra: Extra & Turn = {}): Part =>
    ({ ...box(id, color, at, [2 * r, h, 2 * r], extra), type: "cone" }) as Part
export const ball = (id: string, color: Color, at: number[], size: number[], extra: Extra & Turn = {}): Part => ({ ...box(id, color, at, size, extra), type: "sphere" }) as Part
/** Straight tube between two points (local path relative to at = from). */
export const tube = (id: string, color: Color, from: number[], to: number[], r: number, extra: Extra = {}): Part =>
    ({ id, type: "link", at: v5(from), path: [[0, 0, 0], v5([to[0] - from[0], to[1] - from[1], to[2] - from[2]])], radius: r5(r), color, ...extra }) as Part
/** Smooth tube through points (absolute coordinates, 2-32 points). */
export const pipePath = (id: string, color: Color, points: number[][], r: number, extra: Extra = {}): Part => {
    const o = points[0]
    return { id, type: "pipe", at: v5(o), path: points.slice(0, 32).map((p) => v5([p[0] - o[0], p[1] - o[1], p[2] - o[2]])), radius: r5(r), color, ...extra } as Part
}
/** Lathe around y from (radius, height) pairs. */
export const lathe = (id: string, color: Color, at: number[], profile: number[][], extra: Extra & Turn = {}): Part => {
    const { yaw, pitch, roll, ...rest } = extra as Extra & Turn
    return { id, type: "lathe", at: v5(at), profile: profile.map(([x, y]) => [r5(Math.max(0, x)), r5(y)] as [number, number]), color, ...rot({ yaw, pitch, roll }), ...rest } as Part
}
/**
 * Upright prism from a top-view outline (x, z offsets from at), height h. The extrusion runs along the part's
 * local z, a pitch of -90° turns it upright: local (u, v) becomes world (x, -z).
 */
export const prism = (id: string, color: Color, at: number[], outline: number[][], h: number, extra: Extra = {}): Part =>
    ({ id, type: "extrude", at: v5(at), profile: outline.map(([x, z]) => [r5(x), r5(-z)] as [number, number]), size: [1, 1, r5(h)], pitch: rad(-90), color, ...extra }) as Part
/** Side-view outline (x, y) extruded along z by depth d, starting at at.z - d/2. */
export const slab = (id: string, color: Color, at: number[], outline: number[][], d: number, extra: Extra = {}): Part =>
    ({ id, type: "extrude", at: v5([at[0], at[1], at[2] - d / 2]), profile: outline.map(([x, y]) => [r5(x), r5(y)] as [number, number]), size: [1, 1, r5(d)], color, ...extra }) as Part

/** Linear repeat (max 24). */
export const rep = (n: number, step: number[]): Extra => (n > 1 ? { repeat: Math.min(24, Math.round(n)), step: v5(step) } : {})
export const mir = (axis: "x" | "y" | "z" = "x", offset = 0): Extra => ({ mirror: true, ...(axis !== "x" ? { mirrorAxis: axis } : {}), ...(offset ? { mirrorOffset: r5(offset) } : {}) })
export const radial = (n: number, center: number[], axis: "x" | "y" | "z" = "y", arc?: number): Extra => ({
    radial: true,
    repeat: Math.max(2, Math.min(24, Math.round(n))),
    radialCenter: v5(center),
    ...(axis !== "y" ? { radialAxis: axis } : {}),
    ...(arc && arc < 360 ? { arc: r5(arc) } : {}),
})

// ---------- Bounds ----------

export type Box3 = { min: Vec3; max: Vec3 }
/**
 * Axis-aligned bounds of parts including repeat, mirror and rotation, without building geometry. Custom shapes
 * (pipe, lathe, extrude) use their path or profile; radial arrays use the swept circle.
 */
export function boundsOf(parts: Part[]): Box3 | undefined {
    const b = new T.Box3()
    const v = new T.Vector3()
    for (const p of parts) {
        const local = new T.Box3()
        const [w, h, d] = (p.size ?? [1, 1, 1]) as Vec3
        if (p.type === "pipe" || p.type === "link") {
            const r = p.radius ?? 0.08
            for (const q of p.path ?? [[0, 0, 0]]) local.expandByPoint(v.set(q[0] * w, q[1] * h, q[2] * d))
            local.expandByScalar(r)
        } else if (p.type === "lathe") {
            const prof = p.profile ?? [[0.5, 0], [0.5, 1]]
            const rmax = Math.max(...prof.map((q) => Math.abs(q[0])))
            local.set(new T.Vector3(-rmax * w, Math.min(...prof.map((q) => q[1])) * h, -rmax * d), new T.Vector3(rmax * w, Math.max(...prof.map((q) => q[1])) * h, rmax * d))
        } else if (p.type === "extrude") {
            const prof = p.profile ?? [[-0.5, 0], [0, 1], [0.5, 0]]
            local.set(new T.Vector3(Math.min(...prof.map((q) => q[0])) * w, Math.min(...prof.map((q) => q[1])) * h, 0), new T.Vector3(Math.max(...prof.map((q) => q[0])) * w, Math.max(...prof.map((q) => q[1])) * h, d))
        } else local.set(new T.Vector3(-w / 2, -h / 2, -d / 2), new T.Vector3(w / 2, h / 2, d / 2))
        if (p.pivot) local.translate(new T.Vector3(-p.pivot[0], -p.pivot[1], -p.pivot[2]))
        const m = new T.Matrix4().makeRotationFromEuler(new T.Euler(p.pitch ?? 0, p.yaw ?? 0, p.roll ?? 0, "YXZ"))
        local.applyMatrix4(m)
        const n = p.repeat ?? 1
        const placed = new T.Box3()
        for (let j = 0; j < n; j++) {
            const piece = local.clone().translate(new T.Vector3(...(p.at as Vec3)))
            if (p.radial) {
                const c = new T.Vector3(...((p.radialCenter ?? [0, 0, 0]) as Vec3))
                const axis = new T.Vector3(...({ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const)[p.radialAxis ?? "y"])
                const sweep = ((p.arc ?? 360) * Math.PI) / 180,
                    t = sweep >= Math.PI * 2 - 1e-6 ? (sweep * j) / n : n > 1 ? (sweep * j) / (n - 1) : 0
                const corners = [piece.min, piece.max].flatMap((a) => [piece.min, piece.max].flatMap((bb) => [piece.min, piece.max].map((c3) => new T.Vector3(a.x, bb.y, c3.z))))
                for (const q of corners) placed.expandByPoint(q.sub(c).applyAxisAngle(axis, t).add(c))
            } else placed.union(piece.translate(new T.Vector3(...((p.step ?? [1.2, 0, 0]) as Vec3)).multiplyScalar(j)))
        }
        b.union(placed)
        if (p.mirror) {
            const k = "xyz".indexOf(p.mirrorAxis ?? "x") as 0 | 1 | 2,
                o = p.mirrorOffset ?? 0
            const lo = placed.min.getComponent(k),
                hi = placed.max.getComponent(k)
            const mirrored = placed.clone()
            mirrored.min.setComponent(k, 2 * o - hi)
            mirrored.max.setComponent(k, 2 * o - lo)
            b.union(mirrored)
        }
    }
    if (b.isEmpty()) return undefined
    return { min: v5(b.min.toArray()), max: v5(b.max.toArray()) }
}

/** A face of a bounding box: the plane coordinate, its outward normal and the two in-plane axes. */
export type Face = "+x" | "-x" | "+y" | "-y" | "+z" | "-z"
export const FACES = ["+z", "-z", "+x", "-x", "+y", "-y"] as const
export function faceFrame(b: Box3, face: Face) {
    const k = "xyz".indexOf(face[1]) as 0 | 1 | 2
    const sign = face[0] === "+" ? 1 : -1
    // In-plane axes: u horizontal where possible, v vertical (or z on top/bottom faces).
    const [u, v] = k === 1 ? [0, 2] : k === 0 ? [2, 1] : [0, 1]
    const plane = sign > 0 ? b.max[k] : b.min[k]
    const centre: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]
    const point = (uu: number, vv: number, out: number): Vec3 => {
        const p: Vec3 = [...centre]
        p[k] = plane + sign * out
        p[u] = uu
        p[v] = vv
        return v5(p)
    }
    /** Size vector from extents along u, v and the normal. */
    const size = (su: number, sv: number, sn: number): Vec3 => {
        const s: Vec3 = [0, 0, 0]
        s[u] = su
        s[v] = sv
        s[k] = sn
        return v5(s)
    }
    const axisVec = (axis: number, len: number): Vec3 => {
        const s: Vec3 = [0, 0, 0]
        s[axis] = len
        return v5(s)
    }
    return { k, u, v, sign, plane, uMin: b.min[u], uMax: b.max[u], vMin: b.min[v], vMax: b.max[v], point, size, axisVec, axes: ["x", "y", "z"] as const }
}
