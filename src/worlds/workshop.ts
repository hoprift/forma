import { z } from "zod"
import { CatmullRomCurve3, Quaternion, Vector3, Box3, Matrix3, Matrix4 } from "three"
import { OBB } from "three/addons/math/OBB.js"
import {
    applyWorldEdits,
    parseWorld,
    worldEdit,
    recipe,
    material,
    matName,
    vec3,
    sid,
    worldSchema,
    BUILDING_TYPES,
    ROOM_FUNCTIONS,
    MODULE_KINDS,
    kitModule,
    worldLight,
    worldEnvironment,
    nextId,
    usedIds,
    type World,
    type Vec3,
    type WorldEdit,
} from "./schema"
import { elementBounds } from "./analyze"
import { type CompileOptions } from "./kit"
import { snapModule } from "./sockets"
import { checkGraph, captureGroup, refresh, placeLinked, importBundle, bundleSchema } from "./prefabs"
import { prng } from "./generate"
import { architecture } from "./architecture"
import { TransformResolver } from "./transform"

const position = vec3.default([0, 0, 0])
const pathSchema = worldSchema.shape.paths.unwrap().valueType
const positive = z.number().positive().max(500)
import { production, produce } from "./production"
export const action = z.discriminatedUnion("op", [
    ...production.options,
    z.object({ op: z.literal("define"), name: sid, parts: recipe, extends: sid.optional() }),
    z.object({ op: z.literal("variant"), name: sid, base: sid, parts: recipe.optional() }),
    z.object({ op: z.literal("capture"), name: sid, group: sid }),
    z.object({ op: z.literal("unlink"), root: sid }),
    z.object({ op: z.literal("reset"), root: sid }),
    z.object({ op: z.literal("import_prefab"), bundle: bundleSchema, revision: z.number().int().positive(), replace: z.boolean().default(false) }),
    z.object({ op: z.literal("place"), name: sid, position, yaw: z.number().default(0) }),
    z.object({
        op: z.literal("scatter"),
        name: sid,
        position,
        radius: positive,
        spacing: positive,
        seed: z.number().int().default(1),
        count: z.number().int().min(1).max(500),
    }),
    z.object({ op: z.literal("spline"), name: sid, ...pathSchema.shape }),
    z.object({
        op: z.literal("building"),
        style: z.enum(["mediterranean", "industrial", "modern", "japanese"]).optional(),
        seed: z.number().int().default(1),
        shell: z.boolean().default(false),
        program: z
            .array(z.array(z.enum(ROOM_FUNCTIONS)).min(1).max(16))
            .min(1)
            .max(20)
            .optional(),
        type: z.enum(BUILDING_TYPES),
        position,
        width: positive.min(6),
        depth: positive.min(6),
        floors: z.number().int().min(1).max(20),
        facade: matName,
        roof: z.enum(["flat", "gable"]),
        furnish: z.boolean().default(false),
    }),
    z.object({
        op: z.literal("module"),
        kind: z.enum(MODULE_KINDS),
        position,
        size: vec3,
        yaw: z.number().default(0),
        material: matName.optional(),
        snap: z.boolean().default(true),
    }),
    z.object({ op: z.literal("snap"), id: sid, radius: positive.default(0.6) }),
    z.object({ op: z.literal("light"), item: worldLight }),
    z.object({ op: z.literal("environment"), patch: worldEnvironment.partial() }),
    z.object({ op: z.literal("material"), name: matName, item: material, target: sid.optional() }),
    z.object({ op: z.literal("edit"), edits: z.array(worldEdit).min(1).max(500) }),
])
export type Action = z.input<typeof action>
export const splineCurve = (points: Vec3[], closed: boolean) =>
    new CatmullRomCurve3(
        points.map((p) => new Vector3(...p)),
        closed
    )
const kinds = ["blocks", "props", "modules", "meshes"] as const
function smartSnap(w: World, id: string, radius: number, opts: CompileOptions) {
    const m = w.modules.find((x) => x.id === id)
    if (m) {
        m.position = snapModule(w, m, radius).position
        return
    }
    const b = [...w.blocks, ...w.props, ...w.meshes].find((x) => x.id === id)
    if (!b || b.parent) throw Error("Choose a top-level module, block, mesh or prop")
    const bounds = elementBounds(w, opts)
    const a = [...bounds].find(([k]) => k.endsWith(":" + id))?.[1]
    if (!a) throw Error("No bounds for " + id)
    let best = radius,
        axis = -1,
        offset = 0
    for (const [key, t] of bounds) {
        if (t === a || !kinds.some((k) => key.startsWith(k + ":"))) continue
        for (let i = 0; i < 3; i++) {
            if ([0, 1, 2].some((j) => j !== i && (a.max[j] <= t.min[j] || a.min[j] >= t.max[j]))) continue
            for (const d of [t.min[i] - a.max[i], t.max[i] - a.min[i]])
                if (Math.abs(d) < best) {
                    best = Math.abs(d)
                    axis = i
                    offset = d
                }
        }
    }
    if (axis < 0) throw Error("No nearby face")
    b.position[axis] += offset
}

