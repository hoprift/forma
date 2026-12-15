/**
 * Forma Script: a compact, line-based modelling language for agents. One line ≈ one idea, compiled to the normal
 * recipe (parts + groups), so everything stays editable in the studio and versioned in the library.
 *
 *   new Cargo Cart                         start an empty assembly (name optional)
 *   colors #c8402f #f2e6c8 #2b2f36         colour slots 0..2; also style/surface/seed/dims w,h,d/name
 *   box#bed size=1.2,.08,.7 at=0,.42,0 c=0 primitives: box cyl cone sphere bevel pipe link lathe extrude, preset kinds
 *   cyl#axle r=.02 h=.8 at=0,.3,0 roll=90  shorthands r= h= (cyl/cone/sphere), w= h= d= (box/bevel)
 *   wheel#w r=.3 spokes=8 at=.45,.3,0 mirror=x   built-in or saved components, params + at s yaw mirror rep step g
 *   planks n=6 gap=.02 len=1.2 at=0,.46,0
 *   scale wheels 1.2                        semantic edits: scale move moveto turn color set remove replace align
 *   align wheels ground                     mirror array dup hide show select group ground
 *   replace roof with roof type=flat
 *
 * Values: numbers with simple arithmetic (.4*2), vectors 1,2,3, point lists 0,0,0/0,1,0, #rrggbb, words.
 * Lines are separated by newlines or ";". "//" starts a comment.
 */
import type { Asset, Group, Kind } from "../../catalog"
import { kinds, families, preset } from "../../catalog"
import { ensureIds } from "../core/parts"
import { FormaError } from "../core/errors"
import { BUILTINS, transformParts, userComponents, readComponent, type Part, type Vec3, type Local } from "./components"
import {
    select,
    scaleUnits,
    moveUnits,
    moveUnitsTo,
    turnUnits,
    colorUnits,
    setUnits,
    removeUnits,
    alignUnits,
    mirrorUnits,
    arrayUnits,
    duplicateUnits,
    unitBox,
    basePoint,
    type Unit,
} from "./semantic"

export const PRIMITIVES: Record<string, Part["type"]> = {
    box: "box",
    cyl: "cylinder",
    cylinder: "cylinder",
    cone: "cone",
    sphere: "sphere",
    ball: "sphere",
    bevel: "bevel",
    rbox: "bevel",
    pipe: "pipe",
    link: "link",
    lathe: "lathe",
    extrude: "extrude",
}
const GENERATORS = new Set<string>(kinds.filter((k) => k !== "assembly" && k !== "promenade"))
export const VERBS = new Set([
    "scale",
    "move",
    "moveto",
    "turn",
    "rotate",
    "color",
    "colour",
    "set",
    "remove",
    "delete",
    "replace",
    "align",
    "mirror",
    "array",
    "dup",
    "duplicate",
    "hide",
    "show",
    "select",
    "group",
    "ground",
    "new",
    "name",
    "colors",
    "style",
    "surface",
    "seed",
    "dims",
    "use",
])
/** Names a user component may not take. */
export const RESERVED = new Set([...VERBS, ...Object.keys(PRIMITIVES), ...kinds, "all", "sel", "with", "on", "to"])

type Value = number | string | boolean | number[] | number[][]
type Args = Record<string, Value>
export type ScriptResult = {
    asset: Asset
    /** Instance or part IDs created by this script, in order. */
    created: string[]
    /** Session selection after the script (select command), undefined when unchanged. */
    selection?: string[]
    /** One short entry per executed line. */
    log: string[]
}
export type ScriptOptions = { selection?: string[]; depth?: number; params?: Record<string, number | string> }

// ---------- Values ----------

