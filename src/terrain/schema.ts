/**
 * Terrain part of forma.world (optional field world.terrain). 1 unit = 1 metre, y up, rotations in radians.
 *
 * The document stores rules, not rasters: generator parameters, parametric shapes (flatten, ramp, stamp ...), road
 * and river splines, water bodies, vegetation rules, biomes and regions. Raster data that only a brush can produce
 * (sculpt deltas, painted materials, protection masks, holes, imported heightmaps) is split into 64 x 64 vertex tiles
 * and stored as content-addressed blobs (tiles.ts); the document only holds their hashes. A brush stroke therefore
 * changes a few hashes, revisions stay immutable and small, and undo/redo is a document swap.
 *
 * Tiles live on the global grid: vertex index = round(world coordinate / cell). Resizing the terrain or moving its
 * origin by whole cells keeps every painted tile in place.
 */
import { z } from "zod"
import { assetRef } from "../scenes/schema"

export const TILE = 64
const num = z.number().finite()
const coord = num.min(-100000).max(100000)
const v2 = z.tuple([coord, coord])
const range = z.tuple([num, num])
export const tid = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, "IDs use letters, digits, _ and -")
const hash = z.string().regex(/^[0-9a-z]{8,40}$/)
/** Tile key "tx_tz" (global tile indices) -> blob hash. */
export const tiles = z.record(z.string().regex(/^-?\d+_-?\d+$/), hash)
export type Tiles = z.infer<typeof tiles>

export const TERRAIN_MATERIALS = ["grass", "dirt", "mud", "sand", "gravel", "rock", "concrete", "asphalt", "snow", "forest_floor", "dry_grass", "cobblestone"] as const
export const matId = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/)
export const slot = z.object({
    id: matId,
    name: z.string().max(40).optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    roughness: num.min(0).max(1).default(0.95),
    /** Texture tiling in metres (triplanar). */
    scale: num.min(0.1).max(100).default(4),
    /** Optional texture (blob hash of a PNG) for the smooth style; low-poly ignores it. */
    texture: hash.optional(),
})
export type Slot = z.infer<typeof slot>
export const DEFAULT_SLOTS: Slot[] = [
    { id: "grass", name: "Grass", color: "#7a9a4a", roughness: 1, scale: 4 },
    { id: "dirt", name: "Dirt", color: "#8a6a48", roughness: 1, scale: 4 },
    { id: "mud", name: "Mud", color: "#5c4a36", roughness: 0.7, scale: 4 },
    { id: "sand", name: "Sand", color: "#dcc79a", roughness: 1, scale: 4 },
    { id: "gravel", name: "Gravel", color: "#a39d92", roughness: 1, scale: 3 },
    { id: "rock", name: "Rock", color: "#8e8579", roughness: 0.95, scale: 8 },
    { id: "concrete", name: "Concrete", color: "#a7a49d", roughness: 0.95, scale: 4 },
    { id: "asphalt", name: "Asphalt", color: "#46484c", roughness: 0.95, scale: 4 },
    { id: "snow", name: "Snow", color: "#eef2f4", roughness: 0.8, scale: 6 },
    { id: "forest_floor", name: "Forest Floor", color: "#5a6a34", roughness: 1, scale: 4 },
    { id: "dry_grass", name: "Dry Grass", color: "#b5a45e", roughness: 1, scale: 4 },
    { id: "cobblestone", name: "Cobblestone", color: "#b39d82", roughness: 0.95, scale: 2 },
]
/** Automatic material by height (m) and slope (degrees); soft edges over blend metres/degrees. Later rules win. */
export const autoRule = z.object({
    material: matId,
    height: range.optional(),
    slope: range.optional(),
    blend: num.min(0).max(200).default(4),
    /** Break up the edge with noise (0..1). */
    noise: num.min(0).max(1).default(0.3),
    weight: num.min(0).max(1).default(1),
})
export type AutoRule = z.infer<typeof autoRule>

export const mask = z.object({
    kind: z.enum(["none", "rect", "circle", "edge", "height", "slope", "painted"]).default("none"),
    min: v2.optional(),
    max: v2.optional(),
    center: v2.optional(),
    radius: num.min(0).max(100000).optional(),
    /** height: metres, slope: degrees, edge: distance band from the border in metres. */
    range: range.optional(),
    falloff: num.min(0).max(10000).default(10),
    invert: z.boolean().default(false),
    tiles: tiles.optional(),
})
export type Mask = z.infer<typeof mask>

