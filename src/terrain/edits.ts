/**
 * Terrain edits shared by the ops (MCP, CLI, browser API) and the World editor: input shapes (zod), the apply
 * functions (world + composited state -> new world), areas, summaries and validation. Environment-free: library IDs
 * and saved presets come from the TerrainEnv set by the host (Node: library and worlds/presets; browser: the loaded
 * library and the preset op).
 */
import { z } from "zod"
import { FormaError } from "../core/errors"
import { applyWorldEdits, parseWorld, vec2, type World } from "../worlds/schema"
import { TerrainState, mergeRects, type Dirty } from "./compose"
import { resampleTiles, terrainHashes, TileEditor, newF32 } from "./tiles"
import { applyPreset, insertLayer, LAYER_NAMES, newTerrain, nextTid } from "./create"
import { PRESET_DEFS } from "./generate"
import { BRUSH_SHAPES, BRUSH_TOOLS, DEFAULT_BRUSH, FALLOFFS, Stroke, type BrushSettings } from "./brush"
import { BUILTIN_BIOMES, biomeLayers, deriveFoliage, expandShortRefs, roadProps } from "./foliage"
import { groundEdits, groundReport } from "./placement"
import type { Rect } from "./shapes"
import { ROAD_DEFAULTS } from "./roads"
import { importHeightmap } from "./maps"
import {
    autoRule,
    biome as biomeSchema,
    foliageLayer,
    gridOf,
    layer as layerSchema,
    LAYER_KINDS,
    mask as maskSchema,
    PRESETS,
    road as roadSchema,
    ROAD_KINDS,
    shape as shapeSchema,
    SHAPE_KINDS,
    STAMPS,
    terrainSchema,
    TERRAIN_MATERIALS,
    waterBody,
    type Biome,
    type FoliageLayer,
    type Layer,
    type Preset,
    type Terrain,
} from "./schema"

// ---------- Host environment ----------
export type PresetKind = "terrain" | "biomes"
export type TerrainEnv = {
    /** Asset IDs of the library (expands 8-character short IDs). */
    libIds(): string[]
    readPreset<T>(kind: PresetKind, id: string): T | undefined
    writePreset(kind: PresetKind, id: string, data: unknown): void
    listPresets(kind: PresetKind): string[]
}
let env: TerrainEnv = {
    libIds: () => [],
    readPreset: () => undefined,
    writePreset: () => {
        throw new FormaError("UNSUPPORTED", "Saving presets is not available here")
    },
    listPresets: () => [],
}
export function setTerrainEnv(e: TerrainEnv) {
    env = e
}
const libIds = () => env.libIds()
const readPreset = <T>(kind: PresetKind, id: string) => env.readPreset<T>(kind, id)
const writePreset = (kind: PresetKind, id: string, data: unknown) => {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new FormaError("INVALID", "Preset names use letters, digits, _ and -")
    env.writePreset(kind, id, data)
}
const listPresets = (kind: PresetKind) => env.listPresets(kind)

/**
 * Bring terrain-linked objects onto the current surface (two passes: moved buildings change their pads).
 */
export function settle(w: World, st: TerrainState): { world: World; moved: number; changed: Rect[]; dirty?: Dirty } {
    let moved = 0
    const changed: Rect[] = []
    let cur = w
    for (let pass = 0; pass < 2; pass++) {
        const edits = groundEdits(cur, st)
        if (!edits.length) break
        moved += edits.length
        cur = applyWorldEdits(cur, edits)
        const d = st.update(cur)
        changed.push(...(d.all ? [st.fullRect()] : d.heights))
    }
    return { world: cur, moved, changed }
}

// ---------- Helpers ----------
export const needTerrain = (w: World): Terrain => {
    if (!w.terrain) throw new FormaError("INVALID", "World " + w.id + " has no terrain. Use terrain_create or terrain_generate first.")
    return w.terrain
}
export const r1 = (v: number) => Math.round(v * 10) / 10
export const r2 = (v: number) => Math.round(v * 100) / 100
export const rectOut = (r: Rect) => [Math.floor(r.x0), Math.floor(r.z0), Math.ceil(r.x1), Math.ceil(r.z1)]
const now = () => performance.now()

// ---------- Areas ----------
export const area = {
    region: z.string().max(40).optional().describe("Region ID (terrain_region)"),
    at: vec2.optional(),
    size: z.union([z.number().positive(), vec2]).optional().describe("[x,z] or edge length"),
    radius: z.number().positive().max(100000).optional(),
    min: vec2.optional(),
    max: vec2.optional(),
}
export type AreaIn = { region?: string; at?: [number, number]; size?: number | [number, number]; radius?: number; min?: [number, number]; max?: number[] | [number, number] }
export type Area = { rect: Rect; center: [number, number]; radius?: number; size?: [number, number] }
export function areaOf(t: Terrain, a: AreaIn, required = true): Area | undefined {
    if (a.region) {
        const r = t.regions.find((x) => x.id === a.region)
        if (!r) throw new FormaError("NOT_FOUND", "Unknown region " + a.region + ". Regions: " + (t.regions.map((x) => x.id).join(" ") || "none"))
        if (r.min && r.max) return areaOf(t, { min: r.min, max: r.max })
        if (r.center) return areaOf(t, { at: r.center, radius: r.radius ?? 20 })
    }
    if (a.min && a.max) {
        const rect = { x0: Math.min(a.min[0], a.max[0]), z0: Math.min(a.min[1], a.max[1]), x1: Math.max(a.min[0], a.max[0]), z1: Math.max(a.min[1], a.max[1]) }
        return { rect, center: [(rect.x0 + rect.x1) / 2, (rect.z0 + rect.z1) / 2], size: [rect.x1 - rect.x0, rect.z1 - rect.z0] }
    }
    if (a.at) {
        if (a.size !== undefined) {
            const s: [number, number] = typeof a.size === "number" ? [a.size, a.size] : a.size
            return { rect: { x0: a.at[0] - s[0] / 2, z0: a.at[1] - s[1] / 2, x1: a.at[0] + s[0] / 2, z1: a.at[1] + s[1] / 2 }, center: a.at, size: s }
        }
        const rad = a.radius ?? 10
        return { rect: { x0: a.at[0] - rad, z0: a.at[1] - rad, x1: a.at[0] + rad, z1: a.at[1] + rad }, center: a.at, radius: rad }
    }
    if (required) throw new FormaError("INVALID", "Give an area: region, at + size|radius, or min + max")
    return undefined
}

// ---------- Write pipeline ----------
export type Ctx = { st: TerrainState; notes: string[] }
export type Result = { world: World; info?: Record<string, unknown> }
export type Apply<I> = (w: World, i: I, ctx: Ctx) => Result

