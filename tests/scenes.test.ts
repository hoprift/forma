import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { preset } from "../catalog"
import { History } from "../src/core/history"
import { parseScene, emptyScene, applyEdits, templateScene, refString, SCENE_FORMAT, type Scene, type PathRule } from "../src/scenes/schema"
import { derive, bake, placePath, prng, pathCurve, inZone } from "../src/scenes/placement"
import { validate, resolveSceneRef } from "../src/scenes/validate"
import { sceneGlb, sceneZip, exportPlan } from "../src/scenes/export"

const withPath = (patch: Partial<PathRule> = {}): Scene =>
    parseScene({
        ...emptyScene("Paths", "scene_paths"),
        paths: [
            {
                id: "p1",
                points: [
                    [0, 0, 0],
                    [100, 0, 0],
                ],
                assets: [{ ref: { asset: "lamp" } }],
                spacing: 10,
                ...patch,
            },
        ],
        rules: { collision: false },
    })

test("schema: defaults, back-compat and edits", () => {
    const s = parseScene({ format: SCENE_FORMAT, id: "old_scene", name: "Old" })
    assert.equal(s.version, 1)
    assert.equal(s.revision, 0)
    assert.deepEqual(s.layers.map((l) => l.id), ["default"])
    assert.deepEqual(s.render.lodDistances, [24, 65, 210])
    assert.equal(s.environment.preset, "day")
    // Future fields are ignored, known ones kept
    const future = parseScene({ format: SCENE_FORMAT, version: 3, id: "f", name: "F", futureThing: { a: 1 }, instances: [{ id: "a", ref: { asset: "bench" }, extra: 1 }] })
    assert.equal(future.instances[0].ref.mode, "latest")
    assert.deepEqual(future.instances[0].scale, [1, 1, 1])
    assert.ok(!("futureThing" in future))
    assert.throws(() => parseScene({ format: "other", id: "x", name: "x" }))
    // Patches do not reset unspecified fields to defaults
    let e = applyEdits(s, [{ op: "add_instance", instance: { id: "i1", ref: { asset: "bench", mode: "latest" }, position: [1, 0, 2], rotation: [0, 0, 0], scale: [2, 2, 2], layer: "default" } }])
    e = applyEdits(e, [{ op: "update_instance", id: "i1", patch: { position: [5, 0, 5] } }])
    assert.deepEqual(e.instances[0].scale, [2, 2, 2])
    assert.deepEqual(e.instances[0].position, [5, 0, 5])
    e = applyEdits(e, [{ op: "set_environment", environment: { preset: "night" } }])
    assert.equal(e.environment.shadows, "low")
    assert.throws(() => applyEdits(e, [{ op: "remove_instance", id: "nope" }]), /Unknown instance/)
    assert.equal(refString({ asset: "x", mode: "pinned", revision: 3 }), "x@3")
    for (const t of ["empty", "promenade", "plaza"] as const) assert.equal(templateScene(t, "T").format, SCENE_FORMAT)
})

