/**
 * Aliases, prop clusters, runtime export and the forma-runtime.js helper.
 * Every test works on a temporary copy of the library (FORMA_LIBRARY); the real library is never written.
 */
import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { call } from "../src/agents/ops"
import { run } from "../agent"
import { aliasProblem, expandRef, suggestAlias } from "../src/core/alias"
import { kinds } from "../catalog"
// @ts-expect-error plain JS module without types
import { createForma } from "../forma-runtime.js"

const SCOOTER = "97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed"
const CRATE = "e41b94f0"
const LAMP = "86a048e8"

/** Copy of the real library with only the files these tests need (fast) and redirected output and scenes. */
function sandbox() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-rt-"))
    const lib = path.join(dir, "library")
    fs.mkdirSync(path.join(lib, "meta"), { recursive: true })
    for (const f of fs.readdirSync("library")) if ([SCOOTER, CRATE, LAMP].some((p) => f.startsWith(p)) && f.endsWith(".json")) fs.copyFileSync(path.join("library", f), path.join(lib, f))
    for (const f of fs.readdirSync("library/meta"))
        if ([SCOOTER, CRATE, LAMP].some((p) => f.startsWith(p))) fs.copyFileSync(path.join("library/meta", f), path.join(lib, "meta", f))
    const prev = { lib: process.env.FORMA_LIBRARY, out: process.env.FORMA_OUTPUT, scenes: process.env.FORMA_SCENES }
    process.env.FORMA_LIBRARY = lib
    process.env.FORMA_OUTPUT = path.join(dir, "output")
    process.env.FORMA_SCENES = path.join(dir, "scenes")
    const ids = Object.fromEntries(
        [CRATE, LAMP].map((p) => [p, fs.readdirSync(lib).find((f) => f.startsWith(p))!.split(".")[0]])
    ) as Record<string, string>
    return {
        dir,
        lib,
        crate: ids[CRATE],
        lamp: ids[LAMP],
        revisionFiles: () => fs.readdirSync(lib).filter((f) => f.endsWith(".json")).sort(),
        close() {
            if (prev.lib === undefined) delete process.env.FORMA_LIBRARY
            else process.env.FORMA_LIBRARY = prev.lib
            if (prev.out === undefined) delete process.env.FORMA_OUTPUT
            else process.env.FORMA_OUTPUT = prev.out
            if (prev.scenes === undefined) delete process.env.FORMA_SCENES
            else process.env.FORMA_SCENES = prev.scenes
            fs.rmSync(dir, { recursive: true, force: true })
        },
    }
}
const code = async (p: Promise<unknown>) => {
    try {
        await p
    } catch (e) {
        return (e as { code?: string }).code ?? String(e)
    }
    return "ok"
}

test("alias rules and expansion are pure and predictable", () => {
    assert.equal(aliasProblem("sole-scooter", kinds), undefined)
    assert.match(aliasProblem("bench", kinds)!, /preset/)
    assert.match(aliasProblem("approved", kinds)!, /reserved/)
    assert.ok(aliasProblem("Sole Scooter", kinds))
    assert.ok(aliasProblem(SCOOTER, kinds))
    assert.equal(suggestAlias("Sole Scooter"), "sole-scooter")
    assert.equal(suggestAlias("Großer Brunnen 2"), "grosser-brunnen-2")
    const lookup = (n: string) => (n === "scooter" ? SCOOTER : undefined)
    assert.equal(expandRef("scooter@2", lookup), SCOOTER + "@2")
    assert.equal(expandRef("scooter@approved", lookup), SCOOTER + "@approved")
    assert.equal(expandRef("bench", lookup), "bench")
    assert.equal(expandRef(SCOOTER, lookup), SCOOTER)
})

