/**
 * Pure recipe operations for parts and groups. Every function returns a new Asset and never mutates its input.
 * Shared by the editor, tests and agents. Geometry-dependent inputs (bounds) are passed in by the caller.
 */
import * as T from "three"
import type { Asset, Group } from "../../catalog"
import { partId, assertAcyclic } from "../../model"
import { groupChainMatrix } from "../geometry/stack"

export type Part = NonNullable<Asset["parts"]>[number]
export type Vec3 = [number, number, number]
export const MAX_PARTS = 48
const clampAxis = (v: number) => Math.max(-500, Math.min(500, +v.toFixed(5)))
const clampSize = (v: number) => Math.max(0.001, Math.min(100, +v.toFixed(5)))
const vec = (v: T.Vector3): Vec3 => [clampAxis(v.x), clampAxis(v.y), clampAxis(v.z)]

/** Materialise stable IDs before structural edits so selection survives reordering. */
export function ensureIds(a: Asset): Asset {
    if (!a.parts || a.parts.every((p) => p.id)) return a
    const used = new Set(a.parts.flatMap((p) => (p.id ? [p.id] : [])))
    return {
        ...a,
        parts: a.parts.map((p, i) => {
            if (p.id) return p
            let id = partId(p, i)
            for (let n = a.parts!.length; used.has(id); n++) id = "p" + n
            used.add(id)
            return { ...p, id }
        }),
    }
}
export function ids(a: Asset) {
    return (a.parts ?? []).map((p, i) => partId(p, i))
}
export function indexOf(a: Asset, id: string) {
    return (a.parts ?? []).findIndex((p, i) => partId(p, i) === id)
}
export function findPart(a: Asset, id: string) {
    const i = indexOf(a, id)
    return i < 0 ? undefined : a.parts![i]
}
export function freshId(a: Asset, prefix = "p") {
    const used = new Set([...ids(a), ...(a.groups ?? []).map((g) => g.id)])
    let n = used.size
    while (used.has(prefix + n)) n++
    return prefix + n
}
function mapParts(a: Asset, sel: Iterable<string>, fn: (p: Part) => Part): Asset {
    const set = new Set(sel)
    const b = ensureIds(a)
    return { ...b, parts: b.parts!.map((p) => (set.has(p.id!) ? fn(p) : p)) }
}

// ---------- Groups and outliner ----------

