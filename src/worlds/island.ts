import { z } from "zod"
import { TerrainState } from "../terrain/compose"
import { newTerrain } from "../terrain/create"
import { deriveFoliage } from "../terrain/foliage"
import { autoRule, foliageLayer, shape } from "../terrain/schema"
import { TileStore } from "../terrain/tiles"
import { validateWorld } from "./analyze"
import { prng } from "./generate"
import { bakeNav, walkSurface } from "./navigation"
import { emptyWorld, parseWorld, sid, type Vec3 } from "./schema"

export const islandInput = z.object({
    id: sid,
    name: z.string().trim().min(1).max(64),
    seed: z.number().int().min(1).max(2147483646),
    biome: z.enum(["tropical", "desert", "alpine", "volcanic"]).default("tropical"),
    size: z.number().int().min(96).max(256).multipleOf(16).default(160),
    goals: z.number().int().min(1).max(6).default(3),
    foliage: z.array(z.object({
        asset: z.uuid(),
        revision: z.number().int().positive(),
        weight: z.number().positive().max(1000).default(1),
    }).strict()).max(12).default([]),
    density: z.number().min(0.1).max(10).default(3),
}).strict()

const profiles = {
    tropical: { soil: "grass", shore: "sand", stamp: "hill", count: 4, peak: 0.045 },
    desert: { soil: "sand", shore: "gravel", stamp: "dune", count: 9, peak: 0.024 },
    alpine: { soil: "forest_floor", shore: "gravel", stamp: "mountain", count: 3, peak: 0.11 },
    volcanic: { soil: "gravel", shore: "rock", stamp: "volcano", count: 1, peak: 0.13 },
} as const

function landscape({ size, seed, biome }: z.output<typeof islandInput>) {
    const p = profiles[biome], random = prng(seed)
    const terrain = newTerrain({
        preset: "island", size, cell: 1, seed, sea: 0, chunk: 32,
        gen: { scale: size * 0.4, relief: size * 0.055, base: 1.5, octaves: 4, ridged: 0.15 },
    })
    terrain.auto = [
        autoRule.parse({ material: p.soil }),
        autoRule.parse({ material: p.shore, height: [-100, 1.8], blend: 0.9 }),
        autoRule.parse({ material: "rock", slope: [28, 90], blend: 6 }),
    ]
    if (biome === "alpine") terrain.auto.push(autoRule.parse({
        material: "snow", height: [size * 0.08, 999], slope: [0, 48], blend: 2,
    }))
    const phase = random() * Math.PI * 2
    terrain.layers.find(l => l.id === "mountains")!.shapes = Array.from({ length: p.count }, (_, i) => {
        const yaw = phase + i * Math.PI * 2 / p.count
        const reach = p.count === 1 ? 0 : (0.055 + random() * 0.12) * size
        return shape.parse({
            id: "landmark_" + i, kind: "stamp", stamp: p.stamp, seed: Math.floor(random() * 2147483646),
            at: [Math.cos(yaw) * reach, Math.sin(yaw) * reach], yaw,
            height: size * p.peak * (0.7 + random() * 0.3),
            radius: size * (p.count === 1 ? 0.21 : 0.09 + random() * 0.07),
        })
    })
    return terrain
}

// Pick a low coastal start and progressively cover the largest traversable landmass.
// Graph distance prevents two points across a ravine being treated as neighbours.
function stops(nav: ReturnType<typeof bakeNav>, terrain: TerrainState, count: number) {
    const { points, links } = nav
    const seen = new Uint8Array(points.length)
    let main: number[] = []
    for (let i = 0; i < points.length; i++) {
        if (seen[i]) continue
        const group = [i]
        seen[i] = 1
        for (const n of group) for (const m of links[n]) if (!seen[m]) {
            seen[m] = 1
            group.push(m)
        }
        if (group.length > main.length) main = group
    }
    const safe = main.filter(n => {
        const [x, y, z] = points[n]
        return y > 0.7 && links[n].length === 4 && terrain.data.slopeAt(x, z) < 20
    })
    if (!safe.length) throw Error("No suitable island spawn")
    const selected = [safe.reduce((a, b) => points[a][1] <= points[b][1] ? a : b)]
    const distance = new Int32Array(points.length).fill(2147483647)
    while (selected.length <= count) {
        const start = selected.at(-1)!
        distance[start] = 0
        const queue = [start]
        for (const n of queue) for (const m of links[n]) if (distance[m] > distance[n] + 1) {
            distance[m] = distance[n] + 1
            queue.push(m)
        }
        const next = safe.reduce((a, b) => distance[a] >= distance[b] ? a : b)
        if (distance[next] < 6) throw Error("Too few separated island goals")
        selected.push(next)
    }
    return selected.map(i => points[i])
}

export function generateIsland(input: z.input<typeof islandInput>) {
    const options = islandInput.parse(input)
    const { id, name, size, seed, goals, foliage, density, biome } = options
    const w = emptyWorld(name, id)
    w.ground.size = [size, size]
    w.terrain = landscape(options)
    w.navigation = { center: [0, 0], size: [size, size], cell: 1 }
    const terrain = new TerrainState(new TileStore())
    terrain.update(w)
    const nav = bakeNav(w, w.navigation, {
        walkable: walkSurface(w, terrain), height: (x, z) => terrain.data.heightAt(x, z),
    })
    const positions = stops(nav, terrain, goals)
    const paths: Vec3[][] = []
    const legs = positions.slice(1).map((position, i) => {
        const route = nav.route(positions[i], position)
        if (!route?.length) throw Error("Unreachable island goal " + (i + 1))
        paths.push(route.path)
        return route.length
    })
    for (const [i, position] of positions.entries()) {
        const toward = paths[i]?.[1] ?? positions[i - 1]
        w.markers.push({
            id: i ? "goal_" + i : "start", kind: i ? "goal" : "spawn", position,
            yaw: Math.atan2(toward[0] - position[0], toward[2] - position[2]),
            ground: { offset: 0, align: false }, ...(i && { data: { order: i } }),
        })
    }
    if (foliage.length) {
        const layer = foliageLayer.parse({
            id: "vegetation", name: biome, density, seed, slope: [0, 27], height: [0.8, size * 0.08],
            assets: foliage.map(({ asset, revision, weight }) => ({ ref: { asset, revision, mode: "pinned" }, weight })),
        })
        // Leave an editable clearance corridor, also when the density is changed later.
        for (const path of paths) {
            // A straight run may be collapsed to its endpoints in the baked route.
            let offset = 0
            for (let i = 1; i < path.length; i++) {
                const [x, , z] = path[i - 1]
                const dx = path[i][0] - x, dz = path[i][2] - z
                const distance = Math.hypot(dx, dz)
                for (; offset < distance; offset += 2) {
                    const t = offset / distance
                    layer.stamps.push({ center: [x + t * dx, z + t * dz], radius: 3, erase: true })
                }
                offset -= distance
            }
            const [x, , z] = path.at(-1)!
            layer.stamps.push({ center: [x, z], radius: 3, erase: true })
        }
        w.terrain.foliage.push(layer)
    }
    const world = parseWorld(w)
    terrain.update(world)
    const validation = validateWorld(world)
    if (!validation.ok) throw Error("Island validation failed: " + JSON.stringify(validation.errors[0]))
    const vegetation = deriveFoliage(world, terrain).length
    return { world, terrain, stats: { legs, vegetation, cells: nav.summary.cells, largest: nav.summary.largest } }
}