/** Height range and the changed rectangles after an update. */
export function changeInfo(st: TerrainState, rects: Rect[], all: boolean) {
    if (all) return { changed: "all", h: [r1(st.stats().min), r1(st.stats().max)] }
    const merged = mergeRects(rects)
    if (!merged.length) return { changed: [] }
    let lo = Infinity,
        hi = -Infinity
    for (const r of merged) {
        const w = st.win(r)
        if (!w) continue
        for (let j = w.j0; j <= w.j1; j++)
            for (let i = w.i0; i <= w.i1; i++) {
                const h = st.heights[j * st.grid.nx + i]
                if (h < lo) lo = h
                if (h > hi) hi = h
            }
    }
    return {
        changed: merged
            .slice(0, 4)
            .map(rectOut)
            .concat(merged.length > 4 ? [[merged.length - 4]] : []),
        ...(lo <= hi ? { h: [r1(lo), r1(hi)] } : {}),
    }
}
/** Apply one write op to an in-memory world, update the state and settle linked objects. */
/** Fog that suits the landscape size (the default 0.006 hides everything beyond ~300 m). */
export function landscapeFog(w: World): World {
    const t = w.terrain
    if (!t) return w
    const d = Math.round((0.8 / Math.max(t.size[0], t.size[1])) * 1e5) / 1e5
    return w.environment.fog.density > d ? { ...w, environment: { ...w.environment, fog: { ...w.environment.fog, density: d } } } : w
}
export function step<I>(w: World, apply: Apply<I>, i: I, ctx: Ctx) {
    const r = apply(w, i, ctx)
    let next = r.world
    if (next !== w && !w.terrain && next.terrain) next = landscapeFog(next)
    if (next === w) return { world: w, info: r.info ?? {}, rects: [] as Rect[], all: false, moved: 0, same: true }
    if (!next.terrain) return { world: next, info: r.info ?? {}, rects: [] as Rect[], all: false, moved: 0 }
    next = parseWorld(next)
    const d = ctx.st.update(next)
    const s = settle(next, ctx.st)
    return { world: s.world, info: r.info ?? {}, rects: [...d.heights, ...d.materials, ...s.changed], all: d.all, moved: s.moved }
}
// ---------- Inputs shared by several ops ----------
export const genOver = {
    seed: z.number().int().min(0).max(2147483646).optional(),
    relief: z.number().min(0).max(5000).optional().describe("Height range in m"),
    base: z.number().min(-5000).max(5000).optional(),
    scale: z.number().min(4).max(100000).optional().describe("Feature size in m"),
    octaves: z.number().int().min(1).max(10).optional(),
    persistence: z.number().min(0.05).max(0.95).optional(),
    ridged: z.number().min(0).max(1).optional(),
    warp: z.number().min(0).max(1).optional(),
    island: z.number().min(0).max(1).optional(),
    coast: z.enum(["none", "n", "e", "s", "w"]).optional(),
    valley: z.number().min(0).max(1).optional(),
    curve: z.number().min(0.2).max(5).optional(),
    terraces: z.number().int().min(0).max(64).optional(),
    erosion: z
        .object({ thermal: z.number().int().min(0).max(200).optional(), hydraulic: z.number().int().min(0).max(200000).optional(), talus: z.number().optional(), strength: z.number().optional() })
        .optional(),
    mode: z.enum(["replace", "add", "max", "min"]).optional(),
}
type GenOverIn = { [K in keyof typeof genOver]?: z.infer<(typeof genOver)[K]> }
function genFrom(i: GenOverIn) {
    const g: Record<string, unknown> = {}
    for (const k of Object.keys(genOver) as (keyof typeof genOver)[]) if (i[k] !== undefined && k !== "terraces") g[k] = i[k]
    if (i.terraces !== undefined) g.terraces = { steps: i.terraces }
    return g
}
type AssetIn = string | { asset?: string; ref?: { asset: string; mode?: "approved" | "pinned" | "latest"; revision?: number }; weight?: number; scale?: [number, number] }
const assetsIn = z
    .array(
        z.union([
            z.string().max(80),
            z.object({
                asset: z.string().max(80).optional(),
                ref: z.object({ asset: z.string().max(80), mode: z.enum(["approved", "pinned", "latest"]).optional(), revision: z.number().int().optional() }).optional(),
                weight: z.number().min(0).optional(),
                scale: z.tuple([z.number(), z.number()]).optional(),
            }),
        ])
    )
    .min(1)
    .max(16)
    .describe("Library IDs (8-char short IDs ok), preset kinds, or {asset,weight,scale:[lo,hi]}")
function assetsOf(list: AssetIn[]): FoliageLayer["assets"] {
    const ids = libIds()
    const full = (a: string) => (/^[0-9a-f]{8}$/.test(a) ? (ids.find((x) => x.startsWith(a)) ?? a) : a)
    return list.map((a) =>
        typeof a === "string"
            ? { ref: { asset: full(a), mode: "latest" as const }, weight: 1, scale: [0.85, 1.15] as [number, number] }
            : { ref: { mode: "latest" as const, ...(a.ref ?? {}), asset: full(a.ref?.asset ?? a.asset ?? "") }, weight: a.weight ?? 1, scale: a.scale ?? [0.85, 1.15] }
    )
}
function layerOf(t: Terrain, id: string | undefined, kind: Layer["kind"], pick: "first" | "last" = "last"): Layer {
    if (id) {
        const l = t.layers.find((x) => x.id === id)
        if (!l) throw new FormaError("NOT_FOUND", "Unknown layer " + id + ". Layers: " + t.layers.map((x) => x.id).join(" "))
        if (l.kind !== kind) throw new FormaError("INVALID", "Layer " + id + " is " + l.kind + ", need " + kind)
        return l
    }
    const ls = t.layers.filter((x) => x.kind === kind)
    const l = pick === "first" ? ls[0] : ls[ls.length - 1]
    if (!l) throw new FormaError("INVALID", "No " + kind + " layer. Add one with terrain_layer {action:add, kind:" + kind + "}")
    return l
}
const setLayer = (t: Terrain, l: Layer): Terrain => ({ ...t, layers: t.layers.map((x) => (x.id === l.id ? l : x)) })

// ---------- Apply functions ----------
const createShape = {
    name: z.string().trim().min(1).max(64).optional().describe("World name when the world is created"),
    size: z
        .union([z.number().min(8).max(16384), vec2])
        .optional()
        .describe("Metres: 64..4096 or [x,z]"),
    cell: z.number().min(0.25).max(64).optional().describe("Metres between samples (default 1 up to 1024 m, 2 for 2048, 4 above)"),
    origin: vec2.optional(),
    min: z.number().min(-10000).max(0).optional(),
    max: z.number().min(1).max(10000).optional(),
    style: z.enum(["lowpoly", "smooth"]).optional(),
    chunk: z.union([z.literal(16), z.literal(32), z.literal(64), z.literal(128)]).optional(),
    preset: z.enum(PRESETS).optional(),
    seed: z.number().int().min(0).max(2147483646).optional(),
    water: z
        .union([z.number(), z.literal(false)])
        .optional()
        .describe("Sea level, false = no sea"),
    replace: z.boolean().optional().describe("Start a new terrain even if one exists"),
}
const applyCreate: Apply<z.infer<z.ZodObject<typeof createShape>>> = (w, i, ctx) => {
    const sea = i.water === false ? null : i.water
    if (w.terrain && !i.replace) {
        // Reconfigure: size, resolution and limits change, layers (in world coordinates) stay.
        const t = w.terrain
        const size: [number, number] | undefined = i.size === undefined ? undefined : Array.isArray(i.size) ? i.size : [i.size, i.size]
        const next = terrainSchema.parse({
            ...t,
            ...(size ? { size } : {}),
            ...(i.cell ? { cell: i.cell } : {}),
            ...(i.origin ? { origin: i.origin } : size && !i.origin ? { origin: undefined } : {}),
            ...(i.min !== undefined ? { min: i.min } : {}),
            ...(i.max !== undefined ? { max: i.max } : {}),
            ...(i.style ? { style: i.style } : {}),
            ...(i.chunk ? { chunk: i.chunk } : {}),
            ...(sea !== undefined ? { water: { ...t.water, sea: { enabled: sea !== null, level: sea ?? t.water.sea.level } } } : {}),
        })
        if (next.cell !== t.cell) resampleTiles(next, t.cell, ctx.st.store)
        return { world: { ...w, terrain: next }, info: { grid: gridInfo(next), resized: !!size } }
    }
    const t = newTerrain({ size: i.size, cell: i.cell, origin: i.origin, min: i.min, max: i.max, style: i.style, chunk: i.chunk, preset: i.preset ?? "flat", seed: i.seed, sea })
    return { world: { ...w, terrain: t }, info: { grid: gridInfo(t), layers: t.layers.map((l) => l.id) } }
}
function gridInfo(t: Terrain) {
    const g = gridOf(t)
    return { size: t.size, cell: t.cell, vertices: [g.nx, g.nz], chunks: Math.ceil((g.nx - 1) / t.chunk) * Math.ceil((g.nz - 1) / t.chunk) }
}

const generateShape = {
    ...createShape,
    preset: z.enum(PRESETS).optional().describe("flat rolling_hills mountains alpine desert canyon island coastline forest valley rocky urban_outskirts mediterranean tropical"),
    ...genOver,
    from: z.string().max(40).optional().describe("Saved terrain preset name"),
    save: z.string().max(40).optional().describe("Save these generator settings as a preset"),
    layer: z.string().max(40).optional().describe("Generate layer to set (default: base)"),
    biome: z.boolean().optional().describe("Add the preset's vegetation"),
    auto: z.boolean().optional().describe("Replace material rules with the preset's (default true)"),
}
const applyGenerate: Apply<z.infer<z.ZodObject<typeof generateShape>> & GenOverIn> = (w, i, ctx) => {
    let preset: Preset = i.preset ?? "rolling_hills"
    let over: Record<string, unknown> = genFrom(i)
    if (i.from) {
        const p = readPreset<{ preset: Preset; gen: Record<string, unknown> }>("terrain", i.from)
        if (!p) throw new FormaError("NOT_FOUND", "Unknown terrain preset " + i.from + ". Saved: " + (listPresets("terrain").join(" ") || "none"))
        preset = i.preset ?? p.preset
        over = { ...p.gen, ...over }
    }
    const sea = i.water === false ? null : i.water
    let t: Terrain
    if (!w.terrain || i.replace)
        t = newTerrain({ size: i.size, cell: i.cell, origin: i.origin, min: i.min, max: i.max, style: i.style, chunk: i.chunk, preset, seed: i.seed, gen: over, sea, auto: i.auto, biome: i.biome })
    else {
        t = applyPreset(w.terrain, preset, { gen: over, seed: i.seed, sea, auto: i.auto, biome: i.biome, layer: i.layer })
        if (i.size !== undefined || i.cell) t = applyCreate({ ...w, terrain: t }, { size: i.size, cell: i.cell }, ctx).world.terrain!
    }
    if (i.biome && PRESET_DEFS[preset].biome) t = expandFoliage(t)
    if (i.save) writePreset("terrain", i.save, { preset, gen: over })
    return { world: { ...w, terrain: t }, info: { preset, seed: t.seed, ...(t.water.sea.enabled ? { sea: t.water.sea.level } : {}), ...(i.save ? { saved: i.save } : {}) } }
}
const expandFoliage = (t: Terrain): Terrain => ({
    ...t,
    foliage: expandShortRefs(
        t.foliage.map((f) => ({ ...f, assets: f.assets.map((a) => ({ ...a, ref: { ...a.ref } })) })),
        libIds()
    ),
})

