import { z } from "zod"
import { validateWorld } from "./analyze"
import { architecture } from "./architecture"
import { addOpening, createWorld, furnish as fitRooms, prng } from "./generate"
import { bakeNav } from "./navigation"
import { playtest } from "./playtest"
import { block, emptyWorld, parseWorld, sid, type Vec3, type World } from "./schema"

const identity = {
    id: sid,
    name: z.string().trim().min(1).max(64),
    seed: z.number().int().min(1).max(0xffffffff),
}
export const districtInput = z
    .object({
        ...identity,
        columns: z.number().int().min(1).max(4).default(2),
        rows: z.number().int().min(1).max(3).default(2),
        floors: z.number().int().min(1).max(4).default(2),
        style: z.enum(["mediterranean", "modern", "industrial", "japanese"]).default("mediterranean"),
        furnish: z.boolean().default(true),
    })
    .strict()
export const arenaInput = z
    .object({
        ...identity,
        lanes: z.union([z.literal(3), z.literal(5)]).default(3),
        length: z.number().int().min(36).max(80).default(48),
        teamSize: z.number().int().min(1).max(4).default(2),
    })
    .strict()
export const vaultInput = z
    .object({
        ...identity,
        columns: z.number().int().min(2).max(6).default(3),
        rows: z.number().int().min(2).max(6).default(3),
        furnish: z.boolean().default(true),
    })
    .strict()

function piece(w: World, name: string, position: Vec3, size: Vec3, material: string, color?: string) {
    w.blocks.push(block.parse({ id: "layout_" + w.blocks.length, name, position, size, material, color }))
}

function check(w: World) {
    const world = parseWorld(w)
    const result = validateWorld(world)
    if (!result.ok) throw Error(JSON.stringify(result.errors.slice(0, 3)))
    const nav = bakeNav(world, world.navigation!)
    const start = world.markers.find((m) => m.kind === "spawn")!
    const legs = world.markers
        .filter((m) => m.kind === "goal")
        .map((goal) => {
            const path = nav.route(start.position, goal.position)
            if (!path?.length) throw Error("No path from spawn to " + goal.id)
            return { from: start.id, to: goal.id, meters: path.length }
        })
    return { world, nav, legs }
}

export function district(input: z.input<typeof districtInput>) {
    const { id, name, seed, columns, rows, floors, style, furnish } = districtInput.parse(input)
    const random = prng(seed)
    let w = emptyWorld(name, id)
    // Each parcel has one uninterrupted pavement. Split the cross streets at
    // intersections to avoid duplicate road surfaces and collision faces.
    const width = columns * 30 + 8,
        depth = rows * 24 + 8
    w.ground.size = [width, depth]
    w.navigation = { center: [0, 0], size: w.ground.size, cell: 0.5 }
    w.markers.push({ id: "start", kind: "spawn", position: [4 - width / 2, 0.04, 4 - depth / 2], yaw: 0 })
    for (let j = 0; j <= rows; j++) {
        const z = j * 24 - depth / 2 + 4
        piece(w, "Avenue", [0, 0, z], [width, 0.04, 8], "asphalt")
        if (j === rows) break
        for (let i = 0; i <= columns; i++) {
            const x = i * 30 - width / 2 + 4
            piece(w, "Cross street", [x, 0, z + 12], [8, 0.04, 16], "asphalt")
            if (i === columns) continue
            const cx = x + 15,
                cz = z + 12
            // Leave the foundation out of the sidewalk so the building owns its floor.
            const type = (["shop", "house", "apartment", "office"] as const)[(i + j * columns + seed) % 4]
            const size = type === "office" || type === "apartment" ? 18 : 14
            for (const sign of [-1, 1]) {
                piece(w, "Pavement", [cx, 0, cz + sign * 7], [22, 0.12, 2], "paving")
                piece(w, "Alley", [cx + (sign * (22 + size)) / 4, 0, cz], [(22 - size) / 2, 0.12, 12], "paving")
            }
            w = architecture(w, {
                position: [cx, 0, cz],
                width: size,
                depth: 12,
                type,
                floors: 1 + Math.floor(random() * floors),
                roof: type === "house" ? "gable" : "flat",
                furnish,
                facade: "facade",
                seed: Math.floor(random() * 0x7fffffff),
                shell: false,
                style,
            })
            const building = w.buildings.at(-1)!
            w.markers.push({
                id: "visit_" + building.id,
                kind: "goal",
                position: [cx, 0.12, cz + 7],
                yaw: Math.PI,
                data: { building: building.id, order: 1 + i + j * columns },
            })
        }
    }
    const { world, legs } = check(w)
    return { world, legs }
}

