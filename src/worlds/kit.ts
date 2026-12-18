import { markerZone } from "./schema"
/**
 * World compiler: turns a forma.world document into solids (boxes, wedges, cylinders), colliders and lights.
 * Pure and deterministic, runs in Node (agent ops, export) and in the browser (editor, preview).
 *
 * Solids are positioned by their bounding-box centre c, size s, yaw (around +y) and optional tilt (around local x,
 * applied before yaw). Wedges have their full height at local -z and zero height at +z.
 *
 * Walls of rooms are merged per wall line, so two adjacent rooms produce one wall with one material per face. Door,
 * window and arch openings are cut out of that wall, whichever room defines them.
 */
import * as T from "three"
import { FURNITURE_DEFS } from "./furniture"
import { meshDataBounds } from "./meshdata"
import { TransformResolver, boxCorners, decompose, isExtended, scaleVec, yawOf, type Quat } from "./transform"
import {
    mm,
    sideLine,
    type Block,
    type Building,
    type KitModule,
    type Opening,
    type Prop,
    type Room,
    type Side,
    type Vec3,
    type World,
} from "./schema"

export type SolidKind = "box" | "wedge" | "cyl" | "cone" | "sphere"
export type Role =
    | "wall"
    | "floor"
    | "ceiling"
    | "roof"
    | "stairs"
    | "frame"
    | "glass"
    | "block"
    | "module"
    | "furniture"
    | "ground"
    | "railing"
/**
 * q (1.1.0): full rotation, overrides yaw/tilt. taper: cone top radius / bottom radius. seg: round segments.
 * color: imported colour override of the material slot. shadow: cast/receive flags of imported elements.
 */
/** sh: shadow flags when not both on (imported blocks): "c" cast only, "r" receive only, "-" neither. */
export type Solid = { kind: SolidKind; c: Vec3; s: Vec3; yaw: number; tilt?: number; q?: Quat; taper?: number; seg?: number; color?: string; mat: string; src: string; level: number; role: Role; sh?: "c" | "r" | "-" }
export type ColliderShape = "box" | "convex" | "cylinder" | "sphere" | "capsule"
export type CompiledCollider = {
    role?: Role
    surface?: string
    id: string
    /** Element the collider belongs to. */
    src: string
    shape: ColliderShape
    /** Centre. */
    c: Vec3
    /** box/cylinder: full size; sphere: [r,r,r]; capsule: [r, height, r]. */
    s: Vec3
    yaw: number
    tilt?: number
    /** Full rotation [x,y,z,w] (1.1.0); overrides yaw and tilt. */
    q?: Quat
    /** convex: hull points in world space. */
    points?: Vec3[]
    trigger: boolean
    level: number
    auto: boolean
}
export type Light = { id: string; room: string; position: Vec3; color: string; intensity: number; range: number; level: number }
export type Compiled = { solids: Solid[]; colliders: CompiledCollider[]; lights: Light[]; levels: number[] }
export type PropBounds = (p: Prop) => { min: Vec3; max: Vec3 } | undefined
export type CompileOptions = { boundsOf?: PropBounds; ground?: boolean }

type R2 = { a0: number; a1: number; b0: number; b1: number }
/** Subtract holes from a rectangle (2D, axis aligned). Returns disjoint rectangles covering the rest. */
export function subtract(r: R2, holes: R2[]): R2[] {
    let parts = [r]
    for (const h of holes) {
        const next: R2[] = []
        for (const p of parts) {
            const a0 = Math.max(p.a0, h.a0),
                a1 = Math.min(p.a1, h.a1),
                b0 = Math.max(p.b0, h.b0),
                b1 = Math.min(p.b1, h.b1)
            if (a1 - a0 <= 1e-6 || b1 - b0 <= 1e-6) {
                next.push(p)
                continue
            }
            if (a0 - p.a0 > 1e-6) next.push({ a0: p.a0, a1: a0, b0: p.b0, b1: p.b1 })
            if (p.a1 - a1 > 1e-6) next.push({ a0: a1, a1: p.a1, b0: p.b0, b1: p.b1 })
            if (b0 - p.b0 > 1e-6) next.push({ a0, a1, b0: p.b0, b1: b0 })
            if (p.b1 - b1 > 1e-6) next.push({ a0, a1, b0: b1, b1: p.b1 })
        }
        parts = next
    }
    return parts
}
/** Local offset (x, y, z) rotated by yaw, as Object3D.rotation.y does. */
export function rotate(x: number, z: number, yaw: number): [number, number] {
    const c = Math.cos(yaw),
        s = Math.sin(yaw)
    return [x * c + z * s, -x * s + z * c]
}
const at = (p: Vec3, yaw: number, lx: number, ly: number, lz: number): Vec3 => {
    const [dx, dz] = rotate(lx, lz, yaw)
    return [p[0] + dx, p[1] + ly, p[2] + dz]
}
const roomTop = (r: Room) => r.y + r.height

