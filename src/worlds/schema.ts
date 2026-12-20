/**
 * Versioned world format "forma.world": a playable level made of rooms, buildings, modular kit pieces, blockout
 * shapes, props, gameplay markers and colliders.
 *
 * Scale: 1 Three.js unit = 1 metre, y is up, the ground is y = 0. Rotations are yaw angles in radians around +y.
 * Rooms are axis-aligned rectangles in world space (min corner + size on x/z). Their walls, floors, ceilings,
 * openings, stairs and roofs are not stored as geometry: kit.ts compiles them deterministically, so a world file stays
 * small enough for agents to read and edit.
 *
 * Only format, id and name are required. Every other field has a default. Unknown keys are dropped on parse.
 */
import { z } from "zod"
import { FormaError } from "../core/errors"
import { assetRef, environment, sid, type AssetRef } from "../scenes/schema"
import { terrainSchema } from "../terrain/schema"
import { hierarchyIssues } from "./transform"

export const WORLD_FORMAT = "forma.world"
export const WORLD_VERSION = 1
export { sid }

const num = z.number().finite()
const coord = num.min(-100000).max(100000)
export const vec3 = z.tuple([coord, coord, coord])
export const vec2 = z.tuple([coord, coord])
const size2 = z.tuple([num.min(0.05).max(2000), num.min(0.05).max(2000)])
const size3 = z.tuple([num.min(0.01).max(2000), num.min(0.01).max(2000), num.min(0.01).max(2000)])
export type Vec3 = [number, number, number]
export type Vec2 = [number, number]

// ---------- Full transforms (1.1.0, all optional; see transform.ts) ----------
const angle = num.min(-20).max(20)
const scaleComponent = num.min(-1000).max(1000).refine((v) => Math.abs(v) >= 0.0001, "Scale components must not be 0")
/** Uniform scale (number) or per-axis [x, y, z]; negative components mirror. */
export const scaleField = z.union([num.min(0.0001).max(1000), z.tuple([scaleComponent, scaleComponent, scaleComponent])])
export const quaternion = z.tuple([num.min(-1).max(1), num.min(-1).max(1), num.min(-1).max(1), num.min(-1).max(1)])
const transformExt = {
    /** Euler angles in radians, order XYZ. Overrides yaw/pitch/roll. */
    rotation: z.tuple([angle, angle, angle]).optional(),
    /** [x, y, z, w]. Overrides rotation and yaw. */
    quaternion: quaternion.optional(),
    /** Local point (before scale) that rotation and scale act around; position is where it ends up. */
    pivot: vec3.optional(),
    /** Group in world.groups the transform is local to. */
    parent: sid.optional(),
}
/** Origin of an imported element (Three.js map importer): stable key, source and transform hash at import time. */
export const importInfo = z.object({
    source: z.string().max(160),
    key: z.string().max(160),
    /** Transform hash at import time (transformHash); a different current hash means the element was edited in Forma. */
    hash: z.string().max(32),
    /** Source object path or name, for reports. */
    name: z.string().max(160).optional(),
})
export type ImportInfo = z.infer<typeof importInfo>
export const shadowFlags = z.object({ cast: z.boolean().default(true), receive: z.boolean().default(true) })

/** Material slot name, resolved against DEFAULT_MATERIALS and world.materials. */
export const matName = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/, "Material names use a-z, 0-9 and _")
/**
 * Colour texture of a material slot (1.3.0): a texture asset (SHA-256 ID, see src/textures/store.ts) mapped by world
 * projection: faces facing ±y use (x, -z), faces facing ±x use (-z·sign, y), faces facing ±z use (x·sign, y), each
 * divided by tile (metres per repeat) plus offset (repeats). Coordinates follow Three.js (v up, flipY images).
 */
