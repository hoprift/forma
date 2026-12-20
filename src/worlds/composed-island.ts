import { z } from "zod"
import { TerrainState } from "../terrain/compose"
import { TileStore } from "../terrain/tiles"
import { deriveFoliage } from "../terrain/foliage"
import { foliageLayer, road, shape, type Terrain } from "../terrain/schema"
import { architecture } from "./architecture"
import { district, districtInput } from "./district"
import { generateIsland, islandInput } from "./island"
import { generateRace } from "./race"
import { bakeNav, walkSurface } from "./navigation"
import { validateWorld } from "./analyze"
import { block, collider, parseWorld, type Vec3, type World } from "./schema"

export const compositionInput = islandInput.omit({ size: true, goals: true }).extend({
    style: districtInput.shape.style,
    columns: z.number().int().min(1).max(3).default(2),
    floors: districtInput.shape.floors,
    furnish: z.boolean().default(false),
    summit: z.number().min(3).max(7).default(5),
    harbor: z.boolean().default(true),
    mountain: z.boolean().default(true),
    circuit: z.boolean().default(true),
    checkpoints: z.number().int().min(3).max(12).default(6),
    reverse: z.boolean().default(false),
})
type Options = z.output<typeof compositionInput>

function pad(t: Terrain, id: string, z: number, width: number, depth: number, height: number, blend: number) {
    t.layers.find(l => l.id === "details")!.shapes!.push(shape.parse({
        id, kind: "flatten", height, blend, at: [0,z], size: [width,depth],
    }))
}

// The road profiler preserves high-frequency terrain between height pins. A
// whole-line smoothing window lets the design heights control these short links.
function link(t: Terrain, id: string, points: Vec3[], bridges: [number,number][] = []) {
    t.roads.push(road.parse({
        id, points, bridges, kind: "asphalt", curve: "linear", smooth: 1000,
        width: 7, blend: 5, offset: 0.045, connect: false,
    }))
}

function destination(w: World, id: string, position: Vec3, yaw = 0) {
    const order = w.markers.filter(m => m.kind === "goal").length + 1
    w.markers.push({ id, kind: "goal", position, yaw, data: { order, region: id } })
}

function mountain(w: World, t: Terrain, o: Options) {
    const y = o.summit
    pad(t, "summit_pad", -40, 42, 18, y, 9)
    link(t, "summit_road", [[0,-16,0],[0,-34,y],[0,-44,y]])
    t.regions.push({id:"summit", min:[-21,-49], max:[21,-31]})
    for (const sign of [-1,1]) {
        w = architecture(w, {
            position: [sign * 12,y,-41], width: 12, depth: 10, type: "house", roof: "gable", floors: 1,
            seed: o.seed, style: o.style, facade: "facade", furnish: false, shell: true,
        })
    }
    destination(w, "summit", [0,y,-40], Math.PI)
    return w
}

function harbor(w: World, t: Terrain, o: Options) {
    // Clear the shipping channel before grading the two bridgeheads.
    pad(t, "inlet", 134, 98, 54, -6, 9)
    pad(t, "approach", 105, 18, 12, 0, 3)
    pad(t, "quay", 136, 44, 16, 0, 3)
    link(t, "port_road", [[0,16,0],[0,110,0],[0,130,0],[0,140,0]], [[1,2]])
    t.regions.push({id:"harbor", min:[-22,110], max:[22,156]})
    // Terrain meshes supply the bridge and parapets. Add matching physics
    // because a heightfield alone only represents the bed of the channel.
    w.colliders.push(collider.parse({id:"bridge_deck", position:[0,-0.4,120], size:[7.8,0.9,20], surface:"concrete"}))
    for (const sign of [-1,1]) {
        const side = sign < 0 ? "west" : "east"
        w.colliders.push(collider.parse({id:"rail_" + side, position:[sign * 3.75,0.5,120], size:[0.3,0.9,20], surface:"concrete"}))
        w = architecture(w, {
            position: [sign * 13,0,136], width: 14, depth: 10, type: "shop", roof: "flat", floors: 1,
            seed: o.seed, style: "industrial", facade: "brick", furnish: o.furnish, shell: false,
        })
        w.blocks.push(block.parse({ id:"pier_" + side, name:"Landing", material:"wood", position:[sign * 5,-.35,149], size:[4,.45,14] }))
        for (const x of [-1.8,1.8]) for (const z of [146,150,155]) {
            w.blocks.push(block.parse({id:"pile_" + w.blocks.length, name:"Pier pile", material:"wood_dark",
                position:[sign * 5+x,-6.5,z], size:[.35,6.15,.35]}))
        }
    }
    destination(w, "harbor", [5,.1,154])
    return w
}