// ---------- Room walls ----------
type Seg = { room: Room; side: Side; a: number; b: number; y0: number; y1: number }
type Hole = { frameMaterial?: string; a0: number; a1: number; y0: number; y1: number; kind: Opening["kind"]; id: string; room: string }
function wallLines(w: World) {
    const slab = w.settings.slab
    const lines = new Map<string, { along: "x" | "z"; fixed: number; segs: Seg[]; holes: Hole[] }>()
    for (const r of w.rooms)
        for (const side of ["n", "e", "s", "w"] as Side[]) {
            if (r.open.includes(side)) continue
            const l = sideLine(r, side)
            const key = l.along + ":" + mm(l.fixed)
            let line = lines.get(key)
            if (!line) lines.set(key, (line = { along: l.along, fixed: l.fixed, segs: [], holes: [] }))
            line.segs.push({ room: r, side, a: l.a, b: l.b, y0: r.y - (r.floorSlab ? slab : 0), y1: roomTop(r) })
            for (const o of r.openings)
                if (o.side === side)
                    line.holes.push({ a0: l.a + o.at - o.width / 2, a1: l.a + o.at + o.width / 2, y0: r.y + o.sill, y1: r.y + o.sill + o.height, kind: o.kind, frameMaterial:o.frameMaterial, id: o.id, room: r.id })
        }
    return lines
}
/** Which side of a wall line a room lies on: +1 = towards +z / +x. */
const sideSign = (s: Side) => (s === "n" || s === "w" ? 1 : -1)

function facadeOf(w: World, r: Room) {
    return (r.building && w.buildings.find((b) => b.id === r.building)?.facade) || "facade"
}
function compileWalls(w: World, out: Solid[]) {
    const t = w.settings.wall
    for (const line of wallLines(w).values()) {
        // Elementary intervals along the line, each with its covering segments.
        const cuts = [...new Set(line.segs.flatMap((s) => [mm(s.a), mm(s.b)]))].sort((a, b) => a - b)
        type Run = { a: number; b: number; y0: number; y1: number; plus?: Room; minus?: Room; owner: Seg }
        const runs: Run[] = []
        for (let i = 0; i < cuts.length - 1; i++) {
            const a = cuts[i],
                b = cuts[i + 1]
            const cover = line.segs.filter((s) => s.a <= a + 1e-6 && s.b >= b - 1e-6)
            if (!cover.length) continue
            // Vertical union of the covering segments (usually identical ranges).
            const bands = cover.map((s) => [s.y0, s.y1] as [number, number]).sort((x, y) => x[0] - y[0])
            const merged: [number, number][] = []
            for (const band of bands) {
                const last = merged.at(-1)
                // Touching bands (stacked storeys) stay separate so each storey can be hidden on its own.
                if (last && band[0] < last[1] - 1e-6) last[1] = Math.max(last[1], band[1])
                else merged.push([...band])
            }
            for (const [y0, y1] of merged) {
                const inBand = cover.filter((s) => s.y0 < y1 - 1e-6 && s.y1 > y0 + 1e-6)
                const plus = inBand.find((s) => sideSign(s.side) > 0)?.room
                const minus = inBand.find((s) => sideSign(s.side) < 0)?.room
                const prev = runs.at(-1)
                if (prev && Math.abs(prev.b - a) < 1e-6 && Math.abs(prev.y0 - y0) < 1e-6 && Math.abs(prev.y1 - y1) < 1e-6 && prev.plus === plus && prev.minus === minus) prev.b = b
                else runs.push({ a, b, y0, y1, plus, minus, owner: inBand[0] })
            }
        }
        for (const run of runs) {
            const holes = line.holes.filter((h) => h.a1 > run.a && h.a0 < run.b && h.y1 > run.y0 && h.y0 < run.y1)
            const room = run.owner.room
            const level = room.level
            const matPlus = run.plus?.wall ?? facadeOf(w, room)
            const matMinus = run.minus?.wall ?? facadeOf(w, room)
            const pieces = subtract({ a0: run.a, a1: run.b, b0: run.y0, b1: run.y1 }, holes.map((h) => ({ a0: h.a0, a1: h.a1, b0: h.y0, b1: h.y1 })))
            const layers: { off: number; th: number; mat: string }[] =
                matPlus === matMinus ? [{ off: 0, th: t, mat: matPlus }] : [{ off: t / 4, th: t / 2, mat: matPlus }, { off: -t / 4, th: t / 2, mat: matMinus }]
            for (const p of pieces)
                for (const l of layers) {
                    const ca = (p.a0 + p.a1) / 2,
                        len = p.a1 - p.a0,
                        cy = (p.b0 + p.b1) / 2,
                        h = p.b1 - p.b0
                    // Wall ends overlap by half a wall thickness so corners close.
                    const ext = (Math.abs(p.a0 - run.a) < 1e-6 ? t / 2 : 0) + (Math.abs(p.a1 - run.b) < 1e-6 ? t / 2 : 0)
                    const shift = ((Math.abs(p.a1 - run.b) < 1e-6 ? t / 2 : 0) - (Math.abs(p.a0 - run.a) < 1e-6 ? t / 2 : 0)) / 2
                    const c: Vec3 = line.along === "x" ? [ca + shift, cy, line.fixed + l.off] : [line.fixed + l.off, cy, ca + shift]
                    const s: Vec3 = line.along === "x" ? [len + ext, h, l.th] : [l.th, h, len + ext]
                    out.push({ kind: "box", c, s, yaw: 0, mat: l.mat, src: room.id, level, role: "wall" })
                }
            for (const h of holes) openingTrim(line.along, line.fixed, h, t, level, out)
        }
    }
}
/** Frames, sills and glass of one opening in a wall line. */
function openingTrim(along: "x" | "z", fixed: number, h: Hole, t: number, level: number, out: Solid[]) {
    if (h.kind === "arch") return
    const src = h.room
    const put = (a: number, y: number, len: number, hgt: number, depth: number, mat: string, role: Role) =>
        out.push({
            kind: "box",
            c: along === "x" ? [a, y, fixed] : [fixed, y, a],
            s: along === "x" ? [len, hgt, depth] : [depth, hgt, len],
            yaw: 0,
            mat,
            src,
            level,
            role,
        })
    const f = 0.06,
        w = h.a1 - h.a0,
        hh = h.y1 - h.y0,
        ca = (h.a0 + h.a1) / 2
    if (h.kind === "door") {
        const mat = "wood_dark"
        put(h.a0 + f / 2, h.y0 + hh / 2, f, hh, t + 0.04, mat, "frame")
        put(h.a1 - f / 2, h.y0 + hh / 2, f, hh, t + 0.04, mat, "frame")
        put(ca, h.y1 - f / 2, w, f, t + 0.04, mat, "frame")
        return
    }
    const mat = h.frameMaterial ?? "steel_dark"
    put(ca, h.y0 - 0.02, w + 0.12, 0.04, t + 0.1, "stone", "frame")
    put(h.a0 + f / 2, h.y0 + hh / 2, f, hh, t * 0.6, mat, "frame")
    put(h.a1 - f / 2, h.y0 + hh / 2, f, hh, t * 0.6, mat, "frame")
    put(ca, h.y1 - f / 2, w, f, t * 0.6, mat, "frame")
    put(ca, h.y0 + f / 2, w, f, t * 0.6, mat, "frame")
    if (w > 1.3) put(ca, h.y0 + hh / 2, 0.05, hh - 2 * f, t * 0.5, mat, "frame")
    if (hh > 1.5) put(ca, h.y0 + hh * 0.62, w - 2 * f, 0.04, t * 0.5, mat, "frame")
    put(ca, h.y0 + hh / 2, w - 2 * f, hh - 2 * f, 0.02, "glass", "glass")
}