const sculptShape = {
    tool: z.enum(BRUSH_TOOLS).describe("raise lower smooth flatten sample set ramp terrace noise erosion plateau stamp restore mask hole paint pick"),
    at: vec2.optional(),
    points: z.array(vec2).min(1).max(500).optional().describe("Stroke path [[x,z],...]; ramp: start and end"),
    radius: z.number().min(0.5).max(2000).optional(),
    strength: z.number().min(0).max(1).optional(),
    hardness: z.number().min(0).max(1).optional(),
    falloff: z.enum(FALLOFFS).optional(),
    shape: z.enum(BRUSH_SHAPES).optional(),
    rotation: z.number().optional(),
    spacing: z.number().min(0.02).max(2).optional(),
    jitter: z.number().min(0).max(1).optional(),
    height: z.number().optional().describe("flatten/set/plateau target, ramp start"),
    heightTo: z.number().optional().describe("ramp end"),
    step: z.number().min(0.1).max(100).optional().describe("terrace step"),
    stamp: z.enum(STAMPS).optional(),
    material: z.string().max(32).optional(),
    heightLimit: vec2.optional(),
    slopeLimit: vec2.optional(),
    invert: z.boolean().optional(),
    seed: z.number().int().optional(),
    layer: z.string().max(40).optional(),
}
const applySculpt: Apply<z.infer<z.ZodObject<typeof sculptShape>>> = (w, i, ctx) => {
    needTerrain(w)
    const pts = i.points ?? (i.at ? [i.at] : undefined)
    if (!pts) throw new FormaError("INVALID", "Pass at or points")
    const b: BrushSettings = { ...DEFAULT_BRUSH, tool: i.tool }
    for (const k of [
        "radius",
        "strength",
        "hardness",
        "falloff",
        "shape",
        "rotation",
        "spacing",
        "jitter",
        "height",
        "step",
        "stamp",
        "material",
        "heightLimit",
        "slopeLimit",
        "invert",
        "seed",
    ] as const)
        if (i[k] !== undefined) (b as Record<string, unknown>)[k] = i[k]
    const s = new Stroke(ctx.st, w, b, i.layer)
    if (i.tool === "ramp") {
        if (pts.length < 2) throw new FormaError("INVALID", "ramp needs points [start, end]")
        s.ramp(pts[0], pts[pts.length - 1], i.height, i.heightTo)
    } else for (const p of pts) s.moveTo(p[0], p[1])
    if (i.tool === "sample" || i.tool === "pick") return { world: w, info: { value: typeof s.sampled === "number" ? r2(s.sampled) : s.sampled } }
    const r = s.end()
    return { world: r.world, info: { dabs: s.dabs, tiles: r.tiles } }
}

const shapeIn = {
    layer: z.string().max(40).optional(),
    shapeId: z.string().max(40).optional().describe("Update this shape (or remove with remove:true)"),
    remove: z.boolean().optional(),
}
function upsertShape(w: World, layerId: string | undefined, pick: "first" | "last", s: Record<string, unknown> | undefined, shapeId?: string, remove?: boolean): Result {
    const t = needTerrain(w)
    const l = layerOf(t, layerId, "shapes", pick)
    const shapes = l.shapes ?? []
    if (remove) {
        if (!shapeId || !shapes.some((x) => x.id === shapeId)) throw new FormaError("NOT_FOUND", "Unknown shape " + shapeId)
        return { world: { ...w, terrain: setLayer(t, { ...l, shapes: shapes.filter((x) => x.id !== shapeId) }) }, info: { removed: shapeId } }
    }
    const old = shapeId ? shapes.find((x) => x.id === shapeId) : undefined
    const id =
        shapeId ??
        nextTid(
            t.layers.flatMap((x) => (x.shapes ?? []).map((y) => y.id)),
            "s"
        )
    const parsed = shapeSchema.parse({ ...(old ?? {}), ...s, id })
    const next = old ? shapes.map((x) => (x.id === id ? parsed : x)) : [...shapes, parsed]
    return { world: { ...w, terrain: setLayer(t, { ...l, shapes: next }) }, info: { shape: id, layer: l.id } }
}
const stampShape = {
    stamp: z.enum(STAMPS).default("hill").describe("hill mountain crater mesa ridge volcano dune basin valley cliff"),
    at: vec2,
    radius: z.number().min(0.5).max(100000).optional(),
    size: vec2.optional().describe("Elliptic footprint [x,z]"),
    height: z.number().min(-10000).max(10000).default(20),
    yaw: z.number().optional(),
    mode: z.enum(["add", "max", "min", "set"]).optional(),
    blend: z.number().min(0).optional(),
    ...shapeIn,
}
const applyStamp: Apply<z.infer<z.ZodObject<typeof stampShape>>> = (w, i) =>
    upsertShape(
        w,
        i.layer,
        "first",
        i.remove
            ? undefined
            : {
                  kind: "stamp",
                  stamp: i.stamp,
                  at: i.at,
                  ...(i.size ? { size: i.size } : { radius: i.radius ?? 40 }),
                  height: i.height,
                  yaw: i.yaw ?? 0,
                  mode: i.mode ?? "add",
                  ...(i.blend !== undefined ? { blend: i.blend } : {}),
              },
        i.shapeId,
        i.remove
    )

const flattenShape = {
    kind: z.enum(SHAPE_KINDS).default("flatten").describe("flatten plateau ramp terrace smooth hole raise noise"),
    at: vec2.optional(),
    region: z.string().max(40).optional(),
    size: z.union([z.number().positive(), vec2]).optional(),
    radius: z.number().positive().optional(),
    height: z.number().optional().describe("Default: median ground height of the area"),
    to: vec2.optional().describe("Ramp end"),
    heightTo: z.number().optional(),
    width: z.number().positive().optional(),
    blend: z.number().min(0).max(10000).default(5),
    yaw: z.number().optional(),
    steps: z.number().int().min(1).max(64).optional(),
    strength: z.number().min(0).max(1).optional(),
    seed: z.number().int().optional(),
    ...shapeIn,
}
const applyFlatten: Apply<z.infer<z.ZodObject<typeof flattenShape>>> = (w, i, ctx) => {
    const t = needTerrain(w)
    if (i.remove) return upsertShape(w, i.layer, "last", undefined, i.shapeId, true)
    const a = areaOf(t, { region: i.region, at: i.at, size: i.size, radius: i.radius })!
    let height = i.height
    if (height === undefined && (i.kind === "flatten" || i.kind === "plateau" || i.kind === "ramp")) {
        const hs: number[] = []
        const r = a.rect
        for (let z = r.z0; z <= r.z1; z += Math.max(1, (r.z1 - r.z0) / 8))
            for (let x = r.x0; x <= r.x1; x += Math.max(1, (r.x1 - r.x0) / 8)) if (ctx.st.data.inside(x, z)) hs.push(ctx.st.data.heightAt(x, z))
        hs.sort((p, q) => p - q)
        height = r2(hs[hs.length >> 1] ?? 0)
    }
    const s: Record<string, unknown> = { kind: i.kind, at: a.center, height, blend: i.blend, yaw: i.yaw ?? 0 }
    if (a.size) s.size = a.size
    else s.radius = a.radius
    for (const k of ["to", "heightTo", "width", "steps", "strength", "seed"] as const) if (i[k] !== undefined) s[k] = i[k]
    if (i.kind === "ramp" && !i.to) throw new FormaError("INVALID", "ramp needs to:[x,z]")
    const r = upsertShape(w, i.layer, "last", s, i.shapeId)
    return { world: r.world, info: { ...r.info, height } }
}

