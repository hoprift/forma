/**
 * Versioned scene format "forma.scene".
 *
 * Only format, id and name are required. Every other field has a default, so older files (and files written by a
 * newer editor with extra fields) stay loadable. Unknown keys are dropped on parse.
 *
 * Coordinates are metres, rotations are XYZ Euler angles in radians, the ground is the y = 0 plane.
 * Paths and scatters are stored as rules. Their instances are derived on every evaluation (see placement.ts) and only
 * become regular instances when they are explicitly baked.
 */
import { z } from "zod"
import { FormaError } from "../core/errors"

export const SCENE_FORMAT = "forma.scene"
export const SCENE_VERSION = 1

const num = z.number().finite()
const coord = num.min(-100000).max(100000)
export const vec3 = z.tuple([coord, coord, coord])
export const vec2 = z.tuple([coord, coord])
export const sid = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "IDs use letters, digits, _ and - (max 64)")
export type Vec3 = [number, number, number]
export type Vec2 = [number, number]

export const assetRef = z.object({
    /** Preset kind (e.g. "bench") or library asset UUID. */
    asset: z.string().min(1).max(80),
    mode: z.enum(["approved", "pinned", "latest"]).default("latest"),
    /** Required for mode "pinned". */
    revision: z.number().int().positive().optional(),
})
export type AssetRef = z.infer<typeof assetRef>

