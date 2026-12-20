import { test } from "node:test"
import assert from "node:assert/strict"
import { preset } from "../catalog"
import { call } from "../src/agents/ops"
import { worldPack } from "../src/worlds/export"
import { interactions } from "../src/worlds/interactions"
import { prefabBundle } from "../src/worlds/prefabs"
import { emptyWorld, parseWorld, smartAsset } from "../src/worlds/schema"
import { workshop } from "../src/worlds/workshop"

const asset = "c525329b-5ee3-40c3-9927-210fa49c8c0d"
const smart = {
    sockets: [{ id: "handle", at: [0, 1, 1] }, { id: "lid", at: [0, 2, 0] }],
    anchor: "handle", interaction: { action: "open", range: 2 },
    slots: 2, inventory: { apple: 4 }, attributes: { health: 50 },
}
const opts = { entries: [{ id: asset, revision: 3, asset: preset("crate") }], approved: () => undefined, reproducible: true }

test("smart parts survive library transfer and export unique Kern entities from transformed sockets", async () => {
    const source = workshop(emptyWorld(), [
        { op: "define", name: "stock", parts: [{ content: { type: "asset", asset, revision: 3, smart } }] },
        { op: "define", name: "stall", parts: [{ at: [1, 0, 0], content: { type: "recipe", name: "stock" } }] },
    ])
    const w = workshop(emptyWorld(), [
        { op: "import_prefab", bundle: prefabBundle(source, "stall"), revision: 1 },
        { op: "place", name: "stall", position: [10, 0, 2], yaw: Math.PI / 2 },
        { op: "place", name: "stall", position: [20, 0, 0] },
    ])
    w.props[1].scale = [-1, 1, 2]
    const instances = interactions(w)
    assert.equal(instances.length, 2)
    assert.notEqual(instances[0].id, instances[1].id)
    assert.deepEqual(instances[0].entity.position.map(Math.round), [11, 1, 1])
    assert.deepEqual(instances[1].entity.position, [21, 1, 2])
    assert.deepEqual(instances[0].entity.inventory, { apple: 4 })
    assert.equal(instances[0].revision, 3)
    const pack = await worldPack(w, opts)
    const data = pack.files.find(f => f.name === "interactions.json")!.data
    assert.deepEqual(JSON.parse(new TextDecoder().decode(data)), { version: 1, instances })
    assert.deepEqual((await worldPack(w, opts)).files, pack.files)
    await assert.rejects(worldPack(w, { ...opts, entries: [] }), /Missing asset/)
    w.props[0].ref!.mode = "latest"
    assert.throws(() => parseWorld(w), /pinned/)
})

test("schema discoverable, no unbound sockets or ambiguous inventory", async () => {
    assert.match(JSON.stringify(await call("world_interactions", {})), /anchor/)
    assert.throws(() => smartAsset.parse({ ...smart, sockets: [...smart.sockets, smart.sockets[0]] }))
    assert.throws(() => smartAsset.parse({ ...smart, anchor: "absent" }))
    assert.throws(() => smartAsset.parse({ ...smart, inventory: { apple: 4, wood: 1, coin: 2 } }))
    assert.throws(() => smartAsset.parse({ ...smart, inventory: { constructor: 2 } }))
    assert.equal((await worldPack(emptyWorld(), opts)).files.some(f => f.name === "interactions.json"), false)
})
