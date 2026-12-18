import assert from "node:assert/strict"
import test from "node:test"
import { component, preset, schema } from "../catalog"
import { dispose, optimized } from "../quality"
import { assetMeta } from "../src/core/meta"

test("a distance recipe only replaces simplified levels and stays out of nested components", async () => {
    const near = preset("bench")
    const distanceModel = preset("lamp")
    const asset = schema.parse({ ...near, distanceModel })
    assert.equal(schema.safeParse({ ...near, distanceModel: asset }).success, false)
    const id = crypto.randomUUID()
    assert.deepEqual(component({ id, revision: 1, asset }).snapshot, near)
    for (const lod of [0, 1, 2]) {
        const model = await optimized(asset, lod)
        const expected = await optimized(lod ? distanceModel : near, lod)
        assert.deepEqual(model.geometry.attributes.color.array, expected.geometry.attributes.color.array)
        assert.ok(Math.abs(model.geometry.boundingBox!.min.y) < 0.001)
        dispose(model)
        dispose(expected)
    }
})

test("course revisions coexist with the default approval and require positive integers", () => {
    const id = crypto.randomUUID()
    const meta = assetMeta.parse({ id, approvedRevision: 2, courseApprovals: { sole: 3 } })
    assert.equal(meta.approvedRevision, 2)
    assert.equal(meta.courseApprovals?.sole, 3)
    assert.equal(assetMeta.safeParse({ id, courseApprovals: { sole: 0 } }).success, false)
})