export function groupAncestors(a: Asset, groupId: string | undefined) {
    const out: Group[] = []
    const byId = new Map((a.groups ?? []).map((g) => [g.id, g]))
    for (let at = groupId ? byId.get(groupId) : undefined; at && !out.includes(at); at = at.parent ? byId.get(at.parent) : undefined) out.push(at)
    return out
}
/** Hidden or locked through the part itself or any ancestor group. */
export function effective(a: Asset, id: string) {
    const p = findPart(a, id)
    if (!p) return { hidden: false, locked: false }
    const chain = groupAncestors(a, p.group)
    return { hidden: !!p.hidden || chain.some((g) => g.hidden), locked: !!p.locked || chain.some((g) => g.locked) }
}
export type TreeNode = { kind: "group"; group: Group; children: TreeNode[] } | { kind: "part"; id: string; part: Part; index: number }
export function tree(a: Asset): TreeNode[] {
    const groups = a.groups ?? []
    const known = new Set(groups.map((g) => g.id))
    const nodes = new Map<string, TreeNode & { kind: "group" }>(groups.map((g) => [g.id, { kind: "group", group: g, children: [] }]))
    const roots: TreeNode[] = []
    const place = (parent: string | undefined, node: TreeNode) => (parent && known.has(parent) ? nodes.get(parent)!.children : roots).push(node)
    for (const g of groups) place(g.parent, nodes.get(g.id)!)
    ;(a.parts ?? []).forEach((part, index) => place(part.group, { kind: "part", id: partId(part, index), part, index }))
    return roots
}
/** All part IDs below a group, including nested groups. */
export function partsInGroup(a: Asset, groupId: string) {
    const out: string[] = []
    const walk = (nodes: TreeNode[]) => {
        for (const n of nodes) n.kind === "part" ? out.push(n.id) : walk(n.children)
    }
    const find = (nodes: TreeNode[]): TreeNode | undefined => {
        for (const n of nodes) {
            if (n.kind === "group" && n.group.id === groupId) return n
            if (n.kind === "group") {
                const hit = find(n.children)
                if (hit) return hit
            }
        }
    }
    const node = find(tree(a))
    if (node?.kind === "group") walk(node.children)
    return out
}
export function createGroup(a: Asset, partIds: string[], name = "Group"): { asset: Asset; id: string } {
    if ((a.groups?.length ?? 0) >= 64) throw Error("Group limit reached (64)")
    const b = ensureIds(a)
    const id = freshId(b, "g")
    const parents = new Set(partIds.map((pid) => findPart(b, pid)?.group))
    const parent = parents.size === 1 ? [...parents][0] : undefined
    const groups = [...(b.groups ?? []), { id, name: name.slice(0, 48), ...(parent ? { parent } : {}) }]
    return { asset: { ...mapParts(b, partIds, (p) => ({ ...p, group: id })), groups }, id }
}
export function ungroup(a: Asset, groupId: string): Asset {
    const g = a.groups?.find((x) => x.id === groupId)
    if (!g) return a
    const b = ensureIds(a)
    const groups = b.groups!.filter((x) => x.id !== groupId).map((x) => (x.parent === groupId ? { ...x, parent: g.parent } : x))
    const parts = b.parts!.map((p) => (p.group === groupId ? { ...p, group: g.parent } : p)).map(stripUndefined)
    return { ...b, parts, groups: groups.length ? groups.map(stripUndefined) : undefined }
}
/** Re-parent a group. Rejects cycles (a group cannot move into its own subtree). */
export function setGroupParent(a: Asset, groupId: string, parent: string | undefined): Asset {
    if (parent === groupId) throw Error("Cyclic group structure")
    const groups = (a.groups ?? []).map((g) => (g.id === groupId ? stripUndefined({ ...g, parent }) : g))
    assertAcyclic(groups)
    return { ...a, groups }
}
export function setPartGroup(a: Asset, partIds: string[], group: string | undefined): Asset {
    if (group && !a.groups?.some((g) => g.id === group)) throw Error("Unknown group")
    return mapParts(a, partIds, (p) => stripUndefined({ ...p, group }))
}
export function updateGroup(a: Asset, groupId: string, attrs: Partial<Omit<Group, "id" | "parent">>): Asset {
    return { ...a, groups: (a.groups ?? []).map((g) => (g.id === groupId ? stripUndefined({ ...g, ...attrs }) : g)) }
}
export function updateParts(a: Asset, partIds: string[], attrs: Partial<Part> | ((p: Part) => Partial<Part>)): Asset {
    return mapParts(a, partIds, (p) => stripUndefined({ ...p, ...(typeof attrs === "function" ? attrs(p) : attrs) }))
}
/** Move parts before the part `before` (or to the end) and optionally into a group. Used by outliner drag and drop. */
export function reorder(a: Asset, moving: string[], before: string | undefined, group?: string | null): Asset {
    const b = ensureIds(a)
    const set = new Set(moving)
    const moved = b.parts!.filter((p) => set.has(p.id!)).map((p) => (group === undefined ? p : stripUndefined({ ...p, group: group ?? undefined })))
    const rest = b.parts!.filter((p) => !set.has(p.id!))
    const at = before ? rest.findIndex((p) => p.id === before) : -1
    rest.splice(at < 0 ? rest.length : at, 0, ...moved)
    return { ...b, parts: rest }
}
export function duplicate(a: Asset, partIds: string[], offset: Vec3 = [0.25, 0, 0.25]): { asset: Asset; ids: string[] } {
    const b = ensureIds(a)
    if (b.parts!.length + partIds.length > MAX_PARTS) throw Error("Part limit reached (" + MAX_PARTS + ")")
    let next: Asset = b
    const created: string[] = []
    for (const pid of partIds) {
        const parts = [...next.parts!]
        const i = parts.findIndex((p) => p.id === pid)
        if (i < 0) continue
        const id = freshId(next)
        const src = parts[i]
        const copy = stripUndefined({
            ...structuredClone(src),
            id,
            name: src.name ? (src.name + " copy").slice(0, 48) : undefined,
            at: src.at.map((v, k) => clampAxis(v + offset[k])) as Vec3,
        })
        parts.splice(i + 1, 0, copy)
        created.push(id)
        next = { ...next, parts }
    }
    return { asset: next, ids: created }
}
export function remove(a: Asset, partIds: string[]): Asset {
    const b = ensureIds(a)
    const set = new Set(partIds)
    const parts = b.parts!.filter((p) => !set.has(p.id!))
    if (!parts.length) throw Error("A model needs at least one part")
    return { ...b, parts, componentIds: componentIdsOf(parts) }
}
export function componentIdsOf(parts: Part[]) {
    const ids = parts.flatMap((p) => (p.origin ? [p.origin] : []))
    return ids.length ? ids : undefined
}