/** Tiny arithmetic evaluator: numbers, + - * / and parentheses. No identifiers, no function calls. */
export function evalNumber(src: string): number {
    let i = 0
    const s = src.replace(/\s+/g, "")
    const peek = () => s[i]
    const num = (): number => {
        if (peek() === "(") {
            i++
            const v = expr()
            if (s[i++] !== ")") throw Error("missing )")
            return v
        }
        if (peek() === "-") {
            i++
            return -num()
        }
        if (peek() === "+") {
            i++
            return num()
        }
        const m = /^(\d+\.?\d*|\.\d+)(e-?\d+)?/i.exec(s.slice(i))
        if (!m) throw Error("number expected in " + src)
        i += m[0].length
        return Number(m[0])
    }
    const term = (): number => {
        let v = num()
        while (peek() === "*" || peek() === "/") {
            const op = s[i++]
            const r = num()
            v = op === "*" ? v * r : v / r
        }
        return v
    }
    const expr = (): number => {
        let v = term()
        while (peek() === "+" || peek() === "-") {
            const op = s[i++]
            const r = term()
            v = op === "+" ? v + r : v - r
        }
        return v
    }
    const v = expr()
    if (i !== s.length || !Number.isFinite(v)) throw Error("bad number " + src)
    return +v.toFixed(6)
}
const NUMERIC = /^[-+.(\d][\d.+\-*/()e]*$/i
export function parseValue(v: string): Value {
    if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase()
    if (v === "true" || v === "false") return v === "true"
    if (v.includes("/") && v.includes(",")) return v.split("/").map((p) => p.split(",").map(evalNumber))
    if (v.includes(",")) return v.split(",").map(evalNumber)
    if (NUMERIC.test(v)) return evalNumber(v)
    return v.replace(/^"|"$/g, "")
}
/** Split a line into words, keeping "quoted text" together. */
function words(line: string) {
    const out: string[] = []
    const re = /"([^"]*)"|(\S+)/g
    for (let m; (m = re.exec(line)); ) out.push(m[1] !== undefined ? '"' + m[1] + '"' : m[2])
    return out
}
function splitArgs(ws: string[]) {
    const args: Args = {}
    const rest: string[] = []
    for (const w of ws) {
        const eq = w.indexOf("=")
        if (eq > 0) args[w.slice(0, eq)] = parseValue(w.slice(eq + 1))
        else rest.push(w)
    }
    return { args, rest }
}
const vec3 = (v: Value | undefined, what: string): Vec3 => {
    if (typeof v === "number") return [v, v, v]
    if (!Array.isArray(v) || v.length !== 3 || typeof v[0] !== "number") throw Error(what + " needs x,y,z")
    return v as Vec3
}
const unquote = (s: string) => s.replace(/^"|"$/g, "")
const toRad = (deg: number) => +((deg * Math.PI) / 180).toFixed(6)
/** Lines of a script, without comments and empty lines, with $params substituted. */
export function lines(src: string, params: Record<string, number | string> = {}) {
    const sub = src.replace(/\$\{?([a-z][a-z0-9]*)\}?/gi, (m, k: string) => (k in params ? String(params[k]) : m))
    const left = /\$[a-z]/i.exec(sub)
    if (left) throw new FormaError("INVALID", "Unknown parameter " + sub.slice(left.index, left.index + 16).split(/[\s,;]/)[0])
    return sub
        .split(/\n|;/)
        .map((l) => l.replace(/\/\/.*$/, "").trim())
        .filter(Boolean)
}

// ---------- Interpreter ----------

const EMPTY = (): Asset => ({ ...preset("assembly"), name: "Script Model", parts: undefined })
function takenIds(a: Asset) {
    return new Set([...(a.parts ?? []).map((p, i) => p.id ?? "p" + i), ...(a.groups ?? []).map((g) => g.id)])
}
function freshId(a: Asset, base: string, extra: Set<string> = new Set()) {
    const used = takenIds(a)
    const clean = base.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 34) || "p"
    if (!used.has(clean) && !extra.has(clean) && /\d$/.test(clean)) return clean
    let n = 1
    while (used.has(clean + n) || extra.has(clean + n)) n++
    return clean + n
}
const PART_KEYS: Record<string, string> = { c: "color", color: "color", g: "group", group: "group", n: "repeat", repeat: "repeat", seg: "segments", segments: "segments", r: "radius", radius: "radius", center: "radialCenter", count: "count" }

