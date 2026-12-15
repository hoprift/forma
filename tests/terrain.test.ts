import test from "node:test"
import assert from "node:assert/strict"
import { emptyWorld, parseWorld } from "../src/worlds/schema"
import { TerrainState } from "../src/terrain/compose"
import { TileStore } from "../src/terrain/tiles"
import { runTerrainEdit, importHeightmapEdit } from "../src/terrain/edits"
import { exportHeightmap } from "../src/terrain/maps"
import { terrainPack } from "../src/terrain/pack"
import { chunkGeometry, loadTerrain } from "../forma-terrain.js"
import { groundEdits } from "../src/terrain/placement"
import { TerrainScene } from "../src/terrain/scene"

function setup(preset = "flat") {
    const st = new TerrainState(new TileStore())
    const world = runTerrainEdit(emptyWorld("test"), "terrain_generate", { size: 64, cell: 1, chunk: 16, seed: 41, preset, water: false }, st).world
    return { st, world }
}
test("Terrain: deterministic seeds, falloff, undo/redo and serialized tiles", () => {
    const { st, world } = setup("rolling_hills")
    assert.deepEqual(st.heights, setup("rolling_hills").st.heights)
    const original = st.heights.slice()
    const next = runTerrainEdit(world, "terrain_sculpt", { tool: "raise", at: [-3, -2], radius: 7, strength: 1 }, st).world
    const peak = st.data.heightAt(-3, -2)
    assert(peak > original[30 * 65 + 29])
    assert.equal(st.data.heightAt(8, -2), original[30 * 65 + 40])
    st.update(world)
    assert.deepEqual(st.heights, original)
    st.update(parseWorld(JSON.parse(JSON.stringify(next))))
    assert.equal(st.data.heightAt(-3, -2), peak)
    const hidden = runTerrainEdit(next, "terrain_layer", { action: "update", layer: "sculpt", visible: false }, st).world
    assert.deepEqual(st.heights, original)
    assert.notDeepEqual(next, hidden)
})
test("Terrain: pinned area, material, ground links and heightmap round trip", () => {
    const { world, st } = setup()
    const plot = runTerrainEdit(world, "terrain_flatten", { at: [0, 0], height: 5, radius: 8, blend: 2 }, st).world
    assert.equal(st.data.heightAt(0, 0), 5)
    const painted = runTerrainEdit(plot, "terrain_paint", { material: "sand", at: [0, 0], radius: 4 }, st).world
    assert.equal(st.data.materialAt(0, 0).id, "sand")
    const withProp = parseWorld({ ...painted, props: [{ id: "pot1", ref: { asset: "pot" }, position: [0, 0, 0], ground: { offset: 1 } }] })
    assert.deepEqual(groundEdits(withProp, st)[0], { op: "update", coll: "props", id: "pot1", patch: { position: [0, 6, 0] } })
    for (const format of ["png", "raw"] as const) {
        const img = exportHeightmap(st, format)
        const copy = setup()
        importHeightmapEdit(copy.world, copy.st, img.bytes, { ...img, format })
        assert(st.heights.every((v, k) => Math.abs(v - copy.st.heights[k]) < 0.001))
    }
})
test("Terrain: adjacent chunks interpolate a common LOD edge", () => {
    const { st } = setup("rolling_hills")
    const fine = chunkGeometry(st.data, 0, 0, 16, 1, { e: 4 }, { style: "smooth" })
    const coarse = chunkGeometry(st.data, 1, 0, 16, 4, {}, { style: "smooth" })
    for (let j = 0; j < 16; j++) {
        const y = (k: number) => coarse.position[15 * k + 1]
        const k = Math.floor(j / 4)
        assert(Math.abs(fine.position[(17 * j + 16) * 3 + 1] - (y(k) + ((y(k + 1) - y(k)) * (j % 4)) / 4)) < 1e-4)
    }
})
test("Terrain: client side pre-composition invalidates visible buffers", () => {
    const scene = new TerrainScene(new TileStore())
    const lib = { entries: [], approved: () => undefined }
    try {
        const w = setup().world
        scene.setWorld(w, lib)
        const previous = scene.chunks
        const next = runTerrainEdit(w, "terrain_generate", { preset: "rolling_hills" }, scene.state).world
        assert(scene.setWorld(next, lib)?.all)
        assert.notEqual(scene.chunks, previous)
        const paint = runTerrainEdit(next, "terrain_paint", { at: [0, 0], radius: 6, material: "dirt" }, scene.state).world
        assert(scene.setWorld(paint, lib)?.materials.length)
    } finally {
        scene.dispose()
    }
})
test("Terrain: game load, patch hashes, holes and colliders", async () => {
    const { st, world } = setup("rolling_hills")
    const pack = await terrainPack(world, st, { glb: false })
    assert.equal(pack.colliders[0].shape, "heightfield")
    const runtime = await loadTerrain("terrain/", async (path) => {
        const f = pack.files.find((f) => f.name === path)
        assert(f, path)
        return new Response(f.data)
    })
    assert.equal(runtime.heightAt(3.2, -4.7), st.data.heightAt(3.2, -4.7))
    const previous = pack.manifest.chunks as Record<string, string>
    assert.equal((await terrainPack(world, st, { previous })).stats.changed, 0)
    const next = runTerrainEdit(world, "terrain_sculpt", { tool: "hole", at: [4, 4], radius: 3, strength: 1 }, st).world
    assert(st.data.isHole(4, 4))
    const patch = await terrainPack(next, st, { previous })
    assert(patch.stats.changed > 0 && patch.stats.changed < pack.stats.chunks)
    assert((await terrainPack(next, st, { glb: false })).colliders.some((c) => c.shape === "trimesh"))
})