export const PRESETS = [
    "flat",
    "rolling_hills",
    "mountains",
    "alpine",
    "desert",
    "canyon",
    "island",
    "coastline",
    "forest",
    "valley",
    "rocky",
    "urban_outskirts",
    "mediterranean",
    "tropical",
    "image",
] as const
export type Preset = (typeof PRESETS)[number]
export const gen = z.object({
    preset: z.enum(PRESETS).default("flat"),
    seed: z.number().int().min(0).max(2147483646).default(1),
    /** Height range of the noise in metres. */
    relief: num.min(0).max(5000).default(20),
    /** Height added everywhere (metres). */
    base: num.min(-5000).max(5000).default(0),
    /** Size of the largest features in metres. */
    scale: num.min(4).max(100000).default(200),
    octaves: z.number().int().min(1).max(10).default(5),
    persistence: num.min(0.05).max(0.95).default(0.5),
    lacunarity: num.min(1.2).max(4).default(2),
    /** 0 = rounded fBm, 1 = sharp ridged noise. */
    ridged: num.min(0).max(1).default(0),
    /** Domain warping strength (0..1). */
    warp: num.min(0).max(1).default(0),
    /** Island mask: 0 = off, 1 = falls to the sea at the border. */
    island: num.min(0).max(1).default(0),
    /** Coastline: one side drops below the water ("n" | "e" | "s" | "w"). */
    coast: z.enum(["none", "n", "e", "s", "w"]).default("none"),
    /** Valley along the x axis through the centre (0..1). */
    valley: num.min(0).max(1).default(0),
    /** Height curve exponent (>1 flattens lowlands, sharpens peaks). */
    curve: num.min(0.2).max(5).default(1),
    terraces: z.object({ steps: z.number().int().min(0).max(64).default(0), sharpness: num.min(0).max(1).default(0.6) }).default({ steps: 0, sharpness: 0.6 }),
    erosion: z
        .object({
            thermal: z.number().int().min(0).max(200).default(0),
            hydraulic: z.number().int().min(0).max(200000).default(0),
            /** Talus angle in degrees for thermal erosion. */
            talus: num.min(5).max(80).default(35),
            strength: num.min(0).max(1).default(0.5),
        })
        .default({ thermal: 0, hydraulic: 0, talus: 35, strength: 0.5 }),
    /** How the layer combines with the layers below. */
    mode: z.enum(["replace", "add", "max", "min"]).default("replace"),
    /** Absolute heights for preset "image" (imported heightmaps). */
    tiles: tiles.optional(),
})
export type Gen = z.infer<typeof gen>

export const SHAPE_KINDS = ["flatten", "plateau", "ramp", "stamp", "terrace", "noise", "raise", "hole", "smooth"] as const
export const STAMPS = ["hill", "mountain", "crater", "mesa", "ridge", "volcano", "dune", "basin", "valley", "cliff"] as const
export const shape = z.object({
    id: tid,
    name: z.string().max(48).optional(),
    kind: z.enum(SHAPE_KINDS),
    /** Centre [x, z] (ramp: start). */
    at: v2,
    /** Rectangle size [x, z]; or radius for circles. */
    size: z.tuple([num.min(0.1).max(100000), num.min(0.1).max(100000)]).optional(),
    radius: num.min(0.1).max(100000).optional(),
    yaw: num.min(-20).max(20).default(0),
    /** Target height (flatten, plateau, ramp start) or stamp/raise amplitude. */
    height: num.min(-10000).max(10000).optional(),
    /** Ramp end point and height. */
    to: v2.optional(),
    heightTo: num.min(-10000).max(10000).optional(),
    /** Width of a ramp. */
    width: num.min(0.5).max(10000).optional(),
    /** Soft edge in metres. */
    blend: num.min(0).max(10000).default(5),
    stamp: z.enum(STAMPS).optional(),
    mode: z.enum(["add", "max", "min", "set"]).default("add"),
    steps: z.number().int().min(1).max(64).optional(),
    seed: z.number().int().min(0).max(2147483646).optional(),
    strength: num.min(0).max(1).default(1),
})
export type Shape = z.infer<typeof shape>

