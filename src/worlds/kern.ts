import type { Compiled } from "./kit"
import type { World } from "./schema"
import { ROAD_DEFAULTS } from "../terrain/roads"

export function roomFloors(w: World) {
    return w.rooms.map((r) => ({ id: r.id, fn: r.fn, level: r.level, y: r.y, min: r.min, size: r.size, voids: r.voids.length ? r.voids : undefined }))
}

/** IDs reference the geometry in colliders.json and terrain/roads.json. */
export function navigation(w: World, c: Compiled, nodes: string[]) {
    const walkable: string[] = [],
        drivable: string[] = [],
        obstacles: string[] = []
    const ramps = new Set(
        [...w.blocks.filter((b) => b.shape === "ramp" || b.shape === "stairs"), ...w.modules.filter((m) => m.kind === "ramp" || m.kind === "stairs")].map(
            (e) => e.id
        )
    )
    for (const k of c.colliders) {
        if (k.trigger) continue
        const floor = k.auto && (k.role === "floor" || k.src === "ground" || ramps.has(k.src))
        const override = k.auto && k.role !== "floor" && w.rooms.some((r) => r.id === k.src) ? undefined : w.settings.navigation?.[k.auto ? k.src : k.id]
        const mode = override ?? (floor ? "walk" : "obstacle")
        if (mode === "walk" || mode === "both") walkable.push(k.id)
        if (mode === "drive" || mode === "both") drivable.push(k.id)
        if (mode === "obstacle") obstacles.push(k.id)
    }
    const roads = w.terrain?.roads.map((r) => ({
        id: r.id,
        walkable: ["asphalt", "dirt", "footpath", "cobble", "forest"].includes(r.kind),
        drivable: ["asphalt", "dirt", "cobble", "forest"].includes(r.kind),
        obstacle: ["guardrail", "fence", "curb"].includes(r.kind),
    }))
    return { nodes, walkable, drivable, obstacles, ...(roads ? { corridors: { file: "terrain/roads.json", roads } } : {}) }
}

/** Physics coefficients are opt-in. Palette indices retain terrain order. */
export function surfaces(w: World, c: Compiled) {
    const bySource = new Map([...w.blocks, ...w.props, ...w.meshes, ...w.modules].map((e) => [e.id, e.material]))
    const manual = new Map(w.colliders.map((e) => [e.id, e.surface]))
    const colliders = c.colliders
        .filter((k) => !k.trigger)
        .map((k) => ({
            id: k.id,
            surface: (!k.auto ? manual.get(k.id) : undefined) ?? k.surface ?? (k.src === "ground" ? w.ground.material : bySource.get(k.src)) ?? "default",
        }))
    const roads =
        w.terrain?.roads.map((r) => ({
            id: r.id,
            surface: r.kind === "river" ? "water" : (r.material ?? ROAD_DEFAULTS[r.kind].material),
        })) ?? []
    const palette = w.terrain?.materials.map((m) => m.id) ?? []
    const ids = new Set([
        "default",
        "asphalt",
        "grass",
        "sand",
        "water",
        ...palette,
        ...Object.keys(w.settings.surfaces ?? {}),
        ...colliders.map((c) => c.surface),
        ...roads.map((r) => r.surface),
    ])
    const materials = [...ids].sort().map((id) => ({ id, ...w.settings.surfaces?.[id] }))
    return { version: 1, materials, colliders, roads, ...(w.terrain ? { terrain: { palette, file: "terrain/materials.bin", water: "water" } } : {}) }
}