test("Terrain nodes: projection agrees with point query and clips outliers", async () => {
    const { terrainNodes } = await import("../src/nodes/defs/terrain")
    const options = { preset: "rolling_hills", size: 32, seed: 3, scale: 12, relief: 4 }
    const at = [2, 0, 4]
    const ctx = {} as never
    const q = terrainNodes.terrain_sample.run({ ...options, at }, ctx)
    const r = terrainNodes.terrain_project.run({ ...options, pts: [{ at }, { at: [88, 0, 88] }], maxSlope: 90 }, ctx)
    assert.deepEqual(r.pts, [{ at: [2, Number((q.height as number).toFixed(5)), 4] }])
})

test("Terrain: changing cell spacing preserves edits in metres and the original revision", () => {
    const { world, st } = setup()
    const sculpt = runTerrainEdit(world, "terrain_sculpt", { tool: "raise", at: [-12, 8], radius: 4 }, st).world
    const painted = runTerrainEdit(sculpt, "terrain_paint", { at: [-12, 8], radius: 4, material: "dirt" }, st).world
    const saved = JSON.stringify(painted)
    const height = st.data.heightAt(-12, 8)
    assert(height > 0)
    runTerrainEdit(painted, "terrain_create", { cell: 2 }, st)
    assert.equal(st.data.heightAt(-12, 8), height)
    assert.equal(st.data.materialAt(-12, 8).id, "dirt")
    assert.equal(JSON.stringify(painted), saved)
})

test("Terrain ops: one batch revision, point reads and optimistic conflicts", async () => {
    const fs = await import("node:fs")
    const path = await import("node:path")
    const os = await import("node:os")
    const before = process.env.FORMA_WORLDS
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-world-test-"))
    process.env.FORMA_WORLDS = dir
    try {
        const { call } = await import("../src/agents/ops")
        const world = "terrain-ops"
        const batch = {
            world,
            expectedRevision: 1,
            ops: [
                { op: "terrain_flatten", a: { at: [0, 0], height: 5, radius: 12 } },
                { op: "terrain_paint", a: { at: [0, 0], radius: 7, material: "dirt" } },
            ],
        }
        await call("terrain_create", { world, size: 64 })
        await call("terrain_batch", { ...batch, dryRun: true })
        const r = (await call("terrain_batch", batch)) as { revision: number }
        assert.equal(r.revision, 2)
        assert.deepEqual(await call("terrain_sample", { world, points: [[0, 0]] }), { samples: [[5, 0, "dirt"]] })
        await assert.rejects(call("terrain_batch", batch), { code: "CONFLICT" })
        const old = (await call("terrain_sample", { world, revision: 1, points: [[0, 0]] })) as { samples: number[][] }
        assert.equal(old.samples[0][0], 0)
    } finally {
        if (before === undefined) delete process.env.FORMA_WORLDS
        else process.env.FORMA_WORLDS = before
        fs.rmSync(dir, { recursive: true, force: true })
    }
})