// ---------- Floors and ceilings ----------
function compileSlabs(w: World, out: Solid[]) {
    const { wall: t, slab } = w.settings
    for (const r of w.rooms) {
        // Slabs reach under the walls but stop 2 cm short of the outer face, so their edges never show on facades.
        const e = Math.max(0, t / 2 - 0.02)
        const outer = { a0: r.min[0] - e, a1: r.min[0] + r.size[0] + e, b0: r.min[1] - e, b1: r.min[1] + r.size[1] + e }
        if (r.floorSlab) {
            const holes = r.voids.map((v) => ({ a0: v.min[0], a1: v.min[0] + v.size[0], b0: v.min[1], b1: v.min[1] + v.size[1] }))
            for (const p of subtract(outer, holes))
                out.push({ kind: "box", c: [(p.a0 + p.a1) / 2, r.y - slab / 2, (p.b0 + p.b1) / 2], s: [p.a1 - p.a0, slab, p.b1 - p.b0], yaw: 0, mat: r.floor, src: r.id, level: r.level, role: "floor" })
        }
        // Rooms outside buildings get a weather cap on their ceiling slab.
        if (r.ceiling && !r.building)
            out.push({
                kind: "box",
                c: [(outer.a0 + outer.a1) / 2, roomTop(r) + slab + 0.03, (outer.b0 + outer.b1) / 2],
                s: [outer.a1 - outer.a0 + 0.1, 0.06, outer.b1 - outer.b0 + 0.1],
                yaw: 0,
                mat: "concrete",
                src: r.id,
                level: r.level,
                role: "roof",
            })
        if (r.ceiling)
            out.push({
                kind: "box",
                c: [(outer.a0 + outer.a1) / 2, roomTop(r) + slab / 2, (outer.b0 + outer.b1) / 2],
                s: [outer.a1 - outer.a0, slab, outer.b1 - outer.b0],
                yaw: 0,
                mat: r.ceilingMaterial,
                src: r.id,
                level: r.level,
                role: "ceiling",
            })
    }
}

