import { test } from "node:test"
import assert from "node:assert/strict"
import { preset } from "../catalog"
import { emptyWorld, parseWorld } from "../src/worlds/schema"
import { wireGame } from "../src/worlds/wiring"
import { worldPack } from "../src/worlds/export"
import { inspectWorld } from "../src/worlds/inspection"
import { supportDraft } from "../src/agents/world-vision"
import * as Kern from "@kern/runtime"
import { features } from "../src/agents/vision"

const asset = "c525329b-5ee3-40c3-9927-210fa49c8c0d"
const bounds = () => ({ min: [-1, 0, -1], max: [1, 4, 1] })
const base = () =>
    parseWorld({
        ...emptyWorld("Fruit", "fruit"),
        props: [{ id: "tree", position: [0, 0, 0], ref: { asset, revision: 3, mode: "pinned" }, tags: ["game:orchard"] }],
    })

test("wiring requires unique rules, leaves configured props intact and never edits its input", () => {
    const world = base()
    const { world: result, wired } = wireGame(world, [{ profile: "orchard" }], bounds)
    assert.deepEqual(wired, ["tree"])
    assert.equal(world.props[0].smart, undefined)
    assert.deepEqual(wireGame(result, [{ asset, revision: 3, profile: "chest" }], bounds).wired, [])
    assert.throws(() => wireGame(world, [{ profile: "orchard" }, { asset, revision: 3, profile: "timber" }], bounds), /Ambiguous/)
    assert.equal(wireGame(world, [{ asset, revision: 4, profile: "orchard" }], bounds).wired.length, 0)
    world.props[0].ref!.mode = "latest"
    assert.throws(() => wireGame(world, [{ profile: "orchard" }], bounds), /Pin/)
})

test("exported bindings handle reach, HUD, nutrition, effects and restoration through regrowth", async () => {
    const { world } = wireGame(base(), [{ profile: "orchard", amount: 1, respawn: 30 }], bounds)
    const { files, manifest } = await worldPack(world, {
        runtime: {},
        entries: [{ id: asset, revision: 3, asset: preset("crate") }],
        approved: () => undefined,
        reproducible: true,
    })
    const content = (file: string) => files.find((f) => f.name === file)!.data
    const { defineGame } = await import("data:text/javascript;base64," + Buffer.from(content("forma-game.js")).toString("base64"))
    const log: string[] = []
    const options = {
        id: "test",
        manifest,
        read: (file: string) => JSON.parse(new TextDecoder().decode(content(file))),
        player: "p",
        entities: { p: { position: [9, 0, 0], slots: 1, attributes: { hunger: 40 } } },
        hud: (v: { prompt: string }) => log.push(v.prompt),
        animate: (v: { animation: string }) => log.push(v.animation),
        effects: { event: (v: { material: string }) => log.push(v.material) },
    }
    const game = await defineGame(Kern, options)
    let notifications = 0
    const stop = game.subscribe(() => notifications++)
    assert.equal(game.prompt("p"), null)
    assert.throws(() => game.interact("p", "tree"), /out_of_range/)
    game.dispatch({ type: "move", actor: "p", position: [1, 0, 0] })
    assert.equal(log.at(-1), "Pick apple")
    game.interact("p")
    assert.equal(game.prompt("p"), null)
    assert.deepEqual(log.slice(-3), ["", "reach", "wood"])
    game.dispatch({ type: "consume", actor: "p", item: "apple" })
    assert.equal(game.read().p.attributes.hunger, 55)
    stop()
    assert.equal(notifications, 3)
    const restored = await defineGame(Kern, { ...options, save: game.save() })
    restored.advance(29)
    assert.equal(restored.prompt("p"), null)
    assert.equal(restored.advance(30)[0].type, "regrow")
    assert.equal(restored.prompt("p").target, "tree")
    assert.deepEqual(restored.advance(60), [])
})

test("support correction requires a net improvement, keeps original placement and checks portrait coverage", () => {
    const w = parseWorld({ ...emptyWorld(), blocks: [{ id: "floating", position: [0, 1, 0], size: [1, 1, 1] }] })
    const check = (world: typeof w) => inspectWorld(world, {}).issues
    const issues = check(w)
    const proposed = supportDraft(w, issues, check)
    assert.ok(proposed)
    assert.equal(proposed.draft.blocks[0].position[1], 0)
    assert.equal(w.blocks[0].position[1], 1)
    assert.equal(
        supportDraft(w, issues, () => issues),
        undefined
    )
    const data = new Uint8Array(64 * 128 * 4).fill(255)
    assert.ok(features({ data, width: 64, height: 128, channels: 4, bits: 8 }, ["eye"], 1)[0].mean > 0.9999)
})
