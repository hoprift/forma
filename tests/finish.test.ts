import assert from "node:assert/strict"
import test from "node:test"
import { preset, type Asset } from "../catalog"
import { build } from "../model"
import { audit, dispose, level, ready } from "../quality"

test("near profiles retain bounds, editable part IDs and valid vertex colours", () => {
    for (const finish of ["chamfer", "glass", "panel", "rim", "collar", "round", "leaf", "crown", "rock"] as const) {
        const type = ["rim", "collar"].includes(finish) ? "cylinder" : ["glass", "panel", "chamfer"].includes(finish) ? "box" : "sphere"
        const asset: Asset = {
            ...preset("assembly"),
            bakedLight: 1,
            parts: [{ type, finish, id: "piece", at: [0, 0, 0], size: [1, 2, 0.4] }],
        }
        const mesh = build(asset)
        const report = audit(mesh)
        assert.deepEqual(report.warnings, [], finish)
        assert.equal(mesh.userData.ranges[0].part, "piece")
        if (type === "box") assert.deepEqual(report.size, [1, 2, 0.4])
        const colors = mesh.geometry.attributes.color.array
        assert.ok(colors.every((v) => v >= 0 && v <= 1))
        assert.ok(new Set(colors).size > 3)
        dispose(mesh)
    }
})

test("simplifying a moving subset drops its near profiles without restoring the rest of the model", async () => {
    await ready
    const asset: Asset = {
        ...preset("assembly"),
        bakedLight: 0.8,
        parts: [
            { type: "box", at: [0, 0, 0], size: [12, 12, 12] },
            { type: "cylinder", at: [0, 6, 0], finish: "rim" },
        ],
    }
    const joint = build({ ...asset, parts: asset.parts!.slice(1) })
    for (const lod of [1, 2]) {
        const mesh = level(joint, lod)
        assert.ok(audit(mesh).size.every((v) => v <= 1))
        assert.ok(audit(mesh).triangles < audit(joint).triangles)
        dispose(mesh)
    }
    dispose(joint)
})
