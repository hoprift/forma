/**
 * Forma 1.1.0: full transforms in forma.world, exact prop export, Three.js map recorder (isolated process),
 * conversion, reimport with conflicts and pack verification. Worlds, output and the fixture game live in temp folders.
 */
import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { parseWorld, emptyWorld, type World } from "../src/worlds/schema"
import { TransformResolver, localMatrix, decompose, toFields, scaleVec, hierarchyIssues, transformHash } from "../src/worlds/transform"
import { compile } from "../src/worlds/kit"
import { validateWorld } from "../src/worlds/analyze"
import { worldPropsGlb, worldPack, flipWinding } from "../src/worlds/export"
import { parseCapture, captureHash } from "../src/import/capture"
import { convertCapture } from "../src/import/convert"
import { reimport, stampHashes } from "../src/import/reimport"
import type { AssetMatch } from "../src/import/match"
import type { Entry } from "../catalog"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-import-"))
process.env.FORMA_WORLDS = path.join(tmp, "worlds")
process.env.FORMA_OUTPUT = path.join(tmp, "out")
const near = (a: number, b: number, eps = 1e-5) => assert.ok(Math.abs(a - b) < eps, a + " != " + b)

test("transform: old yaw/scale fields give the same matrix as before", () => {
    const m = localMatrix({ position: [1, 2, 3], yaw: 0.7, scale: 2 })
    const ref = new T.Matrix4().compose(new T.Vector3(1, 2, 3), new T.Quaternion().setFromEuler(new T.Euler(0, 0.7, 0)), new T.Vector3(2, 2, 2))
    m.elements.forEach((v, i) => near(v, ref.elements[i]))
    const f = toFields(m)
    assert.equal(f.scale, 2)
    near(f.yaw!, 0.7)
    assert.equal(f.quaternion, undefined)
})

test("transform: per-axis scale, quaternion priority, pivot, parents, mirror and shear", () => {
    // Quaternion beats rotation beats yaw.
    const q = new T.Quaternion().setFromEuler(new T.Euler(0.3, 0, 0))
    const a = decompose(localMatrix({ position: [0, 0, 0], yaw: 1, rotation: [0, 0, 1], quaternion: [q.x, q.y, q.z, q.w] }))
    near(a.quaternion[0], q.x)
    // Pivot: rotating 180° about a pivot at x=1 moves the origin to x=2.
    const p = new T.Vector3(0, 0, 0).applyMatrix4(localMatrix({ position: [1, 0, 0], yaw: Math.PI, pivot: [1, 0, 0] }))
    near(p.x, 2)
    // Parent chain with per-axis scale.
    const tr = new TransformResolver([
        { id: "g1", position: [10, 0, 0], scale: [2, 1, 1] },
        { id: "g2", parent: "g1", position: [1, 0, 0] },
    ])
    const w = new T.Vector3().applyMatrix4(tr.world({ position: [1, 0, 0], parent: "g2" }))
    near(w.x, 14)
    // Mirror: negative scale and negative determinant.
    const d = decompose(localMatrix({ position: [0, 0, 0], scale: [-1, 1, 1] }))
    assert.equal(d.mirrored, true)
    assert.deepEqual(scaleVec([-1, 1, 1]), [-1, 1, 1])
    // Shear: non-uniform parent scale with a rotated child.
    const tr2 = new TransformResolver([{ id: "s", position: [0, 0, 0], scale: [3, 1, 1] }])
    assert.ok(decompose(tr2.world({ position: [0, 0, 0], yaw: 0.5, parent: "s" })).shear > 0.01)
    // Cycles are rejected, unknown parents reported.
    assert.deepEqual(hierarchyIssues([{ id: "x", position: [0, 0, 0], parent: "y" }, { id: "y", position: [0, 0, 0], parent: "x" }], []).map((i) => i.code), ["PARENT_CYCLE", "PARENT_CYCLE"])
    const base = emptyWorld("T", "world_tr")
    assert.throws(() => parseWorld({ ...base, groups: [{ id: "x", parent: "y" }, { id: "y", parent: "x" }] }), /own ancestor/)
})

