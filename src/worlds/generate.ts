/**
 * Parametric world building: rooms, walkable multi-storey buildings, connections, furnishing and whole environments.
 * Every function takes a world and returns a new one (input untouched) plus the IDs it created, so the ops can
 * report compact results. Generation is deterministic for the same input and seed.
 */
import { scaleVec } from "./transform"
import { FormaError } from "../core/errors"
import { FURNITURE_DEFS } from "./furniture"
import { defaultSteps, rotate } from "./kit"
import {
    BUILDING_TYPES,
    OPPOSITE,
    SIDES,
    emptyWorld,
    mm,
    nextId,
    parseWorld,
    roomRect,
    sideLength,
    sideLine,
    usedIds,
    type Building,
    type Furniture,
    type KitModule,
    type Marker,
    type Opening,
    type Prop,
    type Room,
    type RoomFunction,
    type Side,
    type Vec2,
    type Vec3,
    type World,
} from "./schema"

export function prng(seed: number) {
    let a = seed >>> 0 || 1
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}
const r1 = (v: number) => Math.round(v * 10) / 10
export type Created = { rooms: string[]; buildings: string[]; modules: string[]; blocks: string[]; props: string[]; markers: string[]; connections: string[]; openings: string[] }
const created = (): Created => ({ rooms: [], buildings: [], modules: [], blocks: [], props: [], markers: [], connections: [], openings: [] })
export type GenResult = { world: World; created: Created; notes: string[] }

// ---------- Materials per room function ----------
const FLOOR: Partial<Record<RoomFunction, string>> = {
    bathroom: "tile",
    kitchen: "tile",
    hall: "stone",
    corridor: "stone",
    stair: "stone",
    lobby: "stone",
    shop: "tile",
    storage: "concrete",
    workshop: "concrete",
    office: "carpet",
    meeting: "carpet",
    classroom: "parquet",
    cell: "concrete",
}
const WALL: Partial<Record<RoomFunction, string>> = { bathroom: "tile", storage: "concrete", workshop: "concrete", cell: "stone" }
export const floorFor = (fn: RoomFunction) => FLOOR[fn] ?? "parquet"
export const wallFor = (fn: RoomFunction) => WALL[fn] ?? "plaster"

// ---------- Neighbourhood and openings ----------
/** Rooms on the other side of a room's side (same wall line, overlapping span and height). */
export function neighbours(w: World, r: Room, side: Side) {
    const l = sideLine(r, side)
    const out: { room: Room; a: number; b: number }[] = []
    for (const o of w.rooms) {
        if (o === r || o.id === r.id) continue
        const ol = sideLine(o, OPPOSITE[side])
        if (Math.abs(ol.fixed - l.fixed) > 1e-3) continue
        const a = Math.max(l.a, ol.a),
            b = Math.min(l.b, ol.b)
        if (b - a <= 1e-3) continue
        if (o.y >= r.y + r.height - 1e-3 || r.y >= o.y + o.height - 1e-3) continue
        out.push({ room: o, a, b })
    }
    return out
}
/** Absolute spans of all openings on the wall line of a room side (from this room and the rooms behind it). */
function lineHoles(w: World, r: Room, side: Side) {
    const l = sideLine(r, side)
    const spans: [number, number][] = r.openings.filter((o) => o.side === side).map((o) => [l.a + o.at - o.width / 2, l.a + o.at + o.width / 2])
    for (const n of neighbours(w, r, side)) {
        const nl = sideLine(n.room, OPPOSITE[side])
        for (const o of n.room.openings) if (o.side === OPPOSITE[side]) spans.push([nl.a + o.at - o.width / 2, nl.a + o.at + o.width / 2])
    }
    return spans
}
/**
 * Add an opening near the wanted absolute position on a room side. Moves it along the side to avoid other openings and
 * blocked spans. Returns the opening ID or undefined if it does not fit.
 */
export function addOpening(
    w: World,
    r: Room,
    side: Side,
    want: number | undefined,
    spec: Partial<Opening> & { kind: Opening["kind"] },
    opts: { range?: [number, number]; block?: [number, number][]; margin?: number } = {}
) {
    const l = sideLine(r, side)
    const width = spec.width ?? (spec.kind === "window" ? 1.2 : 0.9)
    const margin = opts.margin ?? 0.15
    const lo = Math.max(l.a + width / 2 + margin, opts.range?.[0] ?? -Infinity),
        hi = Math.min(l.b - width / 2 - margin, opts.range?.[1] ?? Infinity)
    if (hi < lo - 1e-6) return undefined
    const taken = [...lineHoles(w, r, side), ...(opts.block ?? [])]
    const free = (c: number) => taken.every(([a, b]) => c + width / 2 + 0.1 <= a || c - width / 2 - 0.1 >= b)
    const target = Math.min(hi, Math.max(lo, want ?? (l.a + l.b) / 2))
    let best: number | undefined
    for (let step = 0; step <= 400; step++) {
        for (const c of step ? [target + step * 0.05, target - step * 0.05] : [target])
            if (c >= lo - 1e-6 && c <= hi + 1e-6 && free(c)) {
                best = c
                break
            }
        if (best !== undefined) break
    }
    if (best === undefined) return undefined
    const id = nextId(new Set(r.openings.map((o) => o.id)), spec.kind === "window" ? "w" : spec.kind === "arch" ? "a" : "d")
    r.openings.push({
        id,
        side,
        kind: spec.kind,
        at: mm(best - l.a),
        width,
        height: spec.height ?? (spec.kind === "window" ? 1.3 : 2.1),
        sill: spec.sill ?? (spec.kind === "window" ? 0.9 : 0),
    })
    return id
}
/** Exterior parts of a side (no neighbour room). */
export function exteriorSpans(w: World, r: Room, side: Side): [number, number][] {
    const l = sideLine(r, side)
    let spans: [number, number][] = [[l.a, l.b]]
    for (const n of neighbours(w, r, side)) {
        const next: [number, number][] = []
        for (const [a, b] of spans) {
            if (n.b <= a || n.a >= b) next.push([a, b])
            else {
                if (n.a > a) next.push([a, n.a])
                if (n.b < b) next.push([n.b, b])
            }
        }
        spans = next
    }
    return spans.filter(([a, b]) => b - a > 0.5)
}
type WindowStyle = { width: number; height: number; sill: number; every: number }
const windowStyle = (fn: RoomFunction, ground: boolean, type?: Building["type"]): WindowStyle =>
    fn === "bathroom"
        ? { width: 0.6, height: 0.6, sill: 1.5, every: 99 }
        : fn === "shop" && ground
          ? { width: 2.2, height: 2.0, sill: 0.35, every: 3.2 }
          : fn === "storage" || fn === "cell"
            ? { width: 0.8, height: 0.5, sill: 1.8, every: 6 }
            : type === "office" || type === "tower" || fn === "office" || fn === "classroom"
              ? { width: 1.6, height: 1.6, sill: 0.8, every: 2.4 }
              : { width: 1.2, height: 1.3, sill: 0.9, every: 2.8 }
/** Windows on all exterior wall spans of a room. */
export function autoWindows(w: World, r: Room, style = windowStyle(r.fn, r.level === 0)) {
    const ids: string[] = []
    for (const side of SIDES) {
        if (r.open.includes(side)) continue
        for (const [a, b] of exteriorSpans(w, r, side)) {
            const len = b - a
            const n = Math.min(12, Math.max(len >= style.width + 0.8 ? 1 : 0, Math.floor(len / style.every)))
            for (let i = 0; i < n; i++) {
                const id = addOpening(w, r, side, a + (len * (i + 0.5)) / n, { kind: "window", width: style.width, height: Math.min(style.height, r.height - style.sill - 0.2), sill: style.sill }, { range: [a, b], margin: 0.3 })
                if (id) ids.push(r.id + ":" + id)
            }
        }
    }
    return ids
}

