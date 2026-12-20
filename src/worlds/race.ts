import { z } from "zod"
import { roadProfile, type RoadProfile, type RoadSample } from "../terrain/roads"
import { road, terrainSchema } from "../terrain/schema"
import { validateWorld } from "./analyze"
import { prng } from "./generate"
import { emptyWorld, mm, parseWorld, sid, type World } from "./schema"

export const raceInput = z.object({
    id: sid,
    name: z.string().trim().min(1).max(64),
    seed: z.number().int().min(1).max(2147483646),
    radius: z.number().int().min(80).max(300).default(120),
    width: z.number().min(7).max(14).default(10),
    checkpoints: z.number().int().min(3).max(16).default(6),
    streets: z.number().int().min(0).max(4).default(2),
    reverse: z.boolean().default(false),
    surface: z.enum(["asphalt", "dirt", "cobble"]).default("asphalt"),
}).strict()

const flat = () => 0
const distance = (a: RoadSample, b: RoadSample) => Math.hypot(a.x - b.x, a.z - b.z)

// Measure turning radius from the sampled driving line. Reject folded inner
// shoulders and cuts between physically adjacent but distant sections of a lap.
function checkLoop({ samples, length, half }: RoadProfile) {
    const n = samples.length - 1
    if (distance(samples[0], samples[n]) > 0.001) throw Error("Open race loop")
    let radius = Infinity
    for (let i = 0; i < n; i++) {
        const a = samples[(i + n - 1) % n], b = samples[i], c = samples[i + 1]
        const cross = (a.x - b.x) * (c.z - b.z) - (a.z - b.z) * (c.x - b.x)
        if (Math.abs(cross) > 1e-8)
            radius = Math.min(radius, distance(a, b) * distance(b, c) * distance(c, a) / (2 * Math.abs(cross)))
        if (distance(b, c) < .01) throw Error("Collapsed race segment")
        for (let j = i + 1; j < n; j++) {
            const delta = samples[j].s - b.s
            if (Math.min(delta, length - delta) > 4 * half && distance(b, samples[j]) < 2 * half + 2)
                throw Error("Overlapping race sections")
        }
    }
    if (radius < half + 6) throw Error("Insufficient turn clearance")
    return mm(radius)
}

function markGate(w: World, q: RoadSample, order: number, finish: boolean) {
    const yaw = Math.atan2(q.tx, q.tz)
    const id = finish ? "finish" : "gate_" + order
    w.markers.push({
        id, kind: finish ? "goal" : "checkpoint", position: [q.x, q.y, q.z], yaw,
        size: [q.w, 3, 2], data: { order, road: "circuit", meters: mm(q.s) },
    })
    // Thin painted bands above the terrain's centre markings. The finish is
    // two staggered rows of checks, with no solid collider through the lane.
    const count = finish ? 12 : 1
    for (let i = 0; i < count; i++) for (let j = 0; j < (finish ? 2 : 1); j++) {
        const side = ((i + .5) / count - .5) * q.w, forward = finish ? (j - .5) * .5 : 0
        w.blocks.push({
            id: id + "_" + i + "_" + j, name: finish ? "Finish" : "Checkpoint",
            shape: "box", collider: "none", material: "paving", yaw,
            color: finish ? ((i + j) % 2 ? "#243143" : "#fcf9eb") : "#ffbc3d",
            position: [q.x + side * q.tz + forward * q.tx, q.y + .018, q.z - side * q.tx + forward * q.tz],
            size: [q.w / count, .01, finish ? .5 : .35],
        })
    }
}

