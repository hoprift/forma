import test from "node:test"
import assert from "node:assert/strict"
import { generateIsland, islandInput } from "../src/worlds/island"
import { worldPack } from "../src/worlds/export"
import { bakeNav, navData, walkSurface } from "../src/worlds/navigation"
import { deriveFoliage } from "../src/terrain/foliage"
import { validateWorld } from "../src/worlds/analyze"

const base = { name: "Archipelago", id: "island_test", seed: 351, size: 96 }
const plant = { asset: "c525329b-5ee3-40c3-9927-210fa49c8c0d", revision: 3 }

test("island markers stay on connected dry land, vegetation respects routes for all biomes", () => {
    const peaks = new Set<number>()
    for (const biome of ["tropical", "desert", "alpine", "volcanic"] as const) {
        const { world, terrain, stats } = generateIsland({ ...base, biome, goals: 6, density: 8, foliage: [plant] })
        const walkable = walkSurface(world, terrain)
        const height = (x: number, z: number) => terrain.data.heightAt(x, z)
        const nav = bakeNav(world, world.navigation!, { walkable, height })
        assert.deepEqual(validateWorld(world).warnings, [])
        assert.ok(stats.largest > stats.cells * 0.9)
        assert.ok(stats.vegetation)
        assert.equal(world.markers.length, 7)
        peaks.add(Math.max(...terrain.heights))
        const instances = deriveFoliage(world, terrain)
        assert.equal(stats.vegetation, instances.length)
        for (const instance of instances) assert.deepEqual(instance.ref, { ...plant, mode: "pinned" })
        for (const [i, marker] of world.markers.entries()) {
            const [x, y, z] = marker.position
            assert.ok(walkable(x, z))
            assert.ok(Math.abs(y - height(x, z)) < 0.001)
            if (!i) continue
            const route = nav.route(world.markers[i - 1].position, marker.position)!
            assert.equal(stats.legs[i - 1], route.length)
            for (const [a, , b] of route.path) for (const { position: [u, , v] } of instances)
                assert.ok(Math.hypot(u - a, v - b) >= 1)
        }
    }
    assert.equal(peaks.size, 4)
})

test("reproducible island export contains the same terrain navigation", async () => {
    const { world, terrain } = generateIsland(base)
    assert.notDeepEqual(generateIsland({ ...base, seed: 352 }).terrain.heights, terrain.heights)
    const nav = bakeNav(world, world.navigation!, {
        walkable: walkSurface(world, terrain), height: (x, z) => terrain.data.heightAt(x, z),
    })
    async function pack() {
        const { world, terrain } = generateIsland(base)
        return worldPack(world, { entries: [], approved: () => undefined, terrain, reproducible: true })
    }
    const a = await pack(), b = await pack()
    assert.deepEqual(a.manifest.hashes, b.manifest.hashes)
    assert.deepEqual(a.files, b.files)
    const graph = a.files.find(f => f.name === "navmesh.json")!
    assert.deepEqual(JSON.parse(new TextDecoder().decode(graph.data)), navData(nav))
    assert.ok(a.files.some(f => f.name === "terrain/manifest.json"))
})

test("island input rejects ambiguous revisions, unsafe sizes and out-of-range seeds", () => {
    for (const option of [{ size: 95 }, { size: 1024 }, { seed: -1 }, { foliage: [{ asset: plant.asset }] },
        { foliage: [{ ...plant, mode: "latest" }] }]) assert.throws(() => islandInput.parse({ ...base, ...option }))
})
