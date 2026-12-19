import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { layoutSchema } from "../src/studio/world"
import { fixture, lampId } from "../tools/studio-targets"
import { localIslands } from "../tools/studio-local"

const layout = layoutSchema.parse({
    name: "Meadow",
    ground: "Grass",
    road: false,
    markers: [-24, -12, 0, 20].map((x) => ({ x, z: 0 })),
    items: [],
})

test("Studio limits the editable area, goal counts, palette and item count", () => {
    const wall = { kind: "wall", x: 1, z: 9, scale: 1, angle: 90, solid: true }
    for (const invalid of [
        { items: [{ ...wall, kind: "external" }] },
        { items: [{ ...wall, x: 29 }] },
        { items: [{ ...wall, scale: -1 }] },
        { items: Array(97).fill(wall) },
        { markers: layout.markers.slice(0, 1) },
        { target: 4 },
        { paths: [{ kind: "dirt", width: 1, points: [] }] },
        { items: [{ ...wall, kind: "asset" }] },
        { markers: layout.markers.map(() => ({ x: 0, z: 0 })) },
        { ground: "unknown" },
        { files: {} },
    ])
        assert.equal(layoutSchema.safeParse({ ...layout, ...invalid }).success, false)
})

test("Studio world editor exports an empty field and preserves the original through edits", async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-world-"))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    const request = localIslands(dir)
    const session = { project: crypto.randomUUID(), key: crypto.randomUUID() }
    const first = await request({ ...session, action: "create", layout })
    const edit = {
        ...session,
        action: "edit",
        base: 1,
        revision: 1,
        layout: {
            ...layout,
            ground: "Sand",
            items: [{ kind: "wall", x: 3, z: 9, scale: 1.5, angle: 90, solid: true }],
        },
    }
    const second = await request(edit)
    assert.equal(second.pin.world.revision, 2)
    assert.notEqual(first.pin.sourceHash, second.pin.sourceHash)
    await assert.rejects(request(edit), /conflict/i)
    const read = { ...session, action: "read", world: "studio", revision: 1 }
    await assert.rejects(request({ ...read, key: crypto.randomUUID() }), /unavailable/i)
    const old = await localIslands(dir)(read)
    assert.deepEqual(old.pin, first.pin)
    const saved = await request({ ...read, revision: 2 })
    assert.ok("files" in saved && saved.files)
    const world = JSON.parse(Buffer.from(saved.files["world.json"], "base64").toString("utf8"))
    assert.deepEqual(
        world.blocks[0].size.map((v: number) => Math.round(v * 1000)),
        [6000, 1800, 825]
    )
    assert.equal(world.materials.valley.color, "#f3c477")
    assert.equal(world.blocks[0].collider, "auto")
})

test("custom dimensions, sculpted basin, roads, water, variable goals and archived Forma models", async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-copper-"))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    const { a } = fixture(dir)
    const run = localIslands(dir, a.shared)
    const session = { project: crypto.randomUUID(), key: crypto.randomUUID() }
    const layout = {
        name: "Copper Bend",
        width: 80,
        depth: 48,
        ground: "Sand",
        ordered: false,
        target: 4,
        road: false,
        water: -1,
        strokes: [
            { x: 0, z: -13, radius: 10, height: -5 },
            { x: 20, z: 14, radius: 10, height: 7 },
            { x: -21, z: -13, radius: 9, height: 8 },
        ],
        paths: [
            {
                kind: "asphalt",
                width: 6,
                points: [
                    { x: -36, z: 0 },
                    { x: 22, z: 0 },
                    { x: 32, z: -9 },
                    { x: 32, z: -18 },
                ],
            },
            {
                kind: "footpath",
                width: 2,
                points: [
                    { x: -16, z: 10 },
                    { x: 1, z: 7 },
                    { x: 13, z: 13 },
                ],
            },
        ],
        markers: [
            { x: -30, z: 0 },
            { x: -18, z: 0 },
            { x: -5, z: 0 },
            { x: 9, z: 0 },
            { x: 21, z: 0 },
        ],
        items: [{ kind: "asset", x: 7, z: 6, angle: 0, scale: 1, solid: true, asset: { name: "Lantern", id: lampId, revision: 1 } }],
    }
    const pin = (await run({ ...session, action: "create", layout })).pin
    const asset = layout.items[0].asset
    assert.equal(pin.assets[asset.id], asset.revision)
    const read = await run({ ...session, action: "read", world: "studio", revision: 1 })
    assert.ok(read.files)
    const file = (name: string) => JSON.parse(Buffer.from(read.files![name], "base64").toString("utf8"))
    const world = file("world.json")
    assert.equal(world.markers.length, 5)
    assert.equal(world.colliders[0].size[0], 80)
    assert.equal(world.terrain.water.sea.level, -1)
    assert.equal(world.props[0].ref.mode, "pinned")
    assert.deepEqual(
        file("terrain/roads.json").roads.map((r: { kind: string }) => r.kind),
        ["asphalt", "footpath"]
    )
    const update = { ...session, action: "edit", base: 1, revision: 1 }
    const bad = structuredClone(layout)
    bad.items[0].asset.revision = 999999
    await assert.rejects(run({ ...update, layout: bad }))
    fs.unlinkSync(path.join(a.shared, "meta", lampId + ".json"))
    const next = await run({ ...update, layout: { ...layout, water: -2, ordered: true, target: 2 } })
    assert.equal(next.pin.world.revision, 2)
    assert.notEqual(next.pin.sourceHash, pin.sourceHash)
    assert.deepEqual((await localIslands(dir, a.shared)({ ...session, action: "read", world: "studio", revision: 1 })).pin, pin)
})