// ---------- world_room ----------
export type RoomSpec = {
    id?: string
    name?: string
    fn?: RoomFunction
    min?: Vec2
    center?: Vec2
    size: Vec2
    height?: number
    y?: number
    level?: number
    building?: string
    floor?: string
    wall?: string
    ceilingMaterial?: string
    ceiling?: boolean
    open?: Side[]
    attach?: { to: string; side: Side; align?: "start" | "center" | "end"; door?: boolean }
    doors?: { side: Side; at?: number; width?: number; kind?: "door" | "arch" }[]
    windows?: "auto" | "none" | { side: Side; count?: number; width?: number; height?: number; sill?: number }[]
    furnish?: boolean
    seed?: number
}
export function addRoom(input: World, spec: RoomSpec): GenResult {
    const w = structuredClone(input)
    const c = created()
    const notes: string[] = []
    const fn = spec.fn ?? "generic"
    let min: Vec2
    let base: Room | undefined
    if (spec.attach) {
        base = w.rooms.find((r) => r.id === spec.attach!.to)
        if (!base) throw new FormaError("NOT_FOUND", "Unknown room " + spec.attach.to)
        const b = roomRect(base)
        const [sw, sd] = spec.size
        const align = spec.attach.align ?? "center"
        const along = (a0: number, a1: number, len: number) => (align === "start" ? a0 : align === "end" ? a1 - len : (a0 + a1) / 2 - len / 2)
        const s = spec.attach.side
        min = s === "n" ? [along(b.x0, b.x1, sw), b.z0 - sd] : s === "s" ? [along(b.x0, b.x1, sw), b.z1] : s === "w" ? [b.x0 - sw, along(b.z0, b.z1, sd)] : [b.x1, along(b.z0, b.z1, sd)]
    } else if (spec.min) min = spec.min
    else if (spec.center) min = [spec.center[0] - spec.size[0] / 2, spec.center[1] - spec.size[1] / 2]
    else throw new FormaError("INVALID", "Pass min, center or attach")
    const id = spec.id ?? nextId(w, "r")
    if (usedIds(w).has(id)) throw new FormaError("CONFLICT", "ID " + id + " is already used")
    const inFootprint = (b?: string) => {
        const bd = b ? w.buildings.find((x) => x.id === b) : undefined
        return !!bd && min[0] >= bd.min[0] - 1e-3 && min[1] >= bd.min[1] - 1e-3 && min[0] + spec.size[0] <= bd.min[0] + bd.size[0] + 1e-3 && min[1] + spec.size[1] <= bd.min[1] + bd.size[1] + 1e-3
    }
    const y = spec.y ?? base?.y ?? 0.15
    const height = spec.height ?? base?.height ?? 2.8
    const top = y + height + w.settings.slab
    const covered = w.rooms.some((o) => Math.abs(o.y - top) < 0.05 && o.min[0] < min[0] + spec.size[0] && min[0] < o.min[0] + o.size[0] && o.min[1] < min[1] + spec.size[1] && min[1] < o.min[1] + o.size[1])
    const room: Room = {
        id,
        name: spec.name,
        fn,
        building: spec.building ?? (inFootprint(base?.building) ? base?.building : undefined),
        level: spec.level ?? base?.level ?? 0,
        min: [mm(min[0]), mm(min[1])],
        size: [mm(spec.size[0]), mm(spec.size[1])],
        y,
        height,
        floor: spec.floor ?? floorFor(fn),
        wall: spec.wall ?? wallFor(fn),
        ceilingMaterial: spec.ceilingMaterial ?? "plaster",
        floorSlab: true,
        ceiling: spec.ceiling ?? !covered,
        open: spec.open ?? [],
        openings: [],
        voids: [],
    }
    w.rooms.push(room)
    c.rooms.push(id)
    // Windows of neighbours that now open into this room are removed.
    for (const side of SIDES)
        for (const n of neighbours(w, room, side)) {
            const ol = sideLine(n.room, OPPOSITE[side])
            const drop = n.room.openings.filter((o) => o.side === OPPOSITE[side] && o.kind === "window" && ol.a + o.at > n.a && ol.a + o.at < n.b)
            if (drop.length) {
                n.room.openings = n.room.openings.filter((o) => !drop.includes(o))
                notes.push("Removed " + drop.map((o) => n.room.id + ":" + o.id).join(", ") + " (now interior)")
            }
        }
    if (spec.attach && spec.attach.door !== false) {
        const s = OPPOSITE[spec.attach.side]
        const n = neighbours(w, room, s).find((x) => x.room.id === spec.attach!.to)
        if (n && n.b - n.a >= 1.2) {
            const o = addOpening(w, room, s, (n.a + n.b) / 2, { kind: "door" }, { range: [n.a, n.b] })
            if (o) c.openings.push(id + ":" + o)
        } else notes.push("No door to " + spec.attach.to + ": shared wall shorter than 1.2 m")
    }
    for (const d of spec.doors ?? []) {
        const l = sideLine(room, d.side)
        const o = addOpening(w, room, d.side, d.at === undefined ? undefined : l.a + d.at, { kind: d.kind ?? "door", width: d.width })
        if (o) c.openings.push(id + ":" + o)
        else notes.push("Door on side " + d.side + " does not fit")
    }
    if (spec.windows === "auto" || spec.windows === undefined) c.openings.push(...autoWindows(w, room))
    else if (spec.windows !== "none")
        for (const win of spec.windows) {
            const len = sideLength(room, win.side)
            const n = win.count ?? Math.max(1, Math.floor(len / 2.8))
            const l = sideLine(room, win.side)
            for (let i = 0; i < n; i++) {
                const o = addOpening(w, room, win.side, l.a + (len * (i + 0.5)) / n, { kind: "window", width: win.width, height: win.height, sill: win.sill })
                if (o) c.openings.push(id + ":" + o)
            }
        }
    let world = parseWorld(w)
    if (spec.furnish) {
        const f = furnish(world, [id], { seed: spec.seed })
        world = f.world
        c.props.push(...f.created.props)
        notes.push(...f.notes)
    }
    return { world, created: c, notes }
}

// ---------- world_building ----------
const WEIGHT: Partial<Record<RoomFunction, number>> = {
    living: 1.7,
    kitchen: 1.1,
    dining: 1.1,
    bedroom: 1.25,
    bathroom: 0.6,
    office: 1.1,
    meeting: 1.3,
    shop: 2.2,
    storage: 0.7,
    classroom: 1.8,
    workshop: 1.6,
    lobby: 1.4,
    cell: 0.7,
    generic: 1,
}
type TypePreset = { storeys: number; program: RoomFunction[][]; roof: Building["roof"]["type"]; facade: string; size: Vec2 }
export const TYPE_PRESETS: Record<(typeof BUILDING_TYPES)[number], TypePreset> = {
    house: { storeys: 2, program: [["living", "kitchen", "bathroom"], ["bedroom", "bedroom", "bathroom"]], roof: "gable", facade: "facade", size: [11, 9] },
    apartment: { storeys: 4, program: [["lobby", "storage", "bathroom"], ["living", "kitchen", "bedroom", "bathroom", "bedroom"]], roof: "flat", facade: "brick", size: [16, 11] },
    office: { storeys: 3, program: [["lobby", "office", "meeting", "bathroom"], ["office", "office", "meeting", "office", "bathroom"]], roof: "flat", facade: "concrete", size: [18, 12] },
    tower: { storeys: 8, program: [["lobby", "office", "bathroom"], ["office", "office", "meeting", "office", "bathroom"]], roof: "flat", facade: "concrete", size: [14, 14] },
    shop: { storeys: 2, program: [["shop", "storage"], ["living", "kitchen", "bedroom", "bathroom"]], roof: "flat", facade: "plaster", size: [10, 10] },
    warehouse: { storeys: 1, program: [["storage"]], roof: "shed", facade: "metal", size: [24, 16] },
    school: { storeys: 2, program: [["lobby", "classroom", "classroom", "bathroom"], ["classroom", "classroom", "office", "bathroom"]], roof: "gable", facade: "brick", size: [24, 13] },
    custom: { storeys: 1, program: [["generic"]], roof: "flat", facade: "facade", size: [10, 8] },
}
export type BuildingSpec = {
    id?: string
    name?: string
    type?: Building["type"]
    min?: Vec2
    center?: Vec2
    size?: Vec2
    storeys?: number
    storeyHeight?: number
    y?: number
    program?: RoomFunction[][]
    roof?: Partial<Building["roof"]>
    facade?: string
    entrance?: Side
    furnish?: boolean
    seed?: number
}
/**
 * Walkable building: per storey a hall along the long axis with rooms on one or both sides, stacked switch-back stairs
 * with floor voids and railings, an entrance door, interior doors, windows on exterior walls and a roof.
 */
