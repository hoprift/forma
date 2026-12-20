import { readFile } from "node:fs/promises"
import assert from "node:assert/strict"
import { generateRace } from "../src/worlds/race"
import { compile } from "../src/worlds/kit"
import { loadKern } from "../src/worlds/play"
import { roadProfile } from "../src/terrain/roads"
import { TerrainState } from "../src/terrain/compose"
import { TileStore } from "../src/terrain/tiles"

const wasm = new URL(import.meta.resolve("@kern/runtime/wasm"))
const start = await loadKern(new URL(".", wasm).href, await readFile(wasm))

// Follow the centre line with ordinary steering and throttle. Never reset or
// warp the car. Gate detection uses the simulated position, not path progress.
for (const reverse of [false, true]) {
    const { world, meters } = generateRace({ id: "lap", name: "Lap", seed: 39, reverse, radius: 90, width: 8 })
    const terrain = new TerrainState(new TileStore())
    terrain.update(world)
    const [spawn, ...gates] = world.markers
    const path = roadProfile(world.terrain!.roads[0], () => 0, 2).samples.slice(0, -1)
    const sim = start(world, compile(world), spawn.position, terrain, true, spawn.yaw)
    let [x, , z] = spawn.position
    const distance = (i: number) => Math.hypot(path[i].x - x, path[i].z - z)
    let cursor = path.reduce((best, _, i) => (distance(i) < distance(best) ? i : best), 0)
    let ticks = 0,
        speed = 0,
        maxOffset = 0,
        passed = 0
    try {
        while (ticks < meters * 12 && passed < gates.length) {
            for (let step = 0; step < 6; step++) {
                const next = (cursor + 1) % path.length
                if (distance(next) >= distance(cursor)) break
                cursor = next
            }
            maxOffset = Math.max(maxOffset, distance(cursor))
            const target = path[(cursor + 4) % path.length]
            const angle = Math.atan2(target.x - x, target.z - z) - sim.heading
            const steer = Math.max(-1, Math.min(1, -1.7 * Math.sin(angle)))
            const pos = sim.step(1 / 60, steer, Math.min(1, Math.max(0, (11 - speed) * 0.25)), false, false)
            speed = 60 * Math.hypot(pos[0] - x, pos[2] - z)
            x = pos[0]
            z = pos[2]
            ticks++
            const [gx, , gz] = gates[passed].position
            if (Math.hypot(gx - x, gz - z) < 2) passed++
        }
        console.log({ reverse, passed, ticks, maxOffset })
        assert.equal(passed, gates.length)
        assert.ok(maxOffset < world.terrain!.roads[0].width / 2)
    } finally {
        sim.dispose()
    }
}
