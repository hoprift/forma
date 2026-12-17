/**
 * World analysis for agents and the editor: element bounds, regions, compact outlines, reachability and validation
 * (collisions, scale against the player reference, reachability and performance budget).
 */
import { Vector3 } from "three"
import { FURNITURE_DEFS } from "./furniture"
import { planBatches, type BatchPlan } from "./batch"
import { compile, solidBounds, solidTriangles, buildingTop, type Compiled, type CompileOptions, type Solid } from "./kit"
import { neighbours } from "./generate"
import { OPPOSITE, SIDES, mm, sideLine, type Collection, type Room, type Side, type Vec2, type Vec3, type World } from "./schema"
import { TransformResolver, decompose, hierarchyIssues, isMirrored, maxScale, minScale, scaleVec, transformedBounds, SHEAR_TOLERANCE } from "./transform"
import { meshDataBounds, meshTriangles } from "./meshdata"

export type Box3 = { min: Vec3; max: Vec3 }
const r2 = (v: number) => Math.round(v * 100) / 100
const fmt = (v: number) => String(r2(v))

/** World-space bounds of every element, keyed by "<collection>:<id>". */
export function elementBounds(w: World, opts: CompileOptions = {}): Map<string, Box3> {
    const out = new Map<string, Box3>()
    const grow = (key: string, b: Box3) => {
        const cur = out.get(key)
        if (!cur) out.set(key, { min: [...b.min], max: [...b.max] })
        else for (let i = 0; i < 3; i++) (cur.min[i] = Math.min(cur.min[i], b.min[i])), (cur.max[i] = Math.max(cur.max[i], b.max[i]))
    }
    const slab = w.settings.slab
    for (const r of w.rooms) grow("rooms:" + r.id, { min: [r.min[0], r.y - slab, r.min[1]], max: [r.min[0] + r.size[0], r.y + r.height, r.min[1] + r.size[1]] })
    for (const b of w.buildings) grow("buildings:" + b.id, { min: [b.min[0], b.y - slab, b.min[1]], max: [b.min[0] + b.size[0], buildingTop(b) + 1, b.min[1] + b.size[1]] })
    const c = compile(w, { ...opts, ground: false })
    const coll = new Map<string, Collection>()
    for (const m of w.modules) coll.set(m.id, "modules")
    for (const b of w.blocks) coll.set(b.id, "blocks")
    for (const p of w.props) coll.set(p.id, "props")
    for (const s of c.solids) {
        const k = coll.get(s.src)
        if (k) grow(k + ":" + s.src, solidBounds(s))
    }
    const tr = new TransformResolver(w.groups)
    for (const p of w.props)
        if (!p.kit) {
            const b = opts.boundsOf?.(p)
            const box: Box3 = b
                ? transformedBounds(b.min, b.max, tr.world(p))
                : { min: [p.position[0] - 0.5, p.position[1], p.position[2] - 0.5], max: [p.position[0] + 0.5, p.position[1] + 1, p.position[2] + 0.5] }
            grow("props:" + p.id, box)
        }
    for (const m of w.meshes) {
        const b = meshDataBounds(m.data)
        grow("meshes:" + m.id, transformedBounds(b.min, b.max, tr.world(m)))
    }
    for (const m of w.markers) {
        const s = m.size ?? [0.6, 1.8, 0.6]
        grow("markers:" + m.id, { min: [m.position[0] - s[0] / 2, m.position[1], m.position[2] - s[2] / 2], max: [m.position[0] + s[0] / 2, m.position[1] + s[1], m.position[2] + s[2] / 2] })
    }
    for (const k of w.colliders) grow("colliders:" + k.id, { min: [k.position[0] - k.size[0] / 2, k.position[1] - k.size[1] / 2, k.position[2] - k.size[2] / 2], max: [k.position[0] + k.size[0] / 2, k.position[1] + k.size[1] / 2, k.position[2] + k.size[2] / 2] })
    return out
}
export function worldBounds(w: World, opts: CompileOptions = {}): Box3 | undefined {
    let b: Box3 | undefined
    for (const x of elementBounds(w, opts).values()) {
        if (!b) b = { min: [...x.min], max: [...x.max] }
        else for (let i = 0; i < 3; i++) (b.min[i] = Math.min(b.min[i], x.min[i])), (b.max[i] = Math.max(b.max[i], x.max[i]))
    }
    return b
}