export function addBuilding(input: World, spec: BuildingSpec): GenResult {
    const w = structuredClone(input)
    const c = created()
    const notes: string[] = []
    const type = spec.type ?? "house"
    const preset = TYPE_PRESETS[type]
    const [W, D] = spec.size ?? preset.size
    if (W < 4 || D < 4) throw new FormaError("INVALID", "Building footprint must be at least 4 x 4 m")
    const storeys = spec.storeys ?? preset.storeys
    const sh = spec.storeyHeight ?? (type === "warehouse" ? 6 : type === "office" || type === "tower" ? 3.4 : 3)
    const slab = w.settings.slab
    const min: Vec2 = spec.min ?? (spec.center ? [spec.center[0] - W / 2, spec.center[1] - D / 2] : [-W / 2, -D / 2])
    const id = spec.id ?? nextId(w, "b")
    if (usedIds(w).has(id)) throw new FormaError("CONFLICT", "ID " + id + " is already used")
    const entrance = spec.entrance ?? "s"
    const b: Building = {
        id,
        name: spec.name ?? type[0].toUpperCase() + type.slice(1) + " " + id,
        type,
        min: [mm(min[0]), mm(min[1])],
        size: [mm(W), mm(D)],
        y: spec.y ?? 0.15,
        storeys,
        storeyHeight: sh,
        facade: spec.facade ?? preset.facade,
        roof: { type: preset.roof, material: preset.roof === "flat" ? "concrete" : "roof_tile", pitch: 32, overhang: 0.35, ridge: "auto", ...spec.roof },
        entrance,
    }
    w.buildings.push(b)
    c.buildings.push(id)
    // Local frame: u along the long side, v across.
    const alongX = W >= D
    const L = alongX ? W : D,
        S = alongX ? D : W
    const toWorld = (u0: number, u1: number, v0: number, v1: number): { min: Vec2; size: Vec2 } =>
        alongX ? { min: [mm(min[0] + u0), mm(min[1] + v0)], size: [mm(u1 - u0), mm(v1 - v0)] } : { min: [mm(min[0] + v0), mm(min[1] + u0)], size: [mm(v1 - v0), mm(u1 - u0)] }
    const uPoint = (u: number, v: number): Vec2 => (alongX ? [min[0] + u, min[1] + v] : [min[0] + v, min[1] + u])
    // Sides in local terms.
    const uEnd0: Side = alongX ? "w" : "n",
        uEnd1: Side = alongX ? "e" : "s"
    const entranceEnd = entrance === uEnd1 ? L : 0
    const entranceOnEnd = entrance === uEnd0 || entrance === uEnd1
    const multi = storeys > 1
    const noHall = type === "warehouse" || S < 5.2 || (!multi && type === "shop")
    const hw = noHall ? 0 : multi ? 2.4 : type === "office" || type === "school" || type === "tower" ? 2.2 : 1.4
    const twoSided = !noHall && (S - hw) / 2 >= 2.6
    const hall: [number, number] = noHall ? [0, 0] : twoSided ? [(S - hw) / 2, (S + hw) / 2] : [S - hw, S]
    const bands: [number, number][] = noHall ? [[0, S]] : twoSided ? [[0, hall[0]], [hall[1], S]] : [[0, hall[0]]]
    // Stairs.
    const steps = defaultSteps(sh)
    const run = mm(steps * 0.27)
    const landing = 1.4
    let stairU: [number, number] | undefined
    if (multi) {
        if (noHall) {
            if (L < run + 2 * landing + 0.4 || S < 2.6) throw new FormaError("INVALID", "Footprint too small for stairs: need a side of at least " + r1(run + 2 * landing + 0.4) + " m")
        } else if (L < run + 2 * landing + 0.2) throw new FormaError("INVALID", "Building too short for stairs: the long side needs at least " + r1(run + 2 * landing + 0.2) + " m for " + storeys + " storeys of " + sh + " m")
        stairU = entranceEnd === 0 ? [L - landing - run, L - landing] : [landing, landing + run]
    }
    // Stair lanes: inside the hall (two lanes) or along the far wall of a hall-less storey.
    const lanes: [number, number][] = noHall ? [[S - 1.25, S - 0.05], [S - 2.45, S - 1.25]] : [[hall[0], hall[0] + hw / 2], [hall[0] + hw / 2, hall[1]]]
    const program = spec.program ?? preset.program
    const levelRooms: Room[][] = []
    const roomBlock: [number, number] | undefined = stairU ? [stairU[0] - 0.15, stairU[1] + 0.15] : undefined
    for (let lv = 0; lv < storeys; lv++) {
        const y = mm(b.y + lv * sh)
        const height = mm(sh - slab)
        const top = lv === storeys - 1
        const fns: RoomFunction[] = [...(program[Math.min(lv, program.length - 1)] ?? ["generic"])]
        const rooms: Room[] = []
        const mk = (fn: RoomFunction, r: { min: Vec2; size: Vec2 }, name?: string): Room => {
            const room: Room = {
                id: nextId(w, id + "_r"),
                name,
                fn,
                building: id,
                level: lv,
                min: r.min,
                size: r.size,
                y,
                height,
                floor: floorFor(fn),
                wall: wallFor(fn),
                ceilingMaterial: "plaster",
                floorSlab: true,
                ceiling: top,
                open: [],
                openings: [],
                voids: [],
            }
            w.rooms.push(room)
            rooms.push(room)
            c.rooms.push(room.id)
            return room
        }
        let hallRoom: Room | undefined
        if (!noHall) hallRoom = mk(lv === 0 ? "hall" : "corridor", toWorld(0, L, hall[0], hall[1]), lv === 0 ? "Hall" : "Corridor")
        // Distribute room functions over the bands.
        const perBand: RoomFunction[][] = bands.map(() => [])
        if (noHall) perBand[0] = fns.length ? fns : ["generic"]
        else fns.forEach((fn, i) => perBand[bands.length === 2 ? i % 2 : 0].push(fn))
        bands.forEach(([v0, v1], bi) => {
            let list = perBand[bi].length ? perBand[bi] : (["generic"] as RoomFunction[])
            // At most one room per 2.4 m along u.
            while (list.length > 1 && L / list.length < 2.4) list = list.slice(0, -1)
            const total = list.reduce((s, fn) => s + (WEIGHT[fn] ?? 1), 0)
            let cuts = [0]
            let acc = 0
            for (const fn of list.slice(0, -1)) {
                acc += ((WEIGHT[fn] ?? 1) / total) * L
                cuts.push(Math.round(acc * 2) / 2)
            }
            cuts.push(L)
            // Every room needs >= 1.6 m and, next to the stairs, 1.3 m of hall wall outside the stair zone for its door.
            const fits = (u0: number, u1: number) => {
                if (u1 - u0 < 1.6) return false
                if (!roomBlock || noHall) return true
                return Math.min(u1, roomBlock[0]) - u0 >= 1.25 || u1 - Math.max(u0, roomBlock[1]) >= 1.25
            }
            for (let k = 0; k < cuts.length - 1 && cuts.length > 2; k++)
                if (!fits(cuts[k], cuts[k + 1])) {
                    cuts.splice(k > 0 ? k : k + 1, 1)
                    k = -1
                }
            const n = cuts.length - 1
            for (let k = 0; k < n; k++) mk(list[Math.min(k, list.length - 1)], toWorld(cuts[k], cuts[k + 1], v0, v1))
        })
        levelRooms.push(rooms)
        // Interior doors into the hall.
        if (hallRoom) {
            for (const room of rooms) {
                if (room === hallRoom) continue
                const side = (["n", "e", "s", "w"] as Side[]).find((s) => neighbours(w, room, s).some((n) => n.room === hallRoom))
                if (!side) continue
                const n = neighbours(w, room, side).find((x) => x.room === hallRoom)!
                const blockAbs: [number, number][] = roomBlock ? [[uAbs(roomBlock[0]), uAbs(roomBlock[1])].sort((a, b) => a - b) as [number, number]] : []
                const o = addOpening(w, room, side, (n.a + n.b) / 2, { kind: "door", width: 0.9 }, { range: [n.a, n.b], block: blockAbs })
                if (o) c.openings.push(room.id + ":" + o)
                else {
                    // Fall back to a door into a neighbouring room of the same band.
                    let linked = false
                    for (const s2 of SIDES) {
                        const nb = neighbours(w, room, s2).find((x) => x.room !== hallRoom && x.room.level === lv && x.b - x.a >= 1.3)
                        if (!nb) continue
                        const o2 = addOpening(w, room, s2, (nb.a + nb.b) / 2, { kind: "door", width: 0.9 }, { range: [nb.a, nb.b] })
                        if (o2) {
                            c.openings.push(room.id + ":" + o2)
                            linked = true
                            break
                        }
                    }
                    if (!linked) notes.push("Room " + room.id + " has no door")
                }
            }
        } else if (rooms.length > 1)
            for (let k = 1; k < rooms.length; k++) {
                const prev = rooms[k - 1],
                    room = rooms[k]
                const side = SIDES.find((s) => neighbours(w, room, s).some((n) => n.room === prev))
                if (!side) continue
                const n = neighbours(w, room, side).find((x) => x.room === prev)!
                const o = addOpening(w, room, side, (n.a + n.b) / 2, { kind: "door", width: 0.9 }, { range: [n.a, n.b] })
                if (o) c.openings.push(room.id + ":" + o)
            }
        // Entrance.
        if (lv === 0) {
            const target = hallRoom && entranceOnEnd ? hallRoom : nearestOnSide(w, rooms, entrance)
            if (target) {
                const o = addOpening(w, target, entrance, undefined, { kind: "door", width: type === "shop" || type === "office" || type === "tower" ? 1.6 : 1.0, height: 2.2 })
                if (o) c.openings.push(target.id + ":" + o)
            }
        }
        // Windows.
        for (const room of rooms) {
            const style = windowStyle(room.fn, lv === 0, type)
            c.openings.push(...autoWindows(w, room, room.fn === "hall" || room.fn === "corridor" ? { ...style, every: 99 } : style))
        }
    }
    function uAbs(u: number) {
        return alongX ? min[0] + u : min[1] + u
    }
    // Stairs, voids and railings.
    if (multi && stairU) {
        const [u0, u1] = stairU
        for (let lv = 0; lv < storeys - 1; lv++) {
            const lane = lanes[lv % 2]
            const up = (lv % 2 === 0) === (entranceEnd === 0) ? 1 : -1 // +1 rises towards +u
            const v = (lane[0] + lane[1]) / 2
            const width = mm(lane[1] - lane[0] - 0.1)
            const [px, pz] = uPoint((u0 + u1) / 2, v)
            const dir: Vec2 = alongX ? [up, 0] : [0, up]
            const yaw = mm(Math.atan2(-dir[0], -dir[1]))
            const m: KitModule = {
                id: nextId(w, id + "_st"),
                kind: "stairs",
                position: [mm(px), mm(b.y + lv * sh), mm(pz)],
                yaw,
                size: [width, sh, run],
                material: "stone",
                level: lv,
                building: id,
                openings: [],
                steps,
                collider: "auto",
            }
            w.modules.push(m)
            c.modules.push(m.id)
            // Void in the room above that contains the stair footprint.
            const fp = toWorld(u0, u1, lane[0], lane[1])
            const above = levelRooms[lv + 1].find((r) => fp.min[0] >= r.min[0] - 1e-3 && fp.min[1] >= r.min[1] - 1e-3 && fp.min[0] + fp.size[0] <= r.min[0] + r.size[0] + 1e-3 && fp.min[1] + fp.size[1] <= r.min[1] + r.size[1] + 1e-3)
            if (above) above.voids.push(fp)
            else notes.push("No room above stairs " + m.id)
            // Railings on the storey above: along the inner lane edge and across the closed end of the void.
            const yUp = mm(b.y + (lv + 1) * sh)
            const innerV = lv % 2 === 0 ? lane[1] : lane[0]
            const sideIsWall = noHall ? false : innerV <= hall[0] + 1e-3 || innerV >= hall[1] - 1e-3
            const rail = (pu: number, pv: number, len: number, alongU: boolean) => {
                const [rx, rz] = uPoint(pu, pv)
                const ryaw = alongU === alongX ? 0 : Math.PI / 2
                const r: KitModule = { id: nextId(w, id + "_rl"), kind: "railing", position: [mm(rx), yUp, mm(rz)], yaw: ryaw, size: [mm(len), 1.0, 0.05], material: "steel_dark", level: lv + 1, building: id, openings: [], collider: "auto" }
                w.modules.push(r)
                c.modules.push(r.id)
            }
            if (!sideIsWall) rail((u0 + u1) / 2, innerV, u1 - u0, true)
            const closedU = up > 0 ? u0 : u1
            rail(closedU, (lane[0] + lane[1]) / 2, lane[1] - lane[0], false)
        }
    }
    let world = parseWorld(w)
    if (spec.furnish) {
        const f = furnish(world, c.rooms, { seed: spec.seed })
        world = f.world
        c.props.push(...f.created.props)
        notes.push(...f.notes)
    }
    return { world, created: c, notes }
}
function nearestOnSide(w: World, rooms: Room[], side: Side) {
    const cands = rooms.filter((r) => exteriorSpans(w, r, side).some(([a, b]) => b - a >= 1.6))
    const pref = cands.find((r) => r.fn === "living" || r.fn === "lobby" || r.fn === "hall" || r.fn === "shop")
    return pref ?? cands.sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1])[0]
}

