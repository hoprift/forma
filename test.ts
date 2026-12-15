import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { kinds, preset } from "./catalog"
import { build, stats } from "./model"
import { glb } from "./glb"
import { list, save } from "./library"
import { run } from "./agent"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

test("recipe frame retains the original height of a separately exported moving part", () => {
    const m = build({ ...preset("assembly"), width: 1, height: 1, depth: 1, parts: [{ type: "box", at: [2, 6, -3], size: [4, 2, 1] }] })
    assert.deepEqual(m.userData.frame.slice(12, 15), [-2, -5, 3])
    assert.equal(m.geometry.boundingBox!.min.y, 0)
    m.geometry.dispose()
    m.material.dispose()
})

for (const k of kinds)
    test(k + " geometry and GLB round trip", async () => {
        const a = preset(k),
            m = build(a)
        assert.ok(stats(m).triangles > 0)
        assert.ok(Math.abs(m.geometry.boundingBox!.min.y) < 0.00001)
        assert.deepEqual(m.geometry.attributes.position.array, build(a).geometry.attributes.position.array)
        const loaded = await new GLTFLoader().parseAsync(await glb(a), "")
        assert.equal(loaded.scene.children.length, 1)
        assert.equal((loaded.scene.children[0] as typeof m).geometry.attributes.position.count, m.geometry.attributes.position.count)
    })
test("budget and schema", async () => {
    await assert.rejects(run("export", { id: "stall", budget: 1 }))
    await assert.rejects(run("variant", { id: "stall", patch: { width: -1 } }))
    assert.ok(stats(build({ ...preset("promenade"), count: 16 })).triangles > 10000)
})
test("shared library revisions", async () => {
    const prev = process.cwd(),
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-"))
    try {
        process.chdir(dir)
        const e = save(preset("lamp"))
        save({ ...e.asset, name: "Riviera" }, e.id, 1)
        assert.throws(() => save(e.asset, e.id, 1))
        assert.equal(list().length, 2)
        const match = await run("search", { id: "riviera" })
        assert.ok(Array.isArray(match) && match[0].id === e.id)
    } finally {
        process.chdir(prev)
        for (const file of fs.readdirSync(path.join(dir, "library"))) fs.unlinkSync(path.join(dir, "library", file))
        fs.rmdirSync(path.join(dir, "library"))
        fs.rmdirSync(dir)
    }
})
test("MCP catalog", async () => {
    const c = new Client({ name: "test", version: "1" })
    try {
        await c.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", "tsx", "mcp.ts"] }))
        const names = (await c.listTools()).tools.map((t) => t.name)
        // The six original tools stay, plus every registry op flagged for MCP.
        for (const t of ["search", "describe", "validate", "variant", "export", "preview"]) assert.ok(names.includes("assets_" + t))
        const expected = [
            "assets_compare",
            "assets_audit",
            "assets_batch_preview",
            "assets_collection",
            "assets_variations",
            "assets_revise",
            "assets_approve",
            "assets_history",
            "assets_diff",
            "assets_batch_export",
            "scene_create",
            "scene_edit",
            "scene_preview",
            "scene_validate",
            "scene_export",
            "assets_batch",
            "cluster_save",
            "cluster_get",
            "cluster_list",
            "runtime_export",
            "assets_outline",
            "assets_family",
            "assets_similar",
            "assets_check",
            "assets_sheet",
            "assets_alias_backfill",
            "racing_mappings",
            "racing_mapping_save",
            "racing_import",
            "racing_readiness",
            "runtime_track_pack",
        ]
        for (const t of expected) assert.ok(names.includes(t), t)
        assert.equal(new Set(names).size, names.length)
        const r = await c.callTool({ name: "assets_search", arguments: { id: "bench" } })
        assert.match(JSON.stringify(r.content), /Park Bench/)
        const err = await c.callTool({ name: "assets_history", arguments: { id: "00000000-0000-4000-8000-000000000000" } })
        assert.equal(err.isError, true)
        assert.match(JSON.stringify(err.content), /NOT_FOUND|error/)
    } finally {
        await c.close()
    }
})
test("MCP core filter keeps the original catalog", async () => {
    const c = new Client({ name: "test", version: "1" })
    try {
        await c.connect(
            new StdioClientTransport({
                command: process.execPath,
                args: ["--import", "tsx", "mcp.ts"],
                env: { ...(process.env as Record<string, string>), FORMA_MCP_TOOLS: "core" },
            })
        )
        assert.equal((await c.listTools()).tools.length, 6)
    } finally {
        await c.close()
    }
})
import { audit, level, ready } from "./quality"
import { sources, match } from "./tools3d"
import { batchLevels } from "./runtime.js"
import * as T from "three"
import { component } from "./catalog"
test("reference snapshots and dynamic simplification", async () => {
    await ready
    for (const kind of kinds) {
        const m = build(preset(kind)),
            medium = level(m, 1),
            far = level(m, 2)
        if (sources[kind]) assert.ok(stats(build(preset(kind), false, true)).triangles > 0)
        assert.ok(stats(far).triangles <= stats(medium).triangles)
        assert.ok(stats(medium).triangles <= stats(m).triangles)
    }
    const loaded = await new GLTFLoader().parseAsync(await glb(preset("stall"), 2), "")
    assert.ok((loaded.scene.children[0] as T.Mesh).geometry.attributes.position.count / 3 < 760)
})
test("building kit, component snapshots and QA", () => {
    for (const type of ["link", "bevel", "lathe", "extrude", "pipe"] as const) {
        const a = { ...preset("assembly"), parts: [{ type, at: [2, 0, 0] as [number, number, number], radial: true, repeat: 3, mirror: true }] }
        assert.ok(stats(build(a)).triangles > 0)
    }
    const saved = { asset: preset("bench"), id: crypto.randomUUID(), revision: 2 }
    const a = { ...preset("assembly"), parts: [component(saved)] }
    assert.deepEqual(stats(build(a)), stats(build(saved.asset)))
    assert.ok(
        audit(
            build({
                ...preset("assembly"),
                parts: [
                    { type: "box", at: [0, 0, 0] },
                    { type: "box", at: [0, 4, 0] },
                ],
            })
        ).warnings.some((w) => w.includes("floating"))
    )
    assert.ok(audit(build({ ...preset("bench"), edits: [{ from: [88, 88, 88], to: [1, 1, 1] }] })).warnings.length)
    assert.ok(match(preset("fountain"), "brunnen"))
    assert.ok(match(preset("bench"), "parkbnk"))
})
test("instance selection, culling and cleanup", () => {
    const camera = new T.PerspectiveCamera()
    const models = [build(preset("lamp")), build(preset("lamp")), build(preset("lamp"))]
    const b = batchLevels(
        models,
        [8, 40, 90, 500].map((z) => new T.Matrix4().makeTranslation(0, 0, z))
    )
    b.update(camera)
    assert.deepEqual(
        b.batches.map((m: T.InstancedMesh) => m.count),
        [1, 1, 1]
    )
    camera.position.z = 500
    b.update(camera)
    assert.deepEqual(
        b.batches.map((m: T.InstancedMesh) => m.count),
        [1, 0, 0]
    )
    b.dispose()
})
