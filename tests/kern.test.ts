import assert from "node:assert/strict"
import test from "node:test"
import { emptyWorld, applyWorldEdits } from "../src/worlds/schema"
import { worldPack, type PackFile } from "../src/worlds/export"

const opts = { kern: true, entries: [], approved: () => undefined }
const read = (files: PackFile[], name: string) => JSON.parse(new TextDecoder().decode(files.find((f) => f.name === name)!.data))
const base = emptyWorld("Kern", "kern_test")
test("Kern transforms, radii, shear and reproducible files", async () => {
    const w = applyWorldEdits(base, [
        { op: "add", coll: "groups", item: { id: "grp", position: [1, 0, 0], scale: [2, 3, 2] } },
        ...["box", "sphere", "capsule", "cylinder"].map((shape) => ({
            op: "add" as const,
            coll: "colliders" as const,
            item: { shape, id: shape, parent: "grp", position: [1, 1, 1], size: [1, 4, 1], scale: 2 },
        })),
        { op: "add", coll: "colliders", item: { shape: "box", id: "col1", parent: "grp", rotation: [0.5, 0, 0], position: [0, 0, 0], size: [1, 1, 1] } },
    ])
    const { files } = await worldPack(w, opts)
    assert.deepEqual(files, (await worldPack(w, opts)).files)
    const [, box, sphere, capsule, cylinder, hull] = read(files, "colliders.json").colliders
    assert.deepEqual(box.c, [3, 3, 2])
    assert.deepEqual(box.s, [4, 24, 4])
    assert.deepEqual(sphere.s, [6, 6, 6])
    assert.deepEqual(capsule.s, [4, 24, 4])
    assert.deepEqual(cylinder.s, box.s)
    assert.equal(hull.points.length, 8)
    await assert.rejects(worldPack(w, { ...opts, previousChunks: {} }), /complete/)
})
test("marker identity and scalar metadata survive edits, zones use feet", async () => {
    const w = applyWorldEdits(
        base,
        ["spawn", "checkpoint", "goal", "trigger"].map((kind) => ({
            op: "add",
            coll: "markers",
            item: { id: kind, kind, position: [1, 2, 3], yaw: 1, data: { team: "red", index: 2, active: true } },
        }))
    )
    const { files } = await worldPack(applyWorldEdits(w, [{ op: "update", coll: "markers", id: "checkpoint", patch: { id: "other", size: [4, 6, 2] } }]), opts)
    const markers = read(files, "markers.json").markers
    assert.deepEqual(markers[1].data, w.markers[1].data)
    const zones = read(files, "colliders.json").colliders.filter((c: { trigger: boolean }) => c.trigger)
    assert.deepEqual(
        zones.map((c: { id: string }) => c.id),
        ["checkpoint", "goal", "trigger"]
    )
    assert.deepEqual(zones[0].c, [1, 5, 3])
    assert.equal(zones[0].yaw, 1)
})
import { TerrainState } from "../src/terrain/compose"
import { TileStore } from "../src/terrain/tiles"
import { runTerrainEdit } from "../src/terrain/edits"
test("navigation references solid geometry, excludes triggers and preserves terrain holes", async () => {
    const w = applyWorldEdits(base, [
        { op: "set_settings", settings: { navigation: { ground: "both" } } },
        { op: "add", coll: "markers", item: { id: "zone", kind: "trigger", position: [0, 0, 0] } },
        { op: "add", coll: "colliders", item: { id: "wall", position: [0, 0, 0], size: [1, 2, 3] } },
    ])
    const nav = read((await worldPack(w, opts)).files, "nav.json")
    assert.deepEqual(nav.nodes, ["outside"])
    assert.deepEqual(nav.walkable, ["col1"])
    assert.deepEqual(nav.drivable, nav.walkable)
    assert.deepEqual(nav.obstacles, ["wall"])
    const terrain = new TerrainState(new TileStore())
    const flat = runTerrainEdit(base, "terrain_generate", { size: 64, cell: 1, chunk: 16, seed: 41, preset: "flat", water: false }, terrain).world
    const road = runTerrainEdit(
        flat,
        "terrain_road",
        {
            kind: "asphalt",
            points: [
                [-20, 0],
                [20, 0],
            ],
        },
        terrain
    ).world
    const hole = runTerrainEdit(road, "terrain_sculpt", { tool: "hole", at: [4, 4], radius: 3, strength: 1 }, terrain).world
    const { files } = await worldPack(hole, { ...opts, terrain })
    const { colliders } = read(files, "colliders.json")
    assert.equal(read(files, "nav.json").corridors.roads[0].drivable, true)
    assert.equal(read(files, "surfaces.json").roads[0].surface, "asphalt")
    assert.equal(read(files, "manifest.json").colliders.count, 0)
    assert.equal(colliders.length, 1)
    assert.equal(colliders[0].holes, "terrain/holes.bin")
    assert.equal(read(files, "nav.json").terrain.nx, 65)
})
test("surface coefficients are optional, nonnegative and profile-specific", async () => {
    const w = applyWorldEdits(base, [
        { op: "set_settings", settings: { surfaces: { grass: { friction: 0, rollingResistance: 0.03 } } } },
        { op: "add", coll: "colliders", item: { id: "road", position: [0, 0, 0], size: [3, 1, 4], surface: "asphalt" } },
    ])
    const s = read((await worldPack(w, opts)).files, "surfaces.json")
    assert.deepEqual(
        s.materials.find((m: { id: string }) => m.id === "grass"),
        { id: "grass", friction: 0, rollingResistance: 0.03 }
    )
    assert.deepEqual(s.colliders, [
        { id: "col1", surface: "grass" },
        { id: "road", surface: "asphalt" },
    ])
    assert.throws(() => applyWorldEdits(w, [{ op: "set_settings", settings: { surfaces: { grass: { friction: -1 } } } }]))
    assert.ok(!(await worldPack(w, { ...opts, kern: false })).files.some((f) => f.name === "surfaces.json"))
})
import fs from "node:fs"
import path from "node:path"
import os from "node:os"
import { sha256 } from "../src/worlds/export"
import { verifyPackDir } from "../src/agents/import-ops"