// ---------- world_connect ----------
export type ConnectSpec = { a: string; b: string; kind?: "auto" | "door" | "corridor" | "path"; width?: number; corridorWidth?: number; id?: string }
type Endpoint = { room?: Room; point?: Vec2; building?: Building }
function endpoint(w: World, ref: string): Endpoint {
    const room = w.rooms.find((r) => r.id === ref)
    if (room) return { room }
    const b = w.buildings.find((x) => x.id === ref)
    if (b) {
        const rooms = w.rooms.filter((r) => r.building === b.id && r.level === 0)
        const withDoor = rooms.find((r) => r.openings.some((o) => o.kind === "door" && exteriorSpans(w, r, o.side).some(([a0, a1]) => sideLine(r, o.side).a + o.at > a0 && sideLine(r, o.side).a + o.at < a1)))
        return { room: withDoor ?? rooms[0], building: b }
    }
    const m = w.markers.find((x) => x.id === ref)
    if (m) return { point: [m.position[0], m.position[2]] }
    const xy = /^(-?[\d.]+),(-?[\d.]+)$/.exec(ref.trim())
    if (xy) return { point: [Number(xy[1]), Number(xy[2])] }
    if (ref === "outside") return { point: [w.ground.center[0], w.ground.center[1]] }
    throw new FormaError("NOT_FOUND", "Unknown connection end " + ref + " (room, building, marker, 'x,z' or 'outside')")
}
const centerOf = (r: Room): Vec2 => [r.min[0] + r.size[0] / 2, r.min[1] + r.size[1] / 2]
export function connect(input: World, spec: ConnectSpec): GenResult {
    const w = structuredClone(input)
    const c = created()
    const notes: string[] = []
    const A = endpoint(w, spec.a),
        B = endpoint(w, spec.b)
    const doorW = spec.width ?? 0.9
    const cw = spec.corridorWidth ?? 1.6
    let kind: "door" | "corridor" | "stairs" | "path" | undefined
    const via: string[] = []
    const ra = A.room,
        rb = B.room
    const record = (k: typeof kind) => {
        const cid = spec.id ?? nextId(w, "cx")
        w.connections.push({ id: cid, a: spec.a, b: spec.b, kind: k!, via })
        c.connections.push(cid)
    }
    if (ra && rb && spec.kind !== "path" && !A.building && !B.building) {
        if (Math.abs(ra.y - rb.y) > 0.05) {
            if (ra.building && ra.building === rb.building && w.modules.some((m) => m.kind === "stairs" && m.building === ra.building)) {
                via.push(...w.modules.filter((m) => m.kind === "stairs" && m.building === ra.building).map((m) => m.id))
                record("stairs")
                return { world: parseWorld(w), created: c, notes: ["Levels are linked by the building's stairs"] }
            }
            throw new FormaError("INVALID", "Rooms " + ra.id + " and " + rb.id + " are on different heights. Use world_building with storeys, or add a stairs module.")
        }
        // Shared wall?
        for (const side of SIDES) {
            const n = neighbours(w, ra, side).find((x) => x.room.id === rb.id)
            if (!n) continue
            if (n.b - n.a < doorW + 0.3) continue
            if (spec.kind === "corridor") break
            const o = addOpening(w, ra, side, (n.a + n.b) / 2, { kind: "door", width: doorW }, { range: [n.a, n.b] })
            if (!o) throw new FormaError("INVALID", "No free space for a door between " + ra.id + " and " + rb.id)
            via.push(ra.id + ":" + o)
            c.openings.push(ra.id + ":" + o)
            record("door")
            return { world: parseWorld(w), created: c, notes }
        }
        if (spec.kind === "door") throw new FormaError("INVALID", ra.id + " and " + rb.id + " share no wall of at least " + (doorW + 0.3) + " m")
        // Corridor: straight if the rooms overlap enough on one axis, else L-shaped.
        const a = roomRect(ra),
            b = roomRect(rb)
        const h = Math.min(ra.height, rb.height)
        const base = { y: ra.y, height: h, level: ra.level, building: ra.building === rb.building ? ra.building : undefined }
        const corridor = (min: Vec2, size: Vec2) => {
            const id = nextId(w, "r")
            const room: Room = { id, name: "Corridor", fn: "corridor", ...base, min: [mm(min[0]), mm(min[1])], size: [mm(size[0]), mm(size[1])], floor: "stone", wall: "plaster", ceilingMaterial: "plaster", floorSlab: true, ceiling: ra.ceiling || rb.ceiling, open: [], openings: [], voids: [] }
            w.rooms.push(room)
            c.rooms.push(id)
            via.push(id)
            return room
        }
        const door = (r: Room, side: Side, other: Room, kind: "door" | "arch" = "door") => {
            const n = neighbours(w, r, side).find((x) => x.room === other)
            if (!n) return notes.push("No shared wall between " + r.id + " and " + other.id)
            const o = addOpening(w, r, side, (n.a + n.b) / 2, { kind, width: kind === "arch" ? mm(Math.min(cw, n.b - n.a) - 0.3) : doorW }, { range: [n.a, n.b] })
            if (o) via.push(r.id + ":" + o), c.openings.push(r.id + ":" + o)
            else notes.push("Door " + r.id + " side " + side + " does not fit")
        }
        const ox0 = Math.max(a.x0, b.x0),
            ox1 = Math.min(a.x1, b.x1),
            oz0 = Math.max(a.z0, b.z0),
            oz1 = Math.min(a.z1, b.z1)
        if (ox1 - ox0 >= cw + 0.4 && (b.z0 >= a.z1 || a.z0 >= b.z1)) {
            const x = (ox0 + ox1) / 2 - cw / 2
            const south = b.z0 >= a.z1
            const z0 = south ? a.z1 : b.z1,
                z1 = south ? b.z0 : a.z0
            const k = corridor([x, z0], [cw, z1 - z0])
            door(k, "n", south ? ra : rb)
            door(k, "s", south ? rb : ra)
        } else if (oz1 - oz0 >= cw + 0.4 && (b.x0 >= a.x1 || a.x0 >= b.x1)) {
            const z = (oz0 + oz1) / 2 - cw / 2
            const east = b.x0 >= a.x1
            const x0 = east ? a.x1 : b.x1,
                x1 = east ? b.x0 : a.x0
            const k = corridor([x0, z], [x1 - x0, cw])
            door(k, "w", east ? ra : rb)
            door(k, "e", east ? rb : ra)
        } else {
            // L: leave A sideways (x), then turn towards B (z).
            const [acx, acz] = centerOf(ra)
            const [bcx] = centerOf(rb)
            const east = bcx > acx
            const south = b.z0 >= acz
            const zc = Math.min(Math.max(acz, a.z0 + cw / 2 + 0.2), a.z1 - cw / 2 - 0.2)
            const xStart = east ? a.x1 : a.x0
            const xc = Math.min(Math.max(bcx, b.x0 + cw / 2 + 0.2), b.x1 - cw / 2 - 0.2)
            const xEnd = east ? xc + cw / 2 : xc - cw / 2
            if (east ? xEnd <= xStart + 0.5 : xEnd >= xStart - 0.5) throw new FormaError("INVALID", "Cannot route an L corridor between " + ra.id + " and " + rb.id + ". Move the rooms apart or connect through a third room.")
            const k1 = corridor([Math.min(xStart, xEnd), zc - cw / 2], [Math.abs(xEnd - xStart), cw])
            const zFrom = south ? zc + cw / 2 : zc - cw / 2
            const zTo = south ? b.z0 : b.z1
            if (south ? zTo <= zFrom + 0.3 : zTo >= zFrom - 0.3) throw new FormaError("INVALID", "Rooms overlap on z; cannot route an L corridor between " + ra.id + " and " + rb.id)
            const k2 = corridor([xc - cw / 2, Math.min(zFrom, zTo)], [cw, Math.abs(zTo - zFrom)])
            door(k1, east ? "w" : "e", ra)
            door(k1, south ? "s" : "n", k2, "arch")
            door(k2, south ? "s" : "n", rb)
        }
        record("corridor")
        return { world: parseWorld(w), created: c, notes }
    }
    // Outdoor path between doors / points.
    kind = "path"
    const front = (e: Endpoint, toward: Vec2): Vec2 => {
        if (!e.room) return e.point!
        const r = e.room
        // Use an existing exterior door, or add one on the side facing the other end.
        for (const o of r.openings) {
            if (o.kind !== "door") continue
            const l = sideLine(r, o.side)
            const pos = l.a + o.at
            if (!exteriorSpans(w, r, o.side).some(([a0, a1]) => pos > a0 && pos < a1)) continue
            return doorFront(r, o.side, pos)
        }
        const [cx, cz] = centerOf(r)
        const dx = toward[0] - cx,
            dz = toward[1] - cz
        const order: Side[] = Math.abs(dx) > Math.abs(dz) ? [dx > 0 ? "e" : "w", dz > 0 ? "s" : "n"] : [dz > 0 ? "s" : "n", dx > 0 ? "e" : "w"]
        for (const side of [...order, ...SIDES]) {
            const spans = exteriorSpans(w, r, side).filter(([a0, a1]) => a1 - a0 >= 1.4)
            if (!spans.length) continue
            const o = addOpening(w, r, side, undefined, { kind: "door", width: 1.0 }, { range: spans[0] })
            if (!o) continue
            via.push(r.id + ":" + o)
            c.openings.push(r.id + ":" + o)
            const op = r.openings.find((x) => x.id === o)!
            return doorFront(r, side, sideLine(r, side).a + op.at)
        }
        throw new FormaError("INVALID", "Room " + r.id + " has no exterior wall for a door")
    }
    const pa = front(A, B.room ? centerOf(B.room) : B.point!)
    const pb = front(B, pa)
    const pw = 1.5
    const slabBlock = (x0: number, z0: number, x1: number, z1: number) => {
        if (Math.abs(x1 - x0) < 0.05 && Math.abs(z1 - z0) < 0.05) return
        const id = nextId(w, "k")
        const sx = Math.max(pw, Math.abs(x1 - x0) + (Math.abs(x1 - x0) > 0.01 ? pw : 0)),
            sz = Math.max(pw, Math.abs(z1 - z0) + (Math.abs(z1 - z0) > 0.01 ? pw : 0))
        w.blocks.push({ id, name: "Path", shape: "box", position: [mm((x0 + x1) / 2), 0, mm((z0 + z1) / 2)], yaw: 0, size: [mm(sx), 0.06, mm(sz)], material: "paving", collider: "auto" })
        c.blocks.push(id)
        via.push(id)
    }
    slabBlock(pa[0], pa[1], pb[0], pa[1])
    slabBlock(pb[0], pa[1], pb[0], pb[1])
    record(kind)
    return { world: parseWorld(w), created: c, notes }
}
function doorFront(r: Room, side: Side, pos: number): Vec2 {
    const l = sideLine(r, side)
    const off = 1.0
    return l.along === "x" ? [pos, l.fixed + (side === "s" ? off : -off)] : [l.fixed + (side === "e" ? off : -off), pos]
}

