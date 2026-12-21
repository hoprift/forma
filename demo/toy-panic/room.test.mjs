import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { Game } from "./sim.mjs"
import { starSpawns } from "./room.js"
const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url)))
const boxes = read("./room-data.json")
const game = new Game(boxes)
function walk(x, z, points) {
    const p = { kind: "teddy", x, z, y: 0, ground: true, vx: 0, vy: 0, vz: 0 }
    for (const [a, b, c] of points) {
        const n = Math.max(Math.ceil(Math.hypot(a - p.x, c - p.z) * 30), 1)
        const dx = ((a - p.x) * 60) / n,
            dz = ((c - p.z) * 60) / n
        for (let i = 0; i < n; i++) game.physics(p, 1 / 60, dx, dz)
        for (let i = 0; i < 30; i++) game.physics(p, 1 / 60)
        assert.ok(Math.hypot(p.x - a, p.y - b, p.z - c) < 0.005, JSON.stringify({ p, target: [a, b, c] }))
    }
}
test("Forma markers and collision data match the game", () => {
    assert.deepEqual(
        read("./bedroom/markers.json")
            .markers.filter((m) => m.kind === "item")
            .map((m) => m.position),
        starSpawns
    )
    assert.equal(boxes.length + read("./rail-data.json").boxes.length, read("./bedroom/colliders.json").colliders.length)
    for (const [x, y, z] of starSpawns) assert.equal(game.blocked(x, y, z, 0.12, 0.3), false)
})
test("roof crossing in both directions without jumping", () => {
    for (const s of [-1, 1])
        walk(s * 6.6, 1.66, [
            [s * 6.6, 2.32, 5.82],
            [s * 5.16, 2.32, 5.82],
            [s * 3.94, 2.32, 5.82],
            [s * 3.94, 2.32, 4.46],
            [0, 2.32, 4.46],
            [-s * 3.94, 2.32, 4.46],
            [-s * 3.94, 2.32, 5.82],
            [-s * 5.16, 2.32, 5.82],
        ])
})
test("both mezzanines are walkable", () => {
    for (const s of [-1, 1])
        walk(s * 5, 3.21, [
            [s * 5, 1.16, 5.86],
            [s * 4.68, 1.16, 5.86],
        ])
})
test("passages behind shelves, under blanket and through maze", () => {
    walk(-2.8, 3.45, [[-2.8, 0, 5.14], [0, 0, 5.14], starSpawns[2]])
    walk(-5.65, -3.44, [[-5.65, 0, -5.7], starSpawns[3]])
    walk(7.53, -3.04, [[7.53, 0, -4.16], [7.12, 0, -4.16], [7.12, 0, -5.7], starSpawns[4]])
})
test("book piles lead to desk and bed", () => {
    walk(7.86, 0, [[5.25, 1.3, 0]])
    walk(-7.86, 0, [[-4.84, 1.18, 0]])
})
import { Scene, Vector3 } from "three"
import { createObjects } from "./objects.js"

