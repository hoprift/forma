/**
 * Forma 0.9.0: forma.world format, kit compiler, generators, validation, sockets, region edits, world ops and GLB export.
 * Store tests run in an isolated FORMA_WORLDS temp folder; the real worlds folder is never written.
 */
import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { parseWorld, emptyWorld, applyWorldEdits, WORLD_FORMAT, type World } from "../src/worlds/schema"
import { compile, subtract, solidTriangles } from "../src/worlds/kit"
import { createWorld, generate, addRoom, addBuilding, connect, furnish, GENERATE_TEMPLATES } from "../src/worlds/generate"
import { validateWorld, navGraph, reachable, outline, regionKeys, slice } from "../src/worlds/analyze"
import { snapModule } from "../src/worlds/sockets"
import { worldGlb } from "../src/worlds/export"
import { worldOps } from "../src/agents/world-ops"

const codes = (issues: { code: string }[]) => issues.map((i) => i.code)

test("schema: defaults, edits and immutability", () => {
    const w = emptyWorld("Test", "world_test")
    assert.equal(w.format, WORLD_FORMAT)
    assert.equal(w.settings.grid, 0.5)
    assert.equal(w.settings.player.height, 1.8)
    const next = applyWorldEdits(w, [
        { op: "add", coll: "rooms", item: { name: "A", fn: "living", min: [0, 0], size: [4, 4] } },
        { op: "rename", name: "Renamed" },
    ])
    assert.equal(w.rooms.length, 0, "input stays untouched")
    assert.equal(next.rooms.length, 1)
    assert.equal(next.rooms[0].height, 2.8)
    assert.equal(next.name, "Renamed")
    const id = next.rooms[0].id
    assert.throws(() => applyWorldEdits(next, [{ op: "add", coll: "rooms", item: { id, min: [9, 9], size: [2, 2] } }]), /already used/)
    assert.throws(() => applyWorldEdits(next, [{ op: "update", coll: "rooms", id: "nope", patch: {} }]), /Unknown/)
    // Props need exactly one of kit / ref
    assert.throws(() => parseWorld({ ...next, props: [{ id: "p1", position: [0, 0, 0] }] }))
    // Removing a building removes its rooms
    const b = addBuilding(next, { type: "house", min: [20, 0], size: [10, 8], storeys: 1 }).world
    const bid = b.buildings[0].id
    assert.ok(b.rooms.some((r) => r.building === bid))
    const gone = applyWorldEdits(b, [{ op: "remove", coll: "buildings", id: bid }])
    assert.ok(!gone.rooms.some((r) => r.building === bid))
})

test("kit: rect subtraction, walls with openings and colliders", () => {
    const parts = subtract({ a0: 0, a1: 4, b0: 0, b1: 4 }, [{ a0: 1, a1: 2, b0: 1, b1: 2 }])
    const area = parts.reduce((s, r) => s + (r.a1 - r.a0) * (r.b1 - r.b0), 0)
    assert.ok(Math.abs(area - 15) < 1e-9)

    let w = addRoom(emptyWorld("K", "world_k"), { fn: "living", min: [0, 0], size: [5, 4], windows: "none", doors: [] }).world
    const room = w.rooms[0]
    const before = compile(w)
    w = applyWorldEdits(w, [{ op: "add_opening", room: room.id, opening: { side: "s", kind: "door", at: 2.5, width: 1, height: 2.1 } }])
    const after = compile(w)
    const walls = (c: typeof before) => c.solids.filter((s) => s.role === "wall")
    assert.ok(walls(after).length > walls(before).length, "door splits the wall")
    assert.ok(after.solids.some((s) => s.role === "frame"), "door gets a frame")
    assert.ok(after.colliders.length > 0)
    assert.ok(after.lights.length >= 1)
    assert.ok(after.solids.every((s) => s.s.every((v) => v > 0)), "no degenerate solids")
    assert.ok(solidTriangles(after.solids[0]) > 0)
})

