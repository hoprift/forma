import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { call } from "../src/agents/ops"
import { workshop, intersections } from "../src/worlds/workshop"
import { parseWorld, emptyWorld } from "../src/worlds/schema"
import { compile } from "../src/worlds/kit"
import { loadKern } from "../src/worlds/play"
import { save, get } from "../src/worlds/store"

const blank = () => emptyWorld("Workshop", "workshop")
const define = { op: "define", name: "chair", parts: [{ content: { type: "kit", kit: "chair" } }] }
const nested = { op: "define", name: "pair", parts: [-1, 1].map((x) => ({ at: [x, 0, 0], content: { type: "recipe", name: "chair" } })) }
test("Nested recipes expand to editable groups. Scatter is repeatable and has no partial writes", () => {
    const w = workshop(blank(), [define, nested])
    const scatter = { op: "scatter", name: "pair", seed: 15, radius: 20, count: 10, spacing: 4 }
    const r = workshop(w, [scatter])
    assert.equal(r.groups.length, 30)
    assert.equal(r.props.length, 20)
    assert.deepEqual(parseWorld(JSON.parse(JSON.stringify(r))), JSON.parse(JSON.stringify(workshop(w, [scatter]))))
    assert.throws(() => workshop(w, [{ ...scatter, radius: 1 }]), /too small/)
    assert.throws(() => workshop(w, [{ ...nested, name: "chair" }]), /Circular/)
    assert.equal(w.groups.length, 0)
})
test("Spline rebuild, face contacts, penetration and socket snapping", () => {
    const a = {
        op: "spline",
        name: "path",
        points: [
            [0, 0, 0],
            [4, 0, 0],
        ],
        spacing: 1,
        height: 1,
        width: 0.3,
        material: "wood",
        closed: false,
    }
    const w = workshop(blank(), [a])
    assert.equal(w.blocks.length, 4)
    assert.equal(intersections(w).length, 0)
    const r = workshop(w, [{ ...a, spacing: 2 }])
    assert.equal(r.blocks.length, 2)
    r.blocks[1].position[0] -= 0.12
    assert.equal(intersections(r).length, 1)
    const fixed = workshop(r, [{ op: "snap", id: r.blocks[1].id }])
    assert.equal(intersections(fixed).length, 0)
    const m = { op: "module", kind: "wall", size: [3, 3, 0.2] }
    const pair = workshop(blank(), [m, { ...m, position: [3.1, 0, 0] }])
    assert.equal(pair.modules[1].position[0], 3)
})
test("Editable building, palette and lighting compile", () => {
    const r = workshop(blank(), [
        { op: "building", type: "house", width: 12, depth: 10, floors: 2, facade: "oak", roof: "gable", furnish: true },
        { op: "material", name: "oak", item: { color: "#b27445" } },
        { op: "light", item: { id: "fill", kind: "point" } },
    ])
    assert.ok(r.rooms.length > 1 && r.props.length && r.lights.length && compile(r).colliders.length)
    assert.equal(r.materials.oak.color, "#b27445")
})
test("Memory and macros enforce revisions. Delta includes exits from the spatial context", async () => {
    const old = process.env.FORMA_WORLDS
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-workshop-"))
    process.env.FORMA_WORLDS = tmp
    try {
        const w = save(blank(), 0)
        const memory = { key: "seats", expected: 0, macro: [define, nested, { op: "place", name: "pair" }] }
        await call("agent_memory", memory)
        await assert.rejects(call("agent_memory", memory))
        const run = { id: w.id, expectedRevision: 1, macro: "seats" }
        const named = (await call("world_macro", {
            id: w.id,
            expectedRevision: 1,
            dryRun: true,
            steps: [{ op: "match", query: "Sole Scooter", position: [0, 0, 0] }],
        })) as { matches: string[] }
        assert.equal(named.matches[0].split("@")[0], "97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed")
        await assert.rejects(
            call("world_macro", { id: w.id, expectedRevision: 1, steps: [{ op: "match", query: "not-in-library-zz", position: [0, 0, 0] }] })
        )
        await call("world_macro", { ...run, dryRun: true })
        assert.equal(get(w.id).revision, 1)
        await call("world_macro", run)
        await assert.rejects(call("world_macro", run))
        const q = { id: w.id, q: "chair", center: [0, 0], radius: 3 }
        const result = (await call("world_context", { ...q, since: 1 })) as { rows: string[][] }
        assert.equal(result.rows.filter((x) => x[1].startsWith("props:")).length, 2)
        const v = get(w.id)
        v.groups[0].position[0] = 50
        save(v, 2)
        const after = (await call("world_context", { ...q, since: 2 })) as { rows: string[][] }
        assert.equal(after.rows.filter((x) => x[0] === "-" && x[1].startsWith("props:")).length, 2)
    } finally {
        if (old === undefined) delete process.env.FORMA_WORLDS
        else process.env.FORMA_WORLDS = old
        fs.rmSync(tmp, { recursive: true, force: true })
    }
})
test("Kern WASM character respects walls, pause and respawn", { skip: !fs.existsSync("public/kern-sdk/index.js") }, async () => {
    const start = await loadKern(new URL("../public/kern-sdk/", import.meta.url).href, fs.readFileSync("public/kern-sdk/engine_wasm_bg.wasm"))
    const w = workshop(blank(), [{ op: "module", kind: "wall", size: [6, 3, 0.2], position: [0, 0, -2] }])
    const sim = start(w, compile(w), [0, 0, 0])
    try {
        const step = () => sim.step(1 / 60, 0, -1, false, false)
        for (let i = 0; i < 80; i++) step()
        const p = step()
        assert.ok(p[2] < -1 && p[2] > -2)
        sim.paused = true
        assert.deepEqual(step(), p)
        sim.reset()
        assert.equal(step()[2], 0)
    } finally {
        sim.dispose()
    }
    const car = start(w, compile(w), [0, 0, 0], undefined, true)
    try {
        for (let i = 0; i < 60; i++) car.step(1 / 60, 0, 1, false, false)
        assert.ok(car.step(0, 0, 0, false, false)[2] > 1)
        car.reset()
        assert.equal(car.step(0, 0, 0, false, false)[2], 0)
    } finally {
        car.dispose()
    }
})
