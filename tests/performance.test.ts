/** world_performance (Forma 1.3): compact estimate, measured counts from a real export, offenders and suggestions. */
import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fixture } from "./fixtures/batch-world"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-perf-"))
process.env.FORMA_WORLDS = tmp
process.env.FORMA_OUTPUT = path.join(tmp, "out")

type Any = Record<string, any>
async function perf(a: Record<string, unknown>): Promise<Any> {
    const { call } = await import("../src/agents/ops")
    return (await call("world_performance", a)) as Any
}

test("world_performance: estimate equals the measured export, compact by default", async () => {
    const w = fixture()
    // Two materials that differ only slightly and a mesh geometry repeated 3 times (under the instancing threshold).
    w.materials.stone2 = { ...w.materials.stone, roughness: 0.92 }
    w.blocks.push({ ...w.blocks[0], id: "b-extra", position: [0, 0, -60], material: "stone2" })
    fs.writeFileSync(path.join(tmp, w.id + ".1.json"), JSON.stringify(w))
    const r = await perf({ id: w.id, measure: true })
    assert.equal(r.estimate.drawCalls, r.measured.drawCalls, "the batch plan predicts the exported draw calls")
    assert.equal(r.estimate.triangles, r.measured.triangles)
    assert.equal(r.estimate.instances, r.measured.instances)
    assert.ok(r.top.length <= 5 && r.suggestions.length <= 5)
    assert.equal(r.top[0][0], "blocks", "the 1 600 box field is the biggest offender")
    const codes = r.suggestions.map((s: string[]) => s[0])
    assert.ok(codes.includes("SIMILAR_MATERIALS"), JSON.stringify(r.suggestions))
    assert.ok(codes.includes("DRAFT_MESHES"))
    assert.ok(JSON.stringify(r).length < 2000, "compact: " + JSON.stringify(r).length + " chars")
    assert.equal(r.plan, undefined)
    // Detail and the batching comparison.
    const d = await perf({ id: w.id, detail: true, batching: "off" })
    assert.ok(d.estimate.drawCalls > r.estimate.drawCalls)
    assert.equal(d.plan.mode, "off")
    assert.ok(d.suggestions.some((s: unknown[]) => s[0] === "BATCHING_OFF" && (s[2] as Any).drawCalls > 0))
    assert.ok(d.top.length > 5)
})