test("placement: deterministic, spacing, both sides, exclusion and min distance", () => {
    const s = withPath()
    const a = derive(s),
        b = derive(s)
    assert.deepEqual(a, b)
    assert.equal(a.length, 11) // 0..100 every 10 m
    for (let i = 1; i < a.length; i++) assert.ok(Math.abs(a[i].position[0] - a[i - 1].position[0] - 10) < 1e-3)
    const both = derive(withPath({ bothSides: true, offset: 4 }))
    assert.equal(both.length, 22)
    assert.ok(both.filter((g) => g.position[2] > 3.9).length === 11 && both.filter((g) => g.position[2] < -3.9).length === 11)
    // Mirrored side faces the other way
    assert.ok(Math.abs(Math.abs(both[0].rotation[1] - both[1].rotation[1]) - Math.PI) < 1e-4)
    // Jitter and weighted choice stay deterministic per seed, change with seed
    const j = (seed: number) =>
        derive(withPath({ seed, jitter: { position: 1, rotation: 0.5, scale: 0.2 }, assets: [{ ref: { asset: "lamp", mode: "latest" }, weight: 1 }, { ref: { asset: "bench", mode: "latest" }, weight: 3 }] }))
    assert.deepEqual(j(5), j(5))
    assert.notDeepEqual(j(5), j(6))
    assert.ok(j(5).some((g) => g.ref.asset === "bench") && j(5).some((g) => g.ref.asset === "lamp"))
    // Closed path does not place a duplicate at the seam
    const closed = withPath({ closed: true, points: [[0, 0, 0], [40, 0, 0], [40, 0, 40], [0, 0, 40]] })
    const c = derive(closed)
    const len = pathCurve(closed.paths[0]).getLength()
    assert.equal(c.length, Math.ceil(len / 10 - 1e-9))

    // Scatter: min distance, exclusion zones, erase stamps
    const sc = parseScene({
        ...emptyScene("S", "s"),
        scatters: [
            {
                id: "sc",
                assets: [{ ref: { asset: "palm" } }],
                stamps: [
                    { center: [0, 0], radius: 30, density: 8, seed: 1 },
                    { center: [20, 0], radius: 6, erase: true },
                ],
                minDistance: 3,
                seed: 4,
            },
        ],
        rules: { exclusions: [{ center: [0, 0], radius: 8 }, { min: [-30, -30], max: [-20, -20] }] },
    })
    const pts = derive(sc)
    assert.deepEqual(pts, derive(sc))
    assert.ok(pts.length > 50, "scatter produced " + pts.length)
    for (let i = 0; i < pts.length; i++) {
        const [x, , z] = pts[i].position
        assert.ok(!sc.rules.exclusions.some((zone) => inZone(zone, x, z)), "inside exclusion")
        assert.ok((x - 20) ** 2 + z ** 2 > 36, "inside erase stamp")
        assert.equal(pts[i].position[1], 0)
        for (let k = i + 1; k < pts.length; k++) assert.ok(Math.hypot(x - pts[k].position[0], z - pts[k].position[2]) >= 3 - 1e-6, "min distance")
    }
    // Collision against regular instances
    const blocked = parseScene({ ...withPath(), rules: { collision: true }, instances: [{ id: "big", ref: { asset: "lamp" }, position: [50, 0, 0], scale: [6, 1, 6] }] })
    const free = derive(blocked)
    assert.ok(!free.some((g) => Math.abs(g.position[0] - 50) < 1))
    // Bake converts rules into regular instances
    const baked = bake(s)
    assert.equal(baked.paths.length, 0)
    assert.equal(baked.instances.length, 11)
    assert.equal(new Set(baked.instances.map((i) => i.id)).size, 11)
    assert.ok(prng(1)() !== prng(2)())
    assert.equal(placePath({ ...s.paths[0], hidden: true }, undefined as never).length, 0)
})

test("history: scene edits undo and redo, one step per drag", () => {
    const h = new History<Scene>(withPath())
    h.set(applyEdits(h.current, [{ op: "add_instance", instance: { id: "a", ref: { asset: "bench", mode: "latest" }, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], layer: "default" } }]))
    h.begin()
    for (let x = 1; x <= 5; x++) h.set(applyEdits(h.current, [{ op: "update_instance", id: "a", patch: { position: [x, 0, 0] } }]))
    h.commit()
    assert.equal(h.depth.undo, 2)
    h.undo()
    assert.deepEqual(h.current.instances[0].position, [0, 0, 0])
    h.redo()
    assert.deepEqual(h.current.instances[0].position, [5, 0, 0])
    h.begin()
    h.set(applyEdits(h.current, [{ op: "remove_instance", id: "a" }]))
    h.cancel()
    assert.equal(h.current.instances.length, 1)
    h.undo()
    h.undo()
    assert.equal(h.current.instances.length, 0)
})