// ---------- Roofs ----------
export const buildingTop = (b: Building) => b.y + b.storeys * b.storeyHeight
function compileRoof(w: World, b: Building, out: Solid[]) {
    const t = w.settings.wall
    const level = b.storeys - 1
    const top = buildingTop(b)
    const x0 = b.min[0] - t / 2,
        z0 = b.min[1] - t / 2,
        W = b.size[0] + t,
        D = b.size[1] + t
    const cx = x0 + W / 2,
        cz = z0 + D / 2
    const r = b.roof
    const push = (s: Omit<Solid, "src" | "level">) => out.push({ ...s, src: b.id, level })
    if (r.type === "none") return
    if (r.type === "flat") {
        const ph = 0.45,
            pt = t
        push({ kind: "box", c: [cx, top + 0.03, cz], s: [W, 0.06, D], yaw: 0, mat: r.material, role: "roof" })
        push({ kind: "box", c: [cx, top + ph / 2, z0 + pt / 2], s: [W, ph, pt], yaw: 0, mat: b.facade, role: "roof" })
        push({ kind: "box", c: [cx, top + ph / 2, z0 + D - pt / 2], s: [W, ph, pt], yaw: 0, mat: b.facade, role: "roof" })
        push({ kind: "box", c: [x0 + pt / 2, top + ph / 2, cz], s: [pt, ph, D - 2 * pt], yaw: 0, mat: b.facade, role: "roof" })
        push({ kind: "box", c: [x0 + W - pt / 2, top + ph / 2, cz], s: [pt, ph, D - 2 * pt], yaw: 0, mat: b.facade, role: "roof" })
        return
    }
    const alongX = r.ridge === "x" || (r.ridge === "auto" && W >= D)
    // In "ridge space" L runs along the ridge, S across it.
    const L = alongX ? W : D,
        S = alongX ? D : W
    const yawBase = alongX ? 0 : Math.PI / 2
    const pitch = (r.pitch * Math.PI) / 180
    const ov = r.overhang
    const th = 0.14
    const sinP = Math.sin(pitch),
        cosP = Math.cos(pitch)
    /** Roof slab on a plane falling towards +z in ridge space; zc/yc = centre of the slab's lower surface. */
    const slab = (zc: number, yc: number, length: number, yaw: number) => {
        const [ox, oz] = rotate(0, zc + (th / 2) * sinP, yawBase)
        push({ kind: "box", c: [cx + ox, yc + (th / 2) * cosP, cz + oz], s: [L + 2 * ov, th, length], yaw, tilt: pitch, mat: r.material, role: "roof" })
    }
    if (r.type === "gable") {
        const rise = (S / 2) * Math.tan(pitch)
        for (const sgn of [1, -1]) {
            const yaw = yawBase + (sgn > 0 ? 0 : Math.PI)
            const [ox, oz] = rotate(0, (sgn * S) / 4, yawBase)
            push({ kind: "wedge", c: [cx + ox, top + rise / 2, cz + oz], s: [L, rise, S / 2], yaw, mat: b.facade, role: "roof" })
            const zm = (S / 2 + ov) / 2
            const [sx, sz] = rotate(0, sgn * (zm + (th / 2) * sinP), yawBase)
            push({
                kind: "box",
                c: [cx + sx, top + rise - zm * Math.tan(pitch) + (th / 2) * cosP, cz + sz],
                s: [L + 2 * ov, th, (S / 2 + ov) / cosP],
                yaw,
                tilt: pitch,
                mat: r.material,
                role: "roof",
            })
        }
        return
    }
    // Shed: one slope, high side towards -z in ridge space.
    const rise = S * Math.tan(pitch)
    push({ kind: "wedge", c: [cx, top + rise / 2, cz], s: [L, rise, S], yaw: yawBase, mat: b.facade, role: "roof" })
    slab(0, top + rise / 2, (S + 2 * ov) / cosP, yawBase)
}

