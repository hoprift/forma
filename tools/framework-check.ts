import assert from "node:assert/strict"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { preset } from "../catalog"
import { generateCourse } from "../src/worlds/course"
import { worldPack } from "../src/worlds/export"
import { workshop } from "../src/worlds/workshop"

// Exercise the same public binaries consumed by generated games and an SDK export.
// Test fixture only. No library writes or service connection required.
const load = (file: string) => import(pathToFileURL(resolve(file)).href)
const kern = await load(process.argv[2] ?? "../Studio/node_modules/@kern/runtime/index.js")
const { bindReplica } = await load(process.argv[3] ?? "../racing/vendor/hoprift-sdk/replica.js")
const { world } = generateCourse({ id: "handoff", name: "Handoff", seed: 351, goals: 3 })
const start = world.markers[0].position
const asset = "c525329b-5ee3-40c3-9927-210fa49c8c0d"
const scene = workshop(world, [
    { op: "define", name: "supply", parts: [{ content: { type: "asset", asset, revision: 3, smart: {
        anchor: "top", sockets: [{ id: "top", at: [0, 1, 0] }],
        slots: 1, inventory: { apple: 2 }, interaction: { action: "open", range: 2 },
    } } }] },
    { op: "place", name: "supply", position: [start[0] + 1, start[1], start[2]] },
])
const { files, manifest } = await worldPack(scene, {
    entries: [{ id: asset, revision: 3, asset: preset("crate") }],
    approved: () => undefined, reproducible: true, runtime: {},
})
function read(name: string) {
    const file = files.find(f => f.name === name)
    assert.ok(file, name)
    return JSON.parse(new TextDecoder().decode(file.data))
}
const moduleFile = files.find(f => f.name === "forma-game.js")
assert.ok(moduleFile)
const { defineGame } = await import("data:text/javascript;base64," + Buffer.from(moduleFile.data).toString("base64"))
const options = { manifest, read, id: "handoff", entities: { hero: { position: start, slots: 2 } } }
const sim = await defineGame(kern, options)
const { componentStore } = await load(resolve(process.argv[3] ?? "../racing/vendor/hoprift-sdk/replica.js", "../persistence.js"))
const data = new Map<string, string>()
const slot = componentStore({
    key: "handoff", version: 1,
    storage: { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) },
})
const unbind = slot.bind(sim)
const nav = sim.navigation
const home = nav.nearest(start)
const goal = nav.nearest(world.markers[1].position)
assert.equal(sim.planNpc({ at: home, home, patrol: [goal] }).status, "moving")
const [supply] = sim.instances
await assert.rejects(defineGame(kern, { ...options, entities: { [supply.id]: {} } }), /Duplicate entity/)
const fields = { inventory: ["apple"] }
const host = sim.publisher("handoff", fields)
const client = kern.createReplicaClient("handoff", fields)
host.publish(0)
let receive: (packet: unknown) => void
let snapshots = 0
const link = bindReplica(client, {
    subscribe(callback: typeof receive) { receive = callback; return () => {} },
    requestSnapshot() { snapshots++; receive(host.snapshot()) },
})
assert.equal(client.sample()[supply.id].inventory.apple, 2)
sim.advance(1)
sim.dispatch({ type: "interact", actor: "hero", target: supply.id, take: { apple: 1 } })
receive!(host.publish(1))
assert.equal(client.sample().hero.inventory.apple, 1)
host.publish(2) // Simulate a missing delta.
sim.advance(3)
sim.dispatch({ type: "interact", actor: "hero", target: supply.id, take: { apple: 1 } })
receive!(host.publish(3))
assert.equal(snapshots, 2)
assert.equal(client.sample().hero.inventory.apple, 2)
link.dispose()
unbind()
assert.deepEqual(slot.read(), JSON.parse(JSON.stringify(sim.save())))
const restored = await defineGame(kern, { ...options, save: slot.read() })
assert.deepEqual(restored.read(), sim.read())
console.log("Passed Forma export, Kern patrol and pickup, SDK autosave, replication and snapshot recovery")
