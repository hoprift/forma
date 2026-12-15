/**
 * Semantic editing over named parts and groups.
 *
 * Selectors (comma-separated union):
 *   wheels | wheel        group names, part names, part types; plural and German forms are understood (räder, beine)
 *   #w1 | w1              exact part or group ID
 *   type:box              all parts of a primitive type
 *   roof*                 glob over IDs and group names
 *   sel                   the session selection
 *   all                   the whole model as one unit
 *
 * A selector resolves to units: a matched group (with everything below it) or a single part. Edits act per unit, so
 * "scale wheels 1.2" grows every wheel in place instead of pushing them apart.
 */
import * as T from "three"
import type { Asset } from "../../catalog"
import { build } from "../../model"
import { partBounds } from "../modeling/bounds"
import { ensureIds, partsInGroup, stripUndefined } from "../core/parts"
import { FormaError } from "../core/errors"
import { hashOf } from "../core/cache"
import { transformParts, type Part, type Vec3 } from "./components"

export type Unit = { kind: "group" | "part"; id: string; parts: string[] }

/** German and plural words agents tend to use, mapped to component or group names. */
const SYNONYMS: Record<string, string> = {
    rad: "wheel",
    räder: "wheel",
    raeder: "wheel",
    reifen: "wheel",
    tires: "wheel",
    tyres: "wheel",
    bein: "legs",
    beine: "legs",
    leg: "legs",
    brett: "planks",
    bretter: "planks",
    boards: "planks",
    dach: "roof",
    dächer: "roof",
    fenster: "window",
    griff: "handle",
    griffe: "handle",
    geländer: "railing",
    gelaender: "railing",
    schraube: "bolts",
    schrauben: "bolts",
    bolt: "bolts",
    pfosten: "post",
    rohr: "tube",
    cyl: "cylinder",
    ball: "sphere",
}
const singular = (w: string) => (w.endsWith("ies") ? w.slice(0, -3) + "y" : w.endsWith("es") && w.length > 4 ? w.slice(0, -2) : w.endsWith("s") ? w.slice(0, -1) : w)
const forms = (w: string) => {
    const l = w.toLowerCase()
    return [...new Set([l, singular(l), SYNONYMS[l], SYNONYMS[singular(l)], l + "s"].filter(Boolean) as string[])]
}
const glob = (pattern: string) => new RegExp("^" + pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i")

/** Resolve a selector into units. Throws NOT_FOUND with the known names when nothing matches. */
export function select(a: Asset, expr: string, selection: string[] = []): Unit[] {
    const b = ensureIds(a)
    const parts = b.parts ?? []
    const groups = b.groups ?? []
    const out = new Map<string, Unit>()
    const groupUnit = (id: string): Unit => ({ kind: "group", id, parts: partsInGroup(b, id) })
    const add = (u: Unit) => {
        if (!out.has(u.kind + ":" + u.id)) out.set(u.kind + ":" + u.id, u)
    }
    const byGroups = (ids: string[]) => {
        // Drop groups whose ancestor is matched too: the ancestor already carries them.
        const set = new Set(ids)
        const parentOf = new Map(groups.map((g) => [g.id, g.parent]))
        const covered = (id: string) => {
            for (let p = parentOf.get(id); p; p = parentOf.get(p)) if (set.has(p)) return true
            return false
        }
        for (const id of ids) if (!covered(id)) add(groupUnit(id))
    }
    for (const raw of expr.split(",").map((s) => s.trim()).filter(Boolean)) {
        const token = raw.replace(/^#/, "")
        const before = out.size
        if (token === "all" || token === "*") {
            add({ kind: "group", id: "*", parts: parts.map((p) => p.id!) })
            continue
        }
        if (token === "sel") {
            if (!selection.length) throw new FormaError("INVALID", "The session has no selection. Use select <selector>.")
            for (const u of select(b, selection.join(","))) add(u)
            continue
        }
        if (token.startsWith("type:")) {
            const ty = forms(token.slice(5))
            for (const p of parts) if (ty.includes(p.type)) add({ kind: "part", id: p.id!, parts: [p.id!] })
        } else if (token.includes("*") || token.includes("?")) {
            const re = glob(token)
            byGroups(groups.filter((g) => re.test(g.id) || re.test(g.name)).map((g) => g.id))
            for (const p of parts) if (re.test(p.id!) && !p.group) add({ kind: "part", id: p.id!, parts: [p.id!] })
        } else {
            const exactGroup = groups.find((g) => g.id === token)
            const exactPart = parts.find((p) => p.id === token)
            if (exactGroup) add(groupUnit(exactGroup.id))
            else if (exactPart) add({ kind: "part", id: exactPart.id!, parts: [exactPart.id!] })
            else {
                const f = forms(token)
                byGroups(groups.filter((g) => f.includes(g.name.toLowerCase())).map((g) => g.id))
                if (out.size === before) for (const p of parts) if (p.name && f.includes(p.name.toLowerCase())) add({ kind: "part", id: p.id!, parts: [p.id!] })
                if (out.size === before) for (const p of parts) if (f.includes(p.type)) add({ kind: "part", id: p.id!, parts: [p.id!] })
                // Instance part suffixes: "spokes" finds w1-spokes and w2-spokes.
                if (out.size === before) for (const p of parts) if (f.some((x) => p.id!.endsWith("-" + x))) add({ kind: "part", id: p.id!, parts: [p.id!] })
            }
        }
        if (out.size === before) {
            const names = [...new Set([...groups.map((g) => g.name.toLowerCase()), ...parts.filter((p) => !p.group).map((p) => p.id!)])].slice(0, 24)
            throw new FormaError("NOT_FOUND", 'Nothing matches "' + raw + '". Known: ' + names.join(" "))
        }
    }
    return [...out.values()].filter((u) => u.parts.length)
}

// ---------- Bounds ----------

const boundsCache = new Map<string, Map<string, T.Box3>>()
/** Part bounds in recipe space, cached by recipe hash (geometry is only rebuilt when the recipe changed). */
export function boundsOf(a: Asset) {
    const key = hashOf(a)
    let hit = boundsCache.get(key)
    if (!hit) {
        const m = build(a)
        try {
            hit = partBounds(m)
        } finally {
            m.geometry.dispose()
            m.material.dispose()
        }
        boundsCache.set(key, hit)
        if (boundsCache.size > 64) boundsCache.delete(boundsCache.keys().next().value!)
    }
    return hit
}
export function unitBox(a: Asset, u: Unit) {
    const b = boundsOf(a)
    const box = new T.Box3()
    for (const id of u.parts) {
        const x = b.get(id)
        if (x) box.union(x)
    }
    if (box.isEmpty()) throw new FormaError("INVALID", "Unit " + u.id + " has no geometry")
    return box
}
const v3 = (v: T.Vector3): Vec3 => [+v.x.toFixed(5), +v.y.toFixed(5), +v.z.toFixed(5)]
export const basePoint = (box: T.Box3): Vec3 => {
    const c = box.getCenter(new T.Vector3())
    return v3(new T.Vector3(c.x, box.min.y, c.z))
}

// ---------- Edits ----------

function mapUnitParts(a: Asset, u: Unit, fn: (parts: Part[]) => Part[]): Asset {
    const b = ensureIds(a)
    const set = new Set(u.parts)
    const chosen = b.parts!.filter((p) => set.has(p.id!))
    const next = fn(chosen)
    const byId = new Map(next.map((p) => [p.id!, p]))
    return { ...b, parts: b.parts!.map((p) => (set.has(p.id!) ? byId.get(p.id!)! : p)) }
}
export function scaleUnits(a: Asset, units: Unit[], factor: number | Vec3, pivot: "base" | "center" = "base") {
    let out = a
    for (const u of units) {
        const box = unitBox(out, u)
        const origin = pivot === "center" ? v3(box.getCenter(new T.Vector3())) : basePoint(box)
        out = mapUnitParts(out, u, (ps) => transformParts(ps, { origin, scale: factor }))
    }
    return out
}
export function moveUnits(a: Asset, units: Unit[], d: Vec3) {
    let out = a
    for (const u of units) out = mapUnitParts(out, u, (ps) => transformParts(ps, { translate: d }))
    return out
}
/** Move each unit so its base point (bottom centre) lands on p. */
export function moveUnitsTo(a: Asset, units: Unit[], p: Vec3) {
    let out = a
    for (const u of units) {
        const bp = basePoint(unitBox(out, u))
        out = mapUnitParts(out, u, (ps) => transformParts(ps, { translate: [p[0] - bp[0], p[1] - bp[1], p[2] - bp[2]] }))
    }
    return out
}
export function turnUnits(a: Asset, units: Unit[], yaw: number) {
    let out = a
    for (const u of units) {
        const c = unitBox(out, u).getCenter(new T.Vector3())
        out = mapUnitParts(out, u, (ps) => transformParts(ps, { origin: [c.x, 0, c.z], yaw }))
    }
    return out
}
export function colorUnits(a: Asset, units: Unit[], color: number | string) {
    let out = a
    for (const u of units) out = mapUnitParts(out, u, (ps) => ps.map((p) => ({ ...p, color })))
    return out
}
export function setUnits(a: Asset, units: Unit[], fields: Record<string, unknown>) {
    let out = a
    for (const u of units) out = mapUnitParts(out, u, (ps) => ps.map((p) => stripUndefined({ ...p, ...fields }) as Part))
    return out
}
/** Remove the units' parts and every group left without parts or child groups. */
export function removeUnits(a: Asset, units: Unit[]) {
    const b = ensureIds(a)
    const gone = new Set(units.flatMap((u) => u.parts))
    const parts = b.parts!.filter((p) => !gone.has(p.id!))
    let groups = b.groups ?? []
    for (let changed = true; changed; ) {
        const used = new Set([...parts.map((p) => p.group), ...groups.map((g) => g.parent)])
        const kept = groups.filter((g) => used.has(g.id))
        changed = kept.length !== groups.length
        groups = kept
    }
    const out: Asset = { ...b, parts }
    if (groups.length) out.groups = groups
    else delete out.groups
    return out
}
export type AlignTarget = { kind: "ground" } | { kind: "on"; box: T.Box3 } | { kind: "axis"; axis: "x" | "y" | "z"; mode: "min" | "center" | "max"; box?: T.Box3 }
export function alignUnits(a: Asset, units: Unit[], target: AlignTarget) {
    let out = a
    const k = { x: 0, y: 1, z: 2 } as const
    const all = target.kind === "axis" && !target.box ? units.reduce((u, x) => u.union(unitBox(a, x)), new T.Box3()) : undefined
    for (const u of units) {
        const box = unitBox(out, u)
        const d: Vec3 = [0, 0, 0]
        if (target.kind === "ground") d[1] = -box.min.y
        else if (target.kind === "on") d[1] = target.box.max.y - box.min.y
        else {
            const ref = target.box ?? all!
            const i = k[target.axis]
            const pick = (b: T.Box3) => (target.mode === "min" ? b.min.getComponent(i) : target.mode === "max" ? b.max.getComponent(i) : b.getCenter(new T.Vector3()).getComponent(i))
            d[i] = pick(ref) - pick(box)
        }
        if (d.some((x) => Math.abs(x) > 1e-6)) out = mapUnitParts(out, u, (ps) => transformParts(ps, { translate: d.map((x) => +x.toFixed(5)) as Vec3 }))
    }
    return out
}
export function mirrorUnits(a: Asset, units: Unit[], axis: "x" | "y" | "z", offset = 0) {
    let out = a
    for (const u of units)
        out = mapUnitParts(out, u, (ps) =>
            ps.map((p) => {
                if (p.mirror) throw new FormaError("INVALID", "Part " + p.id + " is already mirrored")
                return stripUndefined({ ...p, mirror: true, mirrorAxis: axis === "x" ? undefined : axis, mirrorOffset: offset || undefined })
            })
        )
    return out
}
export function arrayUnits(a: Asset, units: Unit[], n: number, step: Vec3) {
    let out = a
    for (const u of units)
        out = mapUnitParts(out, u, (ps) =>
            ps.map((p) => {
                if ((p.repeat ?? 1) > 1) throw new FormaError("INVALID", "Part " + p.id + " already repeats; use set " + p.id + " n=..")
                return { ...p, repeat: n, step }
            })
        )
    return out
}
/** Copy units with fresh IDs, moved by d. Group units keep their structure under a new group ID. */
export function duplicateUnits(a: Asset, units: Unit[], d: Vec3, taken: (id: string) => boolean) {
    let b = ensureIds(a)
    const created: string[] = []
    const fresh = (base: string) => {
        let n = 2
        while (taken(base + n) || b.parts!.some((p) => p.id === base + n) || b.groups?.some((g) => g.id === base + n)) n++
        return (base + n).slice(0, 40)
    }
    for (const u of units) {
        if (u.id === "*") throw new FormaError("INVALID", "Cannot duplicate all")
        const nid = fresh(u.id.replace(/\d+$/, ""))
        const rename = (id: string) => (id === u.id ? nid : id.startsWith(u.id + "-") ? nid + id.slice(u.id.length) : nid + "-" + id).slice(0, 40)
        const set = new Set(u.parts)
        const copies = transformParts(
            b.parts!.filter((p) => set.has(p.id!)),
            { translate: d }
        ).map((p) => ({ ...p, id: rename(p.id!), ...(p.group && u.kind === "group" ? { group: rename(p.group) } : {}) }))
        let groups = b.groups ?? []
        if (u.kind === "group") {
            const inside = new Set([u.id, ...groups.filter((g) => partsInGroup(b, g.id).some((p) => set.has(p))).map((g) => g.id)])
            const copiesG = groups
                .filter((g) => inside.has(g.id) && (g.id === u.id || isBelow(groups, g.id, u.id)))
                .map((g) => ({ ...g, id: rename(g.id), ...(g.id !== u.id && g.parent ? { parent: rename(g.parent) } : {}) }))
            groups = [...groups, ...copiesG]
        }
        b = { ...b, parts: [...b.parts!, ...copies], ...(groups.length ? { groups } : {}) }
        created.push(nid)
    }
    return { asset: b, created }
}
function isBelow(groups: { id: string; parent?: string }[], id: string, ancestor: string) {
    const parentOf = new Map(groups.map((g) => [g.id, g.parent]))
    for (let p = parentOf.get(id); p; p = parentOf.get(p)) if (p === ancestor) return true
    return false
}
