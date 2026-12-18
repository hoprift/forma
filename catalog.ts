import { z } from "zod"
import { partFields, groupFields } from "./src/geometry/schema"
export const families = {
    stall: ["Market Stall", "Architecture", "#ef602c", "#fff0cb", "#33857b", 9],
    palm: ["Palm Tree", "Nature", "#49a861", "#92ce51", "#a86537", 11],
    bench: ["Park Bench", "Urban", "#be7240", "#f4ac63", "#344553", 4],
    lamp: ["Street Lamp", "Urban", "#324457", "#ffe09c", "#bc8851", 6],
    house: ["Coastal Villa", "Architecture", "#ce5732", "#ffdfa0", "#26877a", 3],
    fir: ["Pine Tree", "Nature", "#218461", "#76b347", "#885937", 4],
    umbrella: ["Beach Umbrella", "Outdoor", "#e45142", "#fff2ca", "#a86945", 10],
    crate: ["Fruit Crate", "Outdoor", "#f99821", "#76ad44", "#bd723c", 5],
    sakura: ["Cherry Tree", "Nature", "#ed679c", "#ffb3cf", "#663d36", 4],
    fence: ["Wood Fence", "Urban", "#d39456", "#ffc684", "#855131", 9],
    pot: ["Planter", "Outdoor", "#b94d2b", "#60a055", "#ffd58a", 8],
    oak: ["Oak Tree", "Nature", "#4f9838", "#aace41", "#734520", 4],
    rail: ["Guardrail", "Urban", "#abc1d3", "#f24f31", "#374552", 6],
    stand: ["Grandstand", "Architecture", "#2563ac", "#ffc238", "#32445c", 5],
    fountain: ["Piazza Fountain", "Outdoor", "#ecd3a2", "#48cae8", "#b96c45", 8],
    assembly: ["Custom Model", "Outdoor", "#ef602c", "#fff0cb", "#33857b", 4],
    promenade: ["Promenade", "Scenes", "#ef602c", "#fff0cb", "#33857b", 3],
} as const
export type Kind = keyof typeof families
const axis = z.number().min(-500).max(500)
const size = z.number().min(0.001).max(100)
const primitive = z.strictObject({
    type: z.enum([
        "box",
        "cylinder",
        "sphere",
        "cone",
        "bevel",
        "pipe",
        "link",
        "extrude",
        "lathe",
        "mesh",
        "curve",
        "sweep",
        "loft",
        "rail",
        "stand",
        "fountain",
        "stall",
        "palm",
        "bench",
        "lamp",
        "house",
        "fir",
        "umbrella",
        "crate",
        "sakura",
        "fence",
        "pot",
        "oak",
    ]),
    radius: z.number().min(0.001).max(10).optional(),
    path: z
        .array(z.tuple([axis, axis, axis]))
        .min(2)
        .max(32)
        .optional(),
    profile: z
        .array(z.tuple([axis, axis]))
        .min(3)
        .max(32)
        .optional(),
    repeat: z.number().int().min(1).max(24).optional(),
    step: z.tuple([axis, axis, axis]).optional(),
    radial: z.boolean().optional(),
    mirror: z.boolean().optional(),
    pitch: axis.optional(),
    roll: axis.optional(),
    palette: z
        .array(z.string().regex(/^#[0-9a-f]{6}$/i))
        .length(3)
        .optional(),
    count: z.number().int().min(3).max(16).optional(),
    at: z.tuple([axis, axis, axis]),
    size: z.tuple([size, size, size]).optional(),
    yaw: axis.optional(),
    color: z.union([z.number().int().min(0).max(2), z.string().regex(/^#[0-9a-f]{6}$/i)]).optional(),
    // Editor fields (all optional, older recipes stay valid). Stable ID, outliner name, display state and grouping.
    id: z
        .string()
        .regex(/^[A-Za-z0-9_-]{1,40}$/)
        .optional(),
    name: z.string().trim().max(48).optional(),
    hidden: z.boolean().optional(),
    locked: z.boolean().optional(),
    group: z
        .string()
        .regex(/^[A-Za-z0-9_-]{1,40}$/)
        .optional(),
    // Pivot in metres in the part frame. The part rotates around at, the geometry is shifted by -pivot.
    pivot: z.tuple([axis, axis, axis]).optional(),
    // Near-view profiles keep the primitive's local frame and editable dimensions.
    finish: z.enum(["chamfer", "panel", "glass", "rim", "collar", "round", "leaf", "crown", "rock"]).optional(),
    // Bevel segments for the rounded box.
    segments: z.number().int().min(1).max(6).optional(),
    // Mirror plane: axis and position in the model frame. Default x / 0 (YZ plane).
    mirrorAxis: z.enum(["x", "y", "z"]).optional(),
    mirrorOffset: axis.optional(),
    // Radial array: rotation axis and swept angle in degrees. Default y / 360.
    radialAxis: z.enum(["x", "y", "z"]).optional(),
    arc: z.number().min(1).max(360).optional(),
    // Centre of the radial array in the model frame. Default: the origin. Lets spokes or bolts circle an offset hub.
    radialCenter: z.tuple([axis, axis, axis]).optional(),
    // Modelling kernel (src/geometry): editable mesh, curves, sweep/loft, modifier stack and constraints.
    ...partFields,
})
export const groupSchema = z.strictObject({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    name: z.string().trim().min(1).max(48),
    parent: z
        .string()
        .regex(/^[A-Za-z0-9_-]{1,40}$/)
        .optional(),
    hidden: z.boolean().optional(),
    locked: z.boolean().optional(),
    collapsed: z.boolean().optional(),
    // Group transform, inherited by children (local coordinates for parts and nested groups).
    ...groupFields,
})
export type Group = z.infer<typeof groupSchema>
const recipe = z.strictObject({
    // Opt-in colour bake for stylised environments, including nested components.
    sunlight: z.number().min(0).max(1).optional(),
    bakedLight: z.number().min(0).max(1).optional(),
    // Relative error cap for thin silhouettes, lettering and striped surfaces.
    lodError: z.number().min(0).max(0.1).optional(),
    style: z.enum(["Riviera", "Alpine", "Safari", "Neon"]).optional(),
    surface: z.enum(["Matte", "Polished", "Metal", "Grain"]).optional(),
    edits: z
        .array(z.strictObject({ from: z.tuple([axis, axis, axis]), to: z.tuple([axis, axis, axis]) }))
        .max(256)
        .optional(),
    componentIds: z.array(z.string().max(80)).max(48).optional(),
    parts: z.array(primitive).min(1).max(48).optional(),
    groups: z.array(groupSchema).max(64).optional(),
    kind: z.enum(Object.keys(families) as [Kind, ...Kind[]]),
    name: z.string().trim().min(1).max(48),
    width: z.number().min(0.5).max(1.8),
    height: z.number().min(0.5).max(1.8),
    depth: z.number().min(0.5).max(1.8),
    count: z.number().int().min(3).max(16),
    seed: z.number().int().min(0).max(99999),
    colors: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).length(3),
})
export const part = primitive.extend({ snapshot: recipe.optional(), origin: z.string().max(80).optional() })
export const schema = recipe.extend({
    parts: z.array(part).min(1).max(48).optional(),
    // Self-contained, non-recursive source for both simplified levels.
    distanceModel: recipe.optional(),
})
export type Asset = z.infer<typeof schema>
export function workload(a: Asset): number {
    const cost: Partial<Record<Kind, number>> = { stall: 8, stand: 20, fountain: 9, house: 4, promenade: 60 }
    return (
        (cost[a.kind] ?? 1) +
        (a.parts ?? []).reduce(
            (total, p) =>
                total + (p.repeat ?? 1) * (p.mirror ? 2 : 1) * (p.snapshot ? workload(p.snapshot) : (cost[p.type as Kind] ?? (p.type === "pipe" ? 2 : 1)) * kernelCost(p)),
            0
        )
    )
}
/** Extra cost of the modelling kernel: curves, lofts and every active modifier (subdivision grows by 4 per level). */
function kernelCost(p: z.infer<typeof primitive>) {
    let c = ["mesh", "curve", "sweep", "loft"].includes(p.type) ? 2 : 1
    for (const m of p.modifiers ?? []) if (m.enabled !== false) c *= m.type === "subdivision" ? 4 ** m.levels : m.type === "boolean" || m.type === "bevel" ? 3 : 1.5
    return Math.ceil(c)
}
export function component(e: Entry) {
    // Components contribute their full geometry to the parent's distance policy.
    const { distanceModel: _distanceModel, ...snapshot } = e.asset
    return part.parse({ type: e.asset.kind === "assembly" ? "box" : e.asset.kind, at: [0, 0, 0], snapshot, origin: e.id + "@" + e.revision })
}
export const kinds = Object.keys(families) as Kind[]
export function preset(kind: Kind): Asset {
    const [name, , a, b, c, count] = families[kind]
    return {
        ...(kind === "assembly" ? { parts: [{ type: "box" as const, at: [0, 0.5, 0] as [number, number, number] }] } : {}),
        name,
        kind,
        width: 1,
        height: 1,
        depth: 1,
        count,
        seed: 42,
        colors: [a, b, c],
    }
}
export const adjustable: Partial<Record<Kind, string>> = {
    rail: "Posts",
    stand: "Rows",
    fountain: "Jets",
    stall: "Awning stripes",
    bench: "Seat slats",
    house: "Floors",
    umbrella: "Panels",
    crate: "Fruit rows",
    pot: "Leaves",
    fence: "Pickets",
    promenade: "Sections",
}
export const labels: Partial<Record<Kind, string[]>> = {
    stall: ["Awning", "Stripes", "Timber"],
    house: ["Roof", "Plaster", "Shutters"],
    bench: ["Seat", "Backrest", "Frame"],
    lamp: ["Metal", "Glass", "Trim"],
    umbrella: ["Fabric", "Stripes", "Pole"],
    pot: ["Clay", "Leaves", "Rim"],
    crate: ["Fruit", "Leaves", "Wood"],
    promenade: ["Awning", "Stripes", "Timber"],
}
export const entry = z.strictObject({ id: z.string().uuid(), revision: z.number().int().positive(), asset: schema })
export type Entry = z.infer<typeof entry>