// ---------- world_furnish ----------
type Item = { kit: Furniture; place?: "wall" | "center" | "corner" | "floor"; optional?: boolean; with?: "nightstands" | "chairs" | "chair" }
const PLAN: Record<RoomFunction, Item[]> = {
    generic: [{ kit: "table", with: "chairs" }, { kit: "shelf", optional: true }],
    living: [{ kit: "sofa" }, { kit: "coffee_table", place: "center" }, { kit: "tv_stand" }, { kit: "rug" }, { kit: "armchair", optional: true }, { kit: "shelf", optional: true }, { kit: "plant", optional: true }, { kit: "lamp_floor", optional: true }],
    kitchen: [{ kit: "counter" }, { kit: "stove" }, { kit: "fridge" }, { kit: "sink" }, { kit: "table", with: "chairs", optional: true }],
    dining: [{ kit: "dining_table", with: "chairs" }, { kit: "cabinet" }, { kit: "plant", optional: true }],
    bedroom: [{ kit: "bed", with: "nightstands" }, { kit: "wardrobe" }, { kit: "desk", with: "chair", optional: true }, { kit: "rug", optional: true }, { kit: "plant", optional: true }],
    bathroom: [{ kit: "toilet" }, { kit: "washbasin" }, { kit: "shower" }, { kit: "bathtub", optional: true }],
    office: [{ kit: "desk", with: "chair" }, { kit: "desk", with: "chair" }, { kit: "shelf" }, { kit: "cabinet", optional: true }, { kit: "desk", with: "chair", optional: true }, { kit: "plant", optional: true }],
    meeting: [{ kit: "meeting_table", with: "chairs" }, { kit: "whiteboard" }, { kit: "plant", optional: true }],
    hall: [{ kit: "bench_indoor", optional: true }, { kit: "plant", optional: true }],
    corridor: [{ kit: "plant", optional: true }],
    stair: [],
    shop: [{ kit: "shop_shelf" }, { kit: "shop_shelf" }, { kit: "checkout", place: "center" }, { kit: "shop_shelf", optional: true }, { kit: "shop_shelf", optional: true }],
    storage: [{ kit: "shelf" }, { kit: "crate_stack" }, { kit: "pallet", optional: true }, { kit: "barrel", optional: true }, { kit: "shelf", optional: true }],
    classroom: [{ kit: "whiteboard" }, { kit: "desk", with: "chair" }, { kit: "table", with: "chairs" }, { kit: "table", with: "chairs" }, { kit: "shelf", optional: true }],
    workshop: [{ kit: "workbench" }, { kit: "shelf" }, { kit: "crate_stack" }, { kit: "barrel", optional: true }],
    lobby: [{ kit: "reception", place: "center" }, { kit: "bench_indoor" }, { kit: "plant" }, { kit: "plant", optional: true }],
    cell: [{ kit: "cot" }, { kit: "toilet" }],
}
type Box2 = { x0: number; z0: number; x1: number; z1: number }
const hit = (a: Box2, b: Box2) => a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.z0 < b.z1 - 1e-6 && b.z0 < a.z1 - 1e-6
const YAW: Record<Side, number> = { n: 0, s: Math.PI, w: Math.PI / 2, e: -Math.PI / 2 }
function footprint(x: number, z: number, w: number, d: number, yaw: number): Box2 {
    const c = Math.abs(Math.cos(yaw)),
        s = Math.abs(Math.sin(yaw))
    const ex = (w * c + d * s) / 2,
        ez = (w * s + d * c) / 2
    return { x0: x - ex, z0: z - ez, x1: x + ex, z1: z + ez }
}
export type FurnishOptions = { aisles?: boolean; obstacles?: {min: Vec3; max: Vec3}[]; seed?: number; density?: "sparse" | "normal" | "full"; replace?: boolean }
/** Furnish rooms according to their function. Keeps doors, stairs and a walkway free. */
export function furnish(input: World, roomIds: string[] | undefined, opts: FurnishOptions = {}): GenResult {
    const w = structuredClone(input)
    const c = created()
    const notes: string[] = []
    const t = w.settings.wall
    const ids = roomIds?.length ? roomIds : w.rooms.map((r) => r.id)
    const density = opts.density ?? "normal"
    for (const rid of ids) {
        const r = w.rooms.find((x) => x.id === rid)
        if (!r) throw new FormaError("NOT_FOUND", "Unknown room " + rid)
        if (opts.replace) w.props = w.props.filter((p) => p.room !== r.id)
        const rnd = prng((opts.seed ?? 1) * 7919 + hash(r.id))
        const inner: Box2 = { x0: r.min[0] + t / 2, z0: r.min[1] + t / 2, x1: r.min[0] + r.size[0] - t / 2, z1: r.min[1] + r.size[1] - t / 2 }
        const blocked: Box2[] = []
        // Door clearance (doors of this room and of the rooms behind its walls).
        for (const side of SIDES) {
            const l = sideLine(r, side)
            const spans: { a: number; b: number; kind: string; sill: number }[] = r.openings.filter((o) => o.side === side).map((o) => ({ a: l.a + o.at - o.width / 2, b: l.a + o.at + o.width / 2, kind: o.kind, sill: o.sill }))
            for (const n of neighbours(w, r, side)) {
                const nl = sideLine(n.room, OPPOSITE[side])
                for (const o of n.room.openings) if (o.side === OPPOSITE[side]) spans.push({ a: nl.a + o.at - o.width / 2, b: nl.a + o.at + o.width / 2, kind: o.kind, sill: o.sill })
            }
            for (const s of spans) {
                if (s.kind === "window") continue
                const depth = Math.max(1.1, s.b - s.a)
                const a = s.a - 0.15,
                    b = s.b + 0.15
                blocked.push(
                    side === "n"
                        ? { x0: a, x1: b, z0: inner.z0 - 1, z1: inner.z0 + depth }
                        : side === "s"
                          ? { x0: a, x1: b, z0: inner.z1 - depth, z1: inner.z1 + 1 }
                          : side === "w"
                            ? { x0: inner.x0 - 1, x1: inner.x0 + depth, z0: a, z1: b }
                            : { x0: inner.x1 - depth, x1: inner.x1 + 1, z0: a, z1: b }
                )
            }
        }
        // Link each door to the room centre with a player-width L-shaped aisle.
        if (opts.aisles) {
            const cx = (inner.x0 + inner.x1) / 2, cz = (inner.z0 + inner.z1) / 2
            const radius = w.settings.player.radius + 0.14
            for (const door of [...blocked]) {
                const x = (door.x0 + door.x1) / 2, z = (door.z0 + door.z1) / 2
                const vertical = door.z0 < inner.z0 || door.z1 > inner.z1
                const u = vertical ? x : cx, v = vertical ? cz : z
                for (const [a,b] of [[x,z],[cx,cz]])
                    blocked.push({x0:Math.min(a,u)-radius,x1:Math.max(a,u)+radius,z0:Math.min(b,v)-radius,z1:Math.max(b,v)+radius})
            }
        }
        for (const {min,max} of opts.obstacles ?? [])
            if (max[1] > r.y + .05 && min[1] < r.y + 2)
                blocked.push({x0:min[0]-.1,x1:max[0]+.1,z0:min[2]-.1,z1:max[2]+.1})
        // Stairs, voids and their landings.
        for (const v of r.voids) blocked.push({ x0: v.min[0] - 0.3, z0: v.min[1] - 0.3, x1: v.min[0] + v.size[0] + 0.3, z1: v.min[1] + v.size[1] + 0.3 })
        for (const m of w.modules)
            if ((m.kind === "stairs" || m.kind === "ramp") && Math.abs(m.position[1] - r.y) < 0.3) {
                const f = footprint(m.position[0], m.position[2], m.size[0], m.size[2] + 2.4, m.yaw)
                blocked.push(f)
            }
        // Markers (spawn, NPCs, items ...) on this floor keep a player-sized circle free.
        const pr = w.settings.player.radius + 0.25
        for (const m of w.markers)
            if (m.kind !== "trigger" && Math.abs(m.position[1] - r.y) < 1 && m.position[0] > inner.x0 - pr && m.position[0] < inner.x1 + pr && m.position[2] > inner.z0 - pr && m.position[2] < inner.z1 + pr)
                blocked.push({ x0: m.position[0] - pr, x1: m.position[0] + pr, z0: m.position[2] - pr, z1: m.position[2] + pr })
        const placed: Box2[] = w.props.filter((p) => p.room === r.id).map((p) => propBox(p))
        const windowsOn = (side: Side) => {
            const l = sideLine(r, side)
            return r.openings.filter((o) => o.side === side && o.kind === "window").map((o) => ({ a: l.a + o.at - o.width / 2 - 0.05, b: l.a + o.at + o.width / 2 + 0.05, sill: o.sill }))
        }
        const free = (b: Box2, front?: Box2) =>
            b.x0 >= inner.x0 - 1e-6 && b.x1 <= inner.x1 + 1e-6 && b.z0 >= inner.z0 - 1e-6 && b.z1 <= inner.z1 + 1e-6 && !blocked.some((x) => hit(x, b)) && !placed.some((x) => hit(x, b)) && (!front || !placed.some((x) => hit(x, front)))
        const add = (kit: Furniture, x: number, z: number, yaw: number, size: Vec3): Prop => {
            const p: Prop = { id: nextId(w, "p"), kit, position: [mm(x), mm(r.y), mm(z)], yaw: mm(yaw), scale: 1, room: r.id, level: r.level, collider: "auto", ...(sizeEq(size, FURNITURE_DEFS[kit].size) ? {} : { size }) }
            w.props.push(p)
            c.props.push(p.id)
            if (kit !== "rug") placed.push(footprint(x, z, size[0], size[2], yaw))
            return p
        }
        const area = (inner.x1 - inner.x0) * (inner.z1 - inner.z0)
        const used = () => placed.reduce((s, b) => s + (b.x1 - b.x0) * (b.z1 - b.z0), 0)
        const limit = density === "sparse" ? 0.22 : density === "full" ? 0.5 : 0.38
        const plan = PLAN[r.fn].filter((it) => density !== "sparse" || !it.optional)
        for (const it of plan) {
            const def = FURNITURE_DEFS[it.kit]
            let size: Vec3 = [...def.size]
            // Scale long items down to fit small rooms.
            const maxLen = Math.max(inner.x1 - inner.x0, inner.z1 - inner.z0) - 0.4
            if (size[0] > maxLen) size = [mm(Math.max(0.8, maxLen)), size[1], size[2]]
            if (it.optional && used() + size[0] * size[2] > area * limit) continue
            const place = it.place ?? def.place
            let p: Prop | undefined
            if (place === "center" || place === "floor") {
                const cx = (inner.x0 + inner.x1) / 2,
                    cz = (inner.z0 + inner.z1) / 2
                const yaw = inner.x1 - inner.x0 >= inner.z1 - inner.z0 ? 0 : Math.PI / 2
                const ring = it.with === "chairs" ? 0.75 : 0
                const cand: [number, number][] = [[cx, cz], ...[0.5, 1, 1.5, 2].flatMap((d) => [[cx + d, cz], [cx - d, cz], [cx, cz + d], [cx, cz - d]] as [number, number][])]
                for (const [x, z] of cand) {
                    const fb = footprint(x, z, size[0], size[2] + ring * 2, yaw)
                    const ok = place === "floor" ? !blocked.some((b) => hit(b, fb)) && fb.x0 >= inner.x0 && fb.x1 <= inner.x1 && fb.z0 >= inner.z0 && fb.z1 <= inner.z1 : free(fb)
                    if (ok) {
                        p = add(it.kit, x, z, yaw, size)
                        break
                    }
                }
            } else {
                const sides = [...SIDES].sort((a, b) => sideLength(r, b) - sideLength(r, a) || rnd() - 0.5)
                const tries: { side: Side; along: number }[] = []
                for (const side of sides) {
                    const l = sideLine(r, side)
                    const a0 = l.a + t / 2 + size[0] / 2,
                        a1 = l.b - t / 2 - size[0] / 2
                    if (a1 < a0) continue
                    if (place === "corner") tries.push({ side, along: a0 }, { side, along: a1 })
                    else {
                        const mid = (a0 + a1) / 2
                        for (let d = 0; d <= (a1 - a0) / 2 + 1e-6; d += 0.1) tries.push({ side, along: mid + d }, { side, along: mid - d })
                    }
                }
                for (const tr of tries) {
                    const l = sideLine(r, tr.side)
                    const inward = tr.side === "n" || tr.side === "w" ? 1 : -1
                    const off = l.fixed + inward * (t / 2 + size[2] / 2 + 0.01)
                    const [x, z] = l.along === "x" ? [tr.along, off] : [off, tr.along]
                    const yaw = YAW[tr.side]
                    const fb = footprint(x, z, size[0], size[2], yaw)
                    const fr = footprint(...shift(x, z, yaw, size[2] / 2 + def.front / 2), size[0], def.front, yaw)
                    if (!free(fb, fr)) continue
                    // Tall items stay clear of windows.
                    if (windowsOn(tr.side).some((win) => size[1] > win.sill - 0.05 && tr.along + size[0] / 2 > win.a && tr.along - size[0] / 2 < win.b)) continue
                    p = add(it.kit, x, z, yaw, size)
                    break
                }
            }
            if (!p) {
                if (!it.optional) notes.push(r.id + ": no space for " + it.kit)
                continue
            }
            // Companions.
            const [px, , pz] = p.position
            if (it.with === "nightstands") {
                const ns = FURNITURE_DEFS.nightstand.size
                for (const sgn of [-1, 1]) {
                    const [dx, dz] = rotate(sgn * (size[0] / 2 + ns[0] / 2 + 0.05), -size[2] / 2 + ns[2] / 2, p.yaw)
                    const fb = footprint(px + dx, pz + dz, ns[0], ns[2], p.yaw)
                    if (free(fb)) add("nightstand", px + dx, pz + dz, p.yaw, [...ns])
                }
            } else if (it.with === "chair") {
                const ch = FURNITURE_DEFS[r.fn === "office" ? "office_chair" : "chair"]
                const [dx, dz] = rotate(0, size[2] / 2 + 0.15, p.yaw)
                add(r.fn === "office" ? "office_chair" : "chair", px + dx, pz + dz, p.yaw + Math.PI, [...ch.size])
            } else if (it.with === "chairs") {
                const ch = FURNITURE_DEFS.chair.size
                const per = Math.max(1, Math.floor(size[0] / 0.65))
                for (const sgn of [-1, 1])
                    for (let i = 0; i < per; i++) {
                        const lx = -size[0] / 2 + (size[0] * (i + 0.5)) / per
                        const [dx, dz] = rotate(lx, sgn * (size[2] / 2 + 0.12), p.yaw)
                        const yaw = p.yaw + (sgn > 0 ? Math.PI : 0)
                        const fb = footprint(px + dx, pz + dz, ch[0], ch[2], yaw)
                        if (fb.x0 >= inner.x0 && fb.x1 <= inner.x1 && fb.z0 >= inner.z0 && fb.z1 <= inner.z1 && !blocked.some((b) => hit(b, fb))) add("chair", px + dx, pz + dz, yaw, [...ch])
                    }
            }
        }
    }
    return { world: parseWorld(w), created: c, notes }
}
const sizeEq = (a: Vec3, b: Vec3) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6)
const shift = (x: number, z: number, yaw: number, d: number): [number, number] => {
    const [dx, dz] = rotate(0, d, yaw)
    return [x + dx, z + dz]
}
function propBox(p: Prop): Box2 {
    const s = p.size ?? (p.kit ? FURNITURE_DEFS[p.kit].size : [1, 1, 1])
    const k = p.size ? [1, 1, 1] : scaleVec(p.scale).map(Math.abs)
    return footprint(p.position[0], p.position[2], s[0] * k[0], s[2] * k[2], p.yaw)
}
function hash(s: string) {
    let h = 2166136261
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
    return h >>> 0
}