// ---------- Modules and blocks ----------
function stairsSolids(p: Vec3, yaw: number, size: Vec3, steps: number, mat: string, src: string, level: number, role: Role, out: Solid[]) {
    const [w, h, d] = size
    const rise = h / steps,
        run = d / steps
    for (let i = 0; i < steps; i++) {
        const hh = rise * (i + 1)
        out.push({ kind: "box", c: at(p, yaw, 0, hh / 2, d / 2 - run * (i + 0.5)), s: [w, hh, run], yaw, mat, src, level, role })
    }
}
export const defaultSteps = (h: number) => Math.max(1, Math.ceil(h / 0.18 - 1e-6))
function compileModule(w: World, m: KitModule, out: Solid[]) {
    const [W, H, D] = m.size
    const level = m.level ?? 0
    const mat = m.material ?? (m.kind === "roof" ? "roof_tile" : m.kind === "window" || m.kind === "door" ? "wood_dark" : m.kind === "railing" ? "steel_dark" : "concrete")
    const add = (lx: number, ly: number, lz: number, s: Vec3, material = mat, role: Role = "module", kind: SolidKind = "box", tilt?: number) =>
        out.push({ kind, c: at(m.position, m.yaw, lx, ly, lz), s, yaw: m.yaw, tilt, mat: material, src: m.id, level, role })
    switch (m.kind) {
        case "wall": {
            const pieces = subtract(
                { a0: -W / 2, a1: W / 2, b0: 0, b1: H },
                m.openings.map((o) => ({ a0: -W / 2 + o.at - o.width / 2, a1: -W / 2 + o.at + o.width / 2, b0: o.sill, b1: o.sill + o.height }))
            )
            for (const p of pieces) add((p.a0 + p.a1) / 2, (p.b0 + p.b1) / 2, 0, [p.a1 - p.a0, p.b1 - p.b0, D], mat, "wall")
            for (const o of m.openings) {
                const tmp: Solid[] = []
                openingTrim("x", 0, { a0: -W / 2 + o.at - o.width / 2, a1: -W / 2 + o.at + o.width / 2, y0: o.sill, y1: o.sill + o.height, kind: o.kind, frameMaterial:o.frameMaterial, id: o.id, room: m.id }, D, level, tmp)
                for (const s of tmp) add(s.c[0], s.c[1], s.c[2], s.s, s.mat, s.role)
            }
            return
        }
        case "floor":
        case "ceiling":
        case "beam":
            return add(0, H / 2, 0, [W, H, D], mat, m.kind === "beam" ? "module" : (m.kind as Role))
        case "column":
            return add(0, H / 2, 0, [W, H, D], mat, "module", Math.abs(W - D) < 1e-6 ? "cyl" : "box")
        case "door": {
            const f = 0.07
            add(-W / 2 + f / 2, H / 2, 0, [f, H, D], mat, "frame")
            add(W / 2 - f / 2, H / 2, 0, [f, H, D], mat, "frame")
            add(0, H - f / 2, 0, [W, f, D], mat, "frame")
            return
        }
        case "window": {
            const f = 0.06
            add(-W / 2 + f / 2, H / 2, 0, [f, H, D], mat, "frame")
            add(W / 2 - f / 2, H / 2, 0, [f, H, D], mat, "frame")
            add(0, H - f / 2, 0, [W, f, D], mat, "frame")
            add(0, f / 2, 0, [W, f, D + 0.06], "stone", "frame")
            add(0, H / 2, 0, [W - 2 * f, H - 2 * f, 0.02], "glass", "glass")
            return
        }
        case "railing": {
            const posts = Math.max(2, Math.round(W / 1) + 1)
            add(0, H - 0.025, 0, [W, 0.05, Math.max(0.05, D)], mat, "railing")
            add(0, 0.12, 0, [W, 0.04, 0.04], mat, "railing")
            for (let i = 0; i < posts; i++) add(-W / 2 + 0.02 + ((W - 0.04) * i) / (posts - 1), H / 2, 0, [0.04, H, 0.04], mat, "railing")
            for (let x = -W / 2 + 0.12; x < W / 2 - 0.05; x += 0.12) add(x, (H + 0.1) / 2, 0, [0.018, H - 0.2, 0.018], mat, "railing")
            return
        }
        case "ramp":
            return add(0, H / 2, 0, [W, H, D], mat, "module", "wedge")
        case "stairs":
            return stairsSolids(m.position, m.yaw, m.size, m.steps ?? defaultSteps(H), mat, m.id, level, "stairs", out)
        case "roof": {
            const type = m.roofType ?? "gable"
            if (type === "flat") return add(0, H / 2, 0, [W, H, D], mat, "roof")
            if (type === "shed") return add(0, H / 2, 0, [W, H, D], mat, "roof", "wedge")
            add(0, H / 2, D / 4, [W, H, D / 2], mat, "roof", "wedge")
            out.push({ kind: "wedge", c: at(m.position, m.yaw, 0, H / 2, -D / 4), s: [W, H, D / 2], yaw: m.yaw + Math.PI, mat, src: m.id, level, role: "roof" })
            return
        }
    }
}
const BLOCK_KIND: Record<Block["shape"], SolidKind> = { box: "box", cylinder: "cyl", ramp: "wedge", stairs: "box", wedge: "wedge", cone: "cone", sphere: "sphere" }
function compileBlock(b: Block, out: Solid[], tr: TransformResolver) {
    let [W, H, D] = b.size
    const level = b.level ?? 0
    const sh = b.shadow && !(b.shadow.cast && b.shadow.receive) ? ((b.shadow.cast ? "c" : b.shadow.receive ? "r" : "-") as Solid["sh"]) : undefined
    const extra = { ...(b.taper !== undefined ? { taper: b.taper } : {}), ...(b.segments ? { seg: b.segments } : {}), ...(b.color ? { color: b.color } : {}), ...(sh ? { sh } : {}) }
    if (b.rotation || b.quaternion || b.parent) {
        // Full transform: rotate around the bottom centre, parent groups may scale.
        const m = tr.world({ position: b.position, yaw: b.yaw, rotation: b.rotation, quaternion: b.quaternion, parent: b.parent })
        const d = decompose(m)
        const [sx, sy, sz] = d.scale.map(Math.abs)
        ;[W, H, D] = [W * sx, H * sy, D * sz]
        const c = new T.Vector3(0, b.size[1] / 2, 0).applyMatrix4(m)
        const yaw = yawOf(d.quaternion)
        if (b.shape === "stairs") {
            if (yaw !== undefined) return stairsSolids(d.position, yaw, [W, H, D], b.steps ?? defaultSteps(H), b.material, b.id, level, "block", out)
            const steps: Solid[] = []
            stairsSolids([0, 0, 0], 0, [W, H, D], b.steps ?? defaultSteps(H), b.material, b.id, level, "block", steps)
            const rotation = new T.Quaternion(...d.quaternion)
            for (const step of steps) {
                const center = new T.Vector3(...step.c).applyQuaternion(rotation).add(new T.Vector3(...d.position))
                out.push({ ...step, c: center.toArray() as Vec3, q: d.quaternion })
            }
            return
        }
        out.push({ kind: BLOCK_KIND[b.shape], c: [c.x, c.y, c.z], s: [W, H, D], yaw: yaw ?? 0, ...(yaw === undefined ? { q: d.quaternion } : {}), mat: b.material, src: b.id, level, role: "block", ...extra })
        return
    }
    const c = at(b.position, b.yaw, 0, H / 2, 0)
    if (b.shape === "stairs") return stairsSolids(b.position, b.yaw, b.size, b.steps ?? defaultSteps(H), b.material, b.id, level, "block", out)
    out.push({ kind: BLOCK_KIND[b.shape], c, s: [W, H, D], yaw: b.yaw, mat: b.material, src: b.id, level, role: "block", ...extra })
}
/** Default size of a prop (kit furniture size or override). */
export function propSize(p: Prop): Vec3 | undefined {
    if (!p.kit) return undefined
    const d = FURNITURE_DEFS[p.kit]
    const sc = scaleVec(p.scale).map(Math.abs)
    return p.size ?? [d.size[0] * sc[0], d.size[1] * sc[1], d.size[2] * sc[2]]
}
function kitTransform(p: Prop, tr: TransformResolver, c: Vec3, s: Vec3) {
    // propSize already includes the kit's local scale.
    const m=tr.world({...p,scale:1})
    const d=decompose(m)
    const yaw=yawOf(d.quaternion)
    return {c:new T.Vector3(...c).applyMatrix4(m).toArray() as Vec3,
        s:s.map((n,i)=>n*Math.abs(d.scale[i])) as Vec3,yaw:yaw??0,...(yaw===undefined?{q:d.quaternion}:{})}
}
function compileProp(p: Prop, out: Solid[],tr:TransformResolver) {
    if (!p.kit) return
    const def = FURNITURE_DEFS[p.kit]
    const [W, H, D] = propSize(p)!
    const level = p.level ?? 0
    for (const part of def.build(W, H, D, p.material ?? def.main))
        out.push({ kind: part.kind, ...(p.parent||p.quaternion||p.rotation?kitTransform(p,tr,part.c,part.s):{c: at(p.position, p.yaw, part.c[0], part.c[1], part.c[2]), s: part.s, yaw: p.yaw}), mat: part.mat, src: p.id, level, role: "furniture" })
}