test("generators: every template validates without errors", () => {
    for (const t of GENERATE_TEMPLATES) {
        const { world } = createWorld(t, "world_" + t, t, { seed: 7, count: 2 })
        const v = validateWorld(world)
        assert.deepEqual(codes(v.errors), [], t + ": " + JSON.stringify(v.errors.slice(0, 3)))
        assert.ok(v.stats.triangles > 0 && v.stats.triangles <= world.settings.budget.triangles, t)
        if (t !== "arena") assert.ok(world.rooms.length > 0, t)
        assert.ok(world.markers.some((m) => m.kind === "spawn"), t + " has a spawn")
    }
    // Deterministic for a given seed
    const a = createWorld("A", "world_a", "village", { seed: 3 }).world
    const b = createWorld("A", "world_a", "village", { seed: 3 }).world
    assert.deepEqual(a.rooms, b.rooms)
})

test("buildings: storeys, stairs and reachability", () => {
    const { world } = createWorld("House", "world_house", "house", { seed: 1, storeys: 2 })
    const levels = new Set(world.rooms.map((r) => r.level))
    assert.ok(levels.has(0) && levels.has(1))
    assert.ok(world.modules.some((m) => m.kind === "stairs"))
    const g = navGraph(world)
    const spawnRoom = world.rooms.find((r) => r.level === 0)!.id
    const reach = reachable(world, spawnRoom, g)
    for (const r of world.rooms) assert.ok(reach.has(r.id), "reachable: " + r.id)
    assert.ok(reach.has("outside"))
})

test("connect, furnish and validation issues", () => {
    let w = emptyWorld("C", "world_c")
    w = addRoom(w, { fn: "living", min: [0, 0], size: [5, 4], windows: "none", doors: [] }).world
    w = addRoom(w, { fn: "kitchen", attach: { to: w.rooms[0].id, side: "e", door: false }, size: [3, 4], windows: "none", doors: [] }).world
    const [a, b] = w.rooms
    // Unconnected second room is reported
    w = applyWorldEdits(w, [{ op: "add", coll: "markers", item: { kind: "spawn", position: [2.5, 0.15, 2] } }])
    assert.ok(codes(validateWorld(w).warnings).includes("UNREACHABLE"))
    const c = connect(w, { a: a.id, b: b.id })
    assert.ok(c.world.rooms.find((r) => r.id === a.id)!.openings.some((o) => o.kind === "door") || c.world.rooms.find((r) => r.id === b.id)!.openings.some((o) => o.kind === "door"))
    assert.ok(reachable(c.world, a.id).has(b.id))
    const f = furnish(c.world, [a.id, b.id], { seed: 2 })
    assert.ok(f.world.props.length > 2)
    const v = validateWorld(f.world)
    assert.deepEqual(codes(v.errors), [])
    assert.ok(!codes(v.warnings).includes("PROP_IN_WALL"))
    // Low door and steep stairs are caught
    const bad = applyWorldEdits(f.world, [
        { op: "add_opening", room: a.id, opening: { side: "w", kind: "door", at: 2, width: 0.9, height: 1.5 } },
        { op: "add", coll: "modules", item: { kind: "stairs", position: [10, 0, 10], size: [1, 3, 1.2] } },
    ])
    const all = codes([...validateWorld(bad).errors, ...validateWorld(bad).warnings])
    assert.ok(all.includes("DOOR_LOW"), all.join())
    assert.ok(all.includes("STAIRS_STEEP") || all.includes("STEP_HIGH"), all.join())
})

test("outline and region slicing stay compact", () => {
    const { world } = createWorld("Street", "world_street", "street", { seed: 4, count: 3 })
    const text = JSON.stringify(outline(world))
    assert.ok(text.length < JSON.stringify(world).length / 4, "outline is much smaller than the world")
    const first = world.buildings[0]
    const keys = regionKeys(world, { buildings: [first.id] })
    const part = slice(world, keys)
    assert.ok(part.rooms.length > 0 && part.rooms.every((r) => r.building === first.id))
    assert.ok(part.buildings.length === 1)
})

