import test from "node:test"
import assert from "node:assert/strict"
import { workshop } from "../src/worlds/workshop"
import { emptyWorld, parseWorld } from "../src/worlds/schema"
import { validateWorld } from "../src/worlds/analyze"
import { bakeNav } from "../src/worlds/navigation"
import { playtest } from "../src/worlds/playtest"
import { classify } from "../src/agents/vision"

test("Mixed district stays reproducible and both spawns reach the centre", () => {
    const initial = emptyWorld("Quarter", "quarter")
    const steps = [
        { op: "district", theme: "mixed", seed: 7 },
        { op: "sky", weather: "rain", hour: 15, bake: true },
    ]
    const w = workshop(initial, steps)
    assert.deepEqual(parseWorld(w), workshop(initial, steps))
    assert.equal(w.atmosphere?.weather, "rain")
    assert.equal(w.buildings.length, 4)
    assert.equal(new Set(w.buildings.map((b) => b.style)).size, 4)
    assert.deepEqual(validateWorld(w).errors, [])
    const result = playtest(w, bakeNav(w, w.navigation!), [0, 0, 0])
    assert.equal(result.bots.length, 2)
    assert.ok(result.bots.every((b) => b.seconds && b.firstContact && b.firstContact > 1))
    assert.ok(result.gap !== null && result.gap < 1)
})
test("Venue reserves space and remains editable", () => {
    const step = { op: "venue", use: "inn", floors: 3, interiors: false }
    const w = workshop(emptyWorld(), [step])
    assert.ok(w.rooms.some((r) => r.fn === "bedroom" && r.level === 2))
    assert.ok(w.modules.some((m) => m.kind === "stairs"))
    assert.throws(() => workshop(w, [step]), /Occupied/)
    const furnished = workshop(w, [{ op: "interior", aisles: true }])
    assert.ok(furnished.props.length > w.props.length)
    assert.deepEqual(validateWorld(furnished).errors, [])
})
test("Visual review distinguishes exposure drift and missing views", () => {
    const ref = { view: "eye", mean: 0.5, contrast: 0.2, edges: 0.04 }
    assert.equal(classify(ref, ref).label, "reference")
    assert.equal(classify({ ...ref, mean: 0.2, contrast: 0.08, edges: 0.016 }, ref).label, "dark")
    assert.equal(classify({ ...ref, contrast: 0 }, ref).label, "blank")
})