export const LAYER_KINDS = ["generate", "sculpt", "shapes", "erosion", "paint", "roads", "foundations", "water"] as const
export type LayerKind = (typeof LAYER_KINDS)[number]
export const layer = z.object({
    id: tid,
    name: z.string().trim().min(1).max(48),
    kind: z.enum(LAYER_KINDS),
    visible: z.boolean().default(true),
    locked: z.boolean().default(false),
    /** Influence 0..1. */
    opacity: num.min(0).max(1).default(1),
    mask: mask.optional(),
    gen: gen.optional(),
    /** sculpt: height deltas; paint: material id + weight per vertex. */
    tiles: tiles.optional(),
    shapes: z.array(shape).max(2000).optional(),
    erosion: z
        .object({
            thermal: z.number().int().min(0).max(200).default(20),
            hydraulic: z.number().int().min(0).max(200000).default(0),
            talus: num.min(5).max(80).default(35),
            strength: num.min(0).max(1).default(0.5),
            seed: z.number().int().default(1),
        })
        .optional(),
})
export type Layer = z.infer<typeof layer>

export const ROAD_KINDS = ["asphalt", "dirt", "footpath", "cobble", "forest", "rail", "curb", "guardrail", "fence", "river"] as const
export type RoadKind = (typeof ROAD_KINDS)[number]
export const road = z.object({
    id: tid,
    name: z.string().max(48).optional(),
    kind: z.enum(ROAD_KINDS).default("asphalt"),
    /** Control points [x, z] or [x, z, y]; y pins the height there (otherwise the road follows the smoothed ground). */
    points: z
        .array(z.union([v2, z.tuple([coord, coord, coord])]))
        .min(2)
        .max(512),
    curve: z.enum(["catmull", "bezier", "linear"]).default("catmull"),
    closed: z.boolean().default(false),
    width: num.min(0.2).max(200).optional(),
    /** Width per control point (variable width). */
    widths: z.array(num.min(0.2).max(200)).max(512).optional(),
    /** Side transition into the terrain in metres. */
    blend: num.min(0).max(200).optional(),
    /** Height offset of the surface above the graded terrain. */
    offset: num.min(-50).max(50).optional(),
    /** Length of the height smoothing window in metres. */
    smooth: num.min(0).max(1000).default(20),
    /** Grade the terrain to the road. */
    conform: z.boolean().default(true),
    /** River bed depth (river) or ditch depth. */
    depth: num.min(0).max(100).optional(),
    /** Bridge spans as control-point ranges [from, to]; height runs straight between their ends, terrain untouched. */
    bridges: z
        .array(z.tuple([z.number().int().min(0), z.number().int().min(0)]))
        .max(32)
        .default([]),
    /** Library props along the road (scene path rule semantics). */
    props: z
        .array(
            z.object({
                ref: assetRef,
                spacing: num.min(0.5).max(500).default(12),
                offset: num.min(-100).max(100).default(0),
                bothSides: z.boolean().default(false),
                yaw: num.min(-10).max(10).default(0),
                seed: z.number().int().default(1),
            })
        )
        .max(8)
        .default([]),
    /** Generated edge parts: kerbs, guardrails, fences. */
    edges: z
        .array(z.enum(["curb", "guardrail", "fence"]))
        .max(3)
        .optional(),
    material: matId.optional(),
    /** Snap ends onto other roads (junctions). */
    connect: z.boolean().default(true),
})
export type Road = z.infer<typeof road>

export const waterBody = z.object({
    id: tid,
    name: z.string().max(48).optional(),
    kind: z.enum(["lake", "pond"]).default("lake"),
    /** Outline [x, z]. */
    points: z.array(v2).min(3).max(256),
    level: num.min(-10000).max(10000),
    /** Lower the terrain inside to this depth below the level (0 = leave the terrain). */
    carve: num.min(0).max(200).default(0),
})
export type WaterBody = z.infer<typeof waterBody>
export const water = z.object({
    sea: z.object({ enabled: z.boolean().default(false), level: num.min(-10000).max(10000).default(0) }).default({ enabled: false, level: 0 }),
    shallow: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .default("#4fb3bf"),
    deep: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .default("#1d5a7a"),
    /** Depth in metres where the deep colour is reached. */
    depthFade: num.min(0.1).max(500).default(8),
    opacity: num.min(0.05).max(1).default(0.82),
    waves: num.min(0).max(5).default(0.25),
    speed: num.min(0).max(10).default(1),
    reflect: z.boolean().default(false),
    style: z.enum(["lowpoly", "smooth"]).default("lowpoly"),
    bodies: z.array(waterBody).max(256).default([]),
})
export type Water = z.infer<typeof water>

