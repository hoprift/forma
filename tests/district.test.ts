import { test } from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { call } from "../src/agents/ops"
import { district, teamArena, vault } from "../src/worlds/district"
import { validateWorld } from "../src/worlds/analyze"
import { worldPack } from "../src/worlds/export"
import { parkour } from "../src/worlds/parkour"
import { loadKern } from "../src/worlds/play"

const base = { name: "Trial district", id: "generated_trial", seed: 42 }
const pack = { reproducible: true, entries: [], approved: () => undefined }

test("district buildings have editable interiors and reachable street objectives", async () => {
    const options = { ...base, columns: 2, rows: 1, floors: 3, style: "industrial" as const }
    const { world, legs } = district(options)
    assert.equal(world.buildings.length, 2)
    assert.ok(world.rooms.length > 2 && world.props.length > 0)
    assert.equal(legs.length, 2)
    assert.deepEqual(validateWorld(world).warnings, [])
    const first = await worldPack(world, pack)
    assert.deepEqual(first.files.map((f) => f.name).includes("navmesh.json"), true)
    assert.deepEqual(first.manifest.hashes, (await worldPack(district(options).world, pack)).manifest.hashes)
})
test("vault exit is reachable and the last room opens outside", () => {
    for (const seed of [1, 42, 3921]) {
        const { world, legs } = vault({ ...base, seed })
        assert.ok(legs[0].meters > 20)
        assert.deepEqual(validateWorld(world).warnings, [])
    }
})
test("arena measures opponents rather than allied spawn sightlines", () => {
    for (const lanes of [3, 5] as const)
        for (const teamSize of [1, 4]) {
            const { bots, gap, warnings } = teamArena({ ...base, lanes, teamSize })
            assert.equal(bots.length, 2 * teamSize)
            assert.ok(gap <= 1)
            assert.ok(bots.every((b) => b.firstContact !== 0 && b.seconds))
            assert.deepEqual(warnings, [])
        }
})
test("Kern reaches every parkour landing in order on all difficulty levels", async () => {
    const wasm = new URL(import.meta.resolve("@kern/runtime/wasm"))
    const start = await loadKern(new URL(".", wasm).href, await readFile(wasm))
    for (const difficulty of ["easy", "normal", "hard"] as const) {
        const { world, landings } = parkour({ ...base, difficulty, jumps: 32 }, start)
        assert.deepEqual(validateWorld(world).warnings, [])
        assert.equal(landings.length, 32)
        assert.ok(landings.every((t, i) => t > (landings[i - 1] ?? 0)))
        assert.equal(world.markers.at(-1)?.kind, "goal")
    }
})
test("all six generators are registered and validate without library writes", async () => {
    for (const op of ["world_parkour", "world_race", "world_island", "world_district", "world_vault", "world_arena"]) {
        const result = (await call(op, { ...base, dryRun: true })) as {
            dryRun: boolean
            check: { errors: number; warnings: number }
        }
        assert.equal(result.dryRun, true)
        assert.equal(result.check.errors, 0, op)
        assert.equal(result.check.warnings, 0, op)
    }
})