const paintShape = {
    material: z.string().max(32).optional().describe(TERRAIN_MATERIALS.join(" ")),
    points: z.array(vec2).max(500).optional().describe("Brush path"),
    ...area,
    strength: z.number().min(0).max(1).optional(),
    hardness: z.number().min(0).max(1).optional(),
    erase: z.boolean().optional(),
    layer: z.string().max(40).optional(),
    auto: z
        .array(z.object({ material: z.string(), height: vec2.optional(), slope: vec2.optional(), blend: z.number().optional(), noise: z.number().optional(), weight: z.number().optional() }))
        .max(32)
        .optional()
        .describe("Replace automatic rules (by height/slope)"),
    slot: z
        .object({
            id: z.string().max(32),
            name: z.string().max(32).optional(),
            color: z.string().optional(),
            roughness: z.number().optional(),
            scale: z.number().optional(),
            texture: z.string().optional(),
        })
        .optional()
        .describe("Add or change a material slot (project palette)"),
}
const applyPaint: Apply<z.infer<z.ZodObject<typeof paintShape>>> = (w, i, ctx) => {
    let t = needTerrain(w)
    const info: Record<string, unknown> = {}
    if (i.slot) {
        const old = t.materials.find((m) => m.id === i.slot!.id)
        const slot = { ...(old ?? { name: i.slot.id, color: "#808080", roughness: 0.9, scale: 1 }), ...i.slot }
        t = terrainSchema.parse({ ...t, materials: old ? t.materials.map((m) => (m.id === slot.id ? slot : m)) : [...t.materials, slot] })
        info.slot = slot.id
    }
    if (i.auto) {
        t = { ...t, auto: z.array(autoRule).parse(i.auto) }
        info.auto = t.auto.length
    }
    let world: World = { ...w, terrain: t }
    if (i.material || i.erase) {
        ctx.st.update(world)
        const b: BrushSettings = { ...DEFAULT_BRUSH, tool: "paint", material: i.material, strength: i.strength ?? 1, hardness: i.hardness ?? 0.6, invert: i.erase, radius: i.radius ?? 8 }
        let pts = i.points
        if (!pts) {
            const a = areaOf(t, i)!
            if (a.size || i.region || i.min) {
                // Fill a rectangle with overlapping square dabs.
                b.shape = "square"
                b.hardness = 1
                const r = a.rect
                const rad = Math.max(ctx.st.grid.cell, Math.min(16, Math.min(r.x1 - r.x0, r.z1 - r.z0) / 2))
                b.radius = rad
                pts = []
                for (let z = r.z0 + rad; z <= r.z1 - rad + 1e-6 || pts.length === 0; z += rad * 1.5) for (let x = r.x0 + rad; x <= r.x1 - rad + 1e-6; x += rad * 1.5) pts.push([x, z])
                if (!pts.length) pts = [a.center]
                const s = new Stroke(ctx.st, world, b, i.layer)
                for (const p of pts) s.dab(p[0], p[1])
                world = s.end().world
                info.dabs = s.dabs
                return { world, info }
            }
            pts = [a.center]
            b.radius = a.radius ?? b.radius
        }
        const s = new Stroke(ctx.st, world, b, i.layer)
        for (const p of pts) s.moveTo(p[0], p[1])
        world = s.end().world
        info.dabs = s.dabs
    }
    return { world, info }
}

const layerShape = {
    action: z.enum(["list", "add", "update", "remove", "move", "duplicate", "merge", "reset"]).default("list"),
    layer: z.string().max(40).optional().describe("Layer ID"),
    kind: z.enum(LAYER_KINDS).optional(),
    name: z.string().max(48).optional(),
    index: z.number().int().min(0).optional().describe("add/move: position (0 = bottom)"),
    visible: z.boolean().optional(),
    locked: z.boolean().optional(),
    opacity: z.number().min(0).max(1).optional(),
    mask: z.record(z.string(), z.unknown()).nullable().optional().describe("{kind:rect|circle|edge|height|slope, min,max|center,radius|range, falloff, invert}"),
    gen: z.record(z.string(), z.unknown()).optional(),
    erosion: z.record(z.string(), z.unknown()).optional(),
}
const applyLayer: Apply<z.infer<z.ZodObject<typeof layerShape>>> = (w, i, ctx) => {
    const t = needTerrain(w)
    const find = () => {
        const l = t.layers.find((x) => x.id === i.layer)
        if (!l) throw new FormaError("NOT_FOUND", "Unknown layer " + i.layer + ". Layers: " + t.layers.map((x) => x.id).join(" "))
        return l
    }
    const listOut = (ls: Layer[]) =>
        ls.map((l) =>
            [l.id, l.kind, l.name, (l.visible ? "" : "hidden ") + (l.locked ? "locked " : "") + (l.opacity < 1 ? "o" + l.opacity : "")]
                .map((x) => (typeof x === "string" ? x.trim() : x))
                .filter(Boolean)
        )
    const patchOf = (l: Layer): Layer =>
        layerSchema.parse({
            ...l,
            ...(i.name ? { name: i.name } : {}),
            ...(i.visible !== undefined ? { visible: i.visible } : {}),
            ...(i.locked !== undefined ? { locked: i.locked } : {}),
            ...(i.opacity !== undefined ? { opacity: i.opacity } : {}),
            ...(i.mask === null ? { mask: undefined } : i.mask ? { mask: maskSchema.parse(i.mask) } : {}),
            ...(i.gen ? { gen: { ...(l.gen ?? {}), ...i.gen } } : {}),
            ...(i.erosion ? { erosion: { ...(l.erosion ?? {}), ...i.erosion } } : {}),
        })
    let layers = t.layers
    let info: Record<string, unknown> = {}
    switch (i.action) {
        case "list":
            return { world: w, info: { layers: listOut(t.layers) } }
        case "add": {
            if (!i.kind) throw new FormaError("INVALID", "add needs kind: " + LAYER_KINDS.join(" "))
            const id =
                i.layer ??
                nextTid(
                    t.layers.map((l) => l.id),
                    i.kind.slice(0, 3)
                )
            if (t.layers.some((l) => l.id === id)) throw new FormaError("CONFLICT", "Layer " + id + " exists")
            const l = patchOf({
                id,
                name: i.name ?? LAYER_NAMES[i.kind] ?? i.kind,
                kind: i.kind,
                visible: true,
                locked: false,
                opacity: 1,
                ...(i.kind === "shapes" ? { shapes: [] } : {}),
                ...(i.kind === "erosion" ? { erosion: { thermal: 20, hydraulic: 0, talus: 35, strength: 0.5, seed: 1 } } : {}),
                ...(i.kind === "generate" ? { gen: { ...PRESET_DEFS.rolling_hills.gen, preset: "rolling_hills", mode: "add" } } : {}),
            } as Layer)
            layers = insertLayer(t.layers, l, i.index)
            info = { added: id }
            break
        }
        case "update":
            layers = t.layers.map((l) => (l.id === find().id ? patchOf(l) : l))
            break
        case "remove":
            find()
            layers = t.layers.filter((l) => l.id !== i.layer)
            break
        case "move": {
            const l = find()
            layers = insertLayer(
                t.layers.filter((x) => x.id !== l.id),
                l,
                i.index ?? 0
            )
            break
        }
        case "duplicate": {
            const l = find()
            const id = nextTid(
                t.layers.map((x) => x.id),
                l.id.replace(/\d+$/, "") + "_"
            )
            layers = [...t.layers]
            layers.splice(t.layers.indexOf(l) + 1, 0, { ...structuredClone(l), id, name: (l.name + " copy").slice(0, 48) })
            info = { added: id }
            break
        }
        case "reset": {
            const l = find()
            layers = t.layers.map((x) => (x.id === l.id ? { ...x, tiles: undefined, ...(x.kind === "shapes" ? { shapes: [] } : {}) } : x))
            break
        }
        case "merge": {
            // Bake this layer and the height layer below it into one sculpt layer (deltas over the layers beneath).
            const l = find()
            const idx = t.layers.indexOf(l)
            const below = t.layers[idx - 1]
            const heightKinds = ["generate", "sculpt", "shapes", "erosion"]
            if (!below || !heightKinds.includes(l.kind) || !heightKinds.includes(below.kind))
                throw new FormaError("INVALID", "merge needs two adjacent height layers (generate, sculpt, shapes, erosion)")
            const st = ctx.st
            const full = st.fullRect()
            const above = t.layers[idx + 1]
            const top = above ? st.heightsBelow(above.id, full)! : { heights: st.heights.slice(), win: st.win(full)! }
            const bottom = st.heightsBelow(below.id, full)!
            const ed = new TileEditor(st.store, {}, newF32)
            const g = st.grid
            for (let j = 0; j < g.nz; j++)
                for (let i2 = 0; i2 < g.nx; i2++) {
                    const k = j * g.nx + i2
                    const d = top.heights[k] - bottom.heights[k]
                    if (Math.abs(d) > 1e-4) ed.set(g.gi + i2, g.gj + j, d)
                }
            const merged: Layer = { id: below.id, name: (below.name + " + " + l.name).slice(0, 48), kind: "sculpt", visible: true, locked: false, opacity: 1, tiles: ed.commit() }
            layers = t.layers.filter((x) => x.id !== l.id).map((x) => (x.id === below.id ? merged : x))
            info = { merged: [below.id, l.id], into: below.id }
            ctx.notes.push("Merged into sculpt layer " + below.id + " (procedural settings of both layers are baked)")
            break
        }
    }
    const next = { ...t, layers }
    return { world: { ...w, terrain: next }, info: { ...info, layers: listOut(next.layers) } }
}