// ---------- Transforms (recipe space) ----------

export function rotationOf(p: Part) {
    return new T.Euler(p.pitch ?? 0, p.yaw ?? 0, p.roll ?? 0, "YXZ")
}
function setRotation(p: Part, q: T.Quaternion): Part {
    const e = new T.Euler().setFromQuaternion(q, "YXZ")
    const r = (v: number) => (Math.abs(v) < 1e-9 ? undefined : +v.toFixed(6))
    return stripUndefined({ ...p, pitch: r(e.x), yaw: r(e.y), roll: r(e.z) })
}
/** Point that stays fixed when the part rotates. at equals this pivot point. */
export function pivotWorld(p: Part) {
    return new T.Vector3(...p.at)
}
/** Group transform of a part's parent chain, or undefined when every ancestor has the identity transform. */
export function parentMatrix(a: Asset, p: Part) {
    if (!p.group) return undefined
    const m = groupChainMatrix(a.groups, p.group)
    return m.equals(new T.Matrix4()) ? undefined : m
}
/** Move parts by a model-space delta. Parts inside transformed groups get the delta in their group's local frame. */
export function translate(a: Asset, partIds: string[], delta: Vec3): Asset {
    return mapParts(a, partIds, (p) => {
        const m = parentMatrix(a, p)
        const d = m ? new T.Vector3(...delta).applyMatrix3(new T.Matrix3().setFromMatrix4(m).invert()).toArray() : delta
        return { ...p, at: p.at.map((v, k) => clampAxis(v + d[k])) as Vec3 }
    })
}
export function setPosition(a: Asset, id: string, at: Vec3): Asset {
    return mapParts(a, [id], (p) => ({ ...p, at: at.map(clampAxis) as Vec3 }))
}
/**
 * Rotate parts by quaternion q around a centre. With individual pivots every part turns around its own at.
 */
export function rotate(a: Asset, partIds: string[], q: T.Quaternion, center?: T.Vector3): Asset {
    return mapParts(a, partIds, (p) => {
        const m = parentMatrix(a, p)
        let local = q,
            c = center
        if (m) {
            // Express the model-space rotation in the group's frame: q' = g^-1 q g, centre mapped into the group.
            const g = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(m))
            local = g.clone().invert().multiply(q).multiply(g)
            c = center?.clone().applyMatrix4(m.clone().invert())
        }
        const at = new T.Vector3(...p.at)
        if (c) at.sub(c).applyQuaternion(local).add(c)
        const rot = new T.Quaternion().setFromEuler(rotationOf(p)).premultiply(local)
        return setRotation({ ...p, at: vec(at) }, rot)
    })
}
export function setRotationEuler(a: Asset, id: string, euler: Vec3): Asset {
    return mapParts(a, [id], (p) => setRotation(p, new T.Quaternion().setFromEuler(new T.Euler(...euler, "YXZ"))))
}
/** Scale size and, for a shared centre, the distance of each part to that centre. */
export function scale(a: Asset, partIds: string[], factor: Vec3, center?: T.Vector3): Asset {
    return mapParts(a, partIds, (p) => {
        const at = new T.Vector3(...p.at)
        if (center)
            at.sub(center)
                .multiply(new T.Vector3(...factor))
                .add(center)
        const size = (p.size ?? [1, 1, 1]).map((v, k) => clampSize(v * factor[k])) as Vec3
        return { ...p, at: vec(at), size }
    })
}
export function setSize(a: Asset, id: string, size: Vec3): Asset {
    return mapParts(a, [id], (p) => ({ ...p, size: size.map(clampSize) as Vec3 }))
}

// ---------- Align, distribute, ground ----------