export const foliageAsset = z.object({ ref: assetRef, weight: num.min(0).max(1000).default(1), scale: z.tuple([num.min(0.05).max(20), num.min(0.05).max(20)]).default([0.85, 1.15]) })
export const foliageLayer = z.object({
    id: tid,
    name: z.string().trim().min(1).max(48),
    visible: z.boolean().default(true),
    assets: z.array(foliageAsset).min(1).max(16),
    /** Instances per 100 m² before filters. */
    density: num.min(0).max(1000).default(2),
    minDistance: num.min(0.2).max(200).default(3),
    seed: z.number().int().min(0).max(2147483646).default(1),
    height: range.optional(),
    slope: range.optional(),
    /** Only on these materials (dominant material at the point). */
    materials: z.array(matId).max(12).optional(),
    /** Keep away from roads, buildings and water by these distances (metres). */
    avoid: z.object({ roads: num.min(0).max(100).default(2), buildings: num.min(0).max(100).default(2), water: num.min(0).max(100).default(1) }).default({ roads: 2, buildings: 2, water: 1 }),
    /** Where the layer grows: everywhere, a region ID, a rectangle or a circle; plus painted stamps. */
    area: z
        .object({
            kind: z.enum(["all", "none", "rect", "circle", "region"]).default("all"),
            min: v2.optional(),
            max: v2.optional(),
            center: v2.optional(),
            radius: num.optional(),
            region: tid.optional(),
        })
        .default({ kind: "all" }),
    stamps: z
        .array(z.object({ center: v2, radius: num.min(0.5).max(5000), erase: z.boolean().optional() }))
        .max(2000)
        .default([]),
    /** 0 = upright, 1 = aligned to the surface normal. */
    align: num.min(0).max(1).default(0),
    /** Sink into the ground in metres (hides the base on slopes). */
    sink: num.min(0).max(5).default(0.05),
    /** Random yaw (radians, +-). */
    rotation: num.min(0).max(Math.PI).default(Math.PI),
    maxCount: z.number().int().min(1).max(200000).default(20000),
    /** Manual changes of generated instances by key "<cx>,<cz>": moved, rotated, scaled or removed. */
    edits: z.record(z.string().regex(/^-?\d+,-?\d+$/), z.object({ dx: num.optional(), dz: num.optional(), yaw: num.optional(), scale: num.optional(), removed: z.boolean().optional() })).default({}),
})
export type FoliageLayer = z.infer<typeof foliageLayer>
export const biome = z.object({
    id: tid,
    name: z.string().trim().min(1).max(48),
    layers: z.array(foliageLayer.omit({ id: true, stamps: true, edits: true, area: true }).extend({ id: tid.optional() })).max(16),
    auto: z.array(autoRule).max(24).optional(),
})
export type Biome = z.infer<typeof biome>

export const region = z.object({
    /** Short ID (a1, b2 ...) that ops accept wherever an area is expected. */
    id: tid,
    name: z.string().max(48).optional(),
    min: v2.optional(),
    max: v2.optional(),
    center: v2.optional(),
    radius: num.min(0.1).max(100000).optional(),
})
export type Region = z.infer<typeof region>
export const savedCamera = z.object({ id: tid, name: z.string().max(48), position: z.tuple([coord, coord, coord]), target: z.tuple([coord, coord, coord]), ortho: z.boolean().optional() })