export const layer = z.object({
    id: sid,
    name: z.string().trim().min(1).max(48),
    visible: z.boolean().default(true),
    locked: z.boolean().default(false),
})
export const group = z.object({
    id: sid,
    name: z.string().trim().min(1).max(48),
    parent: sid.optional(),
    visible: z.boolean().optional(),
    locked: z.boolean().optional(),
})
const scaleAxis = num.min(-1000).max(1000).refine((v) => Math.abs(v) >= 0.001, "Scale components need a magnitude of at least 0.001")
export const instance = z.object({
    id: sid,
    name: z.string().trim().max(48).optional(),
    ref: assetRef,
    position: vec3.default([0, 0, 0]),
    rotation: vec3.default([0, 0, 0]),
    /** Negative components mirror (1.1.0, worlds with mirrored props); magnitudes 0.001 to 1000. */
    scale: z.tuple([scaleAxis, scaleAxis, scaleAxis]).default([1, 1, 1]),
    layer: sid.default("default"),
    group: sid.optional(),
    hidden: z.boolean().optional(),
    locked: z.boolean().optional(),
    /** Colour multiplier (vegetation variation); 1 = unchanged. */
    tint: num.min(0.2).max(2).optional(),
})
export const weighted = z.object({ ref: assetRef, weight: num.min(0).max(1000).default(1) })
const jitter = z.object({
    /** Random offset in metres on x and z. */
    position: num.min(0).max(50).default(0),
    /** Random yaw in radians (+-). */
    rotation: num.min(0).max(Math.PI).default(0),
    /** Relative scale variation (+-), 0.1 = 90 % to 110 %. */
    scale: num.min(0).max(0.9).default(0),
})
export const path = z.object({
    id: sid,
    name: z.string().trim().min(1).max(48).default("Path"),
    /** Control points of a centripetal Catmull-Rom spline. */
    points: z.array(vec3).min(2).max(256),
    closed: z.boolean().default(false),
    tension: num.min(0).max(1).default(0.5),
    assets: z.array(weighted).min(1).max(16),
    spacing: num.min(0.1).max(500).default(6),
    /** Distance along the curve before the first instance. */
    start: num.min(0).max(10000).default(0),
    /** Lateral offset from the curve in metres. Positive = right of the travel direction. */
    offset: num.min(-500).max(500).default(0),
    bothSides: z.boolean().default(false),
    alignToTangent: z.boolean().default(true),
    /** Extra yaw in radians on top of the tangent alignment. Instances on the left side are mirrored (+pi). */
    yaw: num.min(-10).max(10).default(0),
    jitter: jitter.default({ position: 0, rotation: 0, scale: 0 }),
    seed: z.number().int().min(0).max(2147483646).default(1),
    layer: sid.default("default"),
    group: sid.optional(),
    hidden: z.boolean().optional(),
    locked: z.boolean().optional(),
})
export const stamp = z.object({
    center: vec2,
    radius: num.min(0.1).max(1000),
    /** Instances per 100 m². */
    density: num.min(0).max(500).default(4),
    seed: z.number().int().min(0).max(2147483646).default(1),
    erase: z.boolean().optional(),
})
export const scatter = z.object({
    id: sid,
    name: z.string().trim().min(1).max(48).default("Scatter"),
    assets: z.array(weighted).min(1).max(16),
    stamps: z.array(stamp).max(512).default([]),
    minDistance: num.min(0).max(500).default(2),
    /** Yaw range in radians. */
    rotation: vec2.default([0, Math.PI * 2]),
    /** Uniform scale range. */
    scale: z.tuple([num.min(0.01).max(100), num.min(0.01).max(100)]).default([0.9, 1.1]),
    seed: z.number().int().min(0).max(2147483646).default(1),
    maxCount: z.number().int().min(1).max(50000).default(5000),
    layer: sid.default("default"),
    group: sid.optional(),
    hidden: z.boolean().optional(),
    locked: z.boolean().optional(),
})
export const circleZone = z.object({ center: vec2, radius: num.min(0).max(100000) })
export const rectZone = z.object({ min: vec2, max: vec2 })
export const exclusion = z.union([circleZone, rectZone])
export type Exclusion = z.infer<typeof exclusion>
export const rules = z.object({
    exclusions: z.array(exclusion).max(256).default([]),
    /** Minimum distance between generated instances of all rules. */
    minDistance: num.min(0).max(500).default(0),
    /** Generated instances avoid the bounding boxes of regular instances. */
    collision: z.boolean().default(true),
    /** Generated instances stand on the ground (y = ground height). */
    groundAlign: z.boolean().default(true),
})
export const camera = z.object({
    id: sid,
    name: z.string().trim().min(1).max(48),
    type: z.enum(["perspective", "orthographic"]).default("perspective"),
    position: vec3,
    target: vec3.default([0, 0, 0]),
    fov: num.min(5).max(150).default(50),
    zoom: num.min(0.01).max(100).default(1),
})
export const flythrough = z.object({
    /** Camera IDs in playback order. */
    keys: z.array(sid).max(64).default([]),
    /** Metres per second along the camera path. */
    speed: num.min(0.1).max(500).default(8),
    loop: z.boolean().default(true),
})
export const environment = z.object({
    preset: z.enum(["day", "sunset", "night", "studio"]).default("day"),
    shadows: z.enum(["off", "low", "high"]).default("low"),
    fog: z.object({ enabled: z.boolean().default(true), density: num.min(0).max(0.2).default(0.006) }).default({ enabled: true, density: 0.006 }),
})
export const renderSettings = z.object({
    lodDistances: z
        .tuple([num.min(0), num.min(0), num.min(0)])
        .refine(([a, b, c]) => a <= b && b <= c, "LOD distances must be ascending")
        .default([24, 65, 210]),
    instancing: z.boolean().default(true),
})
export const sceneSchema = z.object({
    format: z.literal(SCENE_FORMAT),
    version: z.number().int().min(1).default(SCENE_VERSION),
    id: sid,
    name: z.string().trim().min(1).max(64),
    /** Saved revision this document is based on. 0 = never saved. */
    revision: z.number().int().nonnegative().default(0),
    layers: z.array(layer).max(64).default([{ id: "default", name: "Default", visible: true, locked: false }]),
    groups: z.array(group).max(256).default([]),
    instances: z.array(instance).max(20000).default([]),
    paths: z.array(path).max(128).default([]),
    scatters: z.array(scatter).max(128).default([]),
    rules: rules.default({ exclusions: [], minDistance: 0, collision: true, groundAlign: true }),
    cameras: z.array(camera).max(64).default([]),
    flythrough: flythrough.default({ keys: [], speed: 8, loop: true }),
    environment: environment.default({ preset: "day", shadows: "low", fog: { enabled: true, density: 0.006 } }),
    render: renderSettings.default({ lodDistances: [24, 65, 210], instancing: true }),
})
export type Scene = z.infer<typeof sceneSchema>
export type Instance = z.infer<typeof instance>
export type PathRule = z.infer<typeof path>
export type ScatterRule = z.infer<typeof scatter>
export type Stamp = z.infer<typeof stamp>
export type Camera = z.infer<typeof camera>
export type Layer = z.infer<typeof layer>
export type Group = z.infer<typeof group>
export type Environment = z.infer<typeof environment>
export type Rules = z.infer<typeof rules>