// ---------- Regions ----------
export type Region = { min?: Vec2; max?: Vec2; levels?: [number, number]; rooms?: string[]; buildings?: string[]; ids?: string[] }
/** Element keys ("rooms:r1", ...) inside a region. Rooms/buildings select their rooms, openings and contents. */
export function regionKeys(w: World, region: Region, opts: CompileOptions = {}): Set<string> {
    const bounds = elementBounds(w, opts)
    const keys = new Set<string>()
    const roomSet = new Set(region.rooms ?? [])
    for (const b of region.buildings ?? []) {
        keys.add("buildings:" + b)
        for (const r of w.rooms) if (r.building === b) roomSet.add(r.id)
        for (const m of w.modules) if (m.building === b) keys.add("modules:" + m.id)
    }
    for (const id of roomSet) keys.add("rooms:" + id)
    for (const p of w.props) if (p.room && roomSet.has(p.room)) keys.add("props:" + p.id)
    for (const m of w.markers) if (m.room && roomSet.has(m.room)) keys.add("markers:" + m.id)
    for (const id of region.ids ?? []) for (const k of bounds.keys()) if (k.endsWith(":" + id)) keys.add(k)
    if (region.min && region.max) {
        const [x0, z0] = region.min,
            [x1, z1] = region.max
        for (const [k, b] of bounds) {
            if (b.max[0] < x0 || b.min[0] > x1 || b.max[2] < z0 || b.min[2] > z1) continue
            if (region.levels) {
                const lv = levelOf(w, k)
                if (lv !== undefined && (lv < region.levels[0] || lv > region.levels[1])) continue
            }
            keys.add(k)
        }
    } else if (region.levels && !roomSet.size && !region.ids?.length)
        for (const k of bounds.keys()) {
            const lv = levelOf(w, k)
            if (lv !== undefined && lv >= region.levels[0] && lv <= region.levels[1]) keys.add(k)
        }
    return keys
}
function levelOf(w: World, key: string): number | undefined {
    const [c, id] = key.split(":") as [Collection, string]
    const e = (w[c] as { id: string; level?: number; room?: string }[]).find((x) => x.id === id)
    if (!e) return undefined
    if (e.level !== undefined) return e.level
    if (e.room) return w.rooms.find((r) => r.id === e.room)?.level
    return c === "buildings" ? undefined : 0
}
/** A world with only the elements of a region (for compact reads and previews). */
export function slice(w: World, keys: Set<string>): World {
    const keep = <T extends { id: string }>(c: Collection, list: T[]) => list.filter((x) => keys.has(c + ":" + x.id))
    return {
        ...w,
        buildings: keep("buildings", w.buildings),
        rooms: keep("rooms", w.rooms),
        modules: keep("modules", w.modules),
        blocks: keep("blocks", w.blocks),
        props: keep("props", w.props),
        markers: keep("markers", w.markers),
        colliders: keep("colliders", w.colliders),
        connections: w.connections.filter((c) => keys.has("rooms:" + c.a) || keys.has("rooms:" + c.b) || keys.has("buildings:" + c.a) || keys.has("buildings:" + c.b)),
    }
}

// ---------- Reachability ----------
export type Graph = { nodes: string[]; edges: { a: string; b: string; via: string; kind: string; at: Vec3 }[] }
const OUT = "outside"
const inRoom = (r: Room, p: Vec3, tol = 0.05) =>
    p[0] >= r.min[0] - tol && p[0] <= r.min[0] + r.size[0] + tol && p[2] >= r.min[1] - tol && p[2] <= r.min[1] + r.size[1] + tol && p[1] >= r.y - 0.6 && p[1] <= r.y + r.height - 0.2