test("store: immutable revisions and conflicts (isolated FORMA_SCENES)", async () => {
    const prev = process.env.FORMA_SCENES
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-scenes-"))
    process.env.FORMA_SCENES = dir
    try {
        const store = await import("../src/scenes/store")
        const s = emptyScene("Harbour", "harbour")
        const r1 = store.save(s, 0)
        assert.equal(r1.revision, 1)
        assert.throws(() => store.save(s, 0), (e: Error & { code?: string }) => e.code === "CONFLICT")
        const r2 = store.save({ ...r1, name: "Harbour 2" }, 1)
        assert.equal(r2.revision, 2)
        assert.equal(store.get("harbour").name, "Harbour 2")
        assert.equal(store.get("harbour", 1).name, "Harbour")
        assert.deepEqual(store.revisions("harbour"), [1, 2])
        assert.equal(store.list()[0].revision, 2)
        assert.equal(store.save({ ...r2, name: "dry" }, 2, true).revision, 3)
        assert.equal(store.latestRevision("harbour"), 2)
        assert.throws(() => store.get("harbour", 9), /no revision/)
        assert.throws(() => store.get("../evil"))
        // Revision files are never overwritten
        assert.deepEqual(fs.readdirSync(dir).sort(), ["harbour.1.json", "harbour.2.json"])
        // scene ops: create, edit with conflict, validate
        const { sceneOps } = await import("../src/agents/scene-ops")
        const run = (name: string, input: unknown) => sceneOps[name].run(sceneOps[name].input.parse(input) as never)
        const c = (await run("scene_create", { name: "Ops", template: "promenade", id: "ops_scene" })) as { id: string; revision: number }
        assert.equal(c.revision, 1)
        const e = (await run("scene_edit", {
            id: "ops_scene",
            expectedRevision: 1,
            edits: [{ op: "add_instance", instance: { ref: { asset: "fountain" }, position: [0, 0, 30] } }],
            bake: ["path_promenade"],
        })) as { revision: number; instances: number; paths: number }
        assert.equal(e.revision, 2)
        assert.equal(e.paths, 0)
        assert.ok(e.instances > 10)
        await assert.rejects(Promise.resolve().then(() => run("scene_edit", { id: "ops_scene", expectedRevision: 1, edits: [] })), /revision 2/)
        const v = (await run("scene_validate", { id: "ops_scene" })) as { ok: boolean; stats: { instances: { regular: number } } }
        assert.ok(v.ok)
    } finally {
        if (prev === undefined) delete process.env.FORMA_SCENES
        else process.env.FORMA_SCENES = prev
        fs.rmSync(dir, { recursive: true, force: true })
    }
})