export type Bounds = Map<string, T.Box3>
const AX = { x: 0, y: 1, z: 2 } as const
export type Axis = keyof typeof AX
/** Align parts by their bounding boxes in recipe space. mode min/center/max on the chosen axis. */
export function align(a: Asset, partIds: string[], axis: Axis, mode: "min" | "center" | "max", bounds: Bounds): Asset {
    const boxes = partIds.map((id) => bounds.get(id)).filter((b): b is T.Box3 => !!b)
    if (boxes.length < 2) return a
    const k = AX[axis]
    const all = boxes.reduce((u, b) => u.union(b), new T.Box3())
    const target = mode === "min" ? all.min.getComponent(k) : mode === "max" ? all.max.getComponent(k) : all.getCenter(new T.Vector3()).getComponent(k)
    return mapParts(a, partIds, (p) => {
        const b = bounds.get(p.id!)
        if (!b) return p
        const v = mode === "min" ? b.min.getComponent(k) : mode === "max" ? b.max.getComponent(k) : b.getCenter(new T.Vector3()).getComponent(k)
        const at = [...p.at] as Vec3
        at[k] = clampAxis(at[k] + target - v)
        return { ...p, at }
    })
}
/** Equal gaps between neighbouring boxes along an axis. The two outer parts stay in place. */
export function distribute(a: Asset, partIds: string[], axis: Axis, bounds: Bounds): Asset {
    const k = AX[axis]
    const items = partIds
        .flatMap((id) => (bounds.get(id) ? [{ id, b: bounds.get(id)! }] : []))
        .sort((x, y) => x.b.min.getComponent(k) - y.b.min.getComponent(k))
    if (items.length < 3) return a
    const total = items.reduce((n, i) => n + i.b.max.getComponent(k) - i.b.min.getComponent(k), 0)
    const span = items.at(-1)!.b.max.getComponent(k) - items[0].b.min.getComponent(k)
    const gap = (span - total) / (items.length - 1)
    const shift = new Map<string, number>()
    let cursor = items[0].b.min.getComponent(k)
    for (const { id, b } of items) {
        shift.set(id, cursor - b.min.getComponent(k))
        cursor += b.max.getComponent(k) - b.min.getComponent(k) + gap
    }
    return mapParts(a, partIds, (p) => {
        const at = [...p.at] as Vec3
        at[k] = clampAxis(at[k] + (shift.get(p.id!) ?? 0))
        return { ...p, at }
    })
}
export function dropToGround(a: Asset, partIds: string[], bounds: Bounds, ground = 0): Asset {
    return mapParts(a, partIds, (p) => {
        const b = bounds.get(p.id!)
        if (!b) return p
        const at = [...p.at] as Vec3
        at[1] = clampAxis(at[1] + ground - b.min.y)
        return { ...p, at }
    })
}

// ---------- Pivot ----------

/** Move the pivot to `point` (recipe space) without moving the geometry. */
export function setPivot(a: Asset, id: string, point: T.Vector3): Asset {
    return mapParts(a, [id], (p) => {
        const r = new T.Quaternion().setFromEuler(rotationOf(p))
        const old = new T.Vector3(...(p.pivot ?? [0, 0, 0]))
        const next = old.clone().add(
            point
                .clone()
                .sub(new T.Vector3(...p.at))
                .applyQuaternion(r.invert())
        )
        const zero = next.lengthSq() < 1e-14
        return stripUndefined({ ...p, at: vec(point), pivot: zero ? undefined : vec(next) })
    })
}

// ---------- Modifiers ----------