/** Room (or "outside") that contains a feet position. */
export function roomAt(w: World, p: Vec3): string {
    const hits = w.rooms.filter((r) => inRoom(r, p, 0))
    if (!hits.length) return w.rooms.find((r) => inRoom(r, p))?.id ?? OUT
    return hits.sort((a, b) => Math.abs(p[1] - a.y) - Math.abs(p[1] - b.y))[0].id
}
/** Navigation graph between rooms through doors, arches and stairs. "outside" is the ground around everything. */
export function navGraph(w: World): Graph {
    const edges: Graph["edges"] = []
    const minDoor = 2 * w.settings.player.radius + 0.1
    const headroom = w.settings.player.height
    for (const r of w.rooms)
        for (const side of SIDES) {
            const l = sideLine(r, side)
            const ns = neighbours(w, r, side)
            const openSide = r.open.includes(side)
            for (const o of r.openings.filter((x) => x.side === side && x.kind !== "window")) {
                if (o.width < minDoor || o.height < headroom || o.sill > w.settings.player.step) continue
                const pos = l.a + o.at
                const at: Vec3 = l.along === "x" ? [mm(pos), r.y, l.fixed] : [l.fixed, r.y, mm(pos)]
                const other = ns.find((n) => pos > n.a && pos < n.b)
                if (other) edges.push({ a: r.id, b: other.room.id, via: r.id + ":" + o.id, kind: o.kind, at })
                else if (r.y - (w.settings.player.step + 0.05) <= 0.3) edges.push({ a: r.id, b: OUT, via: r.id + ":" + o.id, kind: o.kind, at })
            }
            if (openSide)
                for (const n of ns) {
                    const pos = (n.a + n.b) / 2
                    edges.push({ a: r.id, b: n.room.id, via: r.id + ":open_" + side, kind: "open", at: l.along === "x" ? [mm(pos), r.y, l.fixed] : [l.fixed, r.y, mm(pos)] })
                }
            // Open sides towards the outside on ground level.
            if (openSide && !ns.length && r.y <= 0.5) edges.push({ a: r.id, b: OUT, via: r.id + ":open_" + side, kind: "open", at: l.along === "x" ? [mm((l.a + l.b) / 2), r.y, l.fixed] : [l.fixed, r.y, mm((l.a + l.b) / 2)] })
        }
    const tr = new TransformResolver(w.groups)
    const flights = [
        ...w.modules.filter(m => m.kind === "stairs" || m.kind === "ramp"),
        ...w.blocks.filter(b => b.shape === "stairs" || b.shape === "ramp"),
    ]
    for (const f of flights) {
        const matrix = tr.world(f)
        const point = (y: number, z: number) => new Vector3(0, y, z).applyMatrix4(matrix).toArray() as Vec3
        const bottom = point(0, f.size[2] / 2 + 0.3)
        const top = point(f.size[1], -f.size[2] / 2 - 0.3)
        const a = roomAt(w, bottom),
            b = roomAt(w, top)
        if (a !== b) edges.push({ a, b, via: f.id, kind: "stairs", at: point(0, 0).map(mm) as Vec3 })
    }
    return { nodes: [OUT, ...w.rooms.map((r) => r.id)], edges }
}
export function reachable(w: World, from: string, g = navGraph(w)): Set<string> {
    const adj = new Map<string, string[]>()
    for (const e of g.edges) {
        adj.set(e.a, [...(adj.get(e.a) ?? []), e.b])
        adj.set(e.b, [...(adj.get(e.b) ?? []), e.a])
    }
    const seen = new Set([from])
    const queue = [from]
    while (queue.length) for (const n of adj.get(queue.shift()!) ?? []) if (!seen.has(n)) seen.add(n), queue.push(n)
    return seen
}

// ---------- Outline ----------
export type OutlineOptions = { region?: Region; detail?: boolean; limit?: number; boundsOf?: CompileOptions["boundsOf"] }
/**
 * Compact text-like overview. Rooms are one string each: "id fn L<level> @x,z WxD h<height> >neighbour,... w<windows> p<props>".
 */
