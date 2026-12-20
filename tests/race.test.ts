import test from "node:test"
import assert from "node:assert/strict"
import { TerrainState } from "../src/terrain/compose"
import { TileStore } from "../src/terrain/tiles"
import { validateWorld } from "../src/worlds/analyze"
import { worldPack } from "../src/worlds/export"
import { generateRace } from "../src/worlds/race"

const settings = { id: "circuit_test", name: "Circuit", seed: 39 }

test("race lines have adequate clearance with dense checkpoints and both directions", () => {
    for (const seed of [1, 2, 19, 50, 202, 2147483646]) {
        const { world, minRadius, links, meters } = generateRace({
            ...settings, seed, reverse: !!(seed % 2), radius: 80, width: 14, checkpoints: 16,
            streets: 4, surface: seed % 2 ? "cobble" : "dirt",
        })
        assert.deepEqual(validateWorld(world).warnings, [])
        assert.equal(links.length, 9)
        assert.ok(minRadius >= 13)
        assert.equal(world.markers.length, 18)
        assert.equal(world.markers[0].kind, "spawn")
        assert.equal(world.markers.at(-1)?.kind, "goal")
        assert.equal(world.markers.at(-1)?.data?.meters, meters)
        assert.ok(world.blocks.every(b => b.collider === "none"))
        let last = 0
        for (const [i, m] of world.markers.slice(1).entries()) {
            assert.equal(m.data?.order, i + 1)
            assert.ok(Number(m.data?.meters) - last >= 5.999)
            last = Number(m.data?.meters)
        }
    }
})

test("race generation isolates the circuit, accepts long layouts and rejects unsupported dimensions", () => {
    const { world } = generateRace({ ...settings, radius: 300, streets: 0 })
    assert.equal(world.terrain?.roads.length, 1)
    assert.equal(world.terrain?.roads[0].closed, true)
    assert.notDeepEqual(generateRace(settings).world.terrain?.roads[0].points,
        generateRace({ ...settings, seed: 40 }).world.terrain?.roads[0].points)
    assert.throws(() => generateRace({ ...settings, width: 3 }))
    assert.throws(() => generateRace({ ...settings, streets: 5 }))
})

test("reproducible Kern race pack preserves junctions, material, lap order and direction", async () => {
    const { world } = generateRace({ ...settings, radius: 80, reverse: true })
    const pack = () => {
        const terrain = new TerrainState(new TileStore())
        terrain.update(world)
        return worldPack(world, {
            entries: [], approved: () => undefined, reproducible: true, kern: true, terrain,
        })
    }
    const { files } = await pack()
    const read = (file: string) => JSON.parse(new TextDecoder().decode(files.find(f => f.name === file)!.data))
    const { roads } = read("terrain/roads.json")
    assert.equal(roads.length, 6)
    for (const link of roads.slice(1)) assert.equal(link.junctions.length, 2)
    for (const r of read("nav.json").corridors.roads) assert.equal(r.drivable, true)
    for (const r of read("surfaces.json").roads) assert.equal(r.surface, "asphalt")
    const points: number[][] = roads[0].points
    assert.deepEqual(points[0], points.at(-1))
    points.pop()
    let progress = 0, previous = -1
    for (const { position: [x,,z], yaw } of read("markers.json").markers) {
        const d = (p: number[]) => Math.hypot(p[0] - x, p[2] - z)
        const i = points.reduce((a, p, k) => d(p) < d(points[a]) ? k : a, 0)
        assert.ok(d(points[i]) < 2)
        const a = points[i], b = points[(i + 1) % points.length]
        assert.ok((b[0] - a[0]) * Math.sin(yaw) + (b[2] - a[2]) * Math.cos(yaw) > 0)
        if (previous !== -1) progress += (i - previous + points.length) % points.length
        previous = i
    }
    assert.ok(progress > points.length * .9 && progress < points.length)
    assert.deepEqual((await pack()).files, files)
})