const rad = (deg: number) => (deg * Math.PI) / 180
/** Per-copy placement of a part exactly as build() lays it out. */
export function copies(p: Part): { at: Vec3; q: T.Quaternion; mirrored: boolean }[] {
    const out: { at: Vec3; q: T.Quaternion; mirrored: boolean }[] = []
    const count = p.repeat ?? 1
    const r = new T.Quaternion().setFromEuler(rotationOf(p))
    const pivot = new T.Vector3(...(p.pivot ?? [0, 0, 0]))
    for (let j = 0; j < count; j++) {
        // Geometry origin position (before pivot compensation) and rotation of copy j.
        let pos = new T.Vector3(...p.at).sub(pivot.clone().applyQuaternion(r))
        let q = r.clone()
        if (p.radial) {
            const sweep = rad(p.arc ?? 360),
                t = sweep >= Math.PI * 2 - 1e-6 ? (sweep * j) / count : count > 1 ? (sweep * j) / (count - 1) : 0
            const axis = new T.Vector3(...({ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const)[p.radialAxis ?? "y"])
            const turn = new T.Quaternion().setFromAxisAngle(axis, t)
            const centre = new T.Vector3(...(p.radialCenter ?? [0, 0, 0]))
            pos.sub(centre).applyQuaternion(turn).add(centre)
            q = turn.multiply(q)
        } else pos.addScaledVector(new T.Vector3(...(p.step ?? [1.2, 0, 0])), j)
        // Convert back to an at value for the same pivot.
        out.push({ at: vec(pos.clone().add(pivot.clone().applyQuaternion(q))), q, mirrored: false })
    }
    return out
}
/** Shapes that stay identical under a reflection of their local X axis. Only these can bake a mirror into a plain part. */
export const mirrorBakeable = new Set(["box", "bevel", "cylinder", "cone", "sphere", "lathe"])
/** Bake repeat/radial copies into independent parts. Linked editing ends here. */
export function applyArray(a: Asset, id: string): { asset: Asset; ids: string[] } {
    const b = ensureIds(a)
    const i = indexOf(b, id)
    if (i < 0) throw Error("Unknown part")
    const p = b.parts![i]
    const list = copies(p)
    if (list.length < 2) return { asset: b, ids: [id] }
    if (b.parts!.length - 1 + list.length > MAX_PARTS) throw Error("Part limit reached (" + MAX_PARTS + ")")
    let tmp: Asset = b
    const created: Part[] = list.map((c, j) => {
        const nid = j === 0 ? id : freshId(tmp)
        const part = setRotation(
            stripUndefined({
                ...p,
                id: nid,
                at: c.at,
                repeat: undefined,
                step: undefined,
                radial: undefined,
                radialAxis: undefined,
                radialCenter: undefined,
                arc: undefined,
                name: p.name && j ? p.name + " " + (j + 1) : p.name,
            }),
            c.q
        )
        tmp = { ...tmp, parts: [...tmp.parts!, part] }
        return part
    })
    const parts = [...b.parts!]
    parts.splice(i, 1, ...created)
    return { asset: { ...b, parts }, ids: created.map((c) => c.id!) }
}
/** Bake the mirrored copy into a second, independent part. */
export function applyMirror(a: Asset, id: string): { asset: Asset; ids: string[] } {
    const b = ensureIds(a)
    const i = indexOf(b, id)
    const p = b.parts![i]
    if (!p?.mirror) return { asset: b, ids: [id] }
    if (!mirrorBakeable.has(p.type) || p.snapshot) throw Error("Mirror cannot be baked for " + p.type + ". Keep it as a linked mirror.")
    if (b.parts!.length + 1 > MAX_PARTS) throw Error("Part limit reached (" + MAX_PARTS + ")")
    const k = AX[p.mirrorAxis ?? "x"]
    const M = new T.Matrix4().makeScale(...([0, 1, 2].map((j) => (j === k ? -1 : 1)) as Vec3))
    const L = new T.Matrix4().makeScale(-1, 1, 1)
    const R = new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().setFromEuler(rotationOf(p)))
    const R2 = M.clone().multiply(R).multiply(L)
    const at = new T.Vector3(...p.at).applyMatrix4(M)
    at.setComponent(k, at.getComponent(k) + 2 * (p.mirrorOffset ?? 0))
    const pivot = p.pivot ? ([-p.pivot[0], p.pivot[1], p.pivot[2]] as Vec3) : undefined
    const base = stripUndefined({ ...p, mirror: undefined, mirrorAxis: undefined, mirrorOffset: undefined })
    const nid = freshId(b)
    const copy = setRotation(
        stripUndefined({ ...base, id: nid, at: vec(at), pivot, name: p.name ? (p.name + " mirror").slice(0, 48) : undefined }),
        new T.Quaternion().setFromRotationMatrix(R2)
    )
    const parts = [...b.parts!]
    parts.splice(i, 1, base, copy)
    return { asset: { ...b, parts }, ids: [id, nid] }
}
export const bevelSupported = new Set(["box", "bevel"])
/** Low-poly bevel. Boxes become rounded boxes, radius is clamped below half of the shortest side. */
export function bevel(a: Asset, partIds: string[], radius: number, segments: number): { asset: Asset; skipped: string[] } {
    const skipped: string[] = []
    const next = mapParts(a, partIds, (p) => {
        if (!bevelSupported.has(p.type) || p.snapshot) {
            skipped.push(p.id!)
            return p
        }
        const size = p.size ?? [1, 1, 1]
        const r = Math.max(0.001, Math.min(radius, Math.min(...size) / 2 - 0.0005))
        return { ...p, type: "bevel", radius: +r.toFixed(4), segments: Math.max(1, Math.min(6, Math.round(segments))) }
    })
    return { asset: next, skipped }
}

export function stripUndefined<O extends object>(o: O): O {
    for (const k of Object.keys(o) as (keyof O)[]) if (o[k] === undefined) delete o[k]
    return o
}