/** One transaction for both the editor and MCP. Instances expand into ordinary editable groups. */
export function workshop(input: World, commands: unknown[], opts: CompileOptions & { height?: (x: number, z: number) => number } = {}) {
    let w = structuredClone(input)
    let remaining = 6000
    for (const raw of commands) {
        const a = action.parse(raw)
        const ids = usedIds(w)
        const edits: WorldEdit[] = []
        function add(coll: "groups" | "blocks" | "modules" | "props", item: Record<string, unknown>) {
            if (--remaining < 0) throw Error("Too many generated elements")
            const id = nextId(ids, "ws" + coll[0] + ids.size + "_")
            edits.push({ op: "add", coll, item: { ...item, id } })
            return id
        }
        function place(name: string, position: Vec3, yaw: number) {
            remaining -= checkGraph(w, name)
            if (remaining < 0) throw Error("Too many generated elements")
            placeLinked(w, name, position, yaw, ids)
        }
        switch (a.op) {
            case "import_prefab":
                w = importBundle(w, a.bundle, a.revision, a.replace)
                break
            case "capture":
                captureGroup(w, a.group, a.name)
                break
            case "reset":
                refresh(w, a.root, true)
                break
            case "unlink":
                if (!w.prefabLinks?.[a.root]) throw Error("Select a linked root group")
                delete w.prefabLinks[a.root]
                break
            case "variant":
                w.variants = { ...w.variants, [a.name]: a.base }
                if (a.parts) w.recipes = { ...w.recipes, [a.name]: a.parts }
                refresh(w)
                break
            case "define":
                w.recipes = { ...w.recipes, [a.name]: a.parts }
                if (a.extends) w.variants = { ...w.variants, [a.name]: a.extends }
                else if (w.variants) delete w.variants[a.name]
                refresh(w)
                break
            case "place":
                checkGraph(w, a.name)
                place(a.name, a.position, a.yaw)
                break
            case "scatter": {
                checkGraph(w, a.name)
                const rng = prng(a.seed),
                    points: Vec3[] = []
                for (let i = 0; i < a.count * 50 && points.length < a.count; i++) {
                    const angle = rng() * Math.PI * 2,
                        r = Math.sqrt(rng()) * a.radius
                    const x = a.position[0] + Math.cos(angle) * r,
                        z = a.position[2] + Math.sin(angle) * r
                    if (points.some((p) => Math.hypot(p[0] - x, p[2] - z) < a.spacing)) continue
                    const p: Vec3 = [x, opts.height?.(x, z) ?? a.position[1], z]
                    points.push(p)
                    place(a.name, p, rng() * Math.PI * 2)
                }
                if (points.length !== a.count) throw Error("Scatter area too small. Reduce count or spacing.")
                break
            }
            case "spline": {
                const path = pathSchema.parse(a)
                if (a.closed && a.points.length < 3) throw Error("Closed paths need three points")
                if (a.name.length > 42) throw Error("Path name too long")
                const prefix = "path_" + a.name.length + "_" + a.name + "_"
                if (Object.hasOwn(w.paths ?? {}, a.name))
                    w.blocks = w.blocks.filter((b) => !(b.id.startsWith(prefix) && /^\d+$/.test(b.id.slice(prefix.length))))
                else if (w.blocks.some((b) => b.id.startsWith(prefix) && /^\d+$/.test(b.id.slice(prefix.length)))) throw Error("Path ID conflict")
                const curve = splineCurve(path.points, path.closed)
                const count = Math.max(path.closed ? 3 : 1, Math.ceil(curve.getLength() / a.spacing))
                if (count > 2000 || count > remaining) throw Error("Increase spline spacing")
                remaining -= count
                const points = curve.getSpacedPoints(count)
                for (let i = 0; i < count; i++) {
                    const d = points[i + 1].clone().sub(points[i]),
                        len = d.length()
                    if (len < 0.01) throw Error("Degenerate spline")
                    const x = d.normalize(),
                        z = new Vector3().crossVectors(x, new Vector3(0, 1, 0))
                    if (z.lengthSq() < 1e-6) throw Error("Vertical path segment")
                    z.normalize()
                    const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z))
                    edits.push({
                        op: "add",
                        coll: "blocks",
                        item: {
                            id: prefix + i,
                            position: points[i]
                                .clone()
                                .lerp(points[i + 1], 0.5)
                                .toArray(),
                            quaternion: q.toArray(),
                            size: [len, a.height, a.width],
                            material: a.material,
                        },
                    })
                }
                w.paths = { ...w.paths, [a.name]: path }
                break
            }
            case "building":
                w = architecture(w, a)
                break
            case "module": {
                const m = kitModule.parse({ ...a, id: nextId(ids, "mod") })
                if (a.snap) m.position = snapModule(w, m).position
                edits.push({ op: "add", coll: "modules", item: m })
                break
            }
            case "snap":
                smartSnap(w, a.id, a.radius, opts)
                break
            case "environment":
                edits.push({ op: "set_environment", environment: a.patch })
                break
            case "light":
                edits.push(
                    w.lights.some((l) => l.id === a.item.id)
                        ? { op: "update", coll: "lights", id: a.item.id, patch: a.item }
                        : { op: "add", coll: "lights", item: a.item }
                )
                break
            case "material": {
                edits.push({ op: "set_material", name: a.name, material: a.item })
                if (a.target) {
                    const coll = kinds.find((k) => w[k].some((x) => x.id === a.target))
                    if (!coll || w.props.some((p) => p.id === a.target && p.ref)) throw Error("Select an editable material slot")
                    edits.push({
                        op: "update",
                        coll,
                        id: a.target,
                        patch: { material: a.name, ...(coll === "blocks" || coll === "meshes" ? { color: undefined } : {}) },
                    })
                }
                break
            }
            case "edit":
                edits.push(...a.edits)
                break
            default:
                w = produce(w, a, opts)
        }
        if (edits.length) w = applyWorldEdits(w, edits)
    }
    return parseWorld(w)
}