/** Parse any stored or incoming scene. Newer versions are read with the fields this editor knows. */
export function parseScene(input: unknown): Scene {
    const s = sceneSchema.parse(input)
    if (!s.layers.length) s.layers.push({ id: "default", name: "Default", visible: true, locked: false })
    return s
}
/** Short random ID. Stable once stored. */
export function newId(prefix = "i") {
    const g = globalThis.crypto
    const raw = g?.randomUUID ? g.randomUUID().replace(/-/g, "") : Math.random().toString(36).slice(2) + Date.now().toString(36)
    return prefix + "_" + raw.slice(0, 10)
}
export function emptyScene(name = "Untitled scene", id = newId("scene")): Scene {
    return parseScene({ format: SCENE_FORMAT, version: SCENE_VERSION, id, name })
}
/** Reference string understood by resolveRef(): "bench", "<uuid>", "<uuid>@3", "<uuid>@approved". */
export function refString(r: AssetRef) {
    if (r.mode === "pinned") return r.asset + "@" + (r.revision ?? "?")
    if (r.mode === "approved") return r.asset + "@approved"
    return r.asset
}
export function refFromString(s: string): AssetRef {
    const [asset, rev] = s.trim().split("@")
    if (!rev || rev === "latest") return { asset, mode: "latest" }
    if (rev === "approved") return { asset, mode: "approved" }
    return { asset, mode: "pinned", revision: Number(rev) }
}

/** Starting points for scene_create and the "New scene" menu. Only preset generators are used, so they always resolve. */
export const TEMPLATES = ["empty", "promenade", "plaza"] as const
export type Template = (typeof TEMPLATES)[number]
export function templateScene(template: Template, name: string, id = newId("scene")): Scene {
    const base = emptyScene(name, id)
    const ref = (asset: string): AssetRef => ({ asset, mode: "latest" })
    if (template === "promenade")
        return parseScene({
            ...base,
            paths: [
                {
                    id: "path_promenade",
                    name: "Promenade",
                    points: [
                        [-60, 0, 0],
                        [-20, 0, 8],
                        [20, 0, -6],
                        [60, 0, 0],
                    ],
                    assets: [
                        { ref: ref("lamp"), weight: 2 },
                        { ref: ref("bench"), weight: 1 },
                        { ref: ref("palm"), weight: 2 },
                    ],
                    spacing: 9,
                    offset: 5,
                    bothSides: true,
                    jitter: { position: 0, rotation: 0, scale: 0.08 },
                    seed: 7,
                },
            ],
            cameras: [
                { id: "cam_overview", name: "Overview", position: [0, 38, 62], target: [0, 0, 0], fov: 45 },
                { id: "cam_street", name: "Street", position: [-58, 2, 0], target: [-20, 1.5, 8], fov: 60 },
            ],
            flythrough: { keys: ["cam_street", "cam_overview"], speed: 8, loop: true },
        })
    if (template === "plaza")
        return parseScene({
            ...base,
            instances: [{ id: "inst_fountain", ref: ref("fountain"), position: [0, 0, 0] }],
            scatters: [
                {
                    id: "scatter_trees",
                    name: "Trees",
                    assets: [
                        { ref: ref("palm"), weight: 2 },
                        { ref: ref("oak"), weight: 1 },
                    ],
                    stamps: [{ center: [0, 0], radius: 30, density: 1.5, seed: 3 }],
                    minDistance: 4,
                    seed: 11,
                },
            ],
            rules: { exclusions: [{ center: [0, 0], radius: 9 }], minDistance: 0, collision: true, groundAlign: true },
            cameras: [{ id: "cam_overview", name: "Overview", position: [0, 30, 48], target: [0, 0, 0], fov: 45 }],
        })
    return base
}

