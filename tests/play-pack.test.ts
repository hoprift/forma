import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { loadKern, implicitFloor } from "../src/worlds/play"
import { worldPack } from "../src/worlds/export"
import { checkPackage } from "../src/worlds/verify"
import { emptyWorld, parseWorld, type Vec3 } from "../src/worlds/schema"
import { compile } from "../src/worlds/kit"
import { workshop } from "../src/worlds/workshop"

test(
    "Riptide preview reproduces implicit floor without changing static world data",
    { skip: !fs.existsSync("public/kern-sdk/index.js") },
    async () => {
        const start = await loadKern(new URL("../public/kern-sdk/", import.meta.url).href, fs.readFileSync("public/kern-sdk/engine_wasm_bg.wasm"))
        for (const name of ["sh-hafen.2", "sh-frostwerk.5", "sh-momiji.4"]) {
            const w = parseWorld(JSON.parse(fs.readFileSync(path.join("worlds", name + ".json"), "utf8")))
            const original = JSON.stringify(w)
            const c = compile(w)
            const before = c.colliders.length
            assert.ok(implicitFloor(w))
            const spawn: Vec3 = w.markers.find((m) => m.kind === "spawn")?.position ?? [3, 0, 7]
            const sim = start(w, c, spawn)
            try {
                // More than one second in free fall would put the actor well below the floor.
                for (let i = 0; i < 90; i++) {
                    const [x, y, z] = sim.step(1 / 60, 0, -1, false, false)
                    assert.ok([x, y, z].every(Number.isFinite) && y >= -0.01, name + " fell through at tick " + i + " (y=" + y + ")")
                }
                sim.reset()
                assert.ok(Math.abs(sim.step(0, 0, 0, false, false)[2] - spawn[2]) < 0.001)
            } finally {
                sim.dispose()
            }
            assert.equal(c.colliders.length, before)
            assert.equal(JSON.stringify(w), original)
        }
        const other = emptyWorld()
        other.ground.visible = false
        assert.equal(implicitFloor(other), false)
    }
)

test("Reopened workshop preserves nested transforms, editable recipe, path and byte-identical Kern pack", async () => {
    const pathStep = {
        op: "spline",
        name: "wall",
        points: [
            [0, 0, 2],
            [2, 0, 4],
            [4, 0, 2],
        ],
        spacing: 1,
        height: 1,
        width: 0.2,
        closed: false,
        material: "oak",
    }
    const w = workshop(emptyWorld("Pack", "round-trip"), [
        { op: "material", name: "oak", item: { color: "#9f7652" } },
        { op: "define", name: "seat", parts: [{ at: [1, 0, 0], content: { type: "kit", kit: "chair", material: "oak" } }] },
        { op: "define", name: "group", parts: [{ at: [2, 0, 0], content: { type: "recipe", name: "seat" } }] },
        { op: "place", name: "group", position: [4, 0, 0], yaw: Math.PI / 2 },
        { op: "light", item: { id: "fill", kind: "point" } },
        pathStep,
        { op: "edit", edits: [{ op: "add", coll: "markers", item: { kind: "spawn", position: [0, 0, 0] } }] },
    ])
    w.revision = 1
    const reopened = parseWorld(JSON.parse(JSON.stringify(w)))
    const cfg = { entries: [], approved: () => undefined, kern: true, reproducible: true }
    const exportPack = async (world: typeof w) => {
        const { files } = await worldPack(world, cfg)
        const byName = new Map(files.map((f) => [f.name, f.data]))
        checkPackage((name) => byName.get(name))
        return byName
    }
    const pack = await exportPack(w)
    assert.deepEqual(await exportPack(reopened), pack)
    const c = compile(reopened).colliders.find((b) => b.src === w.props[0].id)!
    assert.ok(Math.abs(c.c[0] - 4) < 0.001 && Math.abs(c.c[2] + 3) < 0.001)
    const rebuilt = workshop(reopened, [
        { ...pathStep, spacing: 0.5 },
        { op: "place", name: "group", position: [-2, 0, 0] },
    ])
    assert.ok(rebuilt.blocks.length > w.blocks.length)
    assert.equal(rebuilt.props.length, 2)
    await exportPack(rebuilt)
})