test("schema: scalar scale and yaw stay valid, extended fields parse, blocks rotate fully", () => {
    const w = parseWorld({
        ...emptyWorld("T", "world_schema"),
        groups: [{ id: "g", position: [0, 0, 0], quaternion: [0, 0, 0.3826834, 0.9238795] }],
        props: [
            { id: "a", kit: "chair", position: [0, 0, 0], scale: 1.2 },
            { id: "b", kit: "table", position: [2, 0, 0], scale: [1, 2, 1], parent: "g" },
        ],
        blocks: [
            { id: "k1", shape: "box", position: [0, 0, 5], size: [1, 1, 1], quaternion: [0.3826834, 0, 0, 0.9238795] },
            { id: "k2", shape: "cone", position: [3, 0, 5], size: [1, 2, 1], taper: 0 },
            { id: "k3", shape: "sphere", position: [6, 0, 5], size: [1, 1, 1], segments: 8 },
        ],
    })
    assert.equal(w.props[0].scale, 1.2)
    const c = compile(w)
    const k1 = c.solids.find((s) => s.src === "k1")!
    assert.ok(k1.q, "full rotation kept as quaternion")
    near(k1.c[1], new T.Vector3(0, 0.5, 0).applyQuaternion(new T.Quaternion(0.3826834, 0, 0, 0.9238795)).y, 1e-3)
    assert.equal(c.solids.find((s) => s.src === "k2")!.kind, "cone")
    assert.equal(c.colliders.find((k) => k.src === "k3")!.shape, "sphere")
    assert.equal(validateWorld(w).errors.length, 0)
})

test("export: mirrored instances flip winding, sheared props are baked, reproducible bytes", async () => {
    const g = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
    const f = flipWinding(g)
    assert.deepEqual(Array.from(f.attributes.position.array), [0, 0, 0, 0, 1, 0, 1, 0, 0])
    const entries: Entry[] = []
    const w = parseWorld({
        ...emptyWorld("T", "world_exp"),
        groups: [{ id: "s", position: [0, 0, 0], scale: [3, 1, 1] }],
        props: [
            { id: "p1", ref: { asset: "bench" }, position: [0, 0, 0] },
            { id: "p2", ref: { asset: "bench" }, position: [3, 0, 0], scale: [-1, 1, 1] },
            { id: "p3", ref: { asset: "bench" }, position: [6, 0, 0], yaw: 0.5, parent: "s" },
            { id: "p4", ref: { asset: "bench" }, position: [9, 0, 0], shadow: { cast: false, receive: true } },
        ],
    })
    const out = await worldPropsGlb(w, entries, () => undefined)
    assert.deepEqual(out.skipped, [])
    assert.equal(out.groups.find((x) => x.mirrored && x.instances === 1)?.instances, 1)
    assert.equal(out.groups.filter((x) => !x.cast).length, 1)
    const gltf = await new GLTFLoader().parseAsync(out.glb, "")
    let baked: T.Object3D | undefined
    gltf.scene.traverse((o) => {
        if (o.userData.baked === "shear") baked = o
    })
    assert.deepEqual(baked?.userData.ids, ["p3"], "sheared prop baked as its own node")
    let ids: string[] = []
    gltf.scene.traverse((o) => {
        if ((o.userData.ids as string[] | undefined)?.includes("p1")) ids = o.userData.ids
    })
    assert.ok(ids.includes("p1"))
    const a = await worldPack(w, { entries, approved: () => undefined, reproducible: true })
    const b = await worldPack(w, { entries, approved: () => undefined, reproducible: true })
    assert.equal(a.manifest.exportedAt, undefined)
    assert.deepEqual(
        a.files.map((x) => x.data.length),
        b.files.map((x) => x.data.length)
    )
    assert.equal((a.manifest.hashes as Record<string, string>)["props.glb"], (b.manifest.hashes as Record<string, string>)["props.glb"])
    assert.equal(a.manifest.version, 2)
})