export function outline(w: World, opts: OutlineOptions = {}) {
    const limit = opts.limit ?? 400
    const keys = opts.region ? regionKeys(w, opts.region, { boundsOf: opts.boundsOf }) : undefined
    const sel = keys ? slice(w, keys) : w
    const g = navGraph(w)
    const links = new Map<string, Set<string>>()
    for (const e of g.edges) {
        if (!links.has(e.a)) links.set(e.a, new Set())
        if (!links.has(e.b)) links.set(e.b, new Set())
        links.get(e.a)!.add(e.kind === "stairs" ? "^" + e.b : e.b === OUT ? "out" : e.b)
        links.get(e.b)!.add(e.kind === "stairs" ? "^" + e.a : e.a === OUT ? "out" : e.a)
    }
    const propCount = new Map<string, number>()
    for (const p of w.props) if (p.room) propCount.set(p.room, (propCount.get(p.room) ?? 0) + 1)
    const b = worldBounds(sel, { boundsOf: opts.boundsOf })
    const rooms = sel.rooms.slice(0, limit).map((r) => {
        const windows = r.openings.filter((o) => o.kind === "window").length
        const parts = [r.id, r.fn, "L" + r.level, "@" + fmt(r.min[0]) + "," + fmt(r.min[1]), fmt(r.size[0]) + "x" + fmt(r.size[1])]
        if (opts.detail) parts.push("y" + fmt(r.y), "h" + fmt(r.height))
        const l = [...(links.get(r.id) ?? [])]
        if (l.length) parts.push(">" + l.join(","))
        if (windows) parts.push("w" + windows)
        if (propCount.get(r.id)) parts.push("p" + propCount.get(r.id))
        if (r.name && opts.detail) parts.push('"' + r.name + '"')
        return parts.join(" ")
    })
    const reach = reachable(w, spawnNode(w), g)
    return {
        id: w.id,
        revision: w.revision,
        name: w.name,
        ...(b ? { bounds: [b.min[0], b.min[2], b.max[0], b.max[2]].map(r2), height: r2(b.max[1]) } : {}),
        counts: { buildings: sel.buildings.length, rooms: sel.rooms.length, modules: sel.modules.length, blocks: sel.blocks.length, props: sel.props.length, markers: sel.markers.length, colliders: sel.colliders.length },
        buildings: sel.buildings.map((x) => [x.id, x.type, fmt(x.size[0]) + "x" + fmt(x.size[1]), x.storeys + "F", x.roof.type, "@" + fmt(x.min[0]) + "," + fmt(x.min[1])].join(" ")),
        rooms,
        ...(sel.rooms.length > limit ? { roomsTruncated: sel.rooms.length - limit } : {}),
        markers: sel.markers.slice(0, limit).map((m) => [m.id, m.kind, "@" + m.position.map(fmt).join(","), m.room ?? roomAt(w, m.position)].join(" ")),
        ...(opts.detail
            ? {
                  modules: sel.modules.slice(0, limit).map((m) => [m.id, m.kind, "@" + m.position.map(fmt).join(","), m.size.map(fmt).join("x"), "yaw" + fmt(m.yaw)].join(" ")),
                  blocks: sel.blocks.slice(0, limit).map((k) => [k.id, k.shape, "@" + k.position.map(fmt).join(","), k.size.map(fmt).join("x"), k.material].join(" ")),
                  props: sel.props.slice(0, limit).map((p) => [p.id, p.kit ?? p.ref!.asset, "@" + p.position.map(fmt).join(","), p.room ?? ""].join(" ").trim()),
              }
            : {}),
        unreachable: w.rooms.filter((r) => !reach.has(r.id)).map((r) => r.id).slice(0, 50),
    }
}
function spawnNode(w: World) {
    const s = w.markers.find((m) => m.kind === "spawn")
    return s ? roomAt(w, s.position) : OUT
}

// ---------- Validation ----------
export type Issue = { code: string; message: string; id?: string }
export type Stats = { triangles: number; drawCalls: number; solids: number; colliders: number; lights: number; levels: number[]; materials: number; libraryProps: number }
export type Validation = { ok: boolean; errors: Issue[]; warnings: Issue[]; stats: Stats }
export type ValidateOptions = CompileOptions & { /** Extra triangles of library props (resolved by the caller). */ propTriangles?: (p: World["props"][number]) => number | undefined; /** Export batch plan (computed when omitted). */ plan?: BatchPlan }