test("aliases resolve in ops, original tools and scene refs without new revisions", async () => {
    const box = sandbox()
    try {
        const before = box.revisionFiles()
        await call("assets_meta", { ids: [SCOOTER], patch: { alias: "sole-scooter" } })
        assert.deepEqual(box.revisionFiles(), before, "setting an alias writes no revision")
        // Unique, and presets/reserved names are refused.
        assert.equal(await code(call("assets_meta", { ids: [box.crate], patch: { alias: "sole-scooter" }, expectedEtag: 0 })), "CONFLICT")
        assert.equal(await code(call("assets_meta", { ids: [box.crate], patch: { alias: "bench" }, expectedEtag: 0 })), "INVALID")
        // Registry ops accept the alias where a UUID is required.
        const h = (await call("assets_history", { id: "sole-scooter" })) as { id: string; revisions: unknown[] }
        assert.equal(h.id, SCOOTER)
        assert.equal(await code(call("assets_history", { id: "no-such-alias" })), "NOT_FOUND")
        const audit = (await call("assets_audit", { id: "sole-scooter@2", mode: "summary" })) as { revision?: number }
        assert.ok(audit)
        // Original tools: describe by alias, search lists the alias.
        const d = (await run("describe", { id: "sole-scooter" })) as { asset: { name: string } }
        assert.equal(d.asset.name, "Sole Scooter")
        const found = (await run("search", { id: "sole-scooter" })) as { id: string; alias?: string }[]
        assert.deepEqual(found.map((f) => [f.id, f.alias]), [[SCOOTER, "sole-scooter"]])
        // Scene documents store the UUID, so renaming the alias later never breaks them.
        const created = (await call("scene_create", { name: "Alias test" })) as { id: string; revision: number }
        await call("scene_edit", {
            id: created.id,
            expectedRevision: created.revision,
            edits: [{ op: "add_instance", instance: { ref: { asset: "sole-scooter", mode: "latest" }, position: [1, 0, 0] } }],
        })
        const scene = (await call("scene_get", { id: created.id })) as { scene: { instances: { ref: { asset: string } }[] } }
        assert.equal(scene.scene.instances[0].ref.asset, SCOOTER)
        // Clearing frees the name.
        await call("assets_meta", { ids: [SCOOTER], patch: { alias: null } })
        assert.equal(await code(call("assets_history", { id: "sole-scooter" })), "NOT_FOUND")
    } finally {
        box.close()
    }
})

test("clusters store asset references, revise with conflicts and share the alias namespace", async () => {
    const box = sandbox()
    try {
        await call("assets_meta", { ids: [box.crate], patch: { alias: "rio-crate" } })
        const members = [
            { ref: { asset: "bench" }, position: [0, 0, 0] },
            { ref: { asset: "rio-crate" }, position: [1.2, 0, 0.4], rotation: [0, 0.5, 0], scale: [0.8, 0.8, 0.8] },
            { ref: { asset: box.lamp, mode: "pinned", revision: 2 }, position: [-1.4, 0, 0] },
        ]
        const saved = (await call("cluster_save", { id: "plaza-corner", name: "Plaza corner", members, expectedRevision: 0 })) as { revision: number }
        assert.equal(saved.revision, 1)
        const got = (await call("cluster_get", { id: "plaza-corner" })) as { cluster: { members: { ref: { asset: string }; scale: number[] }[] } }
        assert.equal(got.cluster.members[1].ref.asset, box.crate, "alias stored as UUID")
        assert.deepEqual(got.cluster.members[0].scale, [1, 1, 1])
        const file = fs.readFileSync(path.join(box.lib, "clusters", "plaza-corner.1.json"), "utf8")
        assert.ok(file.length < 2000 && !file.includes("parts"), "no geometry or recipe copied")
        assert.equal(await code(call("cluster_save", { id: "plaza-corner", members, expectedRevision: 0 })), "CONFLICT")
        const v2 = (await call("cluster_save", { id: "plaza-corner", members: members.slice(0, 2), expectedRevision: 1 })) as { revision: number }
        assert.equal(v2.revision, 2)
        assert.ok(fs.existsSync(path.join(box.lib, "clusters", "plaza-corner.1.json")), "revision 1 kept")
        // Shared namespace in both directions.
        assert.equal(await code(call("cluster_save", { id: "rio-crate", members, expectedRevision: 0 })), "CONFLICT")
        assert.equal(await code(call("assets_meta", { ids: [box.lamp], patch: { alias: "plaza-corner" }, expectedEtag: 0 })), "CONFLICT")
        assert.equal(await code(call("cluster_save", { id: "broken", members: [{ ref: { asset: "missing-alias" } }], expectedRevision: 0 })), "NOT_FOUND")
        const listed = (await call("cluster_list", {})) as { clusters: { id: string; revision: number; members: number }[] }
        assert.deepEqual(listed.clusters, [{ id: "plaza-corner", revision: 2, name: "Plaza corner", members: 2 }])
    } finally {
        box.close()
    }
})

/** Node loader for the runtime helper: parse the exported GLB files directly. */
const nodeLoader = (dir: string, counter: { n: number }) => async (file: string) => {
    counter.n++
    const buf = fs.readFileSync(path.join(dir, file))
    const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "")
    let mesh: T.Mesh | undefined
    gltf.scene.traverse((o) => (mesh ??= (o as T.Mesh).isMesh ? (o as T.Mesh) : undefined))
    return mesh!
}