export const terrainSchema = z
    .object({
        /** Extent [x, z] in metres. */
        size: z.tuple([num.min(8).max(16384), num.min(8).max(16384)]).default([512, 512]),
        /** Minimum corner [x, z]; a multiple of cell. Default: centred on the world origin. */
        origin: v2.optional(),
        /** Metres between height samples. */
        cell: num.min(0.25).max(64).default(1),
        /** Height limits (metres). Negative heights are allowed. */
        min: num.min(-10000).max(0).default(-100),
        max: num.min(1).max(10000).default(500),
        seed: z.number().int().min(0).max(2147483646).default(1),
        chunk: z.union([z.literal(16), z.literal(32), z.literal(64), z.literal(128)]).default(64),
        style: z.enum(["lowpoly", "smooth"]).default("lowpoly"),
        lod: z
            .object({ distances: z.array(num.min(0.2).max(1000)).min(1).max(6).default([1.6, 3.2, 6.4, 12.8]), view: num.min(50).max(100000).default(6000) })
            .default(() => ({ distances: [1.6, 3.2, 6.4, 12.8], view: 6000 })),
        layers: z.array(layer).max(64).default([]),
        materials: z
            .array(slot)
            .min(1)
            .max(32)
            .refine((a) => a.filter((m) => m.texture).length <= 4, "Use at most four terrain textures")
            .default(() => DEFAULT_SLOTS.map((slot) => ({ ...slot }))),
        auto: z.array(autoRule).max(32).default([]),
        /** Protection mask (brush "Mask"): painted vertices ignore sculpting. */
        protect: tiles.default({}),
        /** Painted terrain openings (cells). */
        holes: tiles.default({}),
        roads: z.array(road).max(512).default([]),
        water: water.default(() => ({
            sea: { enabled: false, level: 0 },
            shallow: "#4fb3bf",
            deep: "#1d5a7a",
            depthFade: 8,
            opacity: 0.82,
            waves: 0.25,
            speed: 1,
            reflect: false,
            style: "lowpoly" as const,
            bodies: [],
        })),
        foliage: z.array(foliageLayer).max(64).default([]),
        biomes: z.array(biome).max(64).default([]),
        regions: z.array(region).max(512).default([]),
        cameras: z.array(savedCamera).max(64).default([]),
        /** Flat foundations under buildings and terrain-linked blocks. */
        foundations: z
            .object({ enabled: z.boolean().default(true), margin: num.min(0).max(50).default(1.5), blend: num.min(0).max(100).default(6), apron: num.min(0).max(50).default(4) })
            .default({ enabled: true, margin: 1.5, blend: 6, apron: 4 }),
    })
    .refine((t) => {
        const nx = Math.round(t.size[0] / t.cell) + 1,
            nz = Math.round(t.size[1] / t.cell) + 1
        return nx >= 2 && nz >= 2 && nx * nz <= MAX_VERTICES
    }, "Terrain needs at least one cell per axis and at most 4097 x 4097 samples")
export type Terrain = z.infer<typeof terrainSchema>
export type TerrainInput = z.input<typeof terrainSchema>

/** Grid geometry derived from a terrain: vertex counts and the global index of the first vertex. */
export function gridOf(t: Pick<Terrain, "size" | "cell" | "origin">) {
    const cell = t.cell
    const origin = originOf(t)
    const nx = Math.round(t.size[0] / cell) + 1,
        nz = Math.round(t.size[1] / cell) + 1
    return { nx, nz, cell, origin, gi: Math.round(origin[0] / cell), gj: Math.round(origin[1] / cell) }
}
export type Grid = ReturnType<typeof gridOf>
export function originOf(t: Pick<Terrain, "size" | "cell" | "origin">): [number, number] {
    if (t.origin) return [Math.round(t.origin[0] / t.cell) * t.cell, Math.round(t.origin[1] / t.cell) * t.cell]
    return [Math.round(-t.size[0] / 2 / t.cell) * t.cell, Math.round(-t.size[1] / 2 / t.cell) * t.cell]
}
/** Largest grid we compose in one piece (4097 x 4097 vertices = 4096 m at 1 m, or 8192 m at 2 m). */
export const MAX_VERTICES = 4097 * 4097
export const SIZE_PRESETS = [64, 128, 256, 512, 1024, 2048, 4096] as const
/** Sensible cell size for a world size (keeps the vertex count near or below 1M for interactive sculpting). */
export function defaultCell(size: number) {
    return size <= 512 ? 1 : size <= 1024 ? 1 : size <= 2048 ? 2 : 4
}