// ---------- Colliders ----------
/** Corner points of a wedge solid in world space (for convex hull colliders). */
export function wedgePoints(s: Pick<Solid, "c" | "s" | "yaw" | "q">): Vec3[] {
    const [W, H, D] = s.s
    const base: Vec3 = [s.c[0], s.c[1] - H / 2, s.c[2]]
    const pts: Vec3[] = []
    for (const x of [-W / 2, W / 2]) {
        pts.push(at(base, s.yaw, x, 0, -D / 2), at(base, s.yaw, x, 0, D / 2), at(base, s.yaw, x, H, -D / 2))
    }
    if (s.q) {
        const center = new T.Vector3(...s.c), rotation = new T.Quaternion(...s.q)
        return pts.map(p => new T.Vector3(...p).sub(center).applyQuaternion(rotation).add(center).toArray() as Vec3)
    }
    return pts.map((p) => p.map(mm) as Vec3)
}
const NO_COLLIDE: Role[] = ["frame", "furniture", "ground", "railing", "stairs"]
function compileColliders(w: World, solids: Solid[], opts: CompileOptions, tr: TransformResolver): CompiledCollider[] {
    const out: CompiledCollider[] = []
    const off = new Set([...w.modules.filter((m) => m.collider === "none").map((m) => m.id), ...w.blocks.filter((b) => b.collider === "none").map((b) => b.id), ...w.props.filter((p) => p.collider === "none").map((p) => p.id)])
    let n = 0
    const reserved = new Set([...w.colliders, ...w.markers].map(e => e.id))
    const id = () => {
        while (reserved.has("col" + ++n)) continue
        return "col" + n
    }
    for (const s of solids) {
        if (off.has(s.src) || NO_COLLIDE.includes(s.role)) continue
        if (s.role === "block" && w.blocks.find((b) => b.id === s.src)?.shape === "stairs") continue
        const base = { role: s.role, surface: s.mat, id: id(), src: s.src, c: s.c.map(mm) as Vec3, s: s.s.map(mm) as Vec3, yaw: mm(s.yaw), trigger: false, level: s.level, auto: true, ...(s.q ? { q: s.q } : {}) }
        if (s.kind === "wedge") out.push({ ...base, shape: "convex", points: wedgePoints(s) })
        else if (s.kind === "cyl" || s.kind === "cone") out.push({ ...base, shape: "cylinder" })
        else if (s.kind === "sphere" && Math.abs(s.s[0] - s.s[1]) < 1e-6 && Math.abs(s.s[1] - s.s[2]) < 1e-6) out.push({ ...base, shape: "sphere", s: [s.s[0] / 2, s.s[0] / 2, s.s[0] / 2] })
        else out.push({ ...base, shape: "box", ...(s.tilt ? { tilt: mm(s.tilt) } : {}) })
    }
    // Stairs: one walkable ramp per flight instead of every step.
    const ramps: { id: string; position: Vec3; yaw: number; size: Vec3; level: number }[] = [
        ...w.modules.filter((m) => m.kind === "stairs" && m.collider !== "none").map((m) => ({ id: m.id, position: m.position, yaw: m.yaw, size: m.size, level: m.level ?? 0 })),
        ...w.blocks.filter((b) => b.shape === "stairs" && b.collider !== "none").map((b) => ({ id: b.id, position: b.position, yaw: b.yaw, size: b.size, level: b.level ?? 0 })),
    ]
    for (const r of ramps) {
        const block = w.blocks.find(b => b.id === r.id)
        if (block && (block.parent || block.rotation || block.quaternion)) {
            const m = tr.world(block)
            const scale = decompose(m).scale
            const c = new T.Vector3(0, r.size[1] / 2, 0).applyMatrix4(m).toArray() as Vec3
            const points = wedgePoints({ c: [0, r.size[1] / 2, 0], s: r.size, yaw: 0 }).map(p => new T.Vector3(...p).applyMatrix4(m).toArray() as Vec3)
            out.push({ id: id(), src: r.id, shape: "convex", c, s: r.size.map((v,i) => v * Math.abs(scale[i])) as Vec3, yaw: 0, points, trigger: false, level: r.level, auto: true })
            continue
        }
        const c = at(r.position, r.yaw, 0, r.size[1] / 2, 0)
        out.push({ id: id(), src: r.id, shape: "convex", c: c.map(mm) as Vec3, s: r.size, yaw: mm(r.yaw), points: wedgePoints({ c, s: r.size, yaw: r.yaw }), trigger: false, level: r.level, auto: true })
    }
    // Railings: one thin box per module.
    for (const m of w.modules)
        if (m.kind === "railing" && m.collider !== "none") {
            const c = at(m.position, m.yaw, 0, m.size[1] / 2, 0)
            out.push({ id: id(), src: m.id, shape: "box", c: c.map(mm) as Vec3, s: [m.size[0], m.size[1], Math.max(0.05, m.size[2])], yaw: mm(m.yaw), trigger: false, level: m.level ?? 0, auto: true })
        }
    // Props: one box around the footprint (kit) or the asset bounds (library).
    for (const p of w.props) {
        if (p.collider === "none") continue
        const size = propSize(p)
        if (size) {
            if (p.kit === "rug") continue
            if(p.parent||p.quaternion||p.rotation){
                out.push({id:id(),src:p.id,shape:"box",...kitTransform(p,tr,[0,size[1]/2,0],size),trigger:false,level:p.level??0,auto:true})
                continue
            }
            const c = at(p.position, p.yaw, 0, size[1] / 2, 0)
            out.push({ id: id(), src: p.id, shape: "box", c: c.map(mm) as Vec3, s: size.map(mm) as Vec3, yaw: mm(p.yaw), trigger: false, level: p.level ?? 0, auto: true })
            continue
        }
        const b = opts.boundsOf?.(p)
        if (!b) continue
        if (isExtended(p) || p.pitch || p.roll) {
            // Full transform: oriented box when the result is a pure yaw without shear, else a convex hull of the 8 corners.
            const m = tr.world(p)
            const d = decompose(m)
            const yaw = yawOf(d.quaternion)
            const lc = new T.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2).applyMatrix4(m)
            const sz = [(b.max[0] - b.min[0]) * Math.abs(d.scale[0]), (b.max[1] - b.min[1]) * Math.abs(d.scale[1]), (b.max[2] - b.min[2]) * Math.abs(d.scale[2])].map(mm) as Vec3
            const c = [lc.x, lc.y, lc.z].map(mm) as Vec3
            if (yaw !== undefined && d.shear < 1e-4) out.push({ id: id(), src: p.id, shape: "box", c, s: sz, yaw: mm(yaw), trigger: false, level: p.level ?? 0, auto: true })
            else out.push({ id: id(), src: p.id, shape: "convex", c, s: sz, yaw: 0, points: boxCorners(b.min, b.max, m).map((x) => x.map(mm) as Vec3), trigger: false, level: p.level ?? 0, auto: true })
            continue
        }
        const sc = typeof p.scale === "number" ? p.scale : 1
        const sz: Vec3 = [(b.max[0] - b.min[0]) * sc, (b.max[1] - b.min[1]) * sc, (b.max[2] - b.min[2]) * sc]
        const lc: Vec3 = [((b.max[0] + b.min[0]) / 2) * sc, ((b.max[1] + b.min[1]) / 2) * sc, ((b.max[2] + b.min[2]) / 2) * sc]
        const c = at(p.position, p.yaw, lc[0], lc[1], lc[2])
        out.push({ id: id(), src: p.id, shape: "box", c: c.map(mm) as Vec3, s: sz.map(mm) as Vec3, yaw: mm(p.yaw), trigger: false, level: p.level ?? 0, auto: true })
    }
    // Editable meshes with a box collider: world AABB of the mesh bounds.
    for (const m of w.meshes) {
        if (m.collider !== "box") continue
        const b = meshDataBounds(m.data)
        const wm = tr.world(m)
        const pts = boxCorners(b.min, b.max, wm)
        const lo = [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i])))
        const hi = [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i])))
        out.push({ id: id(), src: m.id, shape: "box", c: lo.map((v, i) => mm((v + hi[i]) / 2)) as Vec3, s: lo.map((v, i) => mm(hi[i] - v)) as Vec3, yaw: 0, trigger: false, level: m.level ?? 0, auto: true })
    }
    if (opts.ground !== false && w.ground.visible && !w.terrain) {
        const g = w.ground
        out.push({ id: id(), src: "ground", shape: "box", c: [g.center[0], -0.1, g.center[1]], s: [g.size[0], 0.2, g.size[1]], yaw: 0, trigger: false, level: 0, auto: true })
    }
    // Manual colliders and trigger markers.
    for (const c of w.colliders) {
        const shape = c.shape
        const s: Vec3 = shape === "sphere" ? [c.size[0], c.size[0], c.size[0]] : shape === "capsule" ? [c.size[0], c.size[1], c.size[0]] : c.size
        if (c.rotation || c.quaternion || c.parent || c.scale) {
            // Collider position is its centre: the local matrix has no pivot.
            const matrix = tr.world(c)
            const d = decompose(matrix)
            const yaw = yawOf(d.quaternion)
            const k = d.scale.map(Math.abs)
            const radius = s[0] * Math.max(k[0], k[2])
            const sz: Vec3 = shape === "sphere" ? s.map(v => v * Math.max(...k)) as Vec3
                : shape === "capsule" ? [radius, Math.max(radius * 2, s[1] * k[1]), radius]
                : s.map((v,i) => v * k[i]) as Vec3
            if (shape === "box" && d.shear > 1e-4) {
                const points = boxCorners(s.map(v => -v/2) as Vec3, s.map(v => v/2) as Vec3, matrix)
                out.push({ id: c.id, src: c.for ?? c.id, shape: "convex", points, c: d.position, s: sz, yaw: 0, trigger: c.trigger, level: c.level ?? 0, auto: false })
                continue
            }
            out.push({ id: c.id, src: c.for ?? c.id, shape, c: d.position, s: sz, yaw: yaw ?? 0, ...(yaw === undefined ? { q: d.quaternion } : {}), trigger: c.trigger, level: c.level ?? 0, auto: false })
            continue
        }
        out.push({ id: c.id, src: c.for ?? c.id, shape, c: c.position, s, yaw: c.yaw, trigger: c.trigger, level: c.level ?? 0, auto: false })
    }
    for (const m of w.markers) {
        const s = markerZone(m)
        if (s) {
            out.push({ id: m.id, src: m.id, shape: "box", c: [m.position[0], m.position[1] + s[1] / 2, m.position[2]], s, yaw: m.yaw, trigger: true, level: 0, auto: false })
        }
    }
    return out
}