export function generateRace(input: z.input<typeof raceInput>) {
    const { id, name, seed, width, radius, checkpoints, streets, reverse, surface } = raceInput.parse(input)
    const random = prng(seed)
    const phase = random() * Math.PI * 2, bend = random() * Math.PI * 2
    const stretch = .78 + .22 * random()
    const points = Array.from({ length: 32 }, (_, i): [number, number] => {
        const theta = (reverse ? -1 : 1) * Math.PI * i / 16
        const r = radius * (1 + .085 * Math.sin(3 * theta + phase) + .035 * Math.cos(5 * theta + bend))
        return [mm(r * Math.cos(theta)), mm(stretch * r * Math.sin(theta))]
    })
    const circuit = road.parse({ id: "circuit", kind: surface, closed: true, width, points, offset: .09 })
    const loop = roadProfile(circuit, flat, 2)
    const minRadius = checkLoop(loop)
    const roads = [circuit], profiles = [loop]
    const junctions: RoadSample[] = []
    function link(id: string, a: RoadSample, b: RoadSample) {
        const street = road.parse({
            id, kind: "asphalt", curve: "linear", width: Math.min(width, 7),
            points: [[a.x, a.z], [b.x, b.z]], offset: roads.length === 1 ? .06 : .03,
        })
        const profile = roadProfile(street, flat, 2, profiles)
        if (profile.junctions.length !== 2) throw Error("Unconnected street " + id)
        roads.push(street)
        profiles.push(profile)
    }
    if (streets) {
        // A central avenue connects the two halves. Terminate branches on
        // sampled centre lines instead of crossing a junction by approximation.
        const ends = loop.samples.filter(q => q.u === 8 || q.u === 24)
        link("avenue", ends[0], ends[1])
        junctions.push(...ends)
        for (let i = 0; i < streets; i++) {
            const z = (i - (streets - 1) / 2) * .23 * radius
            const near = (a: RoadSample, b: RoadSample) => Math.abs(a.z - z) < Math.abs(b.z - z) ? a : b
            const median = profiles[1].samples.reduce(near)
            for (const sign of [-1, 1]) {
                const end = loop.samples.filter(q => q.x * sign > 0).reduce(near)
                link("street_" + i + (sign < 0 ? "_west" : "_east"), median, end)
                junctions.push(end)
            }
        }
    }

    const w = emptyWorld(name, id)
    const side = 4 * Math.ceil((radius * 1.15 + 24) / 2)
    w.ground.size = [side, side]
    w.terrain = terrainSchema.parse({
        size: [side, side], seed, cell: 2, roads,
        layers: [{ id: "routes", kind: "roads", name: "Circuit and streets" }],
    })
    const line = loop.samples.slice(0, -1)
    const clear = line.filter(q => junctions.every(j => distance(q, j) > width / 2 + 5))
    const spacing = loop.length / (checkpoints + 1)
    // Rotate the lap to the straightest clear finishing line. Sample all
    // positions in driving order, even when they cross the spline seam.
    const wrap = (s: number) => (s + loop.length) % loop.length
    const starts = clear.filter(q => junctions.every(j => distance(q, j) > width / 2 + 15))
    const turn = (q: RoadSample) => {
        const i = line.indexOf(q)
        const a = line[(i + line.length - 5) % line.length], b = line[(i + 5) % line.length]
        return Math.hypot(a.tx - b.tx, a.tz - b.tz)
    }
    const finish = starts.reduce((a, b) => turn(a) < turn(b) ? a : b)
    const lap = clear.map(q => ({ ...q, s: wrap(q.s - finish.s) })).sort((a, b) => a.s - b.s)
    const grid = lap.find(q => q.s >= 5)
    if (!grid) throw Error("No start grid")
    w.markers.push({ id: "grid", kind: "spawn", position: [grid.x, grid.y, grid.z], yaw: Math.atan2(grid.tx, grid.tz) })
    // Reserve room from the end backwards before choosing the closest
    // checkpoint to each ideal station. Clustered junctions can otherwise
    // force a greedy placement past the last remaining station.
    const latest: number[] = []
    let limit = loop.length
    for (let order = checkpoints; order >= 1; order--) {
        const q = lap.findLast(point => limit - point.s >= 6)
        if (!q || q.s - grid.s < 6) throw Error("Insufficient gate clearance")
        latest[order] = limit = q.s
    }
    let last = grid.s
    for (let order = 1; order <= checkpoints; order++) {
        const target = order * spacing
        const options = lap.filter(q => q.s - last >= 6 && q.s <= latest[order])
        if (!options.length) throw Error("Insufficient gate clearance")
        const gate = options.reduce((a, b) => Math.abs(a.s - target) < Math.abs(b.s - target) ? a : b)
        markGate(w, gate, order, false)
        last = gate.s
    }
    markGate(w, { ...finish, s: loop.length }, checkpoints + 1, true)
    const world = parseWorld(w)
    const check = validateWorld(world)
    if (!check.ok) throw Error(JSON.stringify(check.errors[0]))
    return { world, meters: mm(loop.length), minRadius, links: profiles.slice(1).map(p => p.id) }
}