const roadShape = {
    action: z.enum(["add", "update", "remove", "list"]).default("add"),
    road: z.string().max(40).optional().describe("Road ID"),
    kind: z.enum(ROAD_KINDS).optional().describe(ROAD_KINDS.join(" ")),
    name: z.string().max(48).optional(),
    points: z
        .array(z.union([vec2, z.tuple([z.number(), z.number(), z.number()])]))
        .min(2)
        .max(512)
        .optional()
        .describe("[[x,z] or [x,z,y]] control points"),
    curve: z.enum(["catmull", "bezier", "linear"]).optional(),
    closed: z.boolean().optional(),
    width: z.number().positive().optional(),
    widths: z.array(z.number().positive()).max(512).optional(),
    blend: z.number().min(0).optional(),
    offset: z.number().optional(),
    smooth: z.number().min(0).optional(),
    conform: z.boolean().optional(),
    depth: z.number().min(0).optional(),
    bridges: z
        .array(z.tuple([z.number().int(), z.number().int()]))
        .max(32)
        .optional()
        .describe("Control-point ranges [from,to] carried by a bridge"),
    props: z
        .array(
            z.object({
                asset: z.string().max(80),
                spacing: z.number().positive().optional(),
                offset: z.number().optional(),
                bothSides: z.boolean().optional(),
                yaw: z.number().optional(),
                seed: z.number().int().optional(),
            })
        )
        .max(8)
        .optional()
        .describe("Library props along the road; offset from the road edge"),
    edges: z
        .array(z.enum(["curb", "guardrail", "fence"]))
        .max(3)
        .optional(),
    material: z.string().max(32).optional(),
    connect: z.boolean().optional(),
}
const applyRoad: Apply<z.infer<z.ZodObject<typeof roadShape>>> = (w, i, ctx) => {
    const t = needTerrain(w)
    const list = () =>
        ctx.st.roads.map((p) => [
            p.id,
            p.kind,
            Math.round(p.length) + "m",
            ...(p.junctions.length ? ["j:" + p.junctions.map((j) => (Array.isArray(j) ? j.map((v) => Math.round(v as number)).join("/") : j)).join(",")] : []),
        ])
    if (i.action === "list") return { world: w, info: { roads: list() } }
    if (i.action === "remove") {
        if (!t.roads.some((r) => r.id === i.road)) throw new FormaError("NOT_FOUND", "Unknown road " + i.road)
        return { world: { ...w, terrain: { ...t, roads: t.roads.filter((r) => r.id !== i.road) } }, info: { removed: i.road } }
    }
    const old = i.road ? t.roads.find((r) => r.id === i.road) : undefined
    if (i.action === "update" && !old) throw new FormaError("NOT_FOUND", "Unknown road " + i.road)
    if (i.action === "add" && old) throw new FormaError("CONFLICT", "Road " + i.road + " exists (use action update)")
    const id =
        i.road ??
        nextTid(
            t.roads.map((r) => r.id),
            "rd"
        )
    const patch: Record<string, unknown> = {}
    for (const k of ["kind", "name", "points", "curve", "closed", "width", "widths", "blend", "offset", "smooth", "conform", "depth", "bridges", "edges", "material", "connect"] as const)
        if (i[k] !== undefined) patch[k] = i[k]
    if (i.props) {
        const ids = libIds()
        patch.props = i.props.map((p) => ({
            ref: { asset: /^[0-9a-f]{8}$/.test(p.asset) ? (ids.find((x) => x.startsWith(p.asset)) ?? p.asset) : p.asset, mode: "latest" },
            spacing: p.spacing ?? 12,
            offset: p.offset ?? 1,
            bothSides: p.bothSides ?? false,
            yaw: p.yaw ?? 0,
            seed: p.seed ?? 1,
        }))
    }
    if (!old && !i.points) throw new FormaError("INVALID", "add needs points")
    const r = roadSchema.parse({ ...(old ?? {}), ...patch, id })
    const next = { ...t, roads: old ? t.roads.map((x) => (x.id === id ? r : x)) : [...t.roads, r] }
    return { world: { ...w, terrain: next }, info: { road: id, kind: r.kind, width: r.width ?? ROAD_DEFAULTS[r.kind].width } }
}

const waterShape = {
    sea: z
        .union([z.number(), z.literal(false)])
        .optional()
        .describe("Sea level or false"),
    body: z
        .object({
            id: z.string().max(40).optional(),
            kind: z.enum(["lake", "pond"]).optional(),
            points: z.array(vec2).min(3).max(256).optional(),
            level: z.number().optional(),
            carve: z.number().min(0).optional(),
            name: z.string().max(48).optional(),
        })
        .optional()
        .describe("Add/update a lake or pond"),
    remove: z.string().max(40).optional().describe("Remove a water body"),
    river: z
        .object({
            id: z.string().max(40).optional(),
            points: z
                .array(z.union([vec2, z.tuple([z.number(), z.number(), z.number()])]))
                .min(2)
                .max(512),
            width: z.number().positive().optional(),
            depth: z.number().min(0).optional(),
        })
        .optional()
        .describe("River along a spline (road kind river)"),
    style: z
        .object({
            shallow: z.string().optional(),
            deep: z.string().optional(),
            depthFade: z.number().optional(),
            opacity: z.number().optional(),
            waves: z.number().optional(),
            speed: z.number().optional(),
            reflect: z.boolean().optional(),
            style: z.enum(["lowpoly", "smooth"]).optional(),
        })
        .optional(),
}
const applyWater: Apply<z.infer<z.ZodObject<typeof waterShape>>> = (w, i, ctx) => {
    let t = needTerrain(w)
    const info: Record<string, unknown> = {}
    let water = { ...t.water }
    if (i.sea !== undefined) water.sea = { enabled: i.sea !== false, level: i.sea === false ? water.sea.level : i.sea }
    if (i.style) water = { ...water, ...i.style }
    if (i.remove) {
        if (!water.bodies.some((b) => b.id === i.remove)) throw new FormaError("NOT_FOUND", "Unknown water body " + i.remove)
        water.bodies = water.bodies.filter((b) => b.id !== i.remove)
    }
    if (i.body) {
        const old = i.body.id ? water.bodies.find((b) => b.id === i.body!.id) : undefined
        const id =
            i.body.id ??
            nextTid(
                water.bodies.map((b) => b.id),
                "lk"
            )
        if (!old && !i.body.points) throw new FormaError("INVALID", "A new water body needs points")
        let level = i.body.level ?? old?.level
        if (level === undefined) {
            // Default: the lowest point of the outline (water fills the basin up to its rim).
            level = Math.min(...i.body.points!.map((p) => ctx.st.data.heightAt(p[0], p[1])))
            level = r2(level)
        }
        const b = waterBody.parse({ ...(old ?? {}), ...i.body, id, level })
        water.bodies = old ? water.bodies.map((x) => (x.id === id ? b : x)) : [...water.bodies, b]
        info.body = id
        info.level = level
    }
    t = { ...t, water }
    let world: World = { ...w, terrain: t }
    if (i.river) {
        const r = applyRoad(
            world,
            {
                action: i.river.id && t.roads.some((x) => x.id === i.river!.id) ? "update" : "add",
                road:
                    i.river.id ??
                    nextTid(
                        t.roads.map((x) => x.id),
                        "rv"
                    ),
                kind: "river",
                points: i.river.points,
                width: i.river.width,
                depth: i.river.depth,
            },
            ctx
        )
        world = r.world
        info.river = r.info?.road
    }
    return { world, info: { ...info, sea: water.sea.enabled ? water.sea.level : false, bodies: water.bodies.length } }
}