test("validation: missing assets, pinned and approved references, placement and budget (isolated library)", async () => {
    const prevLib = process.env.FORMA_LIBRARY
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-lib-"))
    process.env.FORMA_LIBRARY = dir
    try {
        const { save, list } = await import("../library")
        const store = await import("../src/library/store")
        const e = save({ ...preset("bench"), name: "Rio Bench" })
        save({ ...e.asset, width: 1.3 }, e.id, 1)
        const entries = list()
        const approvedOf = (id: string) => store.readMeta(id).approvedRevision
        // Resolution
        assert.equal((resolveSceneRef({ asset: e.id, mode: "latest" }, entries, approvedOf) as { revision: number }).revision, 2)
        assert.equal((resolveSceneRef({ asset: e.id, mode: "pinned", revision: 1 }, entries, approvedOf) as { revision: number }).revision, 1)
        const noApproval = resolveSceneRef({ asset: e.id, mode: "approved" }, entries, approvedOf)
        assert.ok(!noApproval.ok && /no approved revision/.test(noApproval.message))
        store.approve(e.id, 1)
        assert.equal((resolveSceneRef({ asset: e.id, mode: "approved" }, entries, approvedOf) as { revision: number }).revision, 1)
        const pinnedMissing = resolveSceneRef({ asset: e.id, mode: "pinned", revision: 7 }, entries, approvedOf)
        assert.ok(!pinnedMissing.ok && /no revision 7/.test(pinnedMissing.message))
        const missing = "00000000-0000-4000-8000-000000000000"
        const s = parseScene({
            ...emptyScene("V", "v"),
            instances: [
                { id: "ok", ref: { asset: e.id, mode: "approved" }, position: [0, 0, 0] },
                { id: "overlap", ref: { asset: e.id, mode: "pinned", revision: 1 }, position: [0.2, 0, 0] },
                { id: "gone", ref: { asset: missing }, position: [10, 0, 0] },
                { id: "pin", ref: { asset: e.id, mode: "pinned", revision: 7 }, position: [20, 0, 0] },
                { id: "sunk", ref: { asset: "lamp" }, position: [30, -1, 0] },
                { id: "zone", ref: { asset: "lamp" }, position: [40, 0, 0] },
            ],
            rules: { exclusions: [{ center: [40, 0], radius: 2 }] },
        })
        const r = await validate(s, entries, approvedOf)
        assert.equal(r.ok, false)
        assert.deepEqual(r.errors.map((x) => x.instance).sort(), ["gone", "pin"])
        assert.match(r.errors.find((x) => x.instance === "gone")!.message, /Missing asset/)
        const codes = r.warnings.map((w) => w.code)
        assert.ok(codes.includes("OVERLAP") && codes.includes("BELOW_GROUND") && codes.includes("IN_EXCLUSION"), codes.join(","))
        // bench@1 (approved and pinned resolve to the same geometry) and the lamp preset
        assert.equal(r.stats.uniqueAssets, 2)
        assert.equal(r.stats.missing, 2)
        assert.equal(r.stats.drawCalls, 2 * 3 + 1)
        assert.ok(r.stats.triangles.lod0 > r.stats.triangles.lod2)
    } finally {
        if (prevLib === undefined) delete process.env.FORMA_LIBRARY
        else process.env.FORMA_LIBRARY = prevLib
        fs.rmSync(dir, { recursive: true, force: true })
    }
})

test("export: scene GLB uses GPU instancing (one geometry per asset) and ZIP package", async () => {
    const s = parseScene({
        ...emptyScene("Export", "export_scene"),
        instances: [
            { id: "a", ref: { asset: "bench" }, position: [0, 0, 0] },
            { id: "b", ref: { asset: "bench" }, position: [3, 0, 0], rotation: [0, 1, 0] },
            { id: "c", ref: { asset: "lamp" }, position: [6, 0, 0] },
        ],
        paths: [
            {
                id: "p",
                points: [
                    [0, 0, 10],
                    [40, 0, 10],
                ],
                assets: [{ ref: { asset: "lamp" } }],
                spacing: 10,
            },
        ],
        cameras: [{ id: "cam", name: "Main", position: [10, 10, 10], target: [0, 0, 0] }],
    })
    const plan = await exportPlan(s, [], () => undefined)
    assert.equal(plan.instances, 8)
    const buf = await sceneGlb(s, [], () => undefined, plan)
    const gltf = await new GLTFLoader().parseAsync(buf, "")
    const json = gltf.parser.json as { meshes: unknown[]; extensionsUsed?: string[] }
    assert.ok(json.extensionsUsed?.includes("EXT_mesh_gpu_instancing"))
    assert.equal(json.meshes.length, 2, "one mesh (geometry) per unique asset")
    const inst: T.InstancedMesh[] = []
    gltf.scene.traverse((o) => {
        if ((o as T.InstancedMesh).isInstancedMesh) inst.push(o as T.InstancedMesh)
    })
    assert.equal(inst.length, 2)
    assert.deepEqual(inst.map((m) => m.count).sort(), [2, 6])
    assert.equal(gltf.cameras.length, 1)
    const z = await sceneZip(s, [], () => undefined, { runtime: fs.readFileSync("runtime.js", "utf8") })
    for (const f of ["scene.json", "manifest.json", "instances.json", "cameras.json", "runtime.js", "scene-runtime.js", "assets/preset_bench/lod2.glb"]) assert.ok(z.files.includes(f), f)
    assert.equal(z.manifest.assets.length, 2)
    assert.ok(z.zip.byteLength > 1000)
})