/** Sweep in X, reject touching faces, narrow phase on oriented block bounds. */
export function intersections(
    w: World,
    opts: CompileOptions = {},
    limit = 20,
    epsilon = 0.005,
    region?: { min: number[]; max: number[] },
    ignoreSameBuilding = false
) {
    const boxes = elementBounds(w, opts)
    const tr = new TransformResolver(w.groups)
    const entries = [...boxes]
        .filter(
            ([key, b]) =>
                kinds.some((k) => key.startsWith(k + ":")) &&
                (!region || (b.max[0] >= region.min[0] && b.min[0] <= region.max[0] && b.max[2] >= region.min[1] && b.min[2] <= region.max[1]))
        )
        .sort((a, b) => a[1].min[0] - b[1].min[0])
    const blocks = new Map(w.blocks.map((b) => ["blocks:" + b.id, b]))
    const cache = new Map<string, OBB>()
    function obb(key: string) {
        if (cache.has(key)) return cache.get(key)!
        const b = blocks.get(key),
            box = boxes.get(key)!
        const o =
            b?.shape === "box"
                ? new OBB(new Vector3(0, b.size[1] / 2, 0), new Vector3(...b.size).multiplyScalar(0.5), new Matrix3()).applyMatrix4(tr.world(b))
                : new OBB().fromBox3(new Box3(new Vector3(...box.min), new Vector3(...box.max)))
        o.halfSize
            .set(Math.abs(o.halfSize.x), Math.abs(o.halfSize.y), Math.abs(o.halfSize.z))
            .subScalar(epsilon / 2)
            .max(new Vector3())
        cache.set(key, o)
        return o
    }
    const pairs: [string, string, number][] = []
    for (let i = 0; i < entries.length; i++) {
        const [ka, a] = entries[i]
        for (let j = i + 1; j < entries.length; j++) {
            const [kb, b] = entries[j]
            if (b.min[0] >= a.max[0] - epsilon) break
            if (ignoreSameBuilding && (blocks.get(ka)?.decorative || blocks.get(kb)?.decorative)) continue
            if (ignoreSameBuilding && blocks.get(ka)?.building && blocks.get(ka)?.building === blocks.get(kb)?.building) continue
            const depth = Math.min(...[0, 1, 2].map((n) => Math.min(a.max[n], b.max[n]) - Math.max(a.min[n], b.min[n])))
            if (depth > epsilon && obb(ka).intersectsOBB(obb(kb))) {
                pairs.push([ka, kb, Math.round(depth * 1000) / 1000])
                if (pairs.length >= limit) return pairs
            }
        }
    }
    return pairs
}