function circuit(w: World, t: Terrain, o: Options) {
    const race = generateRace({
        id:o.id, name:o.name, seed:o.seed, checkpoints:o.checkpoints, reverse:o.reverse,
        radius:86, streets:0, width:9,
    })
    const lane = race.world.terrain!.roads[0]
    // Build an embankment first. A height pin adjusts a spline's end, but
    // terrain relief between control points would otherwise twist the track.
    const grading = t.layers.find(l => l.id === "details")!.shapes!
    for (const [i, at] of lane.points.entries()) grading.push(shape.parse({
        id: "track_bed_" + i, kind:"ramp", at, to:lane.points[(i + 1) % lane.points.length],
        width:10, height:0, heightTo:0, blend:6,
    }))
    lane.points = lane.points.map(([x,z]) => [x,z,0])
    lane.smooth = 1000
    lane.blend = 6
    t.roads.unshift(lane)
    // Terminate on the eastern apex of the actual spline's control polygon.
    const [x,z] = lane.points[0]
    link(t, "paddock", [[w.ground.size[0]/2,0,0],[x,z,0]])
    t.regions.push({id:"grid", center:[x,z], radius:8})
    w.blocks.push(...race.world.blocks)
    for (const m of race.world.markers) {
        m.tags = ["race"]
        if (m.kind === "spawn") m.data = { road: "circuit" }
        if (m.kind === "goal") m.data = { ...m.data, raceFinish: true }
        w.markers.push(m)
    }
    destination(w, "paddock_goal", [x,0,z])
    return race.meters
}

export function composeWorld(input: z.input<typeof compositionInput>) {
    const o = compositionInput.parse(input)
    const { id, name, seed, biome, style, furnish, floors, columns } = o
    const base = generateIsland({ id, name, seed, biome, size:256, goals:1 })
    const t = base.world.terrain!
    t.size = [320,320]
    t.water.sea.level = -2
    t.layers.find(l => l.kind === "generate")!.gen!.base = -1.5
    let w = district({ id,name,seed,style,furnish,floors,columns,rows:1 }).world
    const width = w.ground.size[0]
    pad(t, "town", 0, width + 2, 34, 0, 8)
    t.regions.push({ id:"town", min:[-width/2,-16], max:[width/2,16] })
    if (o.mountain) w = mountain(w,t,o)
    if (o.harbor) w = harbor(w,t,o)
    const lap = o.circuit ? circuit(w,t,o) : undefined
    if (o.foliage.length) t.foliage.push(foliageLayer.parse({
        id:"groves", name:biome, density:o.density, seed, slope:[0,28], height:[-1,18],
        assets:o.foliage.map(({asset,revision,weight}) => ({ref:{asset,revision,mode:"pinned"},weight})),
        stamps:t.regions.map(r => ({
            center:r.center ?? [(r.min![0]+r.max![0])/2,(r.min![1]+r.max![1])/2],
            radius:r.radius ?? Math.hypot(r.max![0]-r.min![0],r.max![1]-r.min![1])/2 + 1, erase:true,
        })),
    }))
    w.terrain = t
    w.ground.size = t.size
    w.navigation = { center:[0,0], size:t.size, cell:1 }
    const world = parseWorld(w)
    const validation = validateWorld(world)
    if (!validation.ok) throw Error(JSON.stringify(validation.errors.slice(0,3)))
    const terrain = new TerrainState(new TileStore())
    terrain.update(world)
    const track = terrain.roads.find(p => p.id === "circuit")
    if (track?.samples.some(p => Math.abs(p.y - track.offset) > 0.001)) throw Error("Circuit grading failed")
    const nav = bakeNav(world, world.navigation!, {
        walkable:walkSurface(world,terrain), height:(x,z) => terrain.data.heightAt(x,z),
    })
    const start = world.markers.find(m => m.id === "start")!
    const legs = world.markers.filter(m => m.kind === "goal" || m.tags?.includes("race")).map(m => {
        const route = nav.route(start.position,m.position)
        if (!route?.length) throw Error("Unreachable destination " + m.id)
        return { to:m.id, meters:route.length }
    })
    return { world, terrain, stats:{ legs, lap, cells:nav.summary.cells, vegetation:deriveFoliage(world,terrain).length } }
}