/** Compile the whole world. Cheap enough to run on every edit for worlds with a few thousand elements. */
export function compile(w: World, opts: CompileOptions = {}): Compiled {
    const solids: Solid[] = []
    if (opts.ground !== false && w.ground.visible && !w.terrain) {
        const g = w.ground
        solids.push({ kind: "box", c: [g.center[0], -0.1, g.center[1]], s: [g.size[0], 0.2, g.size[1]], yaw: 0, mat: g.material, src: "ground", level: 0, role: "ground" })
    }
    compileWalls(w, solids)
    compileSlabs(w, solids)
    for (const b of w.buildings) compileRoof(w, b, solids)
    for (const m of w.modules) compileModule(w, m, solids)
    const tr = new TransformResolver(w.groups)
    for (const b of w.blocks) compileBlock(b, solids, tr)
    for (const p of w.props) compileProp(p, solids,tr)
    for (const s of solids) {
        s.c = s.c.map(mm) as Vec3
        s.s = s.s.map((v) => Math.max(0.001, mm(v))) as Vec3
    }
    const lights: Light[] = []
    if (w.settings.roomLights)
        for (const r of w.rooms) {
            if (!r.ceiling && !w.rooms.some((o) => o !== r && o.y > r.y && o.y - roomTop(r) < 1 && overlaps(o, r))) continue
            const area = r.size[0] * r.size[1]
            lights.push({
                id: "light_" + r.id,
                room: r.id,
                position: [mm(r.min[0] + r.size[0] / 2), mm(roomTop(r) - 0.25), mm(r.min[1] + r.size[1] / 2)],
                color: r.fn === "office" || r.fn === "classroom" || r.fn === "storage" ? "#f4f6ff" : "#ffe2b8",
                intensity: mm(Math.min(40, 4 + area * 0.6)),
                range: mm(Math.max(r.size[0], r.size[1]) * 1.4 + 2),
                level: r.level,
            })
        }
    const levels = [...new Set(solids.map((s) => s.level))].sort((a, b) => a - b)
    return { solids, colliders: compileColliders(w, solids, opts, tr), lights, levels }
}
const overlaps = (a: Pick<Room, "min" | "size">, b: Pick<Room, "min" | "size">) =>
    a.min[0] < b.min[0] + b.size[0] && b.min[0] < a.min[0] + a.size[0] && a.min[1] < b.min[1] + b.size[1] && b.min[1] < a.min[1] + a.size[1]

