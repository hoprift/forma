/**
 * Reusable components for Forma Script.
 *
 *   built-in   parametric generators (wheel, planks, legs, post, bolts, window, roof, handle, railing, tube) that
 *              compile to a few editable recipe parts each, with stepped edges and visible construction
 *   user       components saved once in <library>/components/<name>.<version>.json (a script with $params or a
 *              literal part list) and used by name afterwards
 *
 * Every instance becomes one group (id = instance id, name = component name) with part IDs "<instance>-<part>",
 * so semantic edits like "scale wheels 1.2" find it again. transformParts() is the single placement/scale/turn
 * routine for components and for semantic edits; it keeps radial centres, mirror planes and steps consistent.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import { libraryDir } from "../../library"
import type { Asset, Group } from "../../catalog"
import { FormaError } from "../core/errors"

export type Part = NonNullable<Asset["parts"]>[number]
export type Vec3 = [number, number, number]
type Args = Record<string, number | string | number[]>
export type Local = { parts: Part[]; groups?: Group[] }

const r5 = (v: number) => +v.toFixed(5)
const num = (a: Args, k: string, d: number) => {
    const v = a[k]
    if (v === undefined) return d
    if (typeof v !== "number") throw new FormaError("INVALID", k + " must be a number")
    return v
}
const str = (a: Args, k: string, d: string) => (a[k] === undefined ? d : String(a[k]))
const color = (a: Args, k: string, d: number): number | string => {
    const v = a[k]
    if (v === undefined) return d
    if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 2) return v
    if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase()
    throw new FormaError("INVALID", k + " must be a colour slot 0-2 or #rrggbb")
}
const axisArg = (a: Args, k: string, d: "x" | "y" | "z", allowed = ["x", "y", "z"]) => {
    const v = str(a, k, d)
    if (!allowed.includes(v)) throw new FormaError("INVALID", k + " must be one of " + allowed.join("|"))
    return v as "x" | "y" | "z"
}
/** Recipe rotations are radians. */
const rad = (v: number) => +v.toFixed(6)
const QUARTER = rad(Math.PI / 2)

type Builtin = { doc: string; tags: string; build(a: Args): Local }