const scatterShape = {
    action: z.enum(["list", "add", "update", "remove", "paint", "erase", "edit", "clear"]).default("list"),
    layer: z.string().max(40).optional().describe("Foliage layer ID"),
    name: z.string().max(48).optional(),
    assets: assetsIn.optional(),
    density: z.number().min(0).max(1000).optional().describe("Instances per 100 m2"),
    minDistance: z.number().min(0.2).max(200).optional(),
    seed: z.number().int().optional(),
    height: vec2.optional(),
    slope: vec2.optional(),
    materials: z.array(z.string()).max(12).optional(),
    avoid: z.object({ roads: z.number().optional(), buildings: z.number().optional(), water: z.number().optional() }).optional(),
    align: z.number().min(0).max(1).optional(),
    sink: z.number().min(0).max(5).optional(),
    rotation: z.number().min(0).max(Math.PI).optional(),
    maxCount: z.number().int().min(1).max(200000).optional(),
    visible: z.boolean().optional(),
    ...area,
    areaKind: z.enum(["all", "none", "rect", "circle", "region"]).optional().describe("add/update: where the layer grows (default all; region/rect/circle from the area args)"),
    edits: z
        .record(z.string(), z.object({ dx: z.number().optional(), dz: z.number().optional(), yaw: z.number().optional(), scale: z.number().optional(), removed: z.boolean().optional() }))
        .optional()
        .describe('edit: {"cx,cz": {removed|dx,dz,yaw,scale}}'),
}
export function foliageCounts(w: World, st: TerrainState, ids?: string[]) {
    const inst = deriveFoliage(w, st, { layers: ids })
    const counts: Record<string, number> = {}
    for (const f of inst) counts[f.layer] = (counts[f.layer] ?? 0) + 1
    return counts
}
const applyScatter: Apply<z.infer<z.ZodObject<typeof scatterShape>>> = (w, i, ctx) => {
    const t = needTerrain(w)
    const find = () => {
        const l = t.foliage.find((x) => x.id === i.layer)
        if (!l) throw new FormaError("NOT_FOUND", "Unknown foliage layer " + i.layer + ". Layers: " + (t.foliage.map((x) => x.id).join(" ") || "none"))
        return l
    }
    const areaRule = (): FoliageLayer["area"] | undefined => {
        if (i.areaKind === "all" || i.areaKind === "none") return { kind: i.areaKind }
        if (i.region) return { kind: "region", region: i.region }
        if (i.min && i.max) return { kind: "rect", min: i.min, max: i.max as [number, number] }
        if (i.at && i.size !== undefined) {
            const a = areaOf(t, i)!
            return { kind: "rect", min: [a.rect.x0, a.rect.z0], max: [a.rect.x1, a.rect.z1] }
        }
        if (i.at) return { kind: "circle", center: i.at, radius: i.radius ?? 20 }
        return undefined
    }
    const patch = (l: Partial<FoliageLayer>): Partial<FoliageLayer> => {
        const p: Record<string, unknown> = { ...l }
        for (const k of ["name", "density", "minDistance", "seed", "height", "slope", "materials", "align", "sink", "rotation", "maxCount", "visible"] as const) if (i[k] !== undefined) p[k] = i[k]
        if (i.assets) p.assets = assetsOf(i.assets as AssetIn[])
        if (i.avoid) p.avoid = { ...(l.avoid ?? { roads: 2, buildings: 2, water: 1 }), ...i.avoid }
        const ar = areaRule()
        if (ar) p.area = ar
        return p as Partial<FoliageLayer>
    }
    let foliage = t.foliage
    let id = i.layer
    switch (i.action) {
        case "list":
            return {
                world: w,
                info: { layers: t.foliage.map((l) => [l.id, l.name, l.assets.length + " assets", "d" + l.density, ...(l.visible ? [] : ["hidden"])]), counts: foliageCounts(w, ctx.st) },
            }
        case "add": {
            if (!i.assets) throw new FormaError("INVALID", "add needs assets")
            id =
                i.layer ??
                nextTid(
                    t.foliage.map((l) => l.id),
                    "f"
                )
            if (t.foliage.some((l) => l.id === id)) throw new FormaError("CONFLICT", "Foliage layer " + id + " exists")
            const ar = areaRule()
            foliage = [...foliage, foliageLayer.parse({ ...patch({}), id, name: i.name ?? id, area: ar ?? { kind: "all" } })]
            break
        }
        case "update":
            foliage = foliage.map((l) => (l.id === find().id ? foliageLayer.parse({ ...l, ...patch(l) }) : l))
            break
        case "remove":
            find()
            foliage = foliage.filter((l) => l.id !== i.layer)
            break
        case "paint":
        case "erase": {
            const l = find()
            const a = areaOf(t, i)!
            const stampOne = { center: a.center, radius: a.radius ?? Math.max(a.rect.x1 - a.rect.x0, a.rect.z1 - a.rect.z0) / 2, ...(i.action === "erase" ? { erase: true } : {}) }
            foliage = foliage.map((x) => (x.id === l.id ? { ...x, stamps: [...x.stamps, stampOne] } : x))
            break
        }
        case "clear": {
            const l = find()
            foliage = foliage.map((x) => (x.id === l.id ? { ...x, stamps: [], edits: {} } : x))
            break
        }
        case "edit": {
            const l = find()
            if (!i.edits) throw new FormaError("INVALID", "edit needs edits")
            foliage = foliage.map((x) => (x.id === l.id ? { ...x, edits: { ...x.edits, ...i.edits } } : x))
            break
        }
    }
    const world = { ...w, terrain: { ...t, foliage } }
    return { world, info: { layer: id, counts: foliageCounts(world, ctx.st, id && foliage.some((l) => l.id === id) ? [id] : undefined) } }
}

const biomeShape = {
    action: z.enum(["apply", "list", "save", "remove"]).default("apply"),
    biome: z.string().max(40).optional().describe("mediterranean forest tropical alpine or a saved biome"),
    ...area,
    replace: z.boolean().optional().describe("Remove other foliage layers first"),
    auto: z.boolean().optional().describe("Also apply the biome's material rules"),
    layers: z.array(z.string()).max(16).optional().describe("save: foliage layers to store (default all)"),
}
const applyBiome: Apply<z.infer<z.ZodObject<typeof biomeShape>>> = (w, i, ctx) => {
    const t = needTerrain(w)
    const saved = listPresets("biomes")
    const all = () => [...BUILTIN_BIOMES.map((b) => b.id), ...t.biomes.map((b) => b.id), ...saved.map((s) => s + "*")]
    if (i.action === "list") return { world: w, info: { biomes: all() } }
    if (i.action === "save") {
        if (!i.biome) throw new FormaError("INVALID", "save needs biome (a name)")
        const layers = t.foliage.filter((l) => !i.layers || i.layers.includes(l.id)).map(({ id: _id, stamps: _s, edits: _e, area: _a, ...rest }) => rest)
        const b: Biome = biomeSchema.parse({ id: i.biome, name: i.biome, layers, auto: t.auto })
        writePreset("biomes", i.biome, b)
        return { world: { ...w, terrain: { ...t, biomes: [...t.biomes.filter((x) => x.id !== b.id), b] } }, info: { saved: b.id, layers: layers.length } }
    }
    if (i.action === "remove") return { world: { ...w, terrain: { ...t, biomes: t.biomes.filter((b) => b.id !== i.biome) } } }
    const b = BUILTIN_BIOMES.find((x) => x.id === i.biome) ?? t.biomes.find((x) => x.id === i.biome) ?? (i.biome ? readPreset<Biome>("biomes", i.biome) : undefined)
    if (!b) throw new FormaError("NOT_FOUND", "Unknown biome " + i.biome + ". Biomes: " + all().join(" "))
    const a = areaOf(t, i, false)
    const areaRule: FoliageLayer["area"] = i.region
        ? { kind: "region", region: i.region }
        : a
          ? a.size
              ? { kind: "rect", min: [a.rect.x0, a.rect.z0], max: [a.rect.x1, a.rect.z1] }
              : { kind: "circle", center: a.center, radius: a.radius }
          : { kind: "all" }
    const prefix = b.id.slice(0, 3) + (i.region ?? "") + "_"
    const used = new Set(t.foliage.map((l) => l.id))
    let n = 0
    const added = biomeLayers(b, prefix, areaRule).map((l) => {
        let id = l.id
        while (used.has(id) && !l.id.startsWith(prefix)) id = prefix + ++n
        return { ...l, id }
    })
    const keep = (i.replace ? [] : t.foliage).filter((l) => !added.some((x) => x.id === l.id))
    let next: Terrain = { ...t, foliage: z.array(foliageLayer).parse([...keep, ...added]) }
    if (i.auto && b.auto) next = { ...next, auto: b.auto }
    next = expandFoliage(next)
    const world = { ...w, terrain: next }
    return {
        world,
        info: {
            biome: b.id,
            layers: added.map((l) => l.id),
            counts: foliageCounts(
                world,
                ctx.st,
                added.map((l) => l.id)
            ),
        },
    }
}