// ---------- world_generate ----------
export const GENERATE_TEMPLATES = ["arena", "house", "apartment", "office", "street", "village", "dungeon"] as const
export type GenerateTemplate = (typeof GENERATE_TEMPLATES)[number]
export type GenerateParams = { seed?: number; count?: number; storeys?: number; furnish?: boolean; size?: Vec2; origin?: Vec2 }
const marker = (w: World, kind: Marker["kind"], p: Vec3, extra: Partial<Marker> = {}): Marker => {
    const m: Marker = { id: nextId(w, kind === "spawn" ? "spawn" : kind === "checkpoint" ? "cp" : kind === "npc" ? "npc" : "mk"), kind, position: [mm(p[0]), mm(p[1]), mm(p[2])], yaw: 0, ...extra }
    w.markers.push(m)
    return m
}
/** Generate a parametric environment into the world (added to existing content). */
export function generate(input: World, template: GenerateTemplate, params: GenerateParams = {}): GenResult {
    let w = structuredClone(input)
    const all = created()
    const notes: string[] = []
    const seed = params.seed ?? 1
    const rnd = prng(seed)
    const [ox, oz] = params.origin ?? [0, 0]
    const merge = (r: GenResult) => {
        w = r.world
        for (const k of Object.keys(all) as (keyof Created)[]) all[k].push(...r.created[k])
        notes.push(...r.notes)
        return r
    }
    const furnishAll = params.furnish ?? true
    const block = (shape: "box" | "ramp" | "stairs" | "cylinder", p: Vec3, size: Vec3, material = "blockout", yaw = 0, name?: string) => {
        const id = nextId(w, "k")
        w.blocks.push({ id, name, shape, position: [mm(p[0]), mm(p[1]), mm(p[2])], yaw: mm(yaw), size: size.map(mm) as Vec3, material, collider: "auto" })
        all.blocks.push(id)
        return id
    }
    const addMarker = (kind: Marker["kind"], p: Vec3, extra: Partial<Marker> = {}) => all.markers.push(marker(w, kind, p, extra).id)
    if (template === "arena") {
        const [W, D] = params.size ?? [40, 40]
        block("box", [ox, 0, oz], [W, 0.2, D], "concrete", 0, "Floor")
        for (const [x, z, sx, sz] of [
            [0, -D / 2, W + 1, 1],
            [0, D / 2, W + 1, 1],
            [-W / 2, 0, 1, D],
            [W / 2, 0, 1, D],
        ])
            block("box", [ox + x, 0.2, oz + z], [sx, 4, sz], "blockout_alt", 0, "Perimeter")
        block("box", [ox, 0.2, oz], [8, 2.5, 8], "blockout", 0, "Platform")
        block("ramp", [ox, 0.2, oz + 4 + 3.75], [3, 2.5, 7.5], "blockout", 0, "Ramp")
        block("stairs", [ox, 0.2, oz - 4 - 2.25], [2.5, 2.5, 4.5], "blockout", Math.PI, "Stairs")
        const n = params.count ?? 10
        for (let i = 0; i < n; i++) {
            const x = ox + (rnd() - 0.5) * (W - 8),
                z = oz + (rnd() - 0.5) * (D - 8)
            if (Math.abs(x - ox) < 7 && Math.abs(z - oz) < 9) continue
            block("box", [x, 0.2, z], [r1(1 + rnd() * 2.5), r1(1 + rnd() * 1.2), r1(1 + rnd() * 2.5)], "blockout_alt", Math.round(rnd() * 4) * (Math.PI / 4), "Cover")
        }
        addMarker("spawn", [ox - W / 2 + 3, 0.2, oz + D / 2 - 3], { yaw: mm(Math.PI * 0.75) })
        addMarker("checkpoint", [ox, 2.7, oz])
        for (let i = 0; i < 3; i++) addMarker("npc", [ox + W / 2 - 4 - i * 3, 0.2, oz - D / 2 + 4])
        return { world: parseWorld(w), created: all, notes }
    }
    if (template === "house" || template === "apartment" || template === "office") {
        const r = merge(addBuilding(w, { type: template, center: [ox, oz], storeys: params.storeys, size: params.size, furnish: furnishAll, seed, entrance: "s" }))
        const b = w.buildings.find((x) => x.id === r.created.buildings[0])!
        const spawnZ = b.min[1] + b.size[1] + 6
        addMarker("spawn", [ox, 0, spawnZ], { yaw: mm(Math.PI) })
        merge(connect(w, { a: b.id, b: all.markers.at(-1)! }))
        return { world: parseWorld(w), created: all, notes }
    }
    if (template === "street") {
        const n = Math.max(1, Math.min(16, params.count ?? 4))
        const lot = 16
        const len = n * lot + 8
        const x0 = ox - len / 2
        block("box", [ox, 0, oz], [len, 0.04, 8], "asphalt", 0, "Road")
        for (const sgn of [-1, 1]) block("box", [ox, 0, oz + sgn * 5.5], [len, 0.15, 3], "paving", 0, "Sidewalk")
        const types: Building["type"][] = ["house", "shop", "apartment", "house", "office"]
        for (let i = 0; i < n; i++) {
            for (const sgn of [-1, 1]) {
                const type = types[Math.floor(rnd() * types.length)]
                const size: Vec2 = type === "apartment" || type === "office" ? [14, 11] : type === "shop" ? [11, 10] : [11, 9]
                const cx = x0 + 4 + lot * i + lot / 2
                const cz = oz + sgn * (7 + 2 + size[1] / 2)
                const storeys = type === "house" ? 2 : type === "shop" ? 2 : 3
                const r = merge(addBuilding(w, { type, center: [cx, cz], size, storeys, entrance: sgn < 0 ? "s" : "n", furnish: furnishAll && n <= 4, seed: seed + i * 13 + (sgn > 0 ? 7 : 0) }))
                const b = r.created.buildings[0]
                merge(connect(w, { a: b, b: cx + "," + (oz + sgn * 5.5) }))
            }
            for (const sgn of [-1, 1]) {
                const id = nextId(w, "p")
                w.props.push({ id, ref: { asset: "lamp", mode: "latest" }, position: [mm(x0 + 4 + lot * i), 0.15, mm(oz + sgn * 6.6)], yaw: sgn < 0 ? 0 : Math.PI, scale: 1, collider: "auto" })
                all.props.push(id)
            }
        }
        addMarker("spawn", [x0 + 2, 0.05, oz + 1.8], { yaw: mm(Math.PI / 2) })
        for (let i = 1; i <= Math.min(n, 4); i++) addMarker("checkpoint", [x0 + (len * i) / (Math.min(n, 4) + 1), 0.05, oz])
        return { world: parseWorld(w), created: all, notes }
    }
    if (template === "village") {
        const n = Math.max(1, Math.min(20, params.count ?? 6))
        block("box", [ox, 0, oz], [16, 0.08, 16], "paving", 0, "Plaza")
        const id = nextId(w, "p")
        w.props.push({ id, ref: { asset: "fountain", mode: "latest" }, position: [ox, 0.08, oz], yaw: 0, scale: 1, collider: "auto" })
        all.props.push(id)
        for (let i = 0; i < n; i++) {
            const ang = (i / n) * Math.PI * 2 + rnd() * 0.3
            const rad = 22 + rnd() * 8
            const cx = Math.round((ox + Math.cos(ang) * rad) * 2) / 2,
                cz = Math.round((oz + Math.sin(ang) * rad) * 2) / 2
            const dx = ox - cx,
                dz = oz - cz
            const entrance: Side = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? "e" : "w") : dz > 0 ? "s" : "n"
            const r = merge(addBuilding(w, { type: "house", center: [cx, cz], size: [10 + Math.round(rnd() * 2), 9], storeys: 2, entrance, furnish: furnishAll && n <= 6, seed: seed + i, roof: { type: "gable" } }))
            const edge: Vec2 = Math.abs(dx) > Math.abs(dz) ? [ox - Math.sign(dx) * 8, oz] : [ox, oz - Math.sign(dz) * 8]
            merge(connect(w, { a: r.created.buildings[0], b: edge[0] + "," + edge[1] }))
        }
        addMarker("spawn", [ox, 0.08, oz + 6], { yaw: mm(Math.PI) })
        return { world: parseWorld(w), created: all, notes }
    }
    // dungeon
    const cols = Math.max(2, Math.min(8, params.size?.[0] ?? 4)),
        rows = Math.max(1, Math.min(8, params.size?.[1] ?? 3))
    const cell = 7,
        gap = 5
    const grid: string[][] = []
    for (let j = 0; j < rows; j++) {
        grid.push([])
        for (let i = 0; i < cols; i++) {
            const size: Vec2 = [r1(5 + rnd() * 2), r1(5 + rnd() * 2)]
            const cx = ox + (i - (cols - 1) / 2) * (cell + gap),
                cz = oz + (j - (rows - 1) / 2) * (cell + gap)
            const fn: RoomFunction = rnd() < 0.3 ? "storage" : rnd() < 0.5 ? "cell" : "generic"
            const r = merge(addRoom(w, { center: [cx, cz], size, fn, y: 0.15, height: 3.2, floor: "stone", wall: "stone", ceilingMaterial: "stone", windows: "none" }))
            grid[j].push(r.created.rooms[0])
        }
    }
    // Spanning tree (randomised DFS) plus a few loops.
    const seen = new Set<string>()
    const edges: [string, string][] = []
    const stack: [number, number][] = [[0, 0]]
    seen.add("0,0")
    while (stack.length) {
        const [i, j] = stack[stack.length - 1]
        const opts = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([di, dj]) => [i + di, j + dj] as [number, number]).filter(([a, b]) => a >= 0 && b >= 0 && a < cols && b < rows && !seen.has(a + "," + b))
        if (!opts.length) {
            stack.pop()
            continue
        }
        const [ni, nj] = opts[Math.floor(rnd() * opts.length)]
        seen.add(ni + "," + nj)
        edges.push([grid[j][i], grid[nj][ni]])
        stack.push([ni, nj])
    }
    for (let k = 0; k < Math.floor((cols * rows) / 4); k++) {
        const i = Math.floor(rnd() * (cols - 1)),
            j = Math.floor(rnd() * rows)
        const e: [string, string] = [grid[j][i], grid[j][i + 1]]
        if (!edges.some(([a, b]) => (a === e[0] && b === e[1]) || (a === e[1] && b === e[0]))) edges.push(e)
    }
    for (const [a, b] of edges) {
        try {
            merge(connect(w, { a, b, kind: "corridor", corridorWidth: 1.8 }))
        } catch (e) {
            notes.push(String((e as Error).message))
        }
    }
    for (const id of all.rooms) {
        const r = w.rooms.find((x) => x.id === id)!
        if (r.fn === "corridor") Object.assign(r, { floor: "stone", wall: "stone", ceilingMaterial: "stone" })
    }
    if (furnishAll) merge(furnish(w, grid.flat(), { seed, density: "sparse" }))
    const first = w.rooms.find((r) => r.id === grid[0][0])!,
        last = w.rooms.find((r) => r.id === grid[rows - 1][cols - 1])!
    addMarker("spawn", freeSpot(w, first), { room: first.id })
    addMarker("checkpoint", freeSpot(w, last), { room: last.id, name: "Exit" })
    for (const row of grid)
        for (const id of row)
            if (rnd() < 0.35 && id !== first.id) {
                const r = w.rooms.find((x) => x.id === id)!
                addMarker("npc", freeSpot(w, r, 0.3), { room: id })
            }
    w.environment = { ...w.environment, preset: "night" }
    return { world: parseWorld(w), created: all, notes }
}