// ---------- Edits (shared by scene_edit and the editor) ----------

/**
 * Patch schema without defaults. z.partial() would still fill defaults for missing keys and overwrite stored values.
 * The patched object is validated again by parseScene().
 */
function patchOf(o: z.ZodObject<z.ZodRawShape>) {
    const shape: Record<string, z.ZodType> = {}
    for (const [k, v] of Object.entries(o.shape)) if (k !== "id") shape[k] = (v instanceof z.ZodDefault ? (v.unwrap() as z.ZodType) : (v as z.ZodType)).optional()
    return z.object(shape)
}
const instancePatch = patchOf(instance)
const pathPatch = patchOf(path)
const scatterPatch = patchOf(scatter)
const cameraPatch = patchOf(camera)
const layerPatch = patchOf(layer)
const groupPatch = patchOf(group)
const idOpt = sid.optional()
export const sceneEdit = z.discriminatedUnion("op", [
    z.object({ op: z.literal("add_instance"), instance: instance.omit({ id: true }).extend({ id: idOpt }) }),
    z.object({ op: z.literal("update_instance"), id: sid, patch: instancePatch }),
    z.object({ op: z.literal("remove_instance"), id: sid }),
    z.object({ op: z.literal("add_path"), path: path.omit({ id: true }).extend({ id: idOpt }) }),
    z.object({ op: z.literal("update_path"), id: sid, patch: pathPatch }),
    z.object({ op: z.literal("remove_path"), id: sid }),
    z.object({ op: z.literal("add_scatter"), scatter: scatter.omit({ id: true }).extend({ id: idOpt }) }),
    z.object({ op: z.literal("update_scatter"), id: sid, patch: scatterPatch }),
    z.object({ op: z.literal("remove_scatter"), id: sid }),
    z.object({ op: z.literal("set_rules"), rules: patchOf(rules) }),
    z.object({ op: z.literal("add_layer"), layer: layer.omit({ id: true }).extend({ id: idOpt }) }),
    z.object({ op: z.literal("update_layer"), id: sid, patch: layerPatch }),
    z.object({ op: z.literal("remove_layer"), id: sid }),
    z.object({ op: z.literal("add_group"), group: group.omit({ id: true }).extend({ id: idOpt }) }),
    z.object({ op: z.literal("update_group"), id: sid, patch: groupPatch }),
    z.object({ op: z.literal("remove_group"), id: sid }),
    z.object({ op: z.literal("add_camera"), camera: camera.omit({ id: true }).extend({ id: idOpt }) }),
    z.object({ op: z.literal("update_camera"), id: sid, patch: cameraPatch }),
    z.object({ op: z.literal("remove_camera"), id: sid }),
    z.object({ op: z.literal("set_environment"), environment: patchOf(environment) }),
    z.object({ op: z.literal("set_flythrough"), flythrough: patchOf(flythrough) }),
    z.object({ op: z.literal("set_render"), render: patchOf(renderSettings) }),
    z.object({ op: z.literal("rename"), name: z.string().trim().min(1).max(64) }),
])
export type SceneEdit = z.infer<typeof sceneEdit>

