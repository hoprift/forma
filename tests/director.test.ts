import test from "node:test"
import assert from "node:assert/strict"
import { describePixels, match, vector, predict } from "../src/variants/director"
import { preset } from "../catalog"
import { emptyWorld } from "../src/worlds/schema"
import { workshop } from "../src/worlds/workshop"
import { compareLayouts, composition, layoutSpec } from "../src/worlds/composition"
import { validateWorld } from "../src/worlds/analyze"

test("Director compares colour and silhouette and remembers signed preferences", () => {
    function picture(red: number, width: number) {
        const pixels = new Uint8ClampedArray(16 * 16 * 4)
        for (let x = 2; x < width; x++) for (let y = 2; y < 14; y++) pixels.set([red, 50, 80, 255], (y * 16 + x) * 4)
        return describePixels(pixels, 16)
    }
    const a = picture(255, 14)
    assert.equal(match(a, a).score, 1)
    assert.ok(match(a, picture(0, 14)).score < 1)
    assert.ok(match(a, picture(255, 7)).shape < 1)
    const v = vector(preset("bench"))
    assert.equal(predict(v, []), 0.5)
    assert.ok(predict(v, [{ features: v, like: true }]) > 0.8)
    assert.ok(predict(v, [{ features: v, like: false }]) < 0.2)
})
test("Remodel preserves rooms and edits stairs, balcony, awnings and roof in place", () => {
    const w = workshop(emptyWorld(), [{ op: "venue", use: "academy", floors: 2, interiors: false }])
    const id = w.buildings[0].id
    const edit = { op: "remodel", id, part: "facade", material: "brick", steps: 20, roof: "shed", pitch: 18, awnings: true, balconyDepth: 1.45 }
    const result = workshop(w, [edit])
    assert.deepEqual(result.rooms, w.rooms)
    const windows = workshop(result, [{ op: "remodel", id, part: "window", material: "wood" }])
    assert.ok(windows.rooms.some((r) => r.openings.some((o) => o.frameMaterial === "wood")))
    assert.equal(result.buildings[0].id, id)
    assert.equal(result.buildings[0].facade, "brick")
    assert.equal(result.buildings[0].roof.pitch, 18)
    assert.equal(result.modules.find((m) => m.kind === "stairs")?.steps, 20)
    assert.ok(result.blocks.some((b) => b.name === "Window canopy"))
    assert.equal(result.blocks.find((b) => b.detail === "balcony" && b.collider === "auto")?.size[2], 1.45)
    assert.deepEqual(validateWorld(result).errors, [])
    assert.throws(() => workshop(w, [{ ...edit, steps: 3 }]), /Risers/)
    assert.equal(workshop(result, [{ op: "remodel", id, awnings: false }]).blocks.length, w.blocks.length)
})
test("Composition recommends a replayable layout without editing the input", () => {
    const w = emptyWorld()
    const result = compareLayouts(w, layoutSpec.parse({ seed: 7 }))
    assert.equal(result.candidates.length, 4)
    assert.ok(result.best)
    assert.equal(w.rooms.length, 0)
    const generated = workshop(w, [result.best])
    const report = composition(generated, generated.navigation!)
    assert.equal(report.cells.length, 36)
    assert.equal(report.empty, result.candidates[0].empty)
    assert.ok(result.candidates.every((c) => c.score !== null && c.score <= result.candidates[0].score!))
})
test("Particle placement survives sky edits and only removes a nearby emitter", () => {
    const w = workshop(emptyWorld(), [
        { op: "particles", kind: "fireflies" },
        { op: "sky", hour: 19 },
    ])
    assert.equal(w.atmosphere?.emitters?.length, 1)
    assert.throws(() => workshop(w, [{ op: "particles", kind: "remove", position: [5, 0, 0] }]))
    assert.equal(workshop(w, [{ op: "particles", kind: "remove" }]).atmosphere?.emitters?.length, 0)
})