test("runtime export writes each revision once; createForma spawns assets and clusters by name", async () => {
    const box = sandbox()
    try {
        await call("assets_meta", { ids: [SCOOTER], patch: { alias: "sole-scooter" } })
        await call("cluster_save", {
            id: "scooter-pair",
            members: [
                { ref: { asset: "sole-scooter" }, position: [-0.8, 0, 0] },
                { ref: { asset: "sole-scooter" }, position: [0.8, 0, 0], rotation: [0, Math.PI, 0] },
                { ref: { asset: "bench" }, position: [0, 0, 2] },
            ],
            expectedRevision: 0,
        })
        const latest = Math.max(...box.revisionFiles().filter((f) => f.startsWith(SCOOTER + ".")).map((f) => Number(f.split(".")[1])))
        const pinned = SCOOTER + "@" + latest
        const out = (await call("runtime_export", { assets: ["sole-scooter", pinned, "bench", "lamp"], clusters: ["scooter-pair"], dir: "pkg" })) as {
            dir: string
            assets: number
            names: string[]
        }
        assert.equal(out.assets, 3, "scooter (alias, pinned UUID, cluster member) exported once, plus bench and lamp")
        const manifest = JSON.parse(fs.readFileSync(path.join(out.dir, "forma.json"), "utf8"))
        assert.equal(manifest.format, "forma.runtime")
        assert.equal(manifest.names["sole-scooter"], pinned)
        assert.equal(fs.readdirSync(path.join(out.dir, "assets")).length, 3)
        for (const f of ["runtime.js", "forma-runtime.js", "forma-game.js", "game-cache.js"]) assert.ok(fs.existsSync(path.join(out.dir, f)))

        const scene = new T.Scene()
        const loads = { n: 0 }
        const forma = await createForma(scene, manifest, { load: nodeLoader(out.dir, loads) })
        const handles = []
        for (let i = 0; i < 120; i++) handles.push(forma.spawn(["bench", "lamp", "sole-scooter"][i % 3], [(i % 12) * 3, 0, Math.floor(i / 12) * 3], { rotation: i * 0.1 }))
        const pair = forma.spawn("scooter-pair", [0, 0, -10], { rotation: Math.PI / 2 })
        await forma.ready
        assert.equal(loads.n, 9, "3 assets x 3 LODs, loaded once each")
        const camera = new T.PerspectiveCamera(60, 1, 0.1, 1000)
        camera.position.set(15, 20, 40)
        camera.lookAt(15, 0, 10)
        camera.updateMatrixWorld()
        forma.update(camera)
        let s = forma.stats()
        assert.equal(s.instances, 123)
        assert.equal(s.assets, 3)
        assert.ok(s.drawCalls >= 3 && s.drawCalls <= 9, "one draw call per asset and visible LOD: " + s.drawCalls)
        // Cluster members carry the cluster transform.
        const child = pair.children[1]
        const p = new T.Vector3().setFromMatrixPosition(child.matrix)
        assert.ok(Math.abs(p.x) < 1e-6 && Math.abs(p.z - -10.8) < 1e-6, "rotated member offset " + p.toArray())
        forma.move(pair, [5, 0, -10])
        assert.ok(new T.Vector3().setFromMatrixPosition(pair.children[2].matrix).distanceTo(new T.Vector3(5, 0, -10)) > 1)
        // Remove a single instance and a whole cluster.
        forma.remove(handles[0])
        forma.remove(pair)
        forma.remove(pair)
        forma.update(camera)
        assert.equal(forma.stats().instances, 119)
        // Growing past the allocated capacity rebuilds the batches transparently.
        for (let i = 0; i < 200; i++) forma.spawn("bench", [i, 0, 50])
        forma.update(camera)
        s = forma.stats()
        assert.equal(s.instances, 319)
        assert.equal(loads.n, 9, "spawning more copies loads nothing new")
        assert.throws(() => forma.spawn("unknown-thing"), /Unknown Forma asset/)
        forma.dispose()
        assert.equal(scene.children.length, 0)
        assert.throws(() => forma.spawn("bench"), /disposed/)
    } finally {
        box.close()
    }
})

import { applyDelta } from "../src/core/delta"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