export function teamArena(input: z.input<typeof arenaInput>) {
    const { id, name, seed, lanes, length, teamSize } = arenaInput.parse(input)
    const w = emptyWorld(name, id),
        random = prng(seed)
    const width = lanes * 8,
        half = length / 2
    w.ground.material = "paving"
    w.ground.size = [width, length]
    w.navigation = { center: [0, 0], size: w.ground.size, cell: 0.5 }
    const offsets = Array.from({ length: (lanes - 1) / 2 }, () => 1.5 + random() * 2)
    for (const sign of [-1, 1]) {
        piece(w, "End wall", [0, 0, sign * half], [width + 0.5, 3, 0.5], "brick")
        piece(w, "Side wall", [(sign * width) / 2, 0, 0], [0.5, 3, length - 0.5], "brick")
        piece(w, "Spawn screen", [0, 0, sign * (half - 6)], [10, 2.4, 0.6], "concrete", sign > 0 ? "#bf674e" : "#417498")
        const team = sign > 0 ? "south" : "north"
        for (let n = 0; n < teamSize; n++)
            w.markers.push({
                id: team + "_" + n,
                kind: "spawn",
                position: [(n - (teamSize - 1) / 2) * 1.6, 0, sign * (half - 2)],
                yaw: sign > 0 ? Math.PI : 0,
                data: { team },
            })
        for (const [i, offset] of offsets.entries()) {
            const x = sign * (4 + i * 8)
            for (const end of [-1, 1]) piece(w, "Lane divider", [x, 0, (end * (half - 8)) / 2], [0.6, 2.4, half - 12], "plaster")
            piece(w, "Low cover", [x + sign * offset, 0, 0], [2, 1.05, 1.4], "stone")
        }
    }
    const center: Vec3 = [0, 0, 0]
    w.markers.push({ id: "control", kind: "goal", position: center, yaw: 0, size: [4, 2, 4] })
    const { world, nav } = check(w)
    const { bots, gap, warnings } = playtest(world, nav, center)
    const exposed = bots.some((b) => b.firstContact === 0)
    if (exposed || gap === null || gap > 1 || bots.some((b) => b.seconds === null)) throw Error("Spawn balance failed")
    return { world, bots, gap, warnings }
}

export function vault(input: z.input<typeof vaultInput>) {
    const { id, name, columns, rows, seed, furnish } = vaultInput.parse(input)
    const { world: w } = createWorld(name, id, "dungeon", { seed, size: [columns, rows], furnish: false })
    w.ground.size = [columns * 12, rows * 12]
    w.navigation = { center: [0, 0], size: w.ground.size, cell: 0.25 }
    const exit = w.markers.find((m) => m.kind === "checkpoint")!
    exit.kind = "goal"
    const room = w.rooms.find((r) => r.id === exit.room)!
    if (!addOpening(w, room, "s", undefined, { kind: "door", width: 1.6 })) throw Error("No exit")
    const rooms = w.rooms.filter((r) => r.fn !== "corridor" && !w.markers.some((m) => m.room === r.id))
    const { world, legs } = check(
        furnish
            ? fitRooms(
                  w,
                  rooms.map((r) => r.id),
                  { seed, density: "sparse" }
              ).world
            : w
    )
    return { world, legs }
}