const regionShape = {
    action: z.enum(["info", "set", "remove", "list"]).default("info"),
    region: z.string().max(40).optional(),
    name: z.string().max(48).optional(),
    at: vec2.optional(),
    size: z.union([z.number().positive(), vec2]).optional(),
    radius: z.number().positive().optional(),
    min: vec2.optional(),
    max: vec2.optional(),
}
const applyRegion: Apply<z.infer<z.ZodObject<typeof regionShape>>> = (w, i, ctx) => {
    const t = needTerrain(w)
    if (i.action === "list") return { world: w, info: { regions: t.regions.map((r) => [r.id, ...(r.name ? [r.name] : []), ...(r.min && r.max ? [r.min, r.max] : [r.center, r.radius])]) } }
    if (i.action === "remove") return { world: { ...w, terrain: { ...t, regions: t.regions.filter((r) => r.id !== i.region) } } }
    if (i.action === "set") {
        const id =
            i.region ??
            nextTid(
                t.regions.map((r) => r.id),
                "r"
            )
        const a = areaOf(t, { at: i.at, size: i.size, radius: i.radius, min: i.min, max: i.max })!
        const reg = a.size
            ? { id, name: i.name, min: [a.rect.x0, a.rect.z0] as [number, number], max: [a.rect.x1, a.rect.z1] as [number, number] }
            : { id, name: i.name, center: a.center, radius: a.radius }
        return { world: { ...w, terrain: { ...t, regions: [...t.regions.filter((r) => r.id !== id), reg] } }, info: { region: id } }
    }
    const a = areaOf(t, { region: i.region, at: i.at, size: i.size, radius: i.radius, min: i.min, max: i.max })!
    return { world: w, info: regionInfo(w, ctx.st, a.rect) }
}
export function regionInfo(w: World, st: TerrainState, r: Rect) {
    const win = st.win(r)
    if (!win) return { empty: true }
    const g = st.grid
    let lo = Infinity,
        hi = -Infinity,
        sum = 0,
        walk = 0,
        n = 0,
        slopeSum = 0
    const mats = new Array(st.terrain.materials.length).fill(0)
    const tan40 = Math.tan((40 * Math.PI) / 180)
    const stepI = Math.max(1, Math.floor((win.i1 - win.i0) / 128))
    for (let j = win.j0; j <= win.j1; j += stepI)
        for (let i = win.i0; i <= win.i1; i += stepI) {
            const k = j * g.nx + i
            const h = st.heights[k]
            lo = Math.min(lo, h)
            hi = Math.max(hi, h)
            sum += h
            const dx = (st.data.h(i + 1, j) - st.data.h(i - 1, j)) / (2 * g.cell),
                dz = (st.data.h(i, j + 1) - st.data.h(i, j - 1)) / (2 * g.cell)
            const s = Math.hypot(dx, dz)
            slopeSum += (Math.atan(s) * 180) / Math.PI
            if (s <= tan40) walk++
            mats[st.matT[k] > 127 ? st.matB[k] : st.matA[k]]++
            n++
        }
    const inside = (x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1
    const fol = deriveFoliage(w, st, { rect: r })
    const topMats = st.terrain.materials
        .map((m, k) => [m.id, mats[k] / n] as [string, number])
        .filter(([, v]) => v > 0.02)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([id, v]) => id + ":" + Math.round(v * 100) + "%")
    return {
        rect: rectOut(r),
        h: [r1(lo), r1(hi), r1(sum / n)],
        slope: r1(slopeSum / n),
        walkable: r2(walk / n),
        materials: topMats,
        objects: {
            buildings: w.buildings.filter((b) => inside(b.min[0] + b.size[0] / 2, b.min[1] + b.size[1] / 2)).length,
            props: w.props.filter((p) => inside(p.position[0], p.position[2])).length,
            markers: w.markers.filter((m) => inside(m.position[0], m.position[2])).length,
        },
        foliage: fol.length,
        roads: st.roads.filter((p) => p.samples.some((s) => inside(s.x, s.z))).map((p) => p.id),
    }
}

// ---------- Read ops ----------
export function outlineOf(w: World, st: TerrainState) {
    const t = w.terrain!
    const s = st.stats()
    const fol = foliageCounts(w, st)
    const cov = st.coverage()
    return {
        id: w.id,
        revision: w.revision,
        grid: gridInfo(t),
        style: t.style,
        h: [r1(s.min), r1(s.max), r1(s.mean)],
        walkable: r2(s.walkable),
        ...(s.holes ? { holes: s.holes } : {}),
        layers: t.layers.map(
            (l) =>
                l.id +
                ":" +
                l.kind +
                (l.visible ? "" : "(hidden)") +
                (l.kind === "generate" && l.gen ? "=" + l.gen.preset + "/" + l.gen.seed : "") +
                (l.shapes?.length ? "[" + l.shapes.length + "]" : "") +
                (l.tiles ? "{" + Object.keys(l.tiles).length + "t}" : "")
        ),
        materials: Object.entries(cov)
            .sort((a, b) => (b[1] as number) - (a[1] as number))
            .slice(0, 6)
            .map(([k, v]) => k + ":" + Math.round((v as number) * 100) + "%"),
        roads: st.roads.map((p) => p.id + ":" + p.kind + ":" + Math.round(p.length) + "m"),
        water: { sea: t.water.sea.enabled ? t.water.sea.level : false, bodies: t.water.bodies.map((b) => b.id + "@" + b.level) },
        foliage: fol,
        ...(t.regions.length ? { regions: t.regions.map((r) => r.id + (r.name ? ":" + r.name : "")) } : {}),
        objects: { buildings: w.buildings.length, props: w.props.length, markers: w.markers.length, linked: [...w.buildings, ...w.props, ...w.markers, ...w.blocks].filter((x) => x.ground).length },
    }
}
const roadLimits: Record<string, number> = { asphalt: 0.12, cobble: 0.15, dirt: 0.2, footpath: 0.3, forest: 0.3, rail: 0.05, curb: 0.3, guardrail: 0.3, fence: 1, river: 1 }
export function validateTerrain(w: World, st: TerrainState) {
    const t = w.terrain!
    const errors: string[] = [],
        warnings: string[] = []
    const missing = st.store.missing(terrainHashes(t))
    if (missing.length) errors.push("MISSING_BLOBS " + missing.length + " tile blobs are missing (" + missing.slice(0, 3).join(" ") + ")")
    const g = gridOf(t)
    if (g.nx * g.nz > 2049 * 2049) warnings.push("BUDGET grid " + g.nx + "x" + g.nz + " is heavy for the browser; consider cell " + t.cell * 2)
    const sea = t.water.sea.enabled ? t.water.sea.level : -Infinity
    for (const p of st.roads) {
        let worst = 0,
            wet = 0
        // Grade over windows of at least 5 m (single samples are too short to mean anything).
        for (let k = 1, a0 = 0; k < p.samples.length; k++) {
            const a = p.samples[a0],
                b = p.samples[k]
            const ds = b.s - a.s
            if (ds >= 5) {
                if (!a.bridge && !b.bridge) worst = Math.max(worst, Math.abs(b.y - a.y) / ds)
                a0 = k
            }
            if (!b.bridge && p.kind !== "river" && b.y < sea) wet++
        }
        if (worst > (roadLimits[p.kind] ?? 0.2)) warnings.push("ROAD_STEEP " + p.id + " grade " + Math.round(worst * 100) + "% (limit " + Math.round((roadLimits[p.kind] ?? 0.2) * 100) + "%)")
        if (wet) warnings.push("ROAD_UNDERWATER " + p.id + " " + wet + " samples below sea level")
    }
    const issues = groundReport(w, st)
    for (const x of issues.slice(0, 12)) warnings.push("GROUND " + x.coll.slice(0, -1) + " " + x.id + " " + x.issue + (x.by ? " " + x.by + "m" : ""))
    if (issues.length > 12) warnings.push("GROUND +" + (issues.length - 12) + " more")
    const tan = Math.tan((40 * Math.PI) / 180)
    for (const m of w.markers) {
        if (m.room || !st.data.inside(m.position[0], m.position[2])) continue
        const n = st.data.normalAt(m.position[0], m.position[2])
        const steep = Math.sqrt(1 - n[1] * n[1]) / n[1] > tan
        const h = st.data.heightAt(m.position[0], m.position[2])
        if (m.kind === "spawn" && (steep || h < sea || st.data.isHole(m.position[0], m.position[2])))
            warnings.push("SPAWN " + m.id + (steep ? " on a slope > 40°" : h < sea ? " under water" : " over a hole"))
    }
    for (const b of w.buildings) {
        const cx = b.min[0] + b.size[0] / 2,
            cz = b.min[1] + b.size[1] / 2
        if (st.data.inside(cx, cz) && st.data.heightAt(cx, cz) < sea) warnings.push("BUILDING_WET " + b.id + " stands below sea level")
    }
    const fol = deriveFoliage(w, st)
    if (fol.length > 60000) warnings.push("BUDGET " + fol.length + " vegetation instances (aim for < 60000)")
    return { errors, warnings, issues, foliage: fol.length }
}