test("delta updates merge parts by ID, patch colour slots and remove keys", () => {
    const base = {
        kind: "assembly",
        name: "Kit",
        seed: 3,
        colors: ["#111111", "#222222", "#333333"],
        parts: [
            { type: "box", at: [0, 0, 0] },
            { id: "seat", type: "box", at: [0, 1, 0], size: [1, 0.1, 1] },
            { type: "cylinder", at: [1, 0, 0] },
        ],
    }
    const next = applyDelta(base, {
        name: "Kit 2",
        seed: null,
        colors: { 1: "#ff0000" },
        parts: [{ id: "seat", at: [0, 1.2, 0] }, { id: "p0", remove: true }, { type: "sphere", at: [2, 0, 0] }],
    }) as typeof base & { seed?: number }
    assert.equal(next.name, "Kit 2")
    assert.equal(next.seed, undefined)
    assert.deepEqual(next.colors, ["#111111", "#ff0000", "#333333"])
    assert.deepEqual(
        next.parts.map((p: { id?: string }) => p.id),
        ["seat", "p2", undefined],
        "p2 keeps its ID although p0 was removed; the new part is appended"
    )
    assert.deepEqual(next.parts[0].size, [1, 0.1, 1])
    assert.deepEqual(next.parts[0].at, [0, 1.2, 0])
    assert.deepEqual(base.parts[1].at, [0, 1, 0], "input not mutated")
})

test("assets_batch creates and delta-updates in one all-or-nothing call", async () => {
    const box = sandbox()
    try {
        const files = box.revisionFiles().length
        const created = (await call("assets_batch", {
            create: [
                { from: "bench", patch: { name: "Bench A", width: 0.9 }, alias: "bench-a" },
                { from: "bench", patch: { name: "Bench B", width: 1.2 } },
            ],
            budget: 500,
        })) as { id: string; revision: number; triangles: number; alias?: string }[]
        assert.equal(created.length, 2)
        assert.deepEqual(Object.keys(created[0]).sort(), ["alias", "id", "revision", "triangles"], "minimal answer")
        assert.equal(box.revisionFiles().length, files + 2)
        const updated = (await call("assets_batch", {
            update: [
                { id: "bench-a", patch: { colors: { 0: "#2f7d6b" } }, expectedRevision: 1 },
                { id: created[1].id, patch: { width: 1.3 } },
            ],
        })) as { id: string; revision: number }[]
        assert.deepEqual(updated.map((u) => u.revision), [2, 2])
        const d = (await run("describe", { id: "bench-a" })) as { asset: { colors: string[]; width: number } }
        assert.equal(d.asset.colors[0], "#2f7d6b")
        assert.equal(d.asset.width, 0.9, "untouched fields kept")
        // One bad item: nothing is written, every error is listed.
        const count = box.revisionFiles().length
        const err = (await call("assets_batch", {
            create: [{ from: "bench", patch: { width: 1 } }, { from: "nope" }],
            update: [{ id: "bench-a", patch: { width: 1 }, expectedRevision: 1 }],
        }).catch((e) => e)) as { code: string; details: { errors: { index: number; op: string; error: { code: string } }[] } }
        assert.equal(err.code, "INVALID")
        assert.deepEqual(
            err.details.errors.map((e) => [e.op, e.index, e.error.code]),
            [
                ["create", 1, "NOT_FOUND"],
                ["update", 0, "CONFLICT"],
            ]
        )
        assert.equal(box.revisionFiles().length, count)
        assert.equal(((await call("assets_batch", { create: [{ from: "bench" }], budget: 10 }).catch((e) => e)) as { code: string }).code, "INVALID")
    } finally {
        box.close()
    }
})

test("compact MCP mode: small tool list, minimal answers, full details on request", async () => {
    const box = sandbox()
    const c = new Client({ name: "test", version: "1" })
    try {
        await c.connect(
            new StdioClientTransport({
                command: process.execPath,
                args: ["--import", "tsx", "mcp.ts"],
                env: { ...(process.env as Record<string, string>), FORMA_MCP_TOOLS: "compact" },
            })
        )
        const names = (await c.listTools()).tools.map((t) => t.name).sort()
        assert.deepEqual(names, [
            "assets_batch",
            "assets_describe",
            "assets_export",
            "assets_preview",
            "assets_search",
            "assets_validate",
            "assets_variant",
            "cluster_save",
            "runtime_export",
        ])
        const body = async (name: string, args: Record<string, unknown>) => JSON.parse(((await c.callTool({ name, arguments: args })).content as { text: string }[])[0].text)
        assert.deepEqual(await body("assets_search", { id: "parkbank" }), [["bench", "Park Bench"]])
        assert.deepEqual(Object.keys(await body("assets_describe", { id: "bench" })).sort(), ["asset", "count"])
        assert.ok("dna" in (await body("assets_describe", { id: "bench", detail: true })))
        const v = await body("assets_validate", { id: "bench", budget: 500 })
        assert.deepEqual(Object.keys(v).sort(), ["size", "triangles", "withinBudget"])
    } finally {
        await c.close()
        box.close()
    }
})
