import test from "node:test"
import assert from "node:assert/strict"
import { composeWorld } from "../src/worlds/composed-island"
import { worldPack } from "../src/worlds/export"
import { validateWorld } from "../src/worlds/analyze"
import { bakeNav, navData, walkSurface } from "../src/worlds/navigation"
import { deriveFoliage } from "../src/terrain/foliage"

const base = { name: "Port", id: "port_test", seed: 351 }

test("composed world exports reproducible playable terrain, road loop, bridge and navigation", async () => {
    const { world, terrain, stats } = composeWorld(base)
    assert.deepEqual(validateWorld(world).warnings, [])
    assert.equal(world.terrain?.regions.length, 4)
    assert.equal(world.buildings.length, 6)
    assert.equal(world.markers.filter(m => m.kind === "checkpoint").length, 6)
    assert.ok(stats.lap! > 400)
    assert.equal(terrain.data.heightAt(0,120), -6)
    const nav = bakeNav(world, world.navigation!, {
        walkable: walkSurface(world,terrain), height: (x,z) => terrain.data.heightAt(x,z),
    })
    const start = world.markers.find(m => m.id === "start")!
    const goal = world.markers.find(m => m.id === "harbor")!
    const route = nav.route(start.position, goal.position)!
    assert.ok(route.length > 150)
    assert.ok(route.path.some(p => Math.abs(p[0]) < 4 && p[2] >= 110 && p[2] <= 130))
    assert.ok(terrain.roads.find(r => r.id === "port_road")!.samples.some(p => p.bridge))
    for (const sample of terrain.roads.find(r => r.id === "circuit")!.samples) {
        assert.ok(Math.abs(sample.y - 0.09) < 0.001)
        assert.ok(Math.abs(terrain.data.heightAt(sample.x,sample.z)) < 0.01)
    }
    const pack = () => worldPack(world, { entries: [], approved: () => undefined, terrain, reproducible: true })
    const a = await pack(), b = await pack()
    assert.deepEqual(a.manifest.hashes,b.manifest.hashes)
    assert.deepEqual(a.files,b.files)
    const read = (file:string) => JSON.parse(new TextDecoder().decode(a.files.find(f => f.name === file)!.data))
    assert.deepEqual(read("navmesh.json"),JSON.parse(JSON.stringify(navData(nav))))
    assert.ok(read("colliders.json").colliders.some((c:{id:string}) => c.id === "bridge_deck"))
    assert.ok(a.files.some(f => f.name === "terrain/features.glb"))
})

test("optional regions leave no orphan roads and pinned vegetation stays clear of the town", () => {
    const ref = { asset:"c525329b-5ee3-40c3-9927-210fa49c8c0d", revision:3 }
    const { world, terrain } = composeWorld({
        ...base, columns: 1, mountain: false, harbor: false, circuit: false,
        style: "japanese", biome: "alpine", foliage: [ref],
    })
    assert.deepEqual(world.terrain?.regions.map(r => r.id), ["town"])
    assert.equal(world.terrain?.roads.length,0)
    assert.equal(world.colliders.length,0)
    const plants = deriveFoliage(world,terrain)
    assert.ok(plants.length)
    for (const p of plants) {
        assert.deepEqual(p.ref,{ ...ref, mode:"pinned" })
        assert.ok(Math.abs(p.position[0]) > 19 || Math.abs(p.position[2]) > 16)
    }
})

test("reverse circuit, high settlement and a broad urban grid share a connected route", () => {
    const { world, stats } = composeWorld({ ...base, columns:3, reverse:true, summit:7, biome:"volcanic", checkpoints:12 })
    assert.equal(world.markers.filter(m => m.kind === "checkpoint").length,12)
    assert.equal(world.markers.find(m => m.id === "summit")!.position[1],7)
    assert.ok(stats.legs.every(l => l.meters > 0))
})