test("solid train and chest vertex coverage in the parked, closed pose", () => {
    const scene = new Scene()
    createObjects(scene)({ players: [], batteries: [], phase: "play", open: 0, delivered: 0 }, 0)
    scene.updateMatrixWorld(true)
    for (const [name, x] of [
        ["cage", -4],
        ["train", 4],
    ]) {
        const parts = boxes.filter((b) => b.dynamic === name)
        assert.ok(parts.length > 2)
        const root = scene.children.find((o) => o.position.x === x && o.position.z === -3)
        const v = new Vector3()
        let max = 0,
            count = 0
        root.traverseVisible((mesh) => {
            if (!mesh.isMesh || mesh.material.transparent) return
            const a = mesh.geometry.attributes.position
            for (let i = 0; i < a.count; i++) {
                v.fromBufferAttribute(a, i).applyMatrix4(mesh.matrixWorld)
                count++
                const gap = Math.min(...parts.map((b) => Math.max(0, Math.abs(v.x - b.x) - b.w / 2, Math.abs(v.z - b.z) - b.d / 2, b.y - v.y, v.y - b.y - b.h)))
                max = Math.max(max, gap)
            }
        })
        assert.ok(count > 1000)
        assert.ok(max < (name === "cage" ? 0.075 : 0.05), name + " overhang " + max)
    }
})
test("locomotive, chimney, tender and closed chest block standing and sliding", () => {
    for (const z of [-4.02, -3.9, -3.42, -3, -2.61, -2.13, -1.92]) {
        for (const height of [0.16, 0.3, 1.8]) assert.equal(game.blocked(4, 0, z, 0.12, height), true)
    }
    for (const [x, y, z] of [
        [4, 0.81, -3.91],
        [4, 0.96, -3],
        [4, 0.41, -2.19],
        [-4, 0.88, -3],
        [-4, 0.05, -3],
        [-5.12, 1.54, -1.47],
        [5.25, 1.35, -0.88],
    ]) {
        assert.equal(game.blocked(x, y, z, 0.11, 0.15), true)
    }
    for (let i = 0; i < 9; i++) assert.equal(game.blocked(-4 + (i - 4) * 0.1, 0.3, -2.35, 0.12, 0.3), false)
    assert.equal(game.blocked(4, 0.85, -3.75, 0.01, 0.03), false)
    assert.equal(game.blocked(4, 0.6, -2.25, 0.12, 0.3), false)
})
test("movement gates respect toy slide, standing and kid height", () => {
    assert.equal(game.blocked(2, 0, -5.4, 0.12, 0.16), false)
    assert.equal(game.blocked(2, 0, -5.4, 0.12, 0.3), true)
    assert.equal(game.blocked(4, 0, -6, 0.12, 0.3), false)
    assert.equal(game.blocked(4, 0, -6, 0.24, 1.8), true)
    assert.equal(game.blocked(-2.56, 0, -5.62, 0.12, 0.3), false)
    for (const x of [-3.23, -1.89]) assert.equal(game.blocked(x, 0.96, -5.62, 0.12, 0.3), true)
    assert.equal(game.blocked(-1.89, 1.67, -5.62, 0.12, 0.3), false)
    assert.equal(game.blocked(-3.23, 2.48, -5.62, 0.12, 0.3), false)
})
test("main Forma volumes have solid cores except for flat and flexible details", () => {
    const pack = read("./forma.config.json").maps[0].world
    const world = read("../../worlds/" + pack.id + "." + pack.revision + ".json")
    const omissions = []
    for (const {
        id,
        position: [x, y, z],
        size: [w, h, d],
    } of world.blocks) {
        if (Math.min(w, h, d) < 0.15 || y + h < 0.1 || y >= 4.8 || Math.abs(x) >= 9 || Math.abs(z) >= 8) continue
        if (!game.blocked(x, y + h / 2 - 0.06, z, 0.06, 0.12)) omissions.push(id)
    }
    assert.deepEqual(omissions, [])
})
import { exportRail, rail } from "./room-rail.mjs"
import { getTrain } from "./train.js"
test("moving train template roundtrips through Forma without a stationary duplicate", () => {
    const exported = exportRail(read("./bedroom/colliders.json").colliders, read("./bedroom/markers.json").markers)
    assert.deepEqual(exported, rail)
    assert.deepEqual(read("./rail-data.json"), rail)
    assert.ok(!boxes.some((b) => b.dynamic === "orbiter"))
})
test("both running rails and all moving collision volumes clear fixed obstacles for the entire loop", () => {
    const period = (2 * Math.PI * rail.radius) / rail.speed
    let clearance = Infinity
    for (let i = 0; i < 720; i++) {
        const p = getTrain((period * i) / 720)
        assert.ok(Math.abs(Math.hypot(p.x - rail.x, p.z - rail.z) - rail.radius) < 1e-6)
        for (const b of boxes) {
            if (b.y > rail.y + 0.47) continue
            const gap = Math.hypot(Math.max(0, Math.abs(b.x - p.x) - b.w / 2), Math.max(0, Math.abs(b.z - p.z) - b.d / 2))
            clearance = Math.min(clearance, gap)
        }
    }
    // The engine travels tangentially. The outside corners sweep the largest radius.
    const shell = Math.max(...rail.boxes.map((b) => Math.hypot(rail.radius + Math.abs(b.x) + b.w / 2, Math.abs(b.z) + b.d / 2) - rail.radius))
    assert.ok(clearance > shell + 0.3, "conservative track clearance " + (clearance - shell))
    const pin = read("./forma.config.json").maps[0].world
    const world = read("../../worlds/" + pin.id + "." + pin.revision + ".json")
    const runs = world.blocks.filter((b) => b.id.startsWith("railway-") && b.size[0] === 0.034)
    assert.equal(runs.length, 144)
    for (const {
        position: [x, y, z],
        size,
    } of runs) {
        const r = Math.hypot(x - rail.x, z - rail.z)
        assert.ok(Math.abs(Math.abs(r - rail.radius) - rail.gauge / 2) < 0.00001)
        assert.ok(Math.abs(y + size[1] - rail.y) < 0.00001)
    }
})
