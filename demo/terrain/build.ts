/** Rebuild the editable showcase in a fresh FORMA_WORLDS directory. */
import { call } from "../../src/agents/ops"
import { createWorld } from "../../src/worlds/generate"
import { newTerrainState } from "../../src/agents/terrain-session"
import { runTerrainEdit, validateTerrain } from "../../src/terrain/edits"
import { save } from "../../src/worlds/store"
const id = "mediterranean-valley"
const state = newTerrainState(id)
let world = createWorld("Forma – Mediterranean Valley", id, "village", { count: 6, seed: 14, furnish: true }).world
function add(op: string, a: Record<string, unknown>) {
    world = runTerrainEdit(world, "terrain_" + op, a, state).world
}
add("generate", { size: 512, cell: 1, preset: "mediterranean", seed: 42, base: -4, relief: 32, water: -3, biome: true })
for (const [x, z, height, radius] of [
    [-170, -165, 57, 98],
    [-60, -214, 82, 120],
    [55, -178, 50, 95],
    [155, -158, 68, 124],
    [210, -64, 38, 86],
]) {
    add("stamp", { stamp: "mountain", at: [x, z], height, radius })
}
add("flatten", { at: [0, 0], radius: 48, blend: 44, height: 0 })
add("flatten", { at: [-70, 0], size: [75, 56], blend: 35, height: 0 })
add("water", {
    body: {
        kind: "lake",
        name: "Lago Verde",
        level: -1,
        carve: 4,
        points: [
            [-85, -3],
            [-97, -18],
            [-79, -25],
            [-68, -16],
            [-65, -6],
            [-55, 5],
            [-58, 21],
            [-78, 23],
            [-88, 12],
        ],
    },
})
add("road", {
    kind: "cobble",
    width: 4,
    points: [
        [-104, -7, 0],
        [-91, 0, 0],
        [-52, 0, 0],
        [-37, 0, 0],
    ],
    bridges: [[1, 2]],
    edges: ["curb"],
})
add("road", {
    kind: "dirt",
    width: 3,
    points: [
        [-37, 0],
        [-34, 28],
        [0, 41],
        [34, 23],
        [39, -10],
        [17, -38],
        [-19, -37],
        [-37, 0],
    ],
})
add("road", {
    kind: "footpath",
    width: 2,
    points: [
        [0, 41],
        [9, 56],
        [17, 70],
        [12, 92],
        [16, 112],
    ],
})
add("paint", {
    auto: [
        { material: "dry_grass" },
        { material: "grass", height: [-1, 19], slope: [0, 14], blend: 3, noise: 0.65, weight: 0.85 },
        { material: "sand", height: [-100, -1.7], blend: 0.7 },
        { material: "gravel", slope: [24, 90] },
        { material: "rock", slope: [32, 90] },
    ],
})
for (const [x, z] of [
    [-5, -5],
    [5, -5],
    [-5, 5],
    [5, 5],
]) {
    const yaw = x < 0 ? Math.PI / 2 : -Math.PI / 2
    for (const [asset, dx, dz] of [
        ["lamp", 0, 0],
        ["pot", 0, z < 0 ? 1 : -1],
        [z < 0 ? "stall" : "bench", x < 0 ? -1 : 1, z < 0 ? -2 : 1],
    ] as const) {
        world.props.push({ id: "plaza-" + world.props.length, position: [x + dx, 0.08, z + dz], ref: { asset, mode: "latest" }, scale: 1, yaw, collider: "auto" })
    }
}
add("paint", { material: "cobblestone", at: [0, 0], size: [17, 17] })
add("region", { action: "set", name: "Piazza", at: [0, 0], size: [80, 80] })
world.terrain!.cameras = [
    { id: "piazza", name: "Piazza", position: [6, 5, 8], target: [0, 1, 0] },
    { id: "lake", name: "Lago Verde", position: [-85, 9, 24], target: [-66, 0, 0] },
    { id: "valley", name: "Valley", position: [102, 92, 155], target: [0, 2, -33] },
]
const check = validateTerrain(world, state)
console.log(check.errors, check.warnings, check.foliage)
if (check.errors.length) throw Error("Invalid terrain")
const result = save(world, 0)
console.log(await call("world_validate", { id, revision: result.revision }))