test("sockets: modules snap to neighbours, else to the grid", () => {
    let w = emptyWorld("S", "world_s")
    w = applyWorldEdits(w, [{ op: "add", coll: "modules", item: { id: "w1", kind: "wall", position: [0, 0, 0], size: [3, 3, 0.2] } }])
    const near = snapModule(w, { kind: "wall", position: [3.2, 0, 0.1], yaw: 0, size: [3, 3, 0.2] })
    assert.ok(near.socket, "snapped to a socket")
    assert.ok(Math.abs(near.position[0] - 3) < 1e-6 && Math.abs(near.position[2]) < 1e-6, JSON.stringify(near.position))
    const far = snapModule(w, { kind: "wall", position: [10.2, 0, 7.7], yaw: 0, size: [3, 3, 0.2] })
    assert.equal(far.socket, undefined)
    assert.deepEqual([far.position[0], far.position[2]], [10, 7.5])
})

test("export: world GLB round-trips with level/material extras", async () => {
    const { world } = createWorld("House", "world_glb", "house", { seed: 5, storeys: 2 })
    const buf = await worldGlb(world)
    const gltf = await new GLTFLoader().parseAsync(buf, "")
    const meshes: T.Mesh[] = []
    gltf.scene.traverse((o) => {
        if ((o as T.Mesh).isMesh) meshes.push(o as T.Mesh)
    })
    assert.ok(meshes.length > 3)
    const levels = new Set(meshes.map((m) => (m.userData as { level?: number }).level))
    assert.ok(levels.has(0) && levels.has(1), [...levels].join())
    assert.ok(meshes.every((m) => typeof m.userData.material === "string"))
    assert.ok(meshes.every((m) => !("faceSource" in m.userData) && !("sources" in m.userData)), "no picking tables in the GLB")
    let markers = 0
    gltf.scene.traverse((o) => {
        if (o.name.startsWith("marker")) markers++
    })
    assert.ok(markers >= 1)
})

test("ops: create, room, connect, validate and revision conflicts (isolated FORMA_WORLDS)", async () => {
    const prev = process.env.FORMA_WORLDS
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-worlds-"))
    process.env.FORMA_WORLDS = dir
    const run = async (name: string, input: unknown) => (await worldOps[name].run(worldOps[name].input.parse(input) as never)) as Record<string, any>
    try {
        const created = await run("world_create", { name: "Ops", template: "house", params: { seed: 2 } })
        const id = created.id as string
        assert.equal(created.revision, 1)
        assert.ok(fs.existsSync(path.join(dir, id + ".1.json")))
        const list = await run("world_list", {})
        assert.equal(list.worlds.length, 1)
        await assert.rejects(() => run("world_room", { id, expectedRevision: 1, fn: "storage", attach: { to: "missing", side: "e" }, size: [4, 6] }))
        const room = await run("world_room", { id, expectedRevision: 1, fn: "storage", min: [30, 0], size: [4, 6] })
        assert.equal(room.revision, 2)
        const shed = JSON.stringify(room.created).match(/r\d+/)?.[0]
        assert.ok(shed, JSON.stringify(room.created))
        const conn = await run("world_connect", { id, expectedRevision: 2, a: shed, b: "outside" })
        assert.equal(conn.revision, 3)
        const v = await run("world_validate", { id })
        assert.equal(v.ok, true, JSON.stringify(v.errors))
        await assert.rejects(() => run("world_furnish", { id, expectedRevision: 1 }), (e: { code?: string }) => e.code === "CONFLICT")
        const o = await run("world_outline", { id })
        assert.ok(JSON.stringify(o).length < 8000)
        assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith(id)).length, 3, "every write is a new immutable revision")
    } finally {
        if (prev === undefined) delete process.env.FORMA_WORLDS
        else process.env.FORMA_WORLDS = prev
        fs.rmSync(dir, { recursive: true, force: true })
    }
})

test("round trip: parseWorld accepts its own output", () => {
    const { world } = createWorld("Village", "world_v", "village", { seed: 9 })
    const again: World = parseWorld(JSON.parse(JSON.stringify(world)))
    assert.deepEqual(JSON.parse(JSON.stringify(again)), JSON.parse(JSON.stringify(world)))
    assert.ok(generate(again, "arena", { origin: [200, 0] }).world.blocks.length > again.blocks.length)
})