const SEAT = new Set(["chair", "office_chair"])
const SURFACE = new Set(["table", "dining_table", "meeting_table", "desk", "coffee_table", "counter", "workbench"])
const ov = (a: Box3, b: Box3, eps = 0.02) =>
    a.min[0] < b.max[0] - eps && b.min[0] < a.max[0] - eps && a.min[1] < b.max[1] - eps && b.min[1] < a.max[1] - eps && a.min[2] < b.max[2] - eps && b.min[2] < a.max[2] - eps
export function validateWorld(w: World, opts: ValidateOptions = {}, compiled?: Compiled): Validation {
    const errors: Issue[] = []
    const warnings: Issue[] = []
    const err = (code: string, message: string, id?: string) => errors.push({ code, message, ...(id ? { id } : {}) })
    const warn = (code: string, message: string, id?: string) => warnings.push({ code, message, ...(id ? { id } : {}) })
    const pl = w.settings.player
    const c = compiled ?? compile(w, opts)
    const ids = new Set<string>()
    for (const coll of ["buildings", "rooms", "modules", "blocks", "props", "markers", "colliders", "connections", "groups", "meshes", "lights"] as Collection[])
        for (const e of w[coll] as { id: string }[]) {
            if (ids.has(e.id)) err("DUPLICATE_ID", "ID " + e.id + " is used twice", e.id)
            ids.add(e.id)
        }
    // Hierarchy and full transforms (1.1.0).
    for (const h of hierarchyIssues(w.groups, [...w.props, ...w.blocks, ...w.meshes, ...w.colliders])) err(h.code, h.message, h.id)
    {
        const tr = new TransformResolver(w.groups)
        for (const x of [...w.props.filter((p) => p.ref), ...w.meshes]) {
            if (!x.parent) continue
            const d = decompose(tr.world(x))
            if (d.shear > SHEAR_TOLERANCE) warn("SHEAR", x.id + ": parent scale and rotation shear the element (" + fmt(d.shear) + "); exports keep the exact matrix, the inspector shows an approximation", x.id)
        }
        for (const m of w.meshes) if (m.draft) warn("IMPORT_DRAFT", m.id + (m.name ? " (" + m.name + ")" : "") + ": imported " + m.kind + " mesh is a draft; replace it by Forma parts or approve it", m.id)
    }
    // Scale and openings.
    for (const r of w.rooms) {
        if (r.size[0] < 1.2 || r.size[1] < 1.2) warn("SCALE", r.id + " is only " + fmt(r.size[0]) + " x " + fmt(r.size[1]) + " m", r.id)
        if (r.height < pl.height + 0.2) err("HEADROOM", r.id + ": clear height " + fmt(r.height) + " m is below player height + 0.2 m", r.id)
        if (r.size[0] > 200 || r.size[1] > 200) warn("SCALE", r.id + " is larger than 200 m", r.id)
        for (const side of SIDES) {
            const len = side === "n" || side === "s" ? r.size[0] : r.size[1]
            const os = r.openings.filter((o) => o.side === side).sort((a, b) => a.at - b.at)
            for (let i = 0; i < os.length; i++) {
                const o = os[i]
                const key = r.id + ":" + o.id
                if (o.at - o.width / 2 < -1e-6 || o.at + o.width / 2 > len + 1e-6) err("OPENING_OUTSIDE", key + " extends beyond the " + side + " wall (" + fmt(len) + " m)", key)
                if (o.sill + o.height > r.height + 1e-6) err("OPENING_HEIGHT", key + " is taller than the room", key)
                if (i && os[i - 1].at + os[i - 1].width / 2 > o.at - o.width / 2 + 1e-6) err("OPENING_OVERLAP", key + " overlaps " + os[i - 1].id, key)
                if (o.kind !== "window" && o.width < 2 * pl.radius + 0.2) err("DOOR_NARROW", key + " is " + fmt(o.width) + " m wide; the player needs " + fmt(2 * pl.radius + 0.2), key)
                if (o.kind !== "window" && o.height < pl.height + 0.1) err("DOOR_LOW", key + " is " + fmt(o.height) + " m high; the player needs " + fmt(pl.height + 0.1), key)
                if (o.kind === "door" && o.width > 3.5) warn("SCALE", key + " is a " + fmt(o.width) + " m wide door", key)
            }
            if (r.open.includes(side) && os.length) warn("OPEN_SIDE", r.id + ": openings on open side " + side + " are ignored", r.id)
        }
    }
    // Room overlaps (same height band).
    for (let i = 0; i < w.rooms.length; i++)
        for (let j = i + 1; j < w.rooms.length; j++) {
            const a = w.rooms[i],
                b = w.rooms[j]
            const x = Math.min(a.min[0] + a.size[0], b.min[0] + b.size[0]) - Math.max(a.min[0], b.min[0])
            const z = Math.min(a.min[1] + a.size[1], b.min[1] + b.size[1]) - Math.max(a.min[1], b.min[1])
            const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
            if (x > 0.05 && z > 0.05 && y > 0.05) err("ROOM_OVERLAP", a.id + " and " + b.id + " overlap by " + fmt(x) + " x " + fmt(z) + " m", a.id)
        }
    // Stairs and ramps.
    for (const m of [...w.modules.filter((x) => x.kind === "stairs"), ...w.blocks.filter((x) => x.shape === "stairs")]) {
        const steps = m.steps ?? Math.max(1, Math.ceil(m.size[1] / 0.18 - 1e-6))
        const rise = m.size[1] / steps,
            tread = m.size[2] / steps
        if (rise > pl.step + 1e-6) err("STEP_HIGH", m.id + ": riser " + fmt(rise) + " m is higher than the player step " + fmt(pl.step), m.id)
        if (tread < 0.22) warn("STEP_SHORT", m.id + ": tread " + fmt(tread) + " m", m.id)
        if (m.size[0] < 0.8) warn("STAIRS_NARROW", m.id + " is " + fmt(m.size[0]) + " m wide", m.id)
        const slope = (Math.atan2(m.size[1], m.size[2]) * 180) / Math.PI
        if (slope > pl.slope + 1e-6) err("STAIRS_STEEP", m.id + ": " + Math.round(slope) + "° is steeper than the walkable " + pl.slope + "°", m.id)
    }
    for (const m of [...w.modules.filter((x) => x.kind === "ramp"), ...w.blocks.filter((x) => x.shape === "ramp")]) {
        const slope = (Math.atan2(m.size[1], m.size[2]) * 180) / Math.PI
        if (slope > pl.slope + 1e-6) warn("RAMP_STEEP", m.id + ": " + Math.round(slope) + "° is not walkable (max " + pl.slope + "°)", m.id)
    }
    // Props: inside walls, overlaps, outside their room, scale.
    const walls = c.solids.filter((s) => s.role === "wall")
    const wallBoxes = walls.map((s) => ({ s, b: solidBounds(s) }))
    const tr = new TransformResolver(w.groups)
    const propBoxes: { id: string; b: Box3; rug: boolean; kit: string }[] = []
    for (const p of w.props) {
        if (!p.kit) {
            // Imported maps scale on purpose (paving tiles, scenery); they record their origin in p.import.
            if (!p.import && (minScale(p.scale) < 0.5 || maxScale(p.scale) > 2)) warn("SCALE", p.id + ": library asset scaled by " + JSON.stringify(p.scale), p.id)
            if (isMirrored(p.scale)) warn("MIRRORED", p.id + ": mirrored library asset (negative scale); check text and asymmetric details", p.id)
            continue
        }
        const sv = scaleVec(p.scale).map(Math.abs)
        const size = p.size ?? FURNITURE_DEFS[p.kit].size.map((v, i) => v * sv[i])
        const ca = Math.abs(Math.cos(p.yaw)),
            sa = Math.abs(Math.sin(p.yaw))
        const ex = (size[0] * ca + size[2] * sa) / 2,
            ez = (size[0] * sa + size[2] * ca) / 2
        const b: Box3 = p.parent||p.rotation||p.quaternion?transformedBounds([-size[0]/2,0,-size[2]/2],[size[0]/2,size[1],size[2]/2],tr.world({...p,scale:1})): { min: [p.position[0] - ex, p.position[1], p.position[2] - ez], max: [p.position[0] + ex, p.position[1] + size[1], p.position[2] + ez] }
        propBoxes.push({ id: p.id, b, rug: p.kit === "rug", kit: p.kit })
        const hitWall = wallBoxes.find((x) => ov(x.b, b, 0.03))
        if (hitWall) warn("PROP_IN_WALL", p.id + " (" + p.kit + ") intersects a wall of " + hitWall.s.src, p.id)
        if (p.room) {
            const r = w.rooms.find((x) => x.id === p.room)
            if (!r) err("UNKNOWN_ROOM", p.id + " refers to unknown room " + p.room, p.id)
            else if (b.min[0] < r.min[0] - 0.05 || b.max[0] > r.min[0] + r.size[0] + 0.05 || b.min[2] < r.min[1] - 0.05 || b.max[2] > r.min[1] + r.size[1] + 0.05) warn("PROP_OUTSIDE_ROOM", p.id + " sticks out of " + r.id, p.id)
        }
    }
    for (let i = 0; i < propBoxes.length; i++)
        for (let j = i + 1; j < propBoxes.length; j++) {
            const a = propBoxes[i],
                b = propBoxes[j]
            if (a.rug || b.rug) continue
            // Chairs tuck under tables and desks by design.
            if ((SEAT.has(a.kit) && SURFACE.has(b.kit)) || (SEAT.has(b.kit) && SURFACE.has(a.kit))) continue
            if (ov(a.b, b.b, 0.04)) warn("PROP_OVERLAP", a.id + " overlaps " + b.id, a.id)
        }
    // Floating blocks and modules.
    const tops = c.solids.filter((s) => s.role !== "glass" && s.role !== "frame").map((s) => solidBounds(s))
    for (const k of [...w.blocks, ...w.modules]) {
        if ("decorative" in k && k.decorative)continue
        if ("detail" in k && k.detail && k.building && w.buildings.some(b=>b.id===k.building)) continue
        const y = k.position[1]
        if (y < 0.05) continue
        const fp = { x0: k.position[0] - 0.2, x1: k.position[0] + 0.2, z0: k.position[2] - 0.2, z1: k.position[2] + 0.2 }
        const supported = tops.some((t) => Math.abs(t.max[1] - y) < 0.06 && t.min[0] < fp.x1 && t.max[0] > fp.x0 && t.min[2] < fp.z1 && t.max[2] > fp.z0)
        const onRoom = w.rooms.some((r) => Math.abs(r.y - y) < 0.06 && k.position[0] >= r.min[0] - 0.3 && k.position[0] <= r.min[0] + r.size[0] + 0.3 && k.position[2] >= r.min[1] - 0.3 && k.position[2] <= r.min[1] + r.size[1] + 0.3)
        if (!supported && !onRoom && !("kind" in k && (k.kind === "roof" || k.kind === "ceiling" || k.kind === "beam"))) warn("FLOATING", k.id + " floats at y " + fmt(y), k.id)
    }
    // Markers.
    const solidBoxes = c.solids.filter((s) => s.role === "wall" || s.role === "block" || s.role === "module" || s.role === "furniture").map((s) => ({ s, b: solidBounds(s) }))
    const spawns = w.markers.filter((m) => m.kind === "spawn")
    if (!spawns.length) warn("NO_SPAWN", "No spawn marker")
    // Object markers anchor a runtime object at its pivot: its own elements (data.group/block/mesh/ref) do not block it.
    const parentOf = new Map(w.groups.map((g) => [g.id, g.parent]))
    const blockParent = new Map(w.blocks.map((b) => [b.id, b.parent]))
    const ownedBy = (m: (typeof w.markers)[number]) => {
        const d = m.data ?? {}
        const ref = typeof d.ref === "string" ? d.ref.split(":") : []
        const group = typeof d.group === "string" ? d.group : ref[0] === "group" ? ref[1] : undefined
        const block = typeof d.block === "string" ? d.block : ref[0] === "block" ? ref[1] : undefined
        return (src: string) => {
            if (src === block) return true
            if (!group) return false
            const seen = new Set<string>()
            for (let p = blockParent.get(src); p && !seen.has(p); p = parentOf.get(p)) {
                if (p === group) return true
                seen.add(p)
            }
            return false
        }
    }
    for (const m of w.markers) {
        if (m.kind === "trigger") continue
        const own = m.kind === "object" ? ownedBy(m) : () => false
        const body: Box3 = { min: [m.position[0] - pl.radius, m.position[1] + 0.05, m.position[2] - pl.radius], max: [m.position[0] + pl.radius, m.position[1] + pl.height, m.position[2] + pl.radius] }
        const inside = solidBoxes.find((x) => ov(x.b, body, 0.02) && !(x.s.role === "block" && Math.abs(x.b.max[1] - m.position[1]) < 0.06) && !own(x.s.src))
        if (inside) (m.kind === "spawn" ? err : warn)("MARKER_BLOCKED", m.id + " (" + m.kind + ") is inside " + inside.s.src, m.id)
        if (m.room && !w.rooms.some((r) => r.id === m.room)) err("UNKNOWN_ROOM", m.id + " refers to unknown room " + m.room, m.id)
    }
    // Reachability.
    const g = navGraph(w)
    const start = spawns.length ? roomAt(w, spawns[0].position) : OUT
    const reach = reachable(w, start, g)
    for (const r of w.rooms)
        if (!reach.has(r.id)) {
            const important = w.markers.filter((m) => m.kind !== "trigger" && roomAt(w, m.position) === r.id)
            if (important.length) err("UNREACHABLE", r.id + " holds " + important.map((m) => m.id).join(", ") + " but cannot be reached from " + (spawns[0]?.id ?? "outside"), r.id)
            else warn("UNREACHABLE", r.id + " (" + r.fn + ") cannot be reached from " + (spawns[0]?.id ?? "outside"), r.id)
        }
    if (spawns.length && start !== OUT && !reach.has(OUT) && w.rooms.some((r) => r.openings.some((o) => o.kind === "door"))) warn("NO_EXIT", "The spawn room has no path to the outside")
    // References.
    for (const cx of w.connections) for (const v of cx.via) if (!v.includes(":") && !ids.has(v)) warn("STALE_CONNECTION", cx.id + " refers to removed element " + v, cx.id)
    for (const r of w.rooms) if (r.building && !w.buildings.some((b) => b.id === r.building)) warn("UNKNOWN_BUILDING", r.id + " refers to unknown building " + r.building, r.id)
    // Performance.
    const stats = statsOf(w, c, opts)
    const bud = w.settings.budget
    if (stats.triangles > bud.triangles) err("BUDGET", "Triangles " + stats.triangles + " > " + bud.triangles)
    else if (stats.triangles > bud.triangles * 0.8) warn("BUDGET", "Triangles at " + Math.round((100 * stats.triangles) / bud.triangles) + " % of the budget")
    if (stats.drawCalls > bud.drawCalls) err("BUDGET", "Draw calls " + stats.drawCalls + " > " + bud.drawCalls)
    if (stats.colliders > bud.colliders) err("BUDGET", "Colliders " + stats.colliders + " > " + bud.colliders)
    return { ok: !errors.length, errors, warnings, stats }
}
/** Draw calls as built by mesh.ts: one merged mesh per level and material, plus one per library asset. */
export function statsOf(w: World, c: Compiled, opts: ValidateOptions = {}): Stats {
    const groups = new Set(c.solids.map((s: Solid) => s.level + ":" + s.mat + (s.sh ?? "")))
    const lib = w.props.filter((p) => !p.kit)
    const libKinds = new Set(lib.map((p) => p.ref!.asset + "@" + (p.ref!.revision ?? p.ref!.mode)))
    const libTris = lib.reduce((s, p) => s + (opts.propTriangles?.(p) ?? 0), 0)
    const plan = opts.plan ?? planBatches(w, c)
    return {
        triangles: c.solids.reduce((s, x) => s + solidTriangles(x), 0) + libTris + w.meshes.reduce((s, m) => s + meshTriangles(m.data), 0),
        // Batched exports (1.3.0): exact world.glb nodes from the batch plan; unbatched worlds keep the 1.2 estimate.
        drawCalls: (plan.batched ? plan.drawCalls : groups.size + w.meshes.length) + libKinds.size,
        solids: c.solids.length,
        colliders: c.colliders.length,
        lights: c.lights.length,
        levels: c.levels,
        materials: new Set(c.solids.map((s) => s.mat)).size,
        libraryProps: lib.length,
    }
}
export { OPPOSITE }
export type { Side }
