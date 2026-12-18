import test from "node:test"
import assert from "node:assert/strict"
import { AssetCache, boxDimensions } from "../src/runtime/game-cache.js"
import { encodeRacing, decodeRacing } from "../src/runtime/racing-codec.js"

test("Racing binary retains joints, LODs, floats and wide indices", () => {
    const level = { position: [0.135, -1, 2], color: [1, 0.2, 0.3], index: [0, 1, 2] }
    const wide = { ...level, index: [1, 2, 65536] }
    const source = { car: { id: "a", revision: 4, lods: [level, wide, level], joints: { wheel: { offset: [1, 0, 0], lods: [level, level, level] } } } }
    const bytes = encodeRacing(source)
    const result = decodeRacing(bytes.buffer)
    assert.deepEqual(bytes, encodeRacing(source))
    assert.equal(result.car.revision, 4)
    assert.deepEqual(result.car.lods[0].position, new Float32Array(level.position))
    assert.deepEqual(result.car.lods[1].index, new Uint32Array(wide.index))
    assert.deepEqual(result.car.joints.wheel.lods[0].index, new Uint16Array(level.index))
    assert.equal(result.car.lods[2].color.buffer, bytes.buffer)
    assert.throws(() => decodeRacing(bytes.slice(0, -1).buffer))
    bytes[0] = 0
    assert.throws(() => decodeRacing(bytes.buffer), /header/)
})
test("Shared cache evicts by bytes, touches hits and isolates readers", async () => {
    const cache = new AssetCache(6)
    let calls = 0
    const fetcher = cache.fetcher(async (key: string) => {
        calls++
        return new Response(key)
    })
    const [a, b] = await Promise.all([fetcher("one"), fetcher("one")])
    assert.equal(await a.text(), "one")
    assert.equal(await b.text(), "one")
    assert.equal(calls, 1)
    await fetcher("two")
    await fetcher("one")
    await fetcher("six")
    assert.equal(cache.get("two"), undefined)
    assert.equal(cache.bytes, 6)
    await fetcher("oversize")
    assert.equal(cache.get("oversize"), undefined)
    const failed = cache.fetcher(async () => new Response("try again", { status: 503 }))
    assert.equal((await failed("bad")).status, 503)
    assert.equal(cache.get("bad"), undefined)
    const stale = fetcher("old")
    cache.clear()
    await stale
    assert.equal(cache.bytes, 0)
})
test("Shooter bounds preserve axis alignment and reject unsupported collider shapes", () => {
    const box = { shape: "box", s: [1, 2, 3], yaw: Math.PI / 2 }
    assert.deepEqual(boxDimensions(box).map(Math.round), [3, 2, 1])
    assert.throws(() => boxDimensions(box, false))
    assert.throws(() => boxDimensions({ ...box, trigger: true }))
})