/** Triangle count of one solid as built by mesh.ts. */
export const solidTriangles = (s: Solid) => {
    const n = s.seg ?? CYL_SEGMENTS
    if (s.kind === "box") return 12
    if (s.kind === "wedge") return 8
    if (s.kind === "sphere") return 2 * n * Math.max(2, Math.round(n / 2) - 1)
    return 4 * n - 4
}
export const CYL_SEGMENTS = 12
/** Axis-aligned bounds of a solid (yaw/tilt aware, conservative). */
export function solidBounds(s: Pick<Solid, "c" | "s" | "yaw" | "tilt" | "q">): { min: Vec3; max: Vec3 } {
    if (s.q) {
        const m = new T.Matrix4().compose(new T.Vector3(...s.c), new T.Quaternion(...s.q), new T.Vector3(1, 1, 1))
        const pts = boxCorners([-s.s[0] / 2, -s.s[1] / 2, -s.s[2] / 2], [s.s[0] / 2, s.s[1] / 2, s.s[2] / 2], m)
        return { min: [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i]))) as Vec3, max: [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i]))) as Vec3 }
    }
    let [w, h, d] = s.s
    if (s.tilt) {
        const c = Math.abs(Math.cos(s.tilt)),
            n = Math.abs(Math.sin(s.tilt))
        ;[h, d] = [h * c + d * n, h * n + d * c]
    }
    const c = Math.abs(Math.cos(s.yaw)),
        n = Math.abs(Math.sin(s.yaw))
    const ex = (w * c + d * n) / 2,
        ez = (w * n + d * c) / 2
    return { min: [s.c[0] - ex, s.c[1] - h / 2, s.c[2] - ez], max: [s.c[0] + ex, s.c[1] + h / 2, s.c[2] + ez] }
}