// ---------- Ops ----------
export const writeOps: Record<string, { description: string; shape: z.ZodRawShape; apply: Apply<never>; create?: boolean }> = {
    terrain_create: {
        description:
            "Create or reconfigure a world's terrain (heightmap, 1 unit = 1 m). size 64..4096 or [x,z], cell, min/max height, style lowpoly|smooth, chunk 16..128, preset, water (sea level). Creates the world if it does not exist. Existing terrain: changes size/resolution/limits and keeps layers (replace:true starts over).",
        shape: createShape,
        apply: applyCreate as Apply<never>,
        create: true,
    },
    terrain_generate: {
        description:
            "Procedural landscape from a preset (" +
            PRESETS.join(" ") +
            ") with editable params (seed relief base scale octaves ridged warp island coast valley curve terraces erosion{thermal,hydraulic}). Keeps sculpting, shapes, roads. water = sea level; biome:true adds vegetation; save/from = reusable presets. Creates terrain/world when missing.",
        shape: generateShape,
        apply: applyGenerate as Apply<never>,
        create: true,
    },
    terrain_sculpt: {
        description:
            "Brush stroke: tool " +
            BRUSH_TOOLS.join(" ") +
            " along points (or at) with radius strength hardness falloff shape spacing jitter height step stamp heightLimit slopeLimit invert. Edits the top sculpt layer (or layer). sample/pick return the value.",
        shape: sculptShape,
        apply: applySculpt as Apply<never>,
    },
    terrain_stamp: {
        description:
            "Non-destructive landform stamp (" +
            STAMPS.join(" ") +
            ") at [x,z] with radius or size, height, yaw, mode add|max|min|set. Goes into the first shapes layer; shapeId+remove deletes, shapeId updates.",
        shape: stampShape,
        apply: applyStamp as Apply<never>,
    },
    terrain_flatten: {
        description:
            "Non-destructive area shape: kind flatten|plateau|ramp|terrace|smooth|hole|raise|noise over at+size (rect) or radius (circle) or region; height (default: median ground), blend (soft edge m), yaw; ramp: to, heightTo, width. Use for building plots, squares, paths.",
        shape: flattenShape,
        apply: applyFlatten as Apply<never>,
    },
    terrain_paint: {
        description:
            "Paint a material (" +
            TERRAIN_MATERIALS.join(" ") +
            ") along points or into an area (region | at+size | at+radius | min+max); erase:true removes paint. auto:[{material,height,slope,blend,noise}] replaces the automatic distribution; slot adds/changes a palette material.",
        shape: paintShape,
        apply: applyPaint as Apply<never>,
    },
    terrain_layer: {
        description:
            "Layers: list | add{kind,name,index} | update{layer,visible,locked,opacity,mask,gen,erosion,name} | remove | move{index} | duplicate | merge (with the layer below) | reset. Kinds: " +
            LAYER_KINDS.join(" "),
        shape: layerShape,
        apply: applyLayer as Apply<never>,
    },
    terrain_road: {
        description:
            "Spline roads: add | update | remove | list. kind " +
            ROAD_KINDS.join(" ") +
            "; points [[x,z]|[x,z,y]], curve catmull|bezier|linear, width/widths, blend, smooth, conform, depth, bridges [[from,to]], props [{asset,spacing,offset,bothSides}], edges curb|guardrail|fence. Roads grade the terrain, form junctions and paint their material.",
        shape: roadShape,
        apply: applyRoad as Apply<never>,
    },
    terrain_water: {
        description:
            "Water: sea (level|false), body {id,points,level,carve,kind lake|pond} (level default: lowest rim point), remove, river {points,width,depth}, style {shallow,deep,depthFade,opacity,waves,speed,reflect,style}.",
        shape: waterShape,
        apply: applyWater as Apply<never>,
    },
    terrain_scatter: {
        description:
            "Vegetation layers (deterministic, GPU-instanced): list | add{assets,density per 100m2,minDistance,seed,height,slope,materials,avoid{roads,buildings,water},align,sink,area} | update | remove | paint/erase {at,radius} | edit {edits:{'cx,cz':{removed|dx,dz,yaw,scale}}} | clear. Answers instance counts.",
        shape: scatterShape,
        apply: applyScatter as Apply<never>,
    },
    terrain_biome: {
        description:
            "Biomes: apply {biome, region|area, replace, auto} adds its vegetation layers (and material rules); list; save {biome:name} stores current foliage as reusable preset; remove. Built-in: " +
            BUILTIN_BIOMES.map((b) => b.id).join(" "),
        shape: biomeShape,
        apply: applyBiome as Apply<never>,
    },
    terrain_region: {
        description:
            "Regions with short IDs usable as area everywhere: set {at+size|at+radius|min+max, name} | remove | list | info (default: heights, slope, walkable share, materials, objects, vegetation, roads of a region or area).",
        shape: regionShape,
        apply: applyRegion as Apply<never>,
    },
}

/**
 * Run one write op on an in-memory world (editor): validates the input with the op's schema, applies it, updates the
 * state and settles linked objects. Returns the new world (identical object if nothing changed) and a summary.
 */
export function runTerrainEdit(w: World, op: string, args: Record<string, unknown>, st: TerrainState) {
    const def = writeOps[op]
    if (!def) throw new FormaError("INVALID", "Unknown terrain op " + op)
    const parsed = z.object(def.shape).safeParse(args)
    if (!parsed.success) throw new FormaError("INVALID", op + ": " + parsed.error.issues.map((x) => x.path.join(".") + " " + x.message).join("; "))
    const ctx: Ctx = { st, notes: [] }
    const s = step(w, def.apply, parsed.data as never, ctx)
    return {
        world: s.world,
        same: "same" in s,
        info: { ...s.info, ...(s.world.terrain && !("same" in s) ? changeInfo(st, s.rects, s.all) : {}), ...(s.moved ? { grounded: s.moved } : {}) },
        notes: ctx.notes,
    }
}

/** Like runTerrainEdit, but lets the host compute generator heights first (Web Worker) so composing does not block. */
export async function runTerrainEditAsync(w: World, op: string, args: Record<string, unknown>, st: TerrainState, prime: (t: Terrain, st: TerrainState) => Promise<unknown>) {
    const def = writeOps[op]
    if (!def) throw new FormaError("INVALID", "Unknown terrain op " + op)
    const parsed = z.object(def.shape).safeParse(args)
    if (!parsed.success) throw new FormaError("INVALID", op + ": " + parsed.error.issues.map((x) => x.path.join(".") + " " + x.message).join("; "))
    const ctx: Ctx = { st, notes: [] }
    const pre = def.apply(w, parsed.data as never, ctx)
    if (pre.world !== w && pre.world.terrain) {
        try {
            await prime(parseWorld(pre.world).terrain!, st)
        } catch {
            /* composed on the main thread instead */
        }
    }
    const s = step(w, () => pre, parsed.data, ctx)
    return {
        world: s.world,
        same: "same" in s,
        info: { ...s.info, ...(s.world.terrain && !("same" in s) ? changeInfo(st, s.rects, s.all) : {}), ...(s.moved ? { grounded: s.moved } : {}) },
        notes: ctx.notes,
    }
}

/** Heightmap (PNG 8/16-bit or RAW16) as the base generate layer (preset image), resampled to the grid. */
export function importHeightmapEdit(w: World, st: TerrainState, bytes: Uint8Array, o: { format?: "png" | "raw"; width?: number; height?: number; min: number; max: number; layer?: string }) {
    const t = needTerrain(w)
    const img = importHeightmap(st, bytes, { format: o.format, width: o.width, height: o.height, min: o.min, max: o.max })
    const target = o.layer ?? t.layers.find((l) => l.kind === "generate")?.id ?? "base"
    let next = applyPreset(t, "image", { layer: target, auto: false })
    next = {
        ...next,
        min: Math.min(next.min, Math.floor(o.min)),
        max: Math.max(next.max, Math.ceil(o.max)),
        layers: next.layers.map((l) => (l.id === target ? { ...l, gen: { ...l.gen!, preset: "image" as const, tiles: img.tiles, base: 0 } } : l)),
    }
    const ctx: Ctx = { st, notes: [] }
    const s = step(w, (x) => ({ world: { ...x, terrain: next } }), {}, ctx)
    return { world: s.world, image: [img.width, img.height] as [number, number], layer: target, info: changeInfo(st, s.rects, s.all) }
}