/** Built-in parametric components. Local frame: origin = placement point given by at, y up. */
export const BUILTINS: Record<string, Builtin> = {
    wheel: {
        doc: "wheel(r=.3,w=.08,spokes=6,hub=.25,axis=x|z,c=2 tyre,rc=1 rim) at=axle centre",
        tags: "wheel rad reifen tire tyre rim felge speichen spokes bike cart scooter car",
        build(a) {
            const r = num(a, "r", 0.3),
                w = num(a, "w", 0.08),
                n = Math.round(num(a, "spokes", 6)),
                hub = num(a, "hub", 0.25),
                ax = axisArg(a, "axis", "x", ["x", "z"])
            const ri = r * 0.78
            // Axle along x: the part's local y axis (lathe/cylinder axis) is turned onto x by a quarter roll; along z by a quarter pitch.
            const turn = ax === "x" ? { roll: QUARTER } : { pitch: QUARTER }
            const parts: Part[] = [
                {
                    id: "tyre",
                    type: "lathe",
                    at: [0, 0, 0],
                    profile: [
                        [r5(ri), r5(-w / 2)],
                        [r5(r * 0.93), r5(-w / 2)],
                        [r5(r), r5(-w * 0.28)],
                        [r5(r), r5(w * 0.28)],
                        [r5(r * 0.93), r5(w / 2)],
                        [r5(ri), r5(w / 2)],
                        [r5(ri), r5(-w / 2)],
                    ],
                    color: color(a, "c", 2),
                    ...turn,
                },
                { id: "hub", type: "cylinder", at: [0, 0, 0], size: [r5(2 * r * hub), r5(w * 1.3), r5(2 * r * hub)], color: color(a, "rc", 1), ...turn },
            ]
            if (n > 0)
                parts.push({
                    id: "spokes",
                    type: "box",
                    at: [0, r5(ri / 2), 0],
                    size: ax === "x" ? [r5(w * 0.3), r5(ri), r5(r * 0.07)] : [r5(r * 0.07), r5(ri), r5(w * 0.3)],
                    radial: true,
                    radialAxis: ax,
                    radialCenter: [0, 0, 0],
                    repeat: Math.max(2, Math.min(24, n)),
                    color: color(a, "rc", 1),
                })
            else parts.push({ id: "disc", type: "cylinder", at: [0, 0, 0], size: [r5(2 * ri), r5(w * 0.45), r5(2 * ri)], color: color(a, "rc", 1), ...turn })
            return { parts }
        },
    },
    planks: {
        doc: "planks(n=5,len=1,w=.09,t=.025,gap=.015,dir=z|y|x,bevel=0|1 rounded edges ~9x tris,c=0) at=centre of the bottom",
        tags: "planks bretter boards slats latten seat sitz deck boden floor fence zaun crate kiste",
        build(a) {
            const n = Math.round(num(a, "n", 5)),
                len = num(a, "len", 1),
                w = num(a, "w", 0.09),
                t = num(a, "t", 0.025),
                gap = num(a, "gap", 0.015),
                dir = axisArg(a, "dir", "z")
            const pitch = r5(w + gap),
                start = r5((-(n - 1) * pitch) / 2)
            // The gaps already step the surface; rounded boards cost about nine times the triangles, so they are opt-in.
            const bevel = num(a, "bevel", 0) > 0
            const geo =
                dir === "z"
                    ? { at: [0, r5(t / 2), start] as Vec3, size: [len, t, w] as Vec3, step: [0, 0, pitch] as Vec3 }
                    : dir === "x"
                      ? { at: [start, r5(t / 2), 0] as Vec3, size: [w, t, len] as Vec3, step: [pitch, 0, 0] as Vec3 }
                      : { at: [0, r5(w / 2), 0] as Vec3, size: [len, w, t] as Vec3, step: [0, pitch, 0] as Vec3 }
            return {
                parts: [
                    {
                        id: "boards",
                        type: bevel ? "bevel" : "box",
                        ...(bevel ? { radius: r5(Math.min(t, w) * 0.3), segments: 1 } : {}),
                        ...geo,
                        repeat: Math.max(1, Math.min(24, n)),
                        color: color(a, "c", 0),
                    },
                ],
            }
        },
    },
    legs: {
        doc: "legs(w=.8,d=.4,h=.45,t=.05,shape=box|cyl,splay=0 deg,c=2) four legs, at=ground centre",
        tags: "legs beine table tisch bench bank stuhl chair stand gestell feet",
        build(a) {
            const w = num(a, "w", 0.8),
                d = num(a, "d", 0.4),
                h = num(a, "h", 0.45),
                t = num(a, "t", 0.05),
                splay = num(a, "splay", 0)
            const cyl = str(a, "shape", "box").startsWith("cyl")
            return {
                parts: [
                    {
                        id: "legs",
                        type: cyl ? "cylinder" : "box",
                        at: [r5(w / 2 - t / 2), r5(h / 2), r5(d / 2 - t / 2)],
                        size: [t, h, t],
                        repeat: 2,
                        step: [0, 0, r5(-(d - t))],
                        mirror: true,
                        mirrorAxis: "x",
                        mirrorOffset: 0,
                        ...(splay ? { roll: rad((splay * Math.PI) / 180) } : {}),
                        color: color(a, "c", 2),
                    },
                ],
            }
        },
    },
    post: {
        doc: "post(h=1,r=.04,cap=1,c=2) at=ground point",
        tags: "post pfosten pole mast stange pillar säule bollard poller",
        build(a) {
            const h = num(a, "h", 1),
                r = num(a, "r", 0.04)
            const parts: Part[] = [{ id: "shaft", type: "cylinder", at: [0, r5(h / 2), 0], size: [2 * r, h, 2 * r], color: color(a, "c", 2) }]
            if (num(a, "cap", 1) > 0) parts.push({ id: "cap", type: "sphere", at: [0, h, 0], size: [r5(r * 2.6), r5(r * 1.6), r5(r * 2.6)], color: color(a, "c", 2) })
            return { parts }
        },
    },
    bolts: {
        doc: "bolts(n=1,r=.012,l=.02,ring=0,step=dx,dy,dz,axis=y|x|z,c=2) heads; ring>0 places n bolts on a circle",
        tags: "bolts bolt schrauben schraube nieten rivets nuts muttern screws fasteners beschläge",
        build(a) {
            const n = Math.round(num(a, "n", 1)),
                r = num(a, "r", 0.012),
                l = num(a, "l", 0.02),
                ring = num(a, "ring", 0),
                ax = axisArg(a, "axis", "y")
            const turn = ax === "x" ? { roll: QUARTER } : ax === "z" ? { pitch: QUARTER } : {}
            const head: Part = { id: "heads", type: "cylinder", at: [0, 0, 0], size: [2 * r, l, 2 * r], color: color(a, "c", 2), ...turn }
            if (ring > 0) {
                const off: Vec3 = ax === "y" ? [0, 0, ring] : ax === "x" ? [0, ring, 0] : [0, ring, 0]
                return { parts: [{ ...head, at: off, radial: true, radialAxis: ax, radialCenter: [0, 0, 0], repeat: Math.max(2, Math.min(24, n)) }] }
            }
            const step = a.step
            if (n > 1 && !Array.isArray(step)) throw new FormaError("INVALID", "bolts: n>1 needs step=dx,dy,dz or ring=r")
            return { parts: [{ ...head, ...(n > 1 ? { repeat: Math.min(24, n), step: step as Vec3 } : {}) }] }
        },
    },
    window: {
        doc: "window(w=.6,h=.8,f=.05,d=.06,cross=0,sill=1,c=2 frame,gc=1 glass) at=bottom centre, faces +z",
        tags: "window fenster glass glas scheibe pane frame rahmen house haus",
        build(a) {
            const w = num(a, "w", 0.6),
                h = num(a, "h", 0.8),
                f = num(a, "f", 0.05),
                d = num(a, "d", 0.06)
            const fc = color(a, "c", 2),
                gc = color(a, "gc", 1)
            const parts: Part[] = [
                { id: "pane", type: "box", at: [0, r5(h / 2), 0], size: [r5(w - f), r5(h - f), r5(d * 0.3)], color: gc },
                { id: "rails", type: "box", at: [0, r5(f / 2), 0], size: [w, f, d], repeat: 2, step: [0, r5(h - f), 0], color: fc },
                { id: "stiles", type: "box", at: [r5(-(w - f) / 2), r5(h / 2), 0], size: [f, r5(h - 2 * f), d], repeat: 2, step: [r5(w - f), 0, 0], color: fc },
            ]
            if (num(a, "cross", 0) > 0)
                parts.push(
                    { id: "mullion", type: "box", at: [0, r5(h / 2), 0], size: [r5(f * 0.6), r5(h - 2 * f), r5(d * 0.8)], color: fc },
                    { id: "transom", type: "box", at: [0, r5(h / 2), 0], size: [r5(w - 2 * f), r5(f * 0.6), r5(d * 0.8)], color: fc }
                )
            if (num(a, "sill", 1) > 0) parts.push({ id: "sill", type: "box", at: [0, r5(-f * 0.3), r5(d * 0.3)], size: [r5(w + 2 * f), r5(f * 0.6), r5(d * 1.6)], color: fc })
            return { parts }
        },
    },
    roof: {
        doc: "roof(type=gable|shed|flat,w=1.2,d=1,h=.4,t=.05,over=.06,ends=1,c=0,ec=1) at=eave-level centre, ridge along z",
        tags: "roof dach gable giebel satteldach shed pultdach flat flachdach house haus stall hut hütte canopy",
        build(a) {
            const type = str(a, "type", "gable"),
                w = num(a, "w", 1.2),
                d = num(a, "d", 1),
                h = num(a, "h", 0.4),
                t = num(a, "t", 0.05),
                over = num(a, "over", 0.06)
            const c = color(a, "c", 0),
                ec = color(a, "ec", 1)
            const depth = r5(d + 2 * over)
            if (type === "flat")
                return {
                    parts: [
                        { id: "slab", type: "bevel", at: [0, r5(t / 2), 0], size: [r5(w + 2 * over), t, depth], radius: r5(t * 0.3), segments: 1, color: c },
                        { id: "trim", type: "box", at: [0, r5(t + t * 0.25), 0], size: [r5(w + 2 * over - 0.04), r5(t * 0.5), r5(depth - 0.04)], color: ec },
                    ],
                }
            if (type === "shed") {
                const run = w + 2 * over,
                    L = Math.hypot(run, h)
                return { parts: [{ id: "slab", type: "box", at: [0, r5(h / 2), 0], size: [r5(L), t, depth], roll: rad(-Math.atan2(h, run)), color: c }] }
            }
            if (type !== "gable") throw new FormaError("INVALID", "roof type must be gable, shed or flat")
            const hw = w / 2 + over,
                L = Math.hypot(hw, h * (hw / (w / 2)))
            const rise = h * (hw / (w / 2))
            const parts: Part[] = [
                // Right slope from the ridge down to the eave, mirrored to the left: one editable part for both sides.
                {
                    id: "slopes",
                    type: "box",
                    at: [r5(hw / 2), r5(h - rise / 2 + t / 2), 0],
                    size: [r5(L), t, depth],
                    roll: rad(-Math.atan2(h, w / 2)),
                    mirror: true,
                    mirrorAxis: "x",
                    mirrorOffset: 0,
                    color: c,
                },
                { id: "ridge", type: "box", at: [0, r5(h + t * 0.6), 0], size: [r5(t * 1.6), r5(t * 1.2), r5(depth + 0.01)], color: ec },
            ]
            if (num(a, "ends", 1) > 0)
                parts.push({
                    id: "gables",
                    type: "extrude",
                    at: [0, 0, r5(-d / 2)],
                    profile: [
                        [r5(-w / 2), 0],
                        [0, h],
                        [r5(w / 2), 0],
                    ],
                    size: [1, 1, d],
                    color: ec,
                })
            return { parts }
        },
    },
    handle: {
        doc: "handle(w=.25,h=.08,r=.012,dir=z|y,c=2) U-shaped grip, at=mount centre",
        tags: "handle griff grip bügel bar push schiebebügel door tür drawer schublade",
        build(a) {
            const w = num(a, "w", 0.25),
                h = num(a, "h", 0.08),
                dir = axisArg(a, "dir", "z", ["z", "y"])
            const p = (x: number, k: number): [number, number, number] => (dir === "z" ? [r5(x), 0, r5(k)] : [r5(x), r5(k), 0])
            return {
                parts: [{ id: "grip", type: "pipe", at: [0, 0, 0], path: [p(-w / 2, 0), p(-w / 2, h * 0.8), p(-w / 2.6, h), p(w / 2.6, h), p(w / 2, h * 0.8), p(w / 2, 0)], radius: num(a, "r", 0.012), color: color(a, "c", 2) }],
            }
        },
    },
    railing: {
        doc: "railing(len=2,h=.9,posts=5,r=.025,mid=1,dir=x|z,c=2) at=ground centre",
        tags: "railing geländer handrail fence zaun barrier balustrade bridge brücke balcony balkon",
        build(a) {
            const len = num(a, "len", 2),
                h = num(a, "h", 0.9),
                n = Math.max(2, Math.round(num(a, "posts", 5))),
                r = num(a, "r", 0.025),
                dir = axisArg(a, "dir", "x", ["x", "z"])
            const c = color(a, "c", 2)
            const along = (v: number): Vec3 => (dir === "x" ? [r5(v), 0, 0] : [0, 0, r5(v)])
            const lay = dir === "x" ? { roll: QUARTER } : { pitch: QUARTER }
            const parts: Part[] = [
                { id: "posts", type: "cylinder", at: [along(-len / 2)[0], r5(h / 2), along(-len / 2)[2]], size: [2 * r, h, 2 * r], repeat: n, step: along(len / (n - 1)), color: c },
                { id: "top", type: "cylinder", at: [0, h, 0], size: [r5(2.6 * r), r5(len + 2 * r), r5(2.6 * r)], color: c, ...lay },
            ]
            if (num(a, "mid", 1) > 0) parts.push({ id: "mid", type: "cylinder", at: [0, r5(h * 0.5), 0], size: [r5(1.4 * r), len, r5(1.4 * r)], color: c, ...lay })
            return { parts }
        },
    },
    tube: {
        doc: "tube(to=dx,dy,dz,r=.02,c=2) straight tube from at to at+to",
        tags: "tube rohr pipe stange bar strut strebe frame rahmen",
        build(a) {
            const to = a.to
            if (!Array.isArray(to) || to.length !== 3) throw new FormaError("INVALID", "tube needs to=dx,dy,dz")
            return { parts: [{ id: "tube", type: "link", at: [0, 0, 0], path: [[0, 0, 0], to as Vec3], radius: num(a, "r", 0.02), color: color(a, "c", 2) }] }
        },
    },
}

