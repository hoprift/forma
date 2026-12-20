import test from "node:test"
import assert from "node:assert/strict"
import { generateCourse } from "../src/worlds/course"
import { worldPack } from "../src/worlds/export"
import { bakeNav, navData } from "../src/worlds/navigation"
import { playtest } from "../src/worlds/playtest"
import { validateWorld } from "../src/worlds/analyze"

const options = { name: "Trial", id: "trial", seed: 42 }

test("seeded courses validate all markers at both layout extremes", () => {
    for (const [width, depth, shortcuts] of [[3, 3, 1], [6, 9, 0.6], [20, 20, 0]]) {
        const { world, legs } = generateCourse({ ...options, width, depth, shortcuts, goals: 4, npcs: 4 })
        assert.deepEqual(validateWorld(world).warnings, [])
        assert.equal(legs.length, 4)
        const nav = bakeNav(world, world.navigation!)
        assert.equal(nav.summary.components, 1)
        assert.equal(new Set(world.markers.map(m => m.position.join())).size, 9)
        for (const marker of world.markers.slice(1)) {
            const route = nav.route(world.markers[0].position, marker.position)
            assert.ok(route?.length)
            assert.deepEqual(route.path.at(-1), marker.position)
            assert.ok(playtest(world, nav, marker.position).bots[0].seconds)
        }
    }
})

test("world export carries the exact playable graph with repeatable bytes", async () => {
    const { world } = generateCourse(options)
    assert.notDeepEqual(generateCourse({ ...options, seed: 43 }).world.blocks, world.blocks)
    const pack = () => worldPack(generateCourse(options).world, { entries: [], approved: () => undefined, reproducible: true })
    const { files, manifest } = await pack()
    assert.equal(manifest.navmesh, "navmesh.json")
    const graph = files.find(f => f.name === "navmesh.json")
    assert.ok(graph)
    assert.deepEqual(JSON.parse(new TextDecoder().decode(graph.data)), navData(bakeNav(world, world.navigation!)))
    assert.deepEqual((await pack()).files, files)
})

test("course generation rejects invalid inputs before allocation", () => {
    for (const invalid of [{ seed: 0 }, { width: 21 }, { shortcuts: -1 }, { depth: 3.5 }, { goals: 5 }])
        assert.throws(() => generateCourse({ ...options, ...invalid }))
})