// ---------- Recorder and importer against a fixture game ----------
const game = path.join(tmp, "game")
function fixtureGame(variant: "a" | "b") {
    fs.mkdirSync(path.join(game, "public"), { recursive: true })
    if (!fs.existsSync(path.join(game, "node_modules"))) fs.symlinkSync(path.resolve("node_modules"), path.join(game, "node_modules"), "junction")
    fs.writeFileSync(
        path.join(game, "forma.config.json"),
        JSON.stringify({ projectId: "fixture", maps: [{ id: "yard", capture: { steps: [{ module: "yard.js", export: "createYard", args: ["scene", "solid"] }], samples: [0, 2] } }] })
    )
    const dx = variant === "a" ? 0 : 0.5
    fs.writeFileSync(
        path.join(game, "yard.js"),
        `import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
export async function createYard(scene, solid){
  scene.background = new T.Color(0x112233)
  scene.fog = new T.FogExp2(0x223344, .02)
  const sun = new T.DirectionalLight(0xffeedd, 2); sun.position.set(5, 10, 2); sun.castShadow = true
  scene.add(sun, new T.HemisphereLight(0xffffff, 0x444444, 1))
  const root = new T.Group(); root.name = 'yard'; root.position.set(10, 0, 0); scene.add(root)
  const crate = new T.Mesh(new T.BoxGeometry(1, 2, 3), new T.MeshStandardMaterial({color: 0xaa5500, roughness: .7}))
  crate.position.set(${dx}, 1, 0); crate.rotation.set(.2, .4, 0); crate.castShadow = true; root.add(crate)
  const pole = new T.Mesh(new T.CylinderGeometry(.2, .2, 4, 8), new T.MeshStandardMaterial({color: 0x333333}))
  pole.position.set(3, 2, 0); root.add(pole)
  const parts = []
  for (let i = 0; i < 3; i++) {
    const g = new T.BoxGeometry(.5, .5, .5).toNonIndexed()
    const c = new Float32Array(g.attributes.position.count * 3).fill(i / 3)
    g.setAttribute('color', new T.BufferAttribute(c, 3)); g.deleteAttribute('uv')
    parts.push(g.rotateY(i * .3).translate(i, .25, 5))
  }
  parts.push(new T.DodecahedronGeometry(.4).toNonIndexed().translate(4, .4, 5))
  for (const p of parts.slice(3)) { p.deleteAttribute('uv'); p.setAttribute('color', new T.BufferAttribute(new Float32Array(p.attributes.position.count * 3).fill(.5), 3)) }
  scene.add(new T.Mesh(mergeGeometries(parts), new T.MeshStandardMaterial({vertexColors: true, roughness: .9})))
  solid(10, 1, 0, 1, 2, 3)
  solid(13, 2, 0, .4, 4, .4)
  const spinner = new T.Mesh(new T.ConeGeometry(.3, 1, 6), new T.MeshStandardMaterial())
  scene.add(spinner)
  return t => { spinner.rotation.y = t }
}
`
    )
}
function capture(): unknown {
    const out = path.join(tmp, "cap.json")
    execFileSync(process.execPath, ["tools/capture/capture-threejs.mjs", "--project", game, "--map", "yard", "--out", out], { encoding: "utf8" })
    return JSON.parse(fs.readFileSync(out, "utf8"))
}

test("recorder: isolated capture of primitives, merges, lights, colliders and dynamics", () => {
    fixtureGame("a")
    const cap = parseCapture(capture())
    assert.equal(cap.colliders.length, 2)
    assert.equal(cap.colliders[0].site, "yard.js:23")
    assert.equal(cap.environment.background, "#112233")
    assert.equal(cap.objects.filter((o) => o.light).length, 2)
    assert.equal(cap.dynamic.length, 1, "spinner changes in the update function")
    const merged = cap.geometries.find((g) => g.merged)!
    assert.equal(merged.merged!.pieces.length, 4)
    assert.equal(merged.merged!.pieces[3].type, "PolyhedronGeometry")
    // The recorder runs with --permission: a module that writes files fails.
    fs.writeFileSync(path.join(game, "yard.js"), "import fs from 'node:fs'\nexport async function createYard(){ fs.writeFileSync('pwned.txt', 'x') }\n")
    assert.throws(() => capture(), /Recorder failed/)
    assert.ok(!fs.existsSync(path.join(game, "pwned.txt")))
})

test("import: conversion keeps objects editable and exact", async () => {
    fixtureGame("a")
    const cap = parseCapture(capture())
    const { world, report } = convertCapture(cap, [] as AssetMatch[], { id: "fixture-yard", name: "Yard", importId: "imp_a", at: "2026-01-01T00:00:00Z", captureHash: await captureHash(cap) })
    stampHashes(world)
    assert.equal(report.counts.groups, 2, "Three.js group 'yard' and one group for the merged mesh")
    assert.equal(world.blocks.filter((b) => b.shape === "box").length, 4)
    assert.equal(world.blocks.filter((b) => b.shape === "cylinder").length, 1)
    assert.equal(world.meshes.length, 1, "dodecahedron rebuilt as editable draft mesh")
    assert.equal(world.meshes[0].kind, "rock")
    assert.equal(world.colliders.length, 2)
    assert.equal(world.lights.length, 2)
    assert.equal(world.environment.presetLights, false)
    assert.equal(world.environment.fogColor, "#223344")
    assert.equal(report.dynamic.length, 1)
    // The crate's world matrix equals the source matrix (group at x = 10, rotated child).
    const crate = world.blocks.find((b) => b.material && b.size[2] === 3)!
    const tr = new TransformResolver(world.groups)
    const c = new T.Vector3(0, 1, 0).applyMatrix4(tr.world({ position: crate.position, yaw: crate.yaw, quaternion: crate.quaternion, parent: crate.parent }))
    near(c.x, 10)
    near(c.y, 1)
    assert.equal(validateWorld(world).errors.length, 0)
})