// ---------- Placement ----------

/** yaw in degrees around y through origin; recipe rotations stay radians. */
export type Transform = { origin?: Vec3; scale?: number | Vec3; yaw?: number; translate?: Vec3 }
const AXES = ["x", "y", "z"] as const
/** Turn a vector by a multiple of 90° (or any angle) around y. */
function turnY(v: Vec3, yaw: number): Vec3 {
    if (!yaw) return v
    const t = (yaw * Math.PI) / 180,
        c = Math.cos(t),
        s = Math.sin(t)
    return [r5(v[0] * c + v[2] * s), v[1], r5(-v[0] * s + v[2] * c)]
}
const quarter = (yaw: number) => (((Math.round(yaw / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3
function turnAxis(ax: "x" | "y" | "z", yaw: number) {
    if (ax === "y" || quarter(yaw) % 2 === 0) return ax
    return ax === "x" ? "z" : "x"
}
/**
 * Scale (about origin), turn around y (about origin), then translate a list of parts. Handles at, size, radius
 * (bevel/pipe/link), step, radial centre and axis, mirror plane, path and profile consistently with build().
 * Turning parts with a radial or mirror axis other than y needs a multiple of 90°.
 */
export function transformParts(parts: Part[], t: Transform): Part[] {
    const o = t.origin ?? [0, 0, 0],
        yaw = t.yaw ?? 0,
        mv = t.translate ?? [0, 0, 0]
    const s: Vec3 = typeof t.scale === "number" ? [t.scale, t.scale, t.scale] : (t.scale ?? [1, 1, 1])
    const uniform = s[0] === s[1] && s[1] === s[2]
    const nonQuarter = Math.abs(yaw / 90 - Math.round(yaw / 90)) > 1e-6
    // A non-uniform scale on a turned part would shear it; only allowed for unturned parts.
    const point = (p: Vec3): Vec3 => {
        const scaled: Vec3 = [(p[0] - o[0]) * s[0], (p[1] - o[1]) * s[1], (p[2] - o[2]) * s[2]]
        const turned = turnY(scaled, yaw)
        return [r5(turned[0] + o[0] + mv[0]), r5(turned[1] + o[1] + mv[1]), r5(turned[2] + o[2] + mv[2])]
    }
    const vector = (p: Vec3): Vec3 => turnY([r5(p[0] * s[0]), r5(p[1] * s[1]), r5(p[2] * s[2])], yaw)
    return parts.map((p) => {
        const q: Part = { ...p }
        const ownDeg = ((p.yaw ?? 0) * 180) / Math.PI
        const freeTurn = !!(p.pitch || p.roll) || Math.abs(ownDeg / 90 - Math.round(ownDeg / 90)) > 1e-4
        if (!uniform && freeTurn) throw new FormaError("INVALID", "Part " + (p.id ?? p.type) + " is tilted: scale it uniformly")
        if ((p.radial && p.radialAxis && p.radialAxis !== "y") || (p.mirror && (p.mirrorAxis ?? "x") !== "y"))
            if (nonQuarter) throw new FormaError("INVALID", "Part " + (p.id ?? p.type) + " has a radial or mirror axis: turn it in steps of 90°")
        // Local size is in the part frame; a quarter turn of the part's own yaw swaps x and z of the world scale.
        const own = quarter(ownDeg) % 2 ? ([s[2], s[1], s[0]] as Vec3) : s
        const sizeScale: Vec3 = uniform ? s : own
        q.at = point(p.at as Vec3)
        if (p.size) q.size = [r5(p.size[0] * sizeScale[0]), r5(p.size[1] * sizeScale[1]), r5(p.size[2] * sizeScale[2])]
        else if (!uniform || s[0] !== 1) {
            // Custom shapes without size are scaled through size, which multiplies their path or profile.
            if (p.type === "pipe" || p.type === "link" || p.type === "lathe" || p.type === "extrude" || p.type === "bevel") q.size = sizeScale.map(r5) as Vec3
        }
        // Pipe and link scale their tube radius with size already; bevel radius is absolute.
        if (p.radius !== undefined && p.type === "bevel") q.radius = r5(p.radius * Math.min(...s))
        if (p.step) q.step = vector(p.step as Vec3)
        if (p.pivot) q.pivot = [r5(p.pivot[0] * sizeScale[0]), r5(p.pivot[1] * sizeScale[1]), r5(p.pivot[2] * sizeScale[2])]
        if (yaw) {
            // Part yaw is radians, the transform's yaw degrees; keep the result in (-π, π].
            let y = (p.yaw ?? 0) + (yaw * Math.PI) / 180
            while (y > Math.PI) y -= 2 * Math.PI
            while (y <= -Math.PI) y += 2 * Math.PI
            q.yaw = rad(y) || undefined
        }
        if (p.radial) {
            q.radialCenter = point((p.radialCenter ?? [0, 0, 0]) as Vec3)
            if (p.radialAxis) q.radialAxis = turnAxis(p.radialAxis, yaw)
        } else if (p.radialCenter) q.radialCenter = point(p.radialCenter as Vec3)
        if (p.mirror) {
            const ax = (p.mirrorAxis ?? "x") as "x" | "y" | "z"
            const nax = turnAxis(ax, yaw)
            const k = AXES.indexOf(nax)
            // The plane passes through the old plane point; after the turn its position is read on the new axis.
            const plane: Vec3 = [0, 0, 0]
            plane[AXES.indexOf(ax)] = p.mirrorOffset ?? 0
            const moved = point(plane)
            q.mirrorAxis = nax
            q.mirrorOffset = moved[k] || undefined
            if (q.mirrorAxis === "x") delete q.mirrorAxis
        }
        for (const k of Object.keys(q) as (keyof Part)[]) if (q[k] === undefined) delete q[k]
        return q
    })
}

// ---------- User components ----------

export const componentDef = z.strictObject({
    format: z.literal("forma.component"),
    name: z.string().regex(/^[a-z][a-z0-9_]{1,31}$/),
    version: z.number().int().positive(),
    description: z.string().max(200).optional(),
    tags: z.array(z.string().max(32)).max(16).optional(),
    params: z.record(z.string().regex(/^[a-z][a-z0-9]{0,15}$/), z.union([z.number(), z.string().max(32)])).optional(),
    /** Forma Script body with $param placeholders. */
    script: z.string().max(8000).optional(),
    /** Literal parts in the component frame (origin = placement point). */
    parts: z.array(z.record(z.string(), z.unknown())).max(48).optional(),
    groups: z.array(z.record(z.string(), z.unknown())).max(32).optional(),
    /** Source, e.g. "<uuid>@<rev> parts p1,p2" or "script". */
    source: z.string().max(200).optional(),
})
export type ComponentDef = z.infer<typeof componentDef>
const componentsDir = () => path.join(libraryDir(), "components")
/** Latest version of every user component, keyed by name. */
export function userComponents(): Map<string, ComponentDef> {
    const out = new Map<string, ComponentDef>()
    let files: string[] = []
    try {
        files = fs.readdirSync(componentsDir())
    } catch {
        return out
    }
    for (const f of files) {
        const m = /^([a-z][a-z0-9_]+)\.(\d+)\.json$/.exec(f)
        if (!m) continue
        const prev = out.get(m[1])
        if (prev && prev.version >= Number(m[2])) continue
        try {
            out.set(m[1], componentDef.parse(JSON.parse(fs.readFileSync(path.join(componentsDir(), f), "utf8"))))
        } catch {
            // A broken file never blocks the others; component_list reports it as missing.
        }
    }
    return out
}
export function readComponent(name: string, version?: number): ComponentDef {
    if (version) {
        try {
            return componentDef.parse(JSON.parse(fs.readFileSync(path.join(componentsDir(), name + "." + version + ".json"), "utf8")))
        } catch {
            throw new FormaError("NOT_FOUND", "Component " + name + " has no version " + version)
        }
    }
    const c = userComponents().get(name)
    if (!c) throw new FormaError("NOT_FOUND", "Unknown component " + name + ". Use components {action:'list'}.")
    return c
}
/** Save a new immutable version. expectedVersion guards against concurrent edits (0 for a new component). */
export function saveComponent(def: Omit<ComponentDef, "format" | "version">, expectedVersion?: number, reserved: Set<string> = new Set()) {
    if (BUILTINS[def.name] || reserved.has(def.name)) throw new FormaError("CONFLICT", "Name " + def.name + " is reserved (built-in, primitive or command)")
    if (!def.script && !def.parts?.length) throw new FormaError("INVALID", "A component needs script or parts")
    const current = userComponents().get(def.name)?.version ?? 0
    if (expectedVersion !== undefined && expectedVersion !== current)
        throw new FormaError("CONFLICT", "Component " + def.name + " is at version " + current + ", expected " + expectedVersion, { current })
    const next = componentDef.parse({ format: "forma.component", ...def, version: current + 1 })
    fs.mkdirSync(componentsDir(), { recursive: true })
    fs.writeFileSync(path.join(componentsDir(), def.name + "." + next.version + ".json"), JSON.stringify(next, null, 2), { flag: "wx" })
    return next
}