/** Build one primitive or generator part from its arguments. */
function primitive(type: Part["type"], id: string, a: Args): Part {
    const p: Record<string, unknown> = { id, type, at: a.at === undefined ? [0, 0, 0] : vec3(a.at, "at") }
    const r = typeof a.r === "number" ? a.r : undefined
    const h = typeof a.h === "number" ? a.h : undefined
    if (a.size !== undefined || a.s !== undefined) p.size = vec3(a.size ?? a.s, "size")
    else if ((type === "cylinder" || type === "cone") && (r !== undefined || h !== undefined)) p.size = [2 * (r ?? 0.5), h ?? 1, 2 * (r ?? 0.5)]
    else if (type === "sphere" && r !== undefined) p.size = [2 * r, 2 * r, 2 * r]
    else if ((type === "box" || type === "bevel") && (a.w !== undefined || h !== undefined || a.d !== undefined))
        p.size = [Number(a.w ?? 1), h ?? 1, Number(a.d ?? 1)]
    for (const [k, v] of Object.entries(a)) {
        if (["at", "size", "s", "w", "d", "h", "mirror", "radial", "rot", "mo", "name"].includes(k)) continue
        if (k === "r" && (type === "cylinder" || type === "cone" || type === "sphere")) continue
        const key = PART_KEYS[k] ?? k
        p[key] = key === "color" && typeof v === "string" && !v.startsWith("#") ? Number(v) : v
    }
    if (a.name !== undefined) p.name = String(a.name)
    if (a.rot !== undefined) {
        const [yaw, pitch = 0, roll = 0] = Array.isArray(a.rot) ? (a.rot as number[]) : [a.rot as number]
        Object.assign(p, { yaw, pitch, roll })
    }
    // Scripts write degrees; recipes store radians.
    for (const k of ["yaw", "pitch", "roll"]) if (typeof p[k] === "number") p[k] = toRad(p[k] as number)
    if (a.radial !== undefined) Object.assign(p, { radial: true, ...(a.radial !== 1 && a.radial !== "y" ? { radialAxis: String(a.radial) } : {}) })
    if (a.mirror !== undefined) Object.assign(p, { mirror: true, ...(a.mirror !== 1 && a.mirror !== "x" ? { mirrorAxis: String(a.mirror) } : {}), ...(a.mo !== undefined ? { mirrorOffset: a.mo } : {}) })
    for (const k of ["yaw", "pitch", "roll"]) if (p[k] === 0) delete p[k]
    return p as Part
}

const PLACEMENT = new Set(["at", "s", "scale", "yaw", "turn", "mirror", "rep", "step", "g", "group"])
/** Compile a component (built-in or saved) into placed parts and groups. */
function component(name: string, id: string, a: Args, parent: string | undefined, depth: number): Local {
    const params: Record<string, number | string | number[]> = {}
    // step belongs to the component (bolts) unless rep repeats the whole instance.
    for (const [k, v] of Object.entries(a)) if (!PLACEMENT.has(k) || (k === "step" && a.rep === undefined)) params[k] = v as number | string | number[]
    let local: Local
    if (BUILTINS[name]) local = BUILTINS[name].build(params)
    else {
        const def = readComponent(name)
        if (def.script) {
            if (depth > 4) throw new FormaError("INVALID", "Components nested deeper than 4 levels")
            const defaults = def.params ?? {}
            const unknown = Object.keys(params).filter((k) => !(k in defaults))
            if (unknown.length) throw new FormaError("INVALID", name + ": unknown parameter " + unknown.join(", ") + ". Has: " + Object.keys(defaults).join(", "))
            const values = { ...defaults, ...params } as Record<string, number | string>
            const r = runScript(EMPTY(), def.script, { depth: depth + 1, params: values })
            local = { parts: r.asset.parts ?? [], groups: r.asset.groups }
        } else local = { parts: (def.parts ?? []) as Part[], groups: def.groups as Group[] | undefined }
    }
    const n = Math.max(1, Math.round(Number(a.rep ?? 1)))
    const step = n > 1 && a.step !== undefined ? vec3(a.step, "step") : undefined
    if (n > 1 && !step) throw new FormaError("INVALID", name + ": rep>1 needs step=dx,dy,dz")
    const scale = a.s ?? a.scale
    const yaw = Number(a.yaw ?? a.turn ?? 0)
    const at = a.at === undefined ? ([0, 0, 0] as Vec3) : vec3(a.at, "at")
    const mirror = a.mirror === undefined ? undefined : (String(a.mirror === 1 ? "x" : a.mirror) as "x" | "y" | "z")
    const parts: Part[] = []
    const groups: Group[] = []
    for (let k = 0; k < n; k++) {
        const inst = n > 1 ? (id + (k + 1)).slice(0, 40) : id
        const pid = (x: string) => (inst + "-" + x).slice(0, 40)
        const placed = transformParts(
            local.parts.map((p, i) => ({ ...p, id: p.id ?? "p" + i })),
            {
                scale: scale === undefined ? undefined : typeof scale === "number" ? scale : vec3(scale, "s"),
                yaw,
                translate: step ? [at[0] + step[0] * k, at[1] + step[1] * k, at[2] + step[2] * k] : at,
            }
        )
        groups.push({ id: inst, name, ...(parent ? { parent } : {}) })
        for (const g of local.groups ?? []) groups.push({ ...g, id: pid(g.id), parent: g.parent ? pid(g.parent) : inst })
        for (const p of placed) {
            const q: Part = { ...p, id: pid(p.id!), group: p.group ? pid(p.group) : inst }
            if (mirror) {
                if (q.mirror && (q.mirrorAxis ?? "x") !== mirror) throw new FormaError("INVALID", name + ": part " + p.id + " is already mirrored on another axis")
                if (q.mirror) {
                    // Already mirrored on this axis inside the component (e.g. legs): the pair is symmetric about its own
                    // plane o, so its mirror image across the model plane is the same pair moved by -2o.
                    const k = "xyz".indexOf(mirror)
                    const o = q.mirrorOffset ?? 0
                    parts.push(q)
                    if (Math.abs(o) > 1e-6) {
                        const d: Vec3 = [0, 0, 0]
                        d[k] = -2 * o
                        const [copy] = transformParts([{ ...q, id: (q.id + "-m").slice(0, 40) }], { translate: d })
                        parts.push(copy)
                    }
                    continue
                }
                Object.assign(q, { mirror: true, ...(mirror !== "x" ? { mirrorAxis: mirror } : {}) })
                delete q.mirrorOffset
            }
            parts.push(q)
        }
    }
    return { parts, groups }
}