test("reimport: unchanged, source-only change, Forma edit protection and conflicts", async () => {
    fixtureGame("a")
    const capA = parseCapture(capture())
    const first = convertCapture(capA, [], { id: "fixture-yard", name: "Yard", importId: "imp_a", at: "2026-01-01T00:00:00Z", captureHash: await captureHash(capA) })
    stampHashes(first.world)
    // Same source: nothing changes.
    const same = convertCapture(capA, [], { id: "fixture-yard", name: "Yard", importId: "imp_b", at: "2026-01-02T00:00:00Z", captureHash: "x" })
    stampHashes(same.world)
    const r0 = reimport(first.world, same.world, first.report)
    assert.equal(r0.summary.updated + r0.summary.added + r0.summary.removed + r0.summary.conflicts, 0)
    // Source moves the crate by 0.5 m: one update, the Forma ID stays.
    fixtureGame("b")
    const capB = parseCapture(capture())
    const moved = convertCapture(capB, [], { id: "fixture-yard", name: "Yard", importId: "imp_c", at: "2026-01-03T00:00:00Z", captureHash: "y" })
    stampHashes(moved.world)
    const crateId = first.world.blocks.find((b) => b.size[2] === 3)!.id
    const r1 = reimport(first.world, moved.world, first.report)
    assert.equal(r1.summary.updated, 1)
    assert.ok(r1.world.blocks.some((b) => b.id === crateId), "ID kept for the moved element")
    // Forma edited the crate too: conflict, Forma's version is kept.
    const edited: World = structuredClone(first.world)
    edited.blocks.find((b) => b.id === crateId)!.size = [1, 2, 4]
    const r2 = reimport(edited, moved.world, first.report)
    assert.equal(r2.summary.conflicts, 1)
    assert.deepEqual(r2.world.blocks.find((b) => b.id === crateId)!.size, [1, 2, 4])
    // Forma deleted the pole: stays deleted (protected).
    const del: World = structuredClone(first.world)
    del.blocks = del.blocks.filter((b) => b.shape !== "cylinder")
    const r3 = reimport(del, same.world, first.report)
    assert.equal(r3.world.blocks.filter((b) => b.shape === "cylinder").length, 0)
    assert.equal(r3.summary.protected, 1)
    void transformHash
})

test("ops: world_import, export with hashes, verify detects manipulation", async () => {
    fixtureGame("a")
    const capFile = path.join(tmp, "cap-ops.json")
    fs.writeFileSync(capFile, JSON.stringify(capture()))
    const { call } = await import("../src/agents/ops")
    const imp = (await call("world_import", { capture: capFile, id: "fixture-yard-ops", name: "Yard" })) as { revision: number; counts: Record<string, number> }
    assert.equal(imp.revision, 1)
    assert.equal(imp.counts.blocks, 5)
    const dir = path.join(tmp, "pack")
    await call("world_export", { id: "fixture-yard-ops", out: dir, reproducible: true })
    const ok = (await call("world_verify_export", { dir })) as { ok: boolean; source: string }
    assert.equal(ok.ok, true)
    assert.match(ok.source, /^matches/)
    fs.appendFileSync(path.join(dir, "colliders.json"), " ")
    const bad = (await call("world_verify_export", { dir })) as { ok: boolean; errors: string[] }
    assert.equal(bad.ok, false)
    assert.match(bad.errors[0], /Hash mismatch colliders.json/)
    const again = (await call("world_reimport", { id: "fixture-yard-ops", capture: capFile })) as { unchanged?: boolean }
    assert.equal(again.unchanged, true)
    const hist = (await call("world_import_report", { id: "fixture-yard-ops", section: "history" })) as { history: unknown[] }
    assert.equal(hist.history.length, 1)
    await assert.rejects(() => call("world_import", { capture: capFile, id: "fixture-yard-ops" }) as Promise<unknown>, /exists/)
    // Game export: the runtime ships with a world without terrain, the manifest names the target map.
    const game = path.join(tmp, "game-pack")
    await call("world_export", { id: "fixture-yard-ops", out: game, reproducible: true, runtime: true, target: { project: "fixture", map: "yard" } })
    const manifest = JSON.parse(fs.readFileSync(path.join(game, "manifest.json"), "utf8"))
    assert.deepEqual(manifest.target, { project: "fixture", map: "yard" })
    assert.deepEqual(manifest.dependencies.runtime, ["forma-terrain.js", "forma-world.js"])
    for (const f of ["forma-world.js", "forma-terrain.js"]) assert.ok(manifest.hashes[f] && fs.existsSync(path.join(game, f)), f)
    assert.equal(((await call("world_verify_export", { dir: game })) as { ok: boolean }).ok, true)
})

