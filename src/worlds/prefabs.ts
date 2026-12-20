import { z } from "zod"
import {
    sid,
    recipe,
    group,
    prop,
    block,
    editableMesh,
    collider,
    material,
    matName,
    nextId,
    usedIds,
    parseWorld,
    type World,
    type Vec3,
} from "./schema"

type Parts = z.infer<typeof recipe>
type Link = NonNullable<World["prefabLinks"]>[string]
type Slot = Link["slots"][number]
type Item = Record<string, unknown>
const parsers = { groups: group, props: prop, blocks: block, meshes: editableMesh, colliders: collider }
const collections = Object.keys(parsers) as Slot["coll"][]
const safe = (name: string) => {
    if (Object.hasOwn(Object.prototype, name)) throw Error("Reserved prefab name")
    return sid.parse(name)
}
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
export const bundleSchema = z.object({
    name: sid,
    recipes: z.record(sid, recipe),
    variants: z.record(sid, sid),
    materials: z.record(matName, material),
})
export type Bundle = z.infer<typeof bundleSchema>
export function partsFor(w: World, name: string, stack: string[] = []): Parts {
    safe(name)
    if (stack.includes(name) || stack.length >= 12) throw Error("Circular or deep recipe: " + [...stack, name].join(" / "))
    const base = w.variants?.[name]
    const parts = w.recipes?.[name]
    if (!Array.isArray(parts) && !base) throw Error("Unknown recipe " + name)
    const keyed = new Map((base ? partsFor(w, base, [...stack, name]) : []).map((p) => [p.key!, p]))
    const used = new Set<string>()
    for (const [i, p] of (parts ?? []).entries()) {
        const key = p.key ?? "slot" + i
        if (used.has(key)) throw Error("Duplicate prefab slot " + key)
        used.add(key)
        keyed.set(key, { ...p, key })
    }
    return [...keyed.values()]
}
export function checkGraph(w: World, name: string, chain: string[] = []): number {
    if (chain.includes(name) || chain.length >= 12) throw Error("Circular or deep recipe: " + [...chain, name].join(" / "))
    let n = 1
    for (const { content: c } of partsFor(w, name)) {
        n += c.type === "recipe" ? checkGraph(w, c.name, [...chain, name]) : 1
        if (n > 4096) throw Error("Recipe exceeds 4096 elements")
    }
    return n
}
export function prefabBundle(w: World, name: string): Bundle {
    checkGraph(w, name)
    const bundle: Bundle = { name, recipes: {}, variants: {}, materials: {} }
    function gather(key: string) {
        if (Object.hasOwn(bundle.recipes, key) || Object.hasOwn(bundle.variants, key)) return
        const base = w.variants?.[key]
        if (base) {
            bundle.variants[key] = base
            gather(base)
        }
        const parts = w.recipes?.[key]
        if (!parts) return
        bundle.recipes[key] = parts
        for (const { content: c } of parts) {
            if (c.type === "recipe") gather(c.name)
            const m = c.type === "member" ? c.item.material : "material" in c ? c.material : undefined
            if (typeof m === "string" && Object.hasOwn(w.materials, m)) bundle.materials[m] = w.materials[m]
        }
    }
    gather(name)
    return bundle
}
export function importBundle(input: World, b: Bundle, revision: number, replace = false) {
    const w = structuredClone(input)
    checkGraph({ ...w, recipes: b.recipes, variants: b.variants }, b.name)
    for (const [current, incoming] of [
        [w.recipes ?? {}, b.recipes],
        [w.variants ?? {}, b.variants],
        [w.materials, b.materials],
    ] as [Item, Item][]) {
        for (const [key, value] of Object.entries(incoming)) {
            safe(key)
            if (!replace && Object.hasOwn(current, key) && !equal(current[key], value)) throw Error("Local definition differs: " + key)
        }
    }
    w.recipes = { ...w.recipes, ...b.recipes }
    w.variants = { ...w.variants, ...b.variants }
    if (replace) for (const key of Object.keys(b.recipes)) if (!b.variants[key]) delete w.variants[key]
    Object.assign(w.materials, b.materials)
    w.prefabSources = { ...w.prefabSources, [b.name]: revision }
    refresh(w)
    return parseWorld(w)
}
function values(w: World, k: Slot["coll"]) {
    return w[k] as unknown as (Item & { id: string })[]
}
function delta(slot: Slot, el: Item) {
    return Object.fromEntries(
        [...new Set([...Object.keys(slot.base), ...Object.keys(el)])].filter((k) => k !== "id" && !equal(slot.base[k], el[k])).map((k) => [k, el[k]])
    )
}
export function overrides(w: World, root: string) {
    const link = w.prefabLinks?.[root]
    if (!link) return []
    return link.slots.flatMap((s) => {
        const current = values(w, s.coll).find((e) => e.id === s.id)
        const fields = current ? Object.keys(delta(s, current)) : ["removed"]
        return fields.length ? [{ id: s.id, path: s.path, fields }] : []
    })
}
function rebuild(w: World, root: string, link: Link, ids: Set<string>, reset = false) {
    const prior = new Map(link.slots.map((s) => [s.path, s]))
    const slots: Slot[] = []
    const local = new Map<string, string>()
    const objects = new Map(collections.flatMap((k) => values(w, k).map((o) => [o.id, o] as const)))
    function append(path: string, coll: Slot["coll"], fields: Item) {
        const old = prior.get(path)
        if (old && old.coll !== coll) throw Error("Prefab type changed at " + path + ". Use a new part key.")
        prior.delete(path)
        const id = old?.id ?? nextId(ids, "pf" + ids.size + "_")
        const base = parsers[coll].parse({ ...fields, id })
        slots.push({ id, path, coll, base })
        local.set(path, id)
        const current = objects.get(id)
        if (old && !current && !reset) return id
        if (current && old) {
            const patch = reset ? {} : delta(old, current)
            const fresh = parsers[coll].parse({ ...base, ...patch })
            for (const key of Object.keys(current)) delete current[key]
            Object.assign(current, fresh)
        } else values(w, coll).push(structuredClone(base))
        return id
    }
    function expand(name: string, parent: string, prefix: string) {
        for (const { key, at, yaw, content: c } of partsFor(w, name)) {
            const path = prefix + key,
                common = { position: at, yaw, parent }
            if (c.type === "recipe") expand(c.name, append(path, "groups", { ...common, name: c.name }), path + "/")
            else if (c.type === "member") {
                const group = c.parentKey ? local.get(prefix + c.parentKey) : parent
                if (!group) throw Error("Missing parent in prefab " + name)
                const item = { ...c.item, ...common, parent: group }
                append(path, c.coll, item)
            } else if (c.type === "block") append(path, "blocks", { ...common, ...c })
            else if (c.type === "kit") append(path, "props", { ...common, kit: c.kit, material: c.material })
            else append(path, "props", { ...common, ref: { asset: c.asset, revision: c.revision, mode: "pinned" }, ...(c.smart && {smart:c.smart}) })
        }
    }
    expand(link.recipe, root, "")
    for (const s of prior.values()) {
        const current = objects.get(s.id)
        if (!current) continue
        if (!reset && Object.keys(delta(s, current)).length) throw Error("Part " + s.id + " has local overrides. Reset or detach before removing.")
        if (collections.some((k) => values(w, k).some((o) => o.parent === s.id && ![...prior.values()].some((p) => p.id === o.id))))
            throw Error("Prefab group still has children")
        const arr = values(w, s.coll)
        arr.splice(arr.indexOf(current), 1)
    }
    link.slots = slots
}
export function placeLinked(w: World, name: string, position: Vec3, yaw: number, ids: Set<string>) {
    const id = nextId(ids, "instance" + ids.size + "_")
    w.groups.push(group.parse({ id, name, position, yaw }))
    const link: Link = { recipe: name, slots: [] }
    rebuild(w, id, link, ids)
    ;(w.prefabLinks ??= {})[id] = link
    return id
}
export function refresh(w: World, root?: string, reset = false) {
    for (const name of new Set([...Object.keys(w.recipes ?? {}), ...Object.keys(w.variants ?? {})])) checkGraph(w, name)
    const ids = usedIds(w)
    if (root && !w.prefabLinks?.[root]) throw Error("Select a linked root group")
    for (const [id, link] of Object.entries(w.prefabLinks ?? {})) {
        if (root && root !== id) continue
        if (!w.groups.some((g) => g.id === id)) {
            delete w.prefabLinks![id]
            continue
        }
        checkGraph(w, link.recipe)
        rebuild(w, id, link, ids, reset)
    }
}
export function captureGroup(w: World, id: string, name: string) {
    safe(name)
    if (!w.groups.some((g) => g.id === id)) throw Error("Select a group")
    const parts: Parts = []
    function visit(parent: string) {
        for (const coll of collections)
            for (const el of values(w, coll)) {
                if (el.parent !== parent) continue
                const { position, yaw, id: key, parent: _, import: source, room, ground, ...item } = el
                if (coll === "props" && item.ref && (item.ref as { mode: string }).mode !== "pinned") throw Error("Pin library assets first")
                if (coll === "colliders" && item.for) throw Error("Detach external collider associations first")
                parts.push({
                    key,
                    at: position as Vec3,
                    yaw: yaw as number,
                    content: { type: "member", coll, parentKey: parent === id ? undefined : parent, item },
                })
                if (coll === "groups") visit(key)
            }
    }
    visit(id)
    ;(w.recipes ??= {})[name] = recipe.parse(parts)
    refresh(w)
}