test("disk verification rejects corrupt bytes, rehashed geometry and dangling references", async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-kern-"))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    const { files } = await worldPack(base, opts)
    for (const f of files) fs.writeFileSync(path.join(dir, f.name), f.data)
    assert.equal(verifyPackDir(dir).ok, true)
    const manifest = read(files, "manifest.json")
    const write = (name: string, obj: unknown) => fs.writeFileSync(path.join(dir, name), JSON.stringify(obj))
    const shapes = read(files, "colliders.json")
    shapes.colliders[0].s[0] = -1
    write("colliders.json", shapes)
    assert.match(verifyPackDir(dir).errors[0], /Hash mismatch/)
    manifest.hashes["colliders.json"] = await sha256(fs.readFileSync(path.join(dir, "colliders.json")))
    write("manifest.json", manifest)
    assert.match(verifyPackDir(dir).errors[0], /dimensions/)
    for (const f of files) fs.writeFileSync(path.join(dir, f.name), f.data)
    const nav = read(files, "nav.json")
    nav.obstacles.push("missing")
    write("nav.json", nav)
    const m = read(files, "manifest.json")
    m.hashes["nav.json"] = await sha256(fs.readFileSync(path.join(dir, "nav.json")))
    write("manifest.json", m)
    assert.match(verifyPackDir(dir).errors[0], /navigation/)
    m.version = 99
    write("manifest.json", m)
    assert.match(verifyPackDir(dir).errors[0], /version/)
    fs.writeFileSync(path.join(dir, "manifest.json"), "{")
    assert.equal(verifyPackDir(dir).ok, false)
})
test("Kern rejects invalid references, ID collisions and zero rotations before writing", async () => {
    for (const item of [
        { kind: "goal", id: "a", room: "missing" },
        { kind: "goal", id: "b" },
    ]) {
        const w = applyWorldEdits(base, [{ op: "add", coll: "markers", item: { ...item, position: [0, 0, 0] } }])
        if (item.id === "b") w.markers.push(w.markers[0])
        await assert.rejects(worldPack(w, opts), /room|duplicate/)
    }
    const w = applyWorldEdits(base, [{ op: "add", coll: "blocks", item: { id: "block", position: [0, 0, 0], size: [1, 1, 1], quaternion: [0, 0, 0, 0] } }])
    await assert.rejects(worldPack(w, opts), /quaternion/)
})
import { packZip } from "../src/worlds/export"

test("grouped stairs link world-space endpoints and reproducible ZIP uses fixed calendar fields", async () => {
    const w = applyWorldEdits(base, [
        { op: "add", coll: "rooms", item: { id: "lower", min: [8, 0], size: [4, 4], y: 0 } },
        { op: "add", coll: "rooms", item: { id: "upper", min: [8, -4], size: [4, 4], y: 3, level: 1 } },
        { op: "add", coll: "groups", item: { id: "building", position: [10, 0, 0], scale: [1, 1.5, 1] } },
        { op: "add", coll: "blocks", item: { id: "flight", parent: "building", shape: "stairs", position: [0, 0, 0], size: [1, 2, 4] } },
        { op: "add", coll: "blocks", item: { id: "wedge", shape: "ramp", position: [0, 0, 0], rotation: [Math.PI / 2, 0, 0], size: [1, 2, 4] } },
    ])
    const { files } = await worldPack(w, opts)
    const nav = read(files, "nav.json")
    assert.deepEqual(
        nav.edges.find((e: { via: string }) => e.via === "flight"),
        { a: "lower", b: "upper", via: "flight", kind: "stairs", at: [10, 0, 0] }
    )
    const colliders = read(files, "colliders.json").colliders
    const stairs = colliders.find((c: { src: string }) => c.src === "flight")
    assert.deepEqual(stairs.points[2], [9.5, 3, -2])
    const wedge = colliders.find((c: { src: string }) => c.src === "wedge")
    assert.ok(Math.abs(wedge.points[2][2] - 2) < 1e-6)
    const zip = packZip(files)
    assert.equal(new DataView(zip.buffer, zip.byteOffset).getUint16(12, true), (20 << 9) + 33)
})