/** A floor point in a room that keeps a player radius clear of furniture, closest to the wanted fraction of the room. */
export function freeSpot(w: World, r: Room, fx = 0.5, fz = 0.5): Vec3 {
    const rad = w.settings.player.radius + 0.1
    const boxes = w.props.filter((p) => p.room === r.id && p.kit !== "rug").map(propBox)
    const t = w.settings.wall / 2 + rad
    const cands: [number, number][] = []
    for (let x = r.min[0] + t; x <= r.min[0] + r.size[0] - t + 1e-6; x += 0.25) for (let z = r.min[1] + t; z <= r.min[1] + r.size[1] - t + 1e-6; z += 0.25) cands.push([x, z])
    const want: Vec2 = [r.min[0] + r.size[0] * fx, r.min[1] + r.size[1] * fz]
    cands.sort((a, b) => Math.hypot(a[0] - want[0], a[1] - want[1]) - Math.hypot(b[0] - want[0], b[1] - want[1]))
    const ok = cands.find(([x, z]) => !boxes.some((b) => x + rad > b.x0 && x - rad < b.x1 && z + rad > b.z0 && z - rad < b.z1))
    const [x, z] = ok ?? want
    return [mm(x), r.y, mm(z)]
}
/** New world, optionally filled from a template. */
export function createWorld(name: string, id?: string, template: "empty" | GenerateTemplate = "empty", params: GenerateParams = {}): GenResult {
    const w = emptyWorld(name, id)
    if (template === "empty") return { world: w, created: created(), notes: [] }
    return generate(w, template, params)
}