export const materialTexture = z.object({
    id: z.string().regex(/^[0-9a-f]{64}$/),
    tile: z.tuple([num.min(-1000).max(1000), num.min(-1000).max(1000)]).refine((t) => t[0] !== 0 && t[1] !== 0, "tile must not be 0").default([1, 1]),
    offset: z.tuple([num, num]).default([0, 0]),
    wrap: z.enum(["repeat", "mirror", "clamp"]).default("repeat"),
    anisotropy: z.number().int().min(1).max(16).optional(),
})
export type MaterialTexture = z.infer<typeof materialTexture>
export const material = z.object({
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    roughness: num.min(0).max(1).default(0.85),
    metalness: num.min(0).max(1).default(0),
    opacity: num.min(0.05).max(1).default(1),
    texture: materialTexture.optional(),
    finish:z.object({pattern:z.enum(["rust","dirt","grain","concrete","wear"]),scale:num.min(.01).max(100),amount:num.min(0).max(1),color:z.string().regex(/^#[0-9a-f]{6}$/i),seed:z.number().int()}).optional(),
    /** Render state (1.3.0, optional, imported sky domes and backdrops): unlit = no lighting (glTF KHR_materials_unlit), side
     * "back" = only inner faces (exported with reversed winding), fog false = not fogged, depthWrite false. */
    unlit: z.boolean().optional(),
    side: z.enum(["front", "back", "double"]).optional(),
    fog: z.boolean().optional(),
    depthWrite: z.boolean().optional(),
})
export type Material = z.infer<typeof material>
/** Built-in palette. A world can override or add slots in world.materials. */
export const DEFAULT_MATERIALS: Record<string, Material> = {
    blockout: { color: "#b9bec6", roughness: 0.9, metalness: 0, opacity: 1 },
    blockout_alt: { color: "#8d96a3", roughness: 0.9, metalness: 0, opacity: 1 },
    plaster: { color: "#e7e1d5", roughness: 0.92, metalness: 0, opacity: 1 },
    facade: { color: "#d9c7a6", roughness: 0.9, metalness: 0, opacity: 1 },
    brick: { color: "#a2553f", roughness: 0.9, metalness: 0, opacity: 1 },
    concrete: { color: "#9b9b96", roughness: 0.95, metalness: 0, opacity: 1 },
    stone: { color: "#8d877c", roughness: 0.95, metalness: 0, opacity: 1 },
    wood: { color: "#a8743f", roughness: 0.8, metalness: 0, opacity: 1 },
    wood_dark: { color: "#6a4a2f", roughness: 0.78, metalness: 0, opacity: 1 },
    parquet: { color: "#b8864f", roughness: 0.7, metalness: 0, opacity: 1 },
    tile: { color: "#d5dcde", roughness: 0.45, metalness: 0, opacity: 1 },
    carpet: { color: "#6f7d8f", roughness: 1, metalness: 0, opacity: 1 },
    fabric: { color: "#4f6788", roughness: 1, metalness: 0, opacity: 1 },
    fabric_warm: { color: "#a4553a", roughness: 1, metalness: 0, opacity: 1 },
    linen: { color: "#ece8de", roughness: 1, metalness: 0, opacity: 1 },
    metal: { color: "#70777e", roughness: 0.45, metalness: 0.6, opacity: 1 },
    steel_dark: { color: "#3e4348", roughness: 0.5, metalness: 0.5, opacity: 1 },
    ceramic: { color: "#f3f4f2", roughness: 0.25, metalness: 0, opacity: 1 },
    glass: { color: "#9cc5d6", roughness: 0.08, metalness: 0.1, opacity: 0.38 },
    roof_tile: { color: "#8c3b2c", roughness: 0.85, metalness: 0, opacity: 1 },
    roof_slate: { color: "#4a5058", roughness: 0.8, metalness: 0, opacity: 1 },
    grass: { color: "#6b8e47", roughness: 1, metalness: 0, opacity: 1 },
    asphalt: { color: "#3c3e42", roughness: 0.95, metalness: 0, opacity: 1 },
    paving: { color: "#b5ada0", roughness: 0.92, metalness: 0, opacity: 1 },
    sand: { color: "#d8c49a", roughness: 1, metalness: 0, opacity: 1 },
    water: { color: "#3f7fa3", roughness: 0.1, metalness: 0.1, opacity: 0.7 },
    accent: { color: "#d98b2b", roughness: 0.6, metalness: 0, opacity: 1 },
}

export const SIDES = ["n", "e", "s", "w"] as const
export type Side = (typeof SIDES)[number]
export const ROOM_FUNCTIONS = [
    "generic",
    "living",
    "kitchen",
    "dining",
    "bedroom",
    "bathroom",
    "office",
    "meeting",
    "hall",
    "corridor",
    "stair",
    "shop",
    "storage",
    "classroom",
    "workshop",
    "lobby",
    "cell",
] as const
export type RoomFunction = (typeof ROOM_FUNCTIONS)[number]

export const opening = z.object({
    frameMaterial: matName.optional(),
    id: sid,
    side: z.enum(SIDES),
    kind: z.enum(["door", "window", "arch"]).default("door"),
    /** Centre of the opening along the side, measured from the side's start (min x for n/s, min z for e/w). */
    at: num.min(0).max(2000),
    width: num.min(0.2).max(50).default(1),
    height: num.min(0.2).max(30).default(2.1),
    /** Bottom of the opening above the room floor. Doors and arches use 0. */
    sill: num.min(0).max(30).default(0),
})
export type Opening = z.infer<typeof opening>
/**
 * Terrain link: the element stands on the terrain surface (y follows sculpting and generation) with an offset in
 * metres; align tilts library props to the surface normal. Elements without it are placed freely and never moved.
 */
export const groundLink = z.object({ offset: num.min(-50).max(50).default(0), align: z.boolean().default(false) })
export type GroundLink = z.infer<typeof groundLink>
export const rect = z.object({ min: vec2, size: size2 })
export type Rect = z.infer<typeof rect>

export const room = z.object({
    id: sid,
    name: z.string().trim().max(48).optional(),
    fn: z.enum(ROOM_FUNCTIONS).default("generic"),
    building: sid.optional(),
    /** Storey index inside the building (0 = ground floor). Used for floor visibility and outlines. */
    level: z.number().int().min(-10).max(200).default(0),
    /** Corner with the smallest x and z. */
    min: vec2,
    /** Inner size along x and z, measured between wall centre lines. */
    size: size2,
    /** Top of the floor. */
    y: coord.default(0),
    /** Clear height from floor to ceiling. */
    height: num.min(1).max(60).default(2.8),
    floor: matName.default("parquet"),
    wall: matName.default("plaster"),
    ceilingMaterial: matName.default("plaster"),
    /** Draw a floor slab below y. */
    floorSlab: z.boolean().default(true),
    /** Draw a ceiling slab above y + height. Buildings switch it off below the top storey (the next floor covers it). */
    ceiling: z.boolean().default(true),
    /** Sides without wall (open plan, galleries). */
    open: z.array(z.enum(SIDES)).max(4).default([]),
    openings: z.array(opening).max(64).default([]),
    /** Holes in the floor slab (stairwells). */
    voids: z.array(rect).max(8).default([]),
})
export type Room = z.infer<typeof room>

export const roof = z.object({
    type: z.enum(["flat", "gable", "shed", "none"]).default("flat"),
    material: matName.default("roof_tile"),
    /** Pitch in degrees for gable and shed roofs. */
    pitch: num.min(5).max(60).default(32),
    overhang: num.min(0).max(3).default(0.35),
    /** Gable ridge direction: along the longer side ("auto"), x or z. */
    ridge: z.enum(["auto", "x", "z"]).default("auto"),
})
export const BUILDING_TYPES = ["house", "apartment", "office", "shop", "warehouse", "tower", "school", "custom"] as const
export const building = z.object({
    style:z.enum(["mediterranean","industrial","modern","japanese"]).optional(),
    shell:z.boolean().optional(),
    seed:z.number().int().optional(),
    id: sid,
    name: z.string().trim().min(1).max(48),
    type: z.enum(BUILDING_TYPES).default("custom"),
    min: vec2,
    size: size2,
    /** Ground floor top. */
    y: coord.default(0.15),
    storeys: z.number().int().min(1).max(60).default(1),
    /** Floor-to-floor height (clear height + slab). */
    storeyHeight: num.min(2.2).max(20).default(3),
    facade: matName.default("facade"),
    roof: roof.default({ type: "flat", material: "roof_tile", pitch: 32, overhang: 0.35, ridge: "auto" }),
    entrance: z.enum(SIDES).default("s"),
    ground: groundLink.optional(),
})
export type Building = z.infer<typeof building>

export const MODULE_KINDS = ["wall", "floor", "ceiling", "door", "window", "stairs", "roof", "column", "railing", "ramp", "beam"] as const
export type ModuleKind = (typeof MODULE_KINDS)[number]
/**
 * A modular kit piece. position is the centre of the piece's bottom face. size = [width (local x), height, depth (local z)].
 * Walls run along local x. Stairs and ramps rise towards local -z (their "up" end). Sockets: see sockets.ts.
 */
export const kitModule = z.object({
    id: sid,
    kind: z.enum(MODULE_KINDS),
    position: vec3,
    yaw: num.min(-20).max(20).default(0),
    size: size3,
    material: matName.optional(),
    level: z.number().int().min(-10).max(200).optional(),
    building: sid.optional(),
    /** Wall openings (wall modules only). at is measured from the wall's local -x end. */
    openings: z.array(opening.omit({ side: true })).max(16).default([]),
    /** Stairs: number of risers (default from height / 0.175). Roof: "gable" | "shed" | "flat". */
    steps: z.number().int().min(1).max(200).optional(),
    roofType: z.enum(["gable", "shed", "flat"]).optional(),
    collider: z.enum(["auto", "none"]).default("auto"),
})
export type KitModule = z.infer<typeof kitModule>

export const BLOCK_SHAPES = ["box", "cylinder", "ramp", "stairs", "wedge", "cone", "sphere"] as const
/**
 * Blockout primitive. position = centre of the bottom face. Ramps/stairs/wedges rise towards local -z.
 * cone: cylinder whose top radius is taper x the bottom radius; sphere: ellipsoid filling size.
 * rotation/quaternion/parent (1.1.0) rotate around the bottom centre.
 */
export const block = z.object({
    decorative:z.boolean().optional(),
    building:sid.optional(),
    detail:z.enum(["trim","window","balcony","gutter","shell"]).optional(),
    id: sid,
    name: z.string().trim().max(48).optional(),
    shape: z.enum(BLOCK_SHAPES).default("box"),
    position: vec3,
    yaw: num.min(-20).max(20).default(0),
    size: size3,
    material: matName.default("blockout"),
    /** Colour override (imported vertex colours); the material slot still sets roughness and metalness. */
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    steps: z.number().int().min(1).max(200).optional(),
    taper: num.min(0).max(1).optional(),
    segments: z.number().int().min(3).max(64).optional(),
    level: z.number().int().min(-10).max(200).optional(),
    collider: z.enum(["auto", "none"]).default("auto"),
    ground: groundLink.optional(),
    rotation: transformExt.rotation,
    quaternion: transformExt.quaternion,
    parent: transformExt.parent,
    shadow: shadowFlags.optional(),
    /** Moved or changed at runtime (1.3.0): exported as its own node "block:<id>", never batched. */
    dynamic: z.boolean().optional(),
    import: importInfo.optional(),
})
export type Block = z.infer<typeof block>

export const FURNITURE = [
    "bed",
    "bed_single",
    "nightstand",
    "wardrobe",
    "desk",
    "chair",
    "office_chair",
    "table",
    "dining_table",
    "sofa",
    "armchair",
    "coffee_table",
    "shelf",
    "tv_stand",
    "counter",
    "stove",
    "fridge",
    "sink",
    "toilet",
    "shower",
    "bathtub",
    "washbasin",
    "rug",
    "plant",
    "cabinet",
    "crate_stack",
    "workbench",
    "locker",
    "shop_shelf",
    "checkout",
    "reception",
    "bench_indoor",
    "lamp_floor",
    "whiteboard",
    "meeting_table",
    "pallet",
    "barrel",
    "cot",
] as const
export type Furniture = (typeof FURNITURE)[number]
/** Placed object: built-in kit furniture (kit) or a library asset / preset (ref). position = bottom centre. */
const componentKey = sid.refine(key => /^[A-Za-z0-9]/.test(key) && !Object.hasOwn(Object.prototype,key), "Invalid component key")
export const gameplayBinding = z.strictObject({
    material: componentKey,
    prompt: z.string().trim().min(1).max(64),
    animation: componentKey,
    item: componentKey.optional(),
    nutrition: z.number().int().positive().max(100).optional(),
})
export const smartAsset = z.strictObject({
    binding: gameplayBinding.optional(),
    regrow: z.strictObject({ticks:z.number().int().positive().max(8640000)}).optional(),
    sockets: z.array(z.strictObject({ id: componentKey, at: vec3 })).min(1).max(32),
    anchor: componentKey,
    interaction: z.strictObject({ action: componentKey, range: num.positive().max(1000) }).optional(),
    slots: z.number().int().positive().max(256).optional(),
    inventory: z.record(componentKey, z.number().int().positive().max(1000000)).optional(),
    attributes: z.record(componentKey, num.int().nonnegative()).optional(),
}).superRefine((s, ctx) => {
    if (s.binding && (!s.interaction || (s.binding.item && !s.inventory?.[s.binding.item]) || (s.binding.nutrition && !s.binding.item)))
        ctx.addIssue({code:"custom",message:"Binding needs an interaction and a stocked item for nutrition"})
    if (s.regrow && (!s.inventory || !Object.keys(s.inventory).length))
        ctx.addIssue({code:"custom",message:"Regrowth requires initial stock"})
    const names = new Set(s.sockets.map(v => v.id))
    if (names.size !== s.sockets.length || !names.has(s.anchor))
        ctx.addIssue({code:"custom",message:"Sockets must be unique and include the anchor"})
    if (s.inventory && (!s.slots || Object.keys(s.inventory).length > s.slots))
        ctx.addIssue({code:"custom",message:"Inventory needs enough slots"})
})
export const prop = z.object({
    id: sid,
    kit: z.enum(FURNITURE).optional(),
    ref: assetRef.optional(),
    smart: smartAsset.optional(),
    name: z.string().trim().max(64).optional(),
    position: vec3,
    yaw: num.min(-20).max(20).default(0),
    /** Kit furniture: [w, h, d] override. Library assets: scale (number or [x,y,z], 1.1.0). */
    size: size3.optional(),
    scale: scaleField.default(1),
    /** Kit furniture: main material slot override. */
    material: matName.optional(),
    room: sid.optional(),
    level: z.number().int().min(-10).max(200).optional(),
    collider: z.enum(["auto", "none"]).default("auto"),
    /** Tilt from surface alignment (radians, library props only). */
    pitch: num.min(-1.5).max(1.5).optional(),
    roll: num.min(-1.5).max(1.5).optional(),
    ground: groundLink.optional(),
    ...transformExt,
    /** Shadow flags in the export and the runtime (default: cast and receive). */
    shadow: shadowFlags.optional(),
    tags: z.array(z.string().max(32)).max(16).optional(),
    import: importInfo.optional(),
})
export type Prop = z.infer<typeof prop>

/**
 * Transform node for hierarchies (1.1.0). Props, blocks, meshes, colliders and other groups name it in parent.
 * Groups have no geometry of their own.
 */
export const group = z.object({
    id: sid,
    name: z.string().trim().max(64).optional(),
    position: vec3.default([0, 0, 0]),
    yaw: num.min(-20).max(20).default(0),
    scale: scaleField.default(1),
    ...transformExt,
    /** Moved at runtime (1.3.0): blocks and meshes under it are exported as one node "group:<id>", never batched. */
    dynamic: z.boolean().optional(),
    import: importInfo.optional(),
})
export type Group = z.infer<typeof group>

/** Base64 buffers of an editable mesh: positions/normals Float32 xyz, colors Uint8 rgb, index Uint32. */
export const meshData = z.object({
    positions: z.string().min(4).max(16_000_000),
    normals: z.string().max(16_000_000).optional(),
    colors: z.string().max(8_000_000).optional(),
    index: z.string().max(16_000_000).optional(),
})
/**
 * Editable mesh (1.1.0): geometry the importer could not rebuild from blocks, modules or library assets. Stays a
 * draft until a designer replaces or approves it; never a library asset by itself.
 */
export const editableMesh = z.object({
    id: sid,
    name: z.string().trim().max(64).optional(),
    /** Recognised kind for reports and later conversion (extrusion, lathe, rock, terrain, unknown ...). */
    kind: z.string().max(32).default("unknown"),
    position: vec3.default([0, 0, 0]),
    yaw: num.min(-20).max(20).default(0),
    scale: scaleField.default(1),
    ...transformExt,
    material: matName.default("blockout"),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    data: meshData,
    draft: z.boolean().default(true),
    level: z.number().int().min(-10).max(200).optional(),
    collider: z.enum(["none", "box"]).default("none"),
    shadow: shadowFlags.optional(),
    /** Moved or changed at runtime (1.3.0): exported as its own node "mesh:<id>", never batched or instanced. */
    dynamic: z.boolean().optional(),
    import: importInfo.optional(),
})
export type EditableMesh = z.infer<typeof editableMesh>

export const LIGHT_KINDS = ["directional", "point", "spot", "hemisphere", "ambient"] as const
/** Authored static light (1.1.0). position = light position; target for directional and spot lights. */
export const worldLight = z.object({
    id: sid,
    name: z.string().trim().max(64).optional(),
    kind: z.enum(LIGHT_KINDS),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#ffffff"),
    /** Hemisphere lights: ground colour. */
    groundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    intensity: num.min(0).max(100000).default(1),
    position: vec3.default([0, 10, 0]),
    target: vec3.optional(),
    distance: num.min(0).max(100000).optional(),
    decay: num.min(0).max(10).optional(),
    angle: num.min(0).max(1.58).optional(),
    penumbra: num.min(0).max(1).optional(),
    castShadow: z.boolean().default(false),
    shadow: z
        .object({
            mapSize: z.number().int().min(64).max(8192).default(1024),
            bias: num.min(-1).max(1).default(0),
            normalBias: num.min(-1).max(1).default(0),
            camera: z.object({ left: num, right: num, top: num, bottom: num, near: num.min(0), far: num.min(0) }).partial().optional(),
        })
        .optional(),
    import: importInfo.optional(),
})
export type WorldLight = z.infer<typeof worldLight>

/** emitter (1.1.0): start data of a dynamic runtime effect (particles, falling leaves); data names effect, asset and seed. */
/** object (1.3.0): a runtime object of the game (e.g. a moving target); data.group/block/mesh name its elements, which
 * are then exported as their own movable node (world.group(id) / world.mesh(id)); data.ref names elements without that. */
export const MARKER_KINDS = ["spawn", "npc", "checkpoint", "goal", "interact", "trigger", "item", "waypoint", "emitter", "object"] as const
export type MarkerKind = (typeof MARKER_KINDS)[number]
export const marker = z.object({
    id: sid,
    kind: z.enum(MARKER_KINDS),
    name: z.string().trim().max(48).optional(),
    /** Feet position (bottom), not eye height. */
    position: vec3,
    yaw: num.min(-20).max(20).default(0),
    /** Trigger zones: box size centred above position. */
    size: size3.optional(),
    room: sid.optional(),
    tags: z.array(z.string().max(32)).max(16).optional(),
    data: z.record(z.string().max(32), z.union([z.string().max(200), num, z.boolean()])).optional(),
    ground: groundLink.optional(),
    import: importInfo.optional(),
})
export type Marker = z.infer<typeof marker>
export function markerZone(m: Marker): Vec3 | undefined {
    if (m.kind === "trigger" || m.kind === "goal") return m.size ?? [2, 2, 2]
    return m.kind === "checkpoint" ? m.size : undefined
}

/** Manually authored collider. position = centre. box: size = full extents; sphere: size[0] = radius; capsule: size[0] = radius, size[1] = total height. */
export const collider = z.object({
    id: sid,
    name: z.string().trim().max(48).optional(),
    shape: z.enum(["box", "sphere", "capsule", "cylinder"]).default("box"),
    position: vec3,
    yaw: num.min(-20).max(20).default(0),
    size: size3,
    scale: scaleField.optional(),
    surface: matName.optional(),
    trigger: z.boolean().default(false),
    level: z.number().int().min(-10).max(200).optional(),
    rotation: transformExt.rotation,
    quaternion: transformExt.quaternion,
    parent: transformExt.parent,
    /** Element the collider belongs to (blocking volume of a prop, for reports and reimport). */
    for: sid.optional(),
    import: importInfo.optional(),
})
export type ManualCollider = z.infer<typeof collider>

export const connection = z.object({
    id: sid,
    a: z.string().max(64),
    b: z.string().max(64),
    kind: z.enum(["door", "corridor", "stairs", "path"]),
    /** Elements created for this connection (rooms, openings as room:opening, modules, blocks). */
    via: z.array(z.string().max(140)).max(32).default([]),
})
export type Connection = z.infer<typeof connection>

export const player = z.object({
    height: num.min(0.5).max(5).default(1.8),
    radius: num.min(0.1).max(2).default(0.3),
    /** Highest step the character controller climbs without jumping. */
    step: num.min(0.05).max(1).default(0.3),
    /** Steepest walkable ramp in degrees. */
    slope: num.min(5).max(70).default(40),
    eye: num.min(0.3).max(5).default(1.65),
})
export const settings = z.object({
    /** Snap grid in metres. */
    grid: num.min(0.001).max(10).default(0.5),
    /** Wall thickness. */
    wall: num.min(0.02).max(2).default(0.2),
    /** Floor and ceiling slab thickness. */
    slab: num.min(0.02).max(2).default(0.2),
    player: player.default({ height: 1.8, radius: 0.3, step: 0.3, slope: 40, eye: 1.65 }),
    budget: z
        .object({
            triangles: z.number().int().min(1000).default(400000),
            drawCalls: z.number().int().min(1).default(400),
            colliders: z.number().int().min(1).default(8000),
        })
        .default({ triangles: 400000, drawCalls: 400, colliders: 8000 }),
    /** Generate a point light under every ceiling (exported in lights.json). */
    surfaces: z.record(matName, z.object({
        friction: num.nonnegative().optional(),
        rollingResistance: num.nonnegative().optional(),
    })).optional(),
    navigation: z.record(sid, z.enum(["walk", "drive", "both", "obstacle", "ignore"])).optional(),
    roomLights: z.boolean().default(true),
    /**
     * Export batching (1.3.0, see batch.ts). Omitted = automatic. batching "off" exports one node per block bucket and
     * per mesh as before; instanceMin = copies before identical meshes are instanced; chunkTriangles = split size.
     */
    export: z
        .object({
            batching: z.enum(["auto", "off"]).optional(),
            instanceMin: z.number().int().min(2).max(100000).optional(),
            chunkTriangles: z.number().int().min(1000).max(10_000_000).optional(),
        })
        .optional(),
})
export type Settings = z.infer<typeof settings>
export const ground = z.object({
    size: z.tuple([num.min(1).max(20000), num.min(1).max(20000)]).default([160, 160]),
    center: vec2.default([0, 0]),
    material: matName.default("grass"),
    visible: z.boolean().default(true),
})

// Only authored overrides are stored. KERN resolves preset defaults and quality
// limits at render time, independently of the machine that exported the map.
const styleColor = z.string().regex(/^#[0-9a-fA-F]{6}$/)
const multiplier = num.min(0).max(2)
export const environmentStyle = z.strictObject({
    preset: z.enum(["neutral", "tropical", "golden"]),
    sunColor: styleColor,
    shadowColor: styleColor,
    shallowColor: styleColor,
    deepColor: styleColor,
    sunIntensity: multiplier,
    fillIntensity: multiplier,
    haze: multiplier,
    waveStrength: multiplier,
    wind: multiplier,
    exposure: multiplier,
    saturation: multiplier,
    contrast: multiplier,
    bloom: num.min(0).max(1),
}).partial()
export type EnvironmentStyle = z.infer<typeof environmentStyle>

/**
 * World environment: the scene presets plus (1.1.0) an exact background colour, fog colour/mode and the switch that
 * replaces the preset lights by world.lights.
 */
export const worldEnvironment = environment.extend({
    style: z.preprocess((value) => value === null ? undefined : value, environmentStyle.optional()),
    background: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    fogColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    fogMode: z.enum(["exp2", "linear"]).optional(),
    fogNear: num.min(0).optional(),
    fogFar: num.min(0).optional(),
    /** false: only world.lights light the world (imported maps); true: preset sun, fill and hemisphere as before. */
    presetLights: z.boolean().default(true),
    exposure: num.min(0.05).max(10).optional(),
})
export type WorldEnvironment = z.infer<typeof worldEnvironment>
/** One import or reimport into this world (history, newest last). */
export const importRecord = z.object({
    id: sid,
    at: z.string().max(40),
    kind: z.enum(["import", "reimport"]),
    source: z.string().max(160),
    captureHash: z.string().max(80),
    /** World revision the import was saved as (0 before saving). */
    revision: z.number().int().nonnegative(),
    counts: z.record(z.string().max(32), z.number().int()).default({}),
    warnings: z.number().int().nonnegative().default(0),
    note: z.string().max(400).optional(),
})
export type ImportRecord = z.infer<typeof importRecord>

const recipePart = z.object({
    key:sid.optional(),
    at: vec3.default([0,0,0]), yaw:num.min(-20).max(20).default(0),
    content:z.discriminatedUnion("type",[
        z.object({type:z.literal("member"),coll:z.enum(["groups","props","blocks","colliders","meshes"]),parentKey:sid.optional(),item:z.record(z.string(),z.unknown())}),
        z.object({type:z.literal("recipe"),name:sid}),
        z.object({type:z.literal("kit"),kit:z.enum(FURNITURE),material:matName.optional()}),
        z.object({type:z.literal("asset"),asset:z.string().min(1).max(80),revision:z.number().int().positive(),smart:smartAsset.optional()}),
        z.object({type:z.literal("block"),shape:z.enum(BLOCK_SHAPES).default("box"),size:size3,material:matName.default("wood")})
    ])
})
export const recipe=z.array(recipePart).min(1).max(128)
export const navArea=z.object({center:vec2,size:size2,cell:num.min(.15).max(4).default(.5)})
export const bodySettings=z.object({
 kind:z.enum(["door","lift","switch","movable","breakable","fixed"]),
 mass:num.min(0).max(100000).default(5),friction:num.min(0).max(2).default(.6),bounce:num.min(0).max(1).default(.1),
 joint:z.enum(["none","hinge","slider","fixed"]).default("none"),axis:vec3.default([0,1,0]),pivot:vec3.optional(),travel:num.min(-500).max(500).default(1.57),
 target:sid.optional(),health:num.positive().default(100),pieces:z.number().int().min(2).max(64).default(8)
})
export const audioSettings=z.object({
 position:vec3,size:size3,kind:z.enum(["source","room","outside"]),clip:z.string().regex(/^[\w/-]+\.(wav|mp3|ogg)$/i).optional(),
 volume:num.min(0).max(2).default(.6),reverb:num.min(0).max(1).default(.2),loop:z.boolean().default(true)
})
export const streamingSettings=z.object({adaptive:z.boolean().optional(),budgetMB:num.min(1).max(4096).optional(),parallel:num.int().min(1).max(16).optional(),tile:num.min(8).max(256).default(32),radius:num.min(12).max(2000).default(120),near:num.positive().default(24),far:num.positive().default(65),occlusion:z.boolean().default(true)}).refine(v=>v.near<v.far,"Require near < far")
export const worldSchema = z.object({
 navigation:navArea.optional(),
 bodies:z.record(sid,bodySettings).optional(),
 audioZones:z.record(sid,audioSettings).optional(),
 streaming:streamingSettings.optional(),
 atmosphere:z.object({emitters:z.array(z.object({position:vec3,kind:z.enum(["smoke","embers","fireflies"]),scale:num.min(.1).max(10)})).max(32).optional(),weather:z.enum(["clear","rain","snow","overcast"]).optional(),hour:num.min(0).max(24),wind:num.min(0).max(5),mist:num.min(0).max(1),bake:z.boolean()}).optional(),
    format: z.literal(WORLD_FORMAT),
    version: z.number().int().min(1).default(WORLD_VERSION),
    id: sid,
    name: z.string().trim().min(1).max(64),
    /** Saved revision this document is based on. 0 = never saved. */
    revision: z.number().int().nonnegative().default(0),
    units: z.literal("m").default("m"),
    settings: settings.prefault({}),
    materials: z.record(matName, material).default({}),
    ground: ground.prefault({}),
    environment: worldEnvironment.prefault({}),
    buildings: z.array(building).max(500).default([]),
    rooms: z.array(room).max(5000).default([]),
    modules: z.array(kitModule).max(20000).default([]),
    blocks: z.array(block).max(20000).default([]),
    props: z.array(prop).max(20000).default([]),
    markers: z.array(marker).max(5000).default([]),
    colliders: z.array(collider).max(5000).default([]),
    connections: z.array(connection).max(5000).default([]),
    groups: z.array(group).max(20000).default([]),
    meshes: z.array(editableMesh).max(5000).default([]),
    lights: z.array(worldLight).max(500).default([]),
    imports: z.array(importRecord).max(200).default([]),
    recipes:z.record(sid,recipe).optional(),
    variants:z.record(sid,sid).optional(),
    prefabLinks:z.record(sid,z.object({recipe:sid,slots:z.array(z.object({path:z.string().max(800),coll:z.enum(["groups","props","blocks","colliders","meshes"]),id:sid,base:z.record(z.string(),z.unknown())})).max(4096)})).optional(),
    prefabSources:z.record(sid,z.number().int().positive()).optional(),
    paths:z.record(sid,z.object({points:z.array(vec3).min(2).max(128),spacing:num.min(.1).max(100),width:num.min(.02).max(50),height:num.min(.02).max(50),material:matName,closed:z.boolean()})).optional(),
    /** Optional heightmap terrain (src/terrain/schema.ts). Without it the ground is the flat plane above. */
    terrain: terrainSchema.optional(),
})
export type World = z.infer<typeof worldSchema>
export function worldRefs(w: World) {
    return [...w.props.flatMap(p => p.ref ? [p.ref] : []), ...(w.terrain?.foliage.flatMap(l => l.assets.map(a => a.ref)) ?? []), ...(w.terrain?.roads.flatMap(r => r.props.map(p => p.ref)) ?? [])]
}
export type Collection = "buildings" | "rooms" | "modules" | "blocks" | "props" | "markers" | "colliders" | "connections" | "groups" | "meshes" | "lights"
export const COLLECTIONS: Collection[] = ["buildings", "rooms", "modules", "blocks", "props", "markers", "colliders", "connections", "groups", "meshes", "lights"]
const ITEM: Record<Collection, z.ZodTypeAny> = {
    buildings: building,
    rooms: room,
    modules: kitModule,
    blocks: block,
    props: prop,
    markers: marker,
    colliders: collider,
    connections: connection,
    groups: group,
    meshes: editableMesh,
    lights: worldLight,
}

export function parseWorld(input: unknown): World {
    const w = worldSchema.parse(input)
    for (const p of w.props)
        if (!p.kit === !p.ref) throw new FormaError("INVALID", "Prop " + p.id + " needs exactly one of kit or ref")
    for (const p of w.props) if (p.smart) {
        componentKey.parse(p.id)
        if (p.ref?.mode !== "pinned" || !p.ref.revision) throw new FormaError("INVALID", "Smart prop " + p.id + " requires a pinned asset")
        z.uuid().parse(p.ref.asset)
    }
    const cycle = hierarchyIssues(w.groups, []).find((x) => x.code === "PARENT_CYCLE")
    if (cycle) throw new FormaError("INVALID", cycle.message)
    return w
}
export function emptyWorld(name = "Untitled world", id = newWorldId()): World {
    return parseWorld({ format: WORLD_FORMAT, version: WORLD_VERSION, id, name })
}
export function newWorldId() {
    const g = globalThis.crypto
    const raw = g?.randomUUID ? g.randomUUID().replace(/-/g, "") : Math.random().toString(36).slice(2) + Date.now().toString(36)
    return "world_" + raw.slice(0, 10)
}
/** All element IDs in use (all collections plus room openings as room:opening). */
export function usedIds(w: World) {
    const ids = new Set<string>()
    for (const c of COLLECTIONS) for (const e of w[c] as { id: string }[]) ids.add(e.id)
    return ids
}
/** Next free readable ID: prefix + counter (r1, r2, ...). */
export function nextId(w: World | Set<string>, prefix: string) {
    const used = w instanceof Set ? w : usedIds(w)
    let n = 1
    while (used.has(prefix + n)) n++
    const id = prefix + n
    used.add(id)
    return id
}
export const mat = (w: World, name: string): Material => w.materials[name] ?? DEFAULT_MATERIALS[name] ?? DEFAULT_MATERIALS.blockout

// ---------- Edits ----------
const coll = z.enum(COLLECTIONS as [Collection, ...Collection[]])
export const worldEdit = z.discriminatedUnion("op", [
    z.object({ op: z.literal("add"), coll, item: z.record(z.string(), z.unknown()) }),
    z.object({ op: z.literal("update"), coll, id: sid, patch: z.record(z.string(), z.unknown()) }),
    z.object({ op: z.literal("remove"), coll, id: sid }),
    z.object({ op: z.literal("add_opening"), room: sid, opening: z.record(z.string(), z.unknown()) }),
    z.object({ op: z.literal("update_opening"), room: sid, id: sid, patch: z.record(z.string(), z.unknown()) }),
    z.object({ op: z.literal("remove_opening"), room: sid, id: sid }),
    z.object({ op: z.literal("set_settings"), settings: z.record(z.string(), z.unknown()) }),
    z.object({ op: z.literal("set_ground"), ground: z.record(z.string(), z.unknown()) }),
    z.object({ op: z.literal("set_environment"), environment: z.record(z.string(), z.unknown()) }),
    z.object({ op: z.literal("set_material"), name: matName, material: material.nullable() }),
    z.object({ op: z.literal("rename"), name: z.string().trim().min(1).max(64) }),
    /** Shallow-merge terrain fields (null removes the terrain). Agents use the terrain_* ops instead. */
    z.object({ op: z.literal("set_terrain"), terrain: z.record(z.string(), z.unknown()).nullable() }),
])
export type WorldEdit = z.infer<typeof worldEdit>

/** Apply edits immutably. Throws FormaError (NOT_FOUND / INVALID / CONFLICT) and leaves the input untouched. */
export function applyWorldEdits(w: World, edits: WorldEdit[]): World {
    const next = structuredClone(w)
    let used: Set<string> | undefined
    for (const e of edits) {
        if (e.op === "add") {
            const list = next[e.coll] as { id: string }[]
            used ??= usedIds(next)
            const item = { ...e.item } as { id?: string }
            if (item.id !== undefined && used.has(item.id)) throw new FormaError("CONFLICT", "ID " + item.id + " is already used")
            item.id ??= nextId(used, PREFIX[e.coll])
            used.add(item.id)
            list.push(parseItem(e.coll, item))
        } else if (e.op === "update") {
            const list = next[e.coll] as { id: string }[]
            const i = list.findIndex((x) => x.id === e.id)
            if (i < 0) throw new FormaError("NOT_FOUND", "Unknown " + e.coll.replace(/s$/, "") + " " + e.id)
            list[i] = parseItem(e.coll, { ...list[i], ...e.patch, id: e.id })
        } else if (e.op === "remove") {
            const list = next[e.coll] as { id: string }[]
            const i = list.findIndex((x) => x.id === e.id)
            if (i < 0) throw new FormaError("NOT_FOUND", "Unknown " + e.coll.replace(/s$/, "") + " " + e.id)
            list.splice(i, 1)
            used = undefined
            if(next.bodies){delete next.bodies[e.id];for(const body of Object.values(next.bodies))if(body.target===e.id)delete body.target}
            if(e.coll==="groups"&&next.prefabLinks)delete next.prefabLinks[e.id]
            if (e.coll === "buildings") {
                // Removing a building removes its rooms and kit pieces.
                const rooms=new Set(next.rooms.filter(r=>r.building===e.id).map(r=>r.id))
                next.props=next.props.filter(p=>!p.room||!rooms.has(p.room))
                next.blocks=next.blocks.filter(b=>b.building!==e.id)
                next.rooms = next.rooms.filter((r) => r.building !== e.id)
                next.modules = next.modules.filter((m) => m.building !== e.id)
            }
        } else if (e.op === "add_opening" || e.op === "update_opening" || e.op === "remove_opening") {
            const r = next.rooms.find((x) => x.id === e.room)
            if (!r) throw new FormaError("NOT_FOUND", "Unknown room " + e.room)
            if (e.op === "add_opening") {
                const o = { ...e.opening } as { id?: string }
                o.id ??= nextId(new Set(r.openings.map((x) => x.id)), "o")
                if (r.openings.some((x) => x.id === o.id)) throw new FormaError("CONFLICT", "Opening " + o.id + " already exists in " + r.id)
                r.openings.push(opening.parse(o))
            } else {
                const i = r.openings.findIndex((x) => x.id === e.id)
                if (i < 0) throw new FormaError("NOT_FOUND", "Unknown opening " + e.room + ":" + e.id)
                if (e.op === "remove_opening") r.openings.splice(i, 1)
                else r.openings[i] = opening.parse({ ...r.openings[i], ...e.patch, id: e.id })
            }
        } else if (e.op === "set_settings") Object.assign(next, { settings: settings.parse({ ...next.settings, ...e.settings }) })
        else if (e.op === "set_ground") Object.assign(next, { ground: ground.parse({ ...next.ground, ...e.ground }) })
        else if (e.op === "set_environment") Object.assign(next, { environment: worldEnvironment.parse({ ...next.environment, ...e.environment }) })
        else if (e.op === "set_material") {
            if (e.material) next.materials[e.name] = e.material
            else delete next.materials[e.name]
        } else if (e.op === "rename") next.name = e.name
        else if (e.op === "set_terrain") {
            if (e.terrain === null) delete next.terrain
            else Object.assign(next, { terrain: terrainSchema.parse({ ...(next.terrain ?? {}), ...e.terrain }) })
        }
    }
    return parseWorld(next)
}
export const PREFIX: Record<Collection, string> = {
    buildings: "b",
    rooms: "r",
    modules: "m",
    blocks: "k",
    props: "p",
    markers: "mk",
    colliders: "c",
    connections: "cx",
    groups: "g",
    meshes: "ms",
    lights: "lt",
}
function parseItem(c: Collection, item: unknown): { id: string } {
    const r = ITEM[c].safeParse(item)
    if (!r.success) {
        const issue = r.error.issues[0]
        throw new FormaError("INVALID", c.replace(/s$/, "") + " " + ((item as { id?: string }).id ?? "") + ": " + issue.path.join(".") + " " + issue.message)
    }
    return r.data as { id: string }
}

export type { AssetRef }
/** Room geometry helpers shared by kit, generators and analysis. */
export const roomRect = (r: Pick<Room, "min" | "size">) => ({ x0: r.min[0], z0: r.min[1], x1: r.min[0] + r.size[0], z1: r.min[1] + r.size[1] })
/** Side line of a room: axis the side runs along, fixed coordinate, start and end. */
export function sideLine(r: Pick<Room, "min" | "size">, side: Side) {
    const { x0, z0, x1, z1 } = roomRect(r)
    if (side === "n") return { along: "x" as const, fixed: z0, a: x0, b: x1 }
    if (side === "s") return { along: "x" as const, fixed: z1, a: x0, b: x1 }
    if (side === "w") return { along: "z" as const, fixed: x0, a: z0, b: z1 }
    return { along: "z" as const, fixed: x1, a: z0, b: z1 }
}
export const sideLength = (r: Pick<Room, "size">, side: Side) => (side === "n" || side === "s" ? r.size[0] : r.size[1])
/** Outward normal of a side on the x/z plane. */
export const SIDE_NORMAL: Record<Side, Vec2> = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }
export const OPPOSITE: Record<Side, Side> = { n: "s", s: "n", e: "w", w: "e" }
/** Round to millimetres (keeps generated files free of float noise). */
export const mm = (v: number) => Math.round(v * 1000) / 1000
export const snapTo = (v: number, grid: number) => mm(Math.round(v / grid) * grid)