type WithId = { id: string }
function patchList<T extends WithId>(list: T[], id: string, patch: object, what: string): T[] {
    const i = list.findIndex((x) => x.id === id)
    if (i < 0) throw new FormaError("NOT_FOUND", "Unknown " + what + " " + id)
    const out = list.slice()
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
    out[i] = { ...list[i], ...clean }
    return out
}
function removeFrom<T extends WithId>(list: T[], id: string, what: string): T[] {
    if (!list.some((x) => x.id === id)) throw new FormaError("NOT_FOUND", "Unknown " + what + " " + id)
    return list.filter((x) => x.id !== id)
}
function addTo<T extends WithId>(list: T[], item: Omit<T, "id"> & { id?: string }, prefix: string, what: string): T[] {
    const id = item.id ?? newId(prefix)
    if (list.some((x) => x.id === id)) throw new FormaError("INVALID", "Duplicate " + what + " ID " + id)
    return [...list, { ...item, id } as T]
}
/** Apply a batch of edits. Pure: returns a new, validated scene. Throws FormaError on unknown IDs. */
export function applyEdits(scene: Scene, edits: SceneEdit[]): Scene {
    let s: Scene = { ...scene }
    for (const raw of edits) {
        const e = sceneEdit.parse(raw)
        switch (e.op) {
            case "add_instance":
                s.instances = addTo(s.instances, e.instance, "inst", "instance")
                break
            case "update_instance":
                s.instances = patchList(s.instances, e.id, e.patch, "instance")
                break
            case "remove_instance":
                s.instances = removeFrom(s.instances, e.id, "instance")
                break
            case "add_path":
                s.paths = addTo(s.paths, e.path, "path", "path")
                break
            case "update_path":
                s.paths = patchList(s.paths, e.id, e.patch, "path")
                break
            case "remove_path":
                s.paths = removeFrom(s.paths, e.id, "path")
                break
            case "add_scatter":
                s.scatters = addTo(s.scatters, e.scatter, "scatter", "scatter")
                break
            case "update_scatter":
                s.scatters = patchList(s.scatters, e.id, e.patch, "scatter")
                break
            case "remove_scatter":
                s.scatters = removeFrom(s.scatters, e.id, "scatter")
                break
            case "set_rules":
                s.rules = { ...s.rules, ...stripUndefined(e.rules) }
                break
            case "add_layer":
                s.layers = addTo(s.layers, e.layer, "layer", "layer")
                break
            case "update_layer":
                s.layers = patchList(s.layers, e.id, e.patch, "layer")
                break
            case "remove_layer": {
                if (s.layers.length <= 1) throw new FormaError("INVALID", "A scene needs at least one layer")
                s.layers = removeFrom(s.layers, e.id, "layer")
                const fallback = s.layers[0].id
                const move = <T extends { layer: string }>(l: T[]) => l.map((x) => (x.layer === e.id ? { ...x, layer: fallback } : x))
                s.instances = move(s.instances)
                s.paths = move(s.paths)
                s.scatters = move(s.scatters)
                break
            }
            case "add_group":
                s.groups = addTo(s.groups, e.group, "group", "group")
                break
            case "update_group":
                s.groups = patchList(s.groups, e.id, e.patch, "group")
                break
            case "remove_group": {
                s.groups = removeFrom(s.groups, e.id, "group").map((g) => (g.parent === e.id ? { ...g, parent: undefined } : g))
                const ungroup = <T extends { group?: string }>(l: T[]) => l.map((x) => (x.group === e.id ? { ...x, group: undefined } : x))
                s.instances = ungroup(s.instances)
                s.paths = ungroup(s.paths)
                s.scatters = ungroup(s.scatters)
                break
            }
            case "add_camera":
                s.cameras = addTo(s.cameras, e.camera, "cam", "camera")
                break
            case "update_camera":
                s.cameras = patchList(s.cameras, e.id, e.patch, "camera")
                break
            case "remove_camera":
                s.cameras = removeFrom(s.cameras, e.id, "camera")
                s.flythrough = { ...s.flythrough, keys: s.flythrough.keys.filter((k) => k !== e.id) }
                break
            case "set_environment":
                s.environment = { ...s.environment, ...stripUndefined(e.environment) }
                break
            case "set_flythrough":
                s.flythrough = { ...s.flythrough, ...stripUndefined(e.flythrough) }
                break
            case "set_render":
                s.render = { ...s.render, ...stripUndefined(e.render) }
                break
            case "rename":
                s = { ...s, name: e.name }
                break
        }
    }
    return parseScene(s)
}
function stripUndefined<T extends object>(o: T): Partial<T> {
    return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>
}
