import assert from "node:assert/strict"
import test from "node:test"
import { Scene } from "three"
import { loadWorld } from "../forma-world.js"
import { applyWorldEdits, emptyWorld, parseWorld, environmentStyle } from "../src/worlds/schema"
import { worldPack } from "../src/worlds/export"

const base = emptyWorld("Beach", "beach")
const style = { preset: "tropical", shallowColor: "#3debd2", waveStrength: 1.4, bloom: 0, wind: 0.8 }
const beach = applyWorldEdits(base, [{ op: "set_environment", environment: { background: "#abcdef", style } }])

test("style overrides survive edits and are opt-in for old maps", () => {
    assert.equal("style" in base.environment, false)
    const saved = parseWorld(JSON.parse(JSON.stringify(beach)))
    const changed = applyWorldEdits(saved, [{ op: "set_environment", environment: { shadows: "off" } }])
    assert.deepEqual(changed.environment.style, style)
    const reset = applyWorldEdits(changed, [{ op: "set_environment", environment: { style: null } }])
    assert.equal(reset.environment.style, undefined)
    assert.equal(reset.environment.background, "#abcdef")
    assert.equal(reset.environment.shadows, "off")
})

test("reject invalid presets, colours, values and misspelled override names", () => {
    for (const invalid of [{ preset: "x" }, { deepColor: "#123" }, { wind: -0.5 }, { waveStrength: 2.1 }, { bloom: 1.1 }, { hazee: 1 }])
        assert.throws(() => applyWorldEdits(base, [{ op: "set_environment", environment: { style: invalid } }]))
    assert.deepEqual(environmentStyle.parse({ preset: "golden", sunIntensity: 2, haze: 0 }), { preset: "golden", sunIntensity: 2, haze: 0 })
})

test("reproducible packs expose style even with application-owned lighting", async () => {
    const opts = { kern: true, entries: [], approved: () => undefined }
    const pack = await worldPack(beach, opts)
    assert.deepEqual(pack.files, (await worldPack(beach, opts)).files)
    const lights = pack.files.find((f) => f.name === "lights.json")!
    assert.deepEqual(JSON.parse(new TextDecoder().decode(lights.data)).environment.style, style)
    const scene = new Scene()
    const world = await loadWorld(scene, "http://local/", {
        environment: false,
        lights: false,
        fetch: async (url: string) => url.endsWith("manifest.json")
            ? Response.json({ files: ["lights.json"] }) : new Response(lights.data),
    })
    assert.deepEqual(world.environment.style, style)
    assert.equal(scene.background, null)
    world.dispose()
})