test("transform edits: gizmo world deltas become local fields, reparent keeps the world pose", async () => {
    const { gizmoEdits, reparentPatch, rotationPatch, eulerDegrees } = await import("../src/worlds/transform-edit")
    const { applyWorldEdits } = await import("../src/worlds/schema")
    let w = parseWorld({
        ...emptyWorld("T", "world_edit"),
        groups: [{ id: "g", position: [10, 0, 0], yaw: Math.PI / 2, scale: 2 }],
        props: [
            { id: "plain", kit: "chair", position: [0, 0, 0], yaw: 0.5, scale: 1 },
            { id: "child", kit: "chair", position: [1, 0, 0], parent: "g" },
        ],
        blocks: [{ id: "tilt", shape: "box", position: [0, 0, 0], size: [1, 1, 1], rotation: [0.3, 0, 0] }],
    })
    // Plain element: same fields as the old editor (position + yaw), nothing else appears.
    const e1 = gizmoEdits(w, "props", "plain", { delta: [1, 0, 0], yaw: 0.25 })
    assert.deepEqual(e1[0], { op: "update", coll: "props", id: "plain", patch: { position: [1, 0, 0], yaw: 0.75 } })
    // Child of a rotated, scaled group: a world +x move of 2 m is local -z 1 m.
    const before = new T.Vector3().applyMatrix4(new TransformResolver(w.groups).world(w.props[1]))
    w = applyWorldEdits(w, gizmoEdits(w, "props", "child", { delta: [2, 0, 0] }))
    const after = new T.Vector3().applyMatrix4(new TransformResolver(w.groups).world(w.props.find((p) => p.id === "child")!))
    near(after.x - before.x, 2)
    near(after.z - before.z, 0)
    // Tilted block keeps its tilt when rotated about +y (quaternion form).
    w = applyWorldEdits(w, gizmoEdits(w, "blocks", "tilt", { yaw: Math.PI / 2 }))
    const tilt = w.blocks.find((b) => b.id === "tilt")!
    assert.ok(tilt.quaternion && !tilt.rotation)
    // Scale along local axes: props scale per axis, blocks change their size.
    w = applyWorldEdits(w, gizmoEdits(w, "props", "plain", { scale: [2, 1, 1] }))
    assert.deepEqual(w.props.find((p) => p.id === "plain")!.scale, [2, 1, 1])
    w = applyWorldEdits(w, gizmoEdits(w, "blocks", "tilt", { scale: [1, 3, 1] }))
    assert.deepEqual(w.blocks.find((b) => b.id === "tilt")!.size, [1, 3, 1])
    // Reparent: world position stays.
    const child = w.props.find((p) => p.id === "child")!
    const wp = new T.Vector3().applyMatrix4(new TransformResolver(w.groups).world(child))
    w = applyWorldEdits(w, [{ op: "update", coll: "props", id: "child", patch: reparentPatch(w, child, undefined) }])
    const np = w.props.find((p) => p.id === "child")!
    assert.equal(np.parent, undefined)
    assert.equal(np.scale, 2)
    near(np.position[0], wp.x, 1e-3)
    // Inspector rotation: x/z = 0 gives a yaw, otherwise rotation XYZ.
    assert.deepEqual(rotationPatch([0, 90, 0]).yaw, 1.571)
    assert.deepEqual(eulerDegrees({ rotation: [0.5, 0, 0] })[0], 28.648)
    assert.throws(() => reparentPatch({ ...w, groups: [...w.groups, { ...w.groups[0], id: "h", parent: "g" }] }, w.groups[0], "h"), /own subtree/)
})
