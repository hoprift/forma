/** World for the batching and performance tests: repeated, mirrored, unique, vertex-coloured and dynamic meshes, a wide block field and a dynamic block. */
import { parseWorld, type World } from "../../src/worlds/schema"
import { encodeF32, encodeU8 } from "../../src/worlds/meshdata"

// A small tetrahedron as editable mesh data (non-indexed).
const tet = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0]
const rock = { positions: encodeF32(tet) }
const odd = (k: number) => ({ positions: encodeF32(tet.map((v, i) => (i % 3 === 1 ? v * (1 + k) : v))) })

export function fixture(): World {
    const meshes: unknown[] = []
    for (let i = 0; i < 20; i++) meshes.push({ id: "rock-" + i, kind: "rock", position: [i * 3, 0, (i % 4) * 3], yaw: i * 0.3, scale: 1 + (i % 3) * 0.2, material: "stone", color: i % 2 ? "#aa8866" : "#667788", data: rock })
    // Mirrored copies of the same geometry: their own instanced batch with flipped winding.
    for (let i = 0; i < 8; i++) meshes.push({ id: "mirror-" + i, kind: "rock", position: [i * 3, 0, 40], scale: [-1, 1, 1], material: "stone", data: rock })
    for (let k = 0; k < 3; k++) meshes.push({ id: "unique-" + k, kind: "unknown", position: [k * 5, 0, -20], material: "stone", color: ["#ff0000", "#00ff00", "#0000ff"][k], data: odd(k + 1) })
    meshes.push({ id: "vc", kind: "unknown", position: [0, 0, -30], material: "stone", data: { ...odd(5), colors: encodeU8(new Array(36).fill(200)) } })
    meshes.push({ id: "door-mesh", kind: "unknown", position: [50, 0, 0], material: "stone", dynamic: true, data: rock })
    meshes.push({ id: "flag-mesh", kind: "unknown", position: [60, 0, 0], material: "stone", data: rock })
    // A wide field of blocks: 40 x 40 boxes (12 triangles each = 19 200) is split into spatial chunks.
    const blocks: unknown[] = []
    for (let x = 0; x < 40; x++) for (let z = 0; z < 40; z++) blocks.push({ id: `b${x}_${z}`, position: [x * 4, 0, z * 4], size: [2, 1, 2], material: "blockout", color: (x + z) % 2 ? "#808080" : "#909090", collider: x === 0 && z === 0 ? "auto" : "none" })
    blocks.push({ id: "lift", position: [0, 5, 0], size: [3, 0.3, 3], material: "metal", dynamic: true })
    return parseWorld({
        format: "forma.world",
        version: 1,
        id: "batch-fixture",
        name: "Batch fixture",
        revision: 1,
        rooms: [],
        blocks,
        meshes,
        markers: [
            { id: "spawn", kind: "spawn", position: [0, 0, 0], yaw: 0 },
            { id: "flag", kind: "emitter", position: [60, 0, 0], yaw: 0, data: { mesh: "flag-mesh" } },
        ],
        materials: { stone: { color: "#777777", roughness: 0.9, metalness: 0, opacity: 1 }, metal: { color: "#aaaaaa", roughness: 0.3, metalness: 0.8, opacity: 1 } },
    })
}

