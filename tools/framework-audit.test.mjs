import test from "node:test"
import assert from "node:assert/strict"
import { analyzeModule } from "./framework-audit.mjs"
const inspect = (source) => analyzeModule("game.ts", source)
test("Skip dynamic and public references when finding unused functions", () => {
    const source = "export function publicFn(){} function hidden(){} function used(){} used()"
    assert.deepEqual(
        inspect(source).unused.map((f) => f.name),
        ["hidden"]
    )
    assert.deepEqual(inspect(source + ";eval(code)").unused, [])
    assert.deepEqual(inspect("function globalFn(){}").unused, [])
    assert.deepEqual(inspect(source + "; export {hidden}").unused, [])
    assert.ok(inspect("function broken(").invalid)
})
test("Separate structural matches from identical operations", () => {
    const get = (name, prop = "score") =>
        inspect(
            `export function step(${name}) { if (${name}.${prop} < 0) return 0; return Math.min(20, Math.max(1, ${name}.${prop} * 2 + 3)) }`
        ).functions[0]
    assert.equal(get("hero").shape, get("actor").shape)
    assert.notEqual(get("hero").body, get("actor").body)
    assert.notEqual(get("hero").shape, get("hero", "health").shape)
})