/** Run a script against an asset. Every line is checked; errors name the line. Returns a new asset. */
export function runScript(base: Asset | undefined, src: string, opts: ScriptOptions = {}): ScriptResult {
    let a: Asset = base ? ensureIds(base) : EMPTY()
    const depth = opts.depth ?? 0
    let selection = opts.selection
    let selectionChanged = false
    const created: string[] = []
    const log: string[] = []
    const reserved = new Set<string>()
    const user = userComponents()
    const sel = (expr: string): Unit[] => select(a, expr, selection ?? [])

    const create = (ws: string[], forcedId?: string, anchor?: Vec3): string => {
        let head = ws[0]
        if (head === "use") {
            ws = ws.slice(1)
            head = ws[0]
        }
        if (!head) throw Error("missing component or primitive")
        const m = /^([A-Za-z_][\w]*)(?:[#:]([A-Za-z0-9_-]{1,40}))?$/.exec(head)
        if (!m) throw Error("bad command " + head)
        const [, name, explicit] = m
        const { args } = splitArgs(ws.slice(1))
        if (anchor && args.at === undefined) args.at = anchor
        const parent = args.g === undefined && args.group === undefined ? undefined : String(args.g ?? args.group)
        if (parent && !a.groups?.some((g) => g.id === parent)) {
            a = { ...a, groups: [...(a.groups ?? []), { id: parent, name: parent }] }
        }
        const prim = PRIMITIVES[name] ?? (GENERATORS.has(name) ? (name as Part["type"]) : undefined)
        if (prim) {
            const id = forcedId ?? explicit ?? freshId(a, name, reserved)
            if (!forcedId && explicit && takenIds(a).has(id)) throw Error("ID " + id + " exists; use set/replace or another ID")
            const p = primitive(prim, id, args)
            if (parent) p.group = parent
            a = { ...a, parts: [...(a.parts ?? []), p] }
            return id
        }
        if (BUILTINS[name] || user.has(name)) {
            const id = forcedId ?? explicit ?? freshId(a, name, reserved)
            if (!forcedId && explicit && takenIds(a).has(id)) throw Error("ID " + id + " exists; use set/replace or another ID")
            const c = component(name, id, args, parent, depth)
            reserved.add(id)
            a = { ...a, parts: [...(a.parts ?? []), ...c.parts], groups: [...(a.groups ?? []), ...(c.groups ?? [])] }
            return id
        }
        const known = [...Object.keys(BUILTINS), ...user.keys()]
        throw new FormaError("NOT_FOUND", "Unknown command " + name + ". Primitives: box cyl cone sphere bevel pipe link lathe extrude; components: " + known.join(" "))
    }

    lines(src, opts.params).forEach((line, n) => {
        try {
            const ws = words(line)
            const verb = ws[0].toLowerCase()
            const { args, rest } = splitArgs(ws.slice(1))
            const target = () => {
                if (!rest[0]) throw Error(verb + " needs a selector")
                return sel(rest[0])
            }
            switch (verb) {
                case "new":
                    a = { ...EMPTY(), ...(ws.length > 1 ? { name: unquote(ws.slice(1).join(" ")).slice(0, 48) } : {}) }
                    break
                case "name":
                    a = { ...a, name: unquote(ws.slice(1).join(" ")).slice(0, 48) }
                    break
                case "colors": {
                    const colors = [...a.colors] as [string, string, string]
                    ws.slice(1).forEach((w, i) => {
                        const kv = /^(\d)=(#[0-9a-f]{6})$/i.exec(w)
                        if (kv) colors[Number(kv[1])] = kv[2].toLowerCase()
                        else if (/^#[0-9a-f]{6}$/i.test(w)) colors[i] = w.toLowerCase()
                        else throw Error("colors takes #rrggbb or slot=#rrggbb")
                    })
                    a = { ...a, colors }
                    break
                }
                case "style":
                case "surface":
                    a = { ...a, [verb]: ws[1] }
                    break
                case "seed":
                    a = { ...a, seed: Math.round(evalNumber(ws[1])) }
                    break
                case "dims": {
                    const [w, h, d] = vec3(parseValue(ws[1]), "dims")
                    a = { ...a, width: w, height: h, depth: d }
                    break
                }
                case "scale": {
                    const f = rest[1] ? parseValue(rest[1]) : args.f
                    if (f === undefined) throw Error("scale <selector> <factor|fx,fy,fz>")
                    a = scaleUnits(a, target(), typeof f === "number" ? f : vec3(f, "factor"), rest[2] === "center" || args.from === "center" ? "center" : "base")
                    break
                }
                case "move":
                    a = moveUnits(a, target(), vec3(parseValue(rest[1] ?? ""), "move"))
                    break
                case "moveto":
                    a = moveUnitsTo(a, target(), vec3(parseValue(rest[1] ?? ""), "moveto"))
                    break
                case "turn":
                case "rotate":
                    a = turnUnits(a, target(), evalNumber(rest[1] ?? "90"))
                    break
                case "color":
                case "colour": {
                    const c = rest[1]
                    if (!c) throw Error("color <selector> <0-2|#rrggbb>")
                    a = colorUnits(a, target(), c.startsWith("#") ? c.toLowerCase() : Math.round(evalNumber(c)))
                    break
                }
                case "set": {
                    const fields: Record<string, unknown> = {}
                    for (const [k, v] of Object.entries(args)) fields[PART_KEYS[k] ?? k] = (k === "yaw" || k === "pitch" || k === "roll") && typeof v === "number" ? toRad(v) : v
                    a = setUnits(a, target(), fields)
                    break
                }
                case "hide":
                case "show":
                    a = setUnits(a, target(), { hidden: verb === "hide" ? true : undefined })
                    break
                case "remove":
                case "delete":
                    a = removeUnits(a, target())
                    break
                case "replace": {
                    // replace <selector> with <creation command>: same IDs, placed at the old unit's base point.
                    const w = ws.indexOf("with")
                    if (w < 2 || w === ws.length - 1) throw Error("replace <selector> with <command>")
                    for (const u of sel(ws.slice(1, w).join(""))) {
                        if (u.id === "*") throw Error("replace needs a group or part, not all")
                        const anchor = basePoint(unitBox(a, u))
                        const parent = u.kind === "group" ? a.groups?.find((g) => g.id === u.id)?.parent : a.parts?.find((p) => p.id === u.id)?.group
                        a = removeUnits(a, [u])
                        // removeUnits drops the now empty group; the new instance recreates it with the same ID.
                        const cmd = ws.slice(w + 1)
                        if (parent && !cmd.some((x) => x.startsWith("g="))) cmd.push("g=" + parent)
                        created.push(create(cmd, u.id, anchor))
                    }
                    break
                }
                case "align": {
                    const how = rest[1]
                    if (how === "ground" || how === "floor" || how === "boden") a = alignUnits(a, target(), { kind: "ground" })
                    else if (how === "on" && rest[2]) a = alignUnits(a, target(), { kind: "on", box: sel(rest[2]).reduce((b, u) => b.union(unitBox(a, u)), unitBox(a, sel(rest[2])[0])) })
                    else if (how === "x" || how === "y" || how === "z") {
                        const mode = (rest[2] ?? "center") as "min" | "center" | "max"
                        if (!["min", "center", "max"].includes(mode)) throw Error("align <sel> <x|y|z> <min|center|max> [to <sel>]")
                        const to = rest[3] === "to" && rest[4] ? sel(rest[4]) : undefined
                        a = alignUnits(a, target(), { kind: "axis", axis: how, mode, box: to?.reduce((b, u) => b.union(unitBox(a, u)), unitBox(a, to[0])) })
                    } else throw Error("align <sel> ground | on <sel> | <x|y|z> <min|center|max> [to <sel>]")
                    break
                }
                case "ground":
                    a = alignUnits(a, [{ kind: "group", id: "*", parts: (a.parts ?? []).map((p) => p.id!) }], { kind: "ground" })
                    break
                case "mirror":
                    a = mirrorUnits(a, target(), ((rest[1] ?? "x") as "x" | "y" | "z"), Number(args.at ?? 0))
                    break
                case "array": {
                    const nCopies = Math.round(evalNumber(rest[1] ?? "2"))
                    a = arrayUnits(a, target(), nCopies, vec3(parseValue(rest[2] ?? ""), "array step"))
                    break
                }
                case "dup":
                case "duplicate": {
                    const r = duplicateUnits(a, target(), rest[1] ? vec3(parseValue(rest[1]), "offset") : [0.3, 0, 0], (id) => reserved.has(id))
                    a = r.asset
                    created.push(...r.created)
                    break
                }
                case "select":
                    selection = rest.length ? sel(rest.join(",")).map((u) => u.id) : []
                    selectionChanged = true
                    break
                case "group": {
                    // group <selector> as <name>
                    const as = rest.indexOf("as")
                    const units = sel(rest.slice(0, as < 0 ? 1 : as).join(","))
                    const name = as >= 0 ? rest[as + 1] : "group"
                    const id = freshId(a, name)
                    a = { ...a, groups: [...(a.groups ?? []), { id, name }] }
                    const topGroups = new Set(units.filter((u) => u.kind === "group").map((u) => u.id))
                    a = {
                        ...a,
                        groups: a.groups!.map((g) => (topGroups.has(g.id) ? { ...g, parent: id } : g)),
                        parts: a.parts!.map((p) => (units.some((u) => u.kind === "part" && u.id === p.id) ? { ...p, group: id } : p)),
                    }
                    created.push(id)
                    break
                }
                default:
                    created.push(create(ws))
            }
            log.push(line.length > 60 ? line.slice(0, 57) + "..." : line)
        } catch (e) {
            const msg = e instanceof FormaError ? e.message : (e as Error).message
            throw new FormaError(e instanceof FormaError ? e.code : "INVALID", "line " + (n + 1) + " (" + line.slice(0, 48) + "): " + msg)
        }
    })
    if ((a.parts?.length ?? 0) > 48) throw new FormaError("INVALID", a.parts!.length + " parts, at most 48. Use repeat (n=, step=), mirror or fewer components.")
    return { asset: a, created, log, ...(selectionChanged ? { selection } : {}) }
}

/** Compact reference of the language for the help op: one line per command family plus every component signature. */
export function scriptDoc() {
    const user = [...userComponents().values()].map((c) => c.name + "(" + Object.entries(c.params ?? {}).map(([k, v]) => k + "=" + v).join(",") + ")")
    return {
        syntax: "one command per line or ';'. cmd[#id] key=value. values: 1.5 | .4*2 | x,y,z | x,y,z/x,y,z | #rrggbb | word",
        header: "new [name] | name <text> | colors #a #b #c | style Riviera|Alpine|Safari|Neon | surface Matte|Polished|Metal|Grain | seed n | dims w,h,d",
        primitives: "box|bevel size=w,h,d (or w= h= d=) · cyl|cone r= h= · sphere r= · pipe|link path=../.. r= · lathe|extrude profile=../.. · generator kinds " + [...GENERATORS].join(" "),
        partKeys: "at c(slot|#hex) yaw pitch roll rot=y,p,r (degrees) g(group) n(repeat) step radial=x|y|z center arc mirror=x|y|z mo name seg",
        components: Object.values(BUILTINS).map((b) => b.doc),
        ...(user.length ? { user } : {}),
        placement: "components also take at s(scale) yaw(90° steps with radial/mirror) mirror=x|z rep+step (instances) g",
        edits: "scale <sel> f|fx,fy,fz [center] · move <sel> dx,dy,dz · moveto <sel> x,y,z · turn <sel> deg · color <sel> c · set <sel> k=v · remove <sel> · replace <sel> with <cmd> · align <sel> ground|on <sel>|x|y|z min|center|max [to <sel>] · mirror <sel> x|z · array <sel> n step · dup <sel> [offset] · hide|show <sel> · select <sel> · group <sel> as <name> · ground",
        selectors: "wheels | #id | type:box | roof* | sel | all (plural and German names work: räder beine dach)",
    }
}
export const generatorNames = () => [...GENERATORS].map((k) => k + ":" + families[k as Kind][0])
