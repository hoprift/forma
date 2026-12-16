/**
 * Forma 1.3 export batching: instancing of repeated meshes, merged loose meshes, spatial chunks for large block
 * buckets, dynamic elements kept apart, IDs/markers/colliders preserved, batching "off" as before, runtime lookup.
 */
import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { parseWorld, type World } from "../src/worlds/schema"
import { compile } from "../src/worlds/kit"
import { planBatches } from "../src/worlds/batch"
import { worldPack } from "../src/worlds/export"
import { encodeF32, encodeU8 } from "../src/worlds/meshdata"

// A small tetrahedron as editable mesh data (non-indexed).
const tet = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0]
const rock = { positions: encodeF32(tet) }
const odd = (k: number) => ({ positions: encodeF32(tet.map((v, i) => (i % 3 === 1 ? v * (1 + k) : v))) })

function fixture(): World {
    const meshes: unknown[] = []
    for (let i = 0; i < 20; i++) meshes.push({ id: "rock-" + i, kind: "rock", position: [i * 3, 0, (i % 4) * 3], yaw: i * 0.3, scale: 1 + (i % 3) * 0.2, material: "stone", color: i % 2 ? "#aa8866" : "#667788", data: rock })
    // Mirrored copies of the same geometry: their own instanced batch with flipped winding.
    for (let i = 0; i < 8; i++) meshes.push({ id: "mirror-" + i, kind: "rock", position: [i * 3, 0, 40], scale: [-1, 1, 1], material: "stone", data: rock })
    for (let k = 0; k < 3; k++) meshes.push({ id: "unique-" + k, kind: "unknown", position: [k * 5, 0, -20], material: "stone", color: ["#ff0000", "#00ff00", "#0000ff"][k], data: odd(k + 1) })
    meshes.push({ id: "vc", kind: "unknown", position: [0, 0, -30], material: "stone", data: { ...odd(5), colors: encodeU8(new Array(36).fill(200)) } })
    meshes.push({ id: "door-mesh", kind: "unknown", position: [50, 0, 0], material: "stone", dynamic: true, data: rock })
    meshes.push({ id: "flag-mesh", kind: "unknown", position: [60, 0, 0], material: "stone", data: rock })
    // A wide field of blocks: 40 x 40 boxes (12 triangles each = 19 200) is split into spatial chunks.
    const blocks: unknown[] = []
    for (let x = 0; x < 40; x++) for (let z = 0; z < 40; z++) blocks.push({ id: `b${x}_${z}`, position: [x * 4, 0, z * 4], size: [2, 1, 2], material: "blockout", color: (x + z) % 2 ? "#808080" : "#909090", collider: x === 0 && z === 0 ? "auto" : "none" })
    blocks.push({ id: "lift", position: [0, 5, 0], size: [3, 0.3, 3], material: "metal", dynamic: true })
    return parseWorld({
        format: "forma.world",
        version: 1,
        id: "batch-fixture",
        name: "Batch fixture",
        revision: 1,
        rooms: [],
        blocks,
        meshes,
        markers: [
            { id: "spawn", kind: "spawn", position: [0, 0, 0], yaw: 0 },
            { id: "flag", kind: "emitter", position: [60, 0, 0], yaw: 0, data: { mesh: "flag-mesh" } },
        ],
        materials: { stone: { color: "#777777", roughness: 0.9, metalness: 0, opacity: 1 }, metal: { color: "#aaaaaa", roughness: 0.3, metalness: 0.8, opacity: 1 } },
    })
}

type Gltf = { nodes: { name?: string; mesh?: number; extras?: Record<string, unknown>; extensions?: Record<string, unknown> }[] }
function glbJson(data: Uint8Array): Gltf {
    const b = Buffer.from(data)
    return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8"))
}
const noLib = { entries: [], approved: () => undefined }

test("plan: instanced, mirrored, merged, chunked and dynamic elements", () => {
    const w = fixture()
    const p = planBatches(w, compile(w))
    assert.equal(p.mode, "auto")
    assert.equal(p.batched, true)
    const inst = p.meshes.filter((b) => b.kind === "instanced")
    assert.deepEqual(inst.map((b) => (b.kind === "single" ? 0 : b.ids.length)).sort((a, b) => a - b), [8, 20], "20 rocks + 8 mirrored copies")
    assert.ok(inst.some((b) => b.kind !== "single" && b.mirrored))
    const merged = p.meshes.find((b) => b.kind === "merged")
    assert.ok(merged && merged.kind === "merged" && merged.ids.length === 4, "3 unique meshes + the vertex-coloured one")
    assert.deepEqual(p.dynamic.meshes.sort(), ["door-mesh", "flag-mesh"])
    assert.deepEqual(p.dynamic.blocks, ["lift"])
    assert.ok(p.stats.blockChunks > p.stats.blockBuckets, "the 160 m wide block field is split for culling")
    assert.ok(p.drawCalls < 12, "draw calls " + p.drawCalls)
    // Settings and overrides.
    // off: no instancing, merging or chunks; dynamic elements still get their own node (they must stay movable).
    const off = planBatches(w, compile(w), { batching: "off" })
    assert.equal(off.stats.instancedBatches + off.stats.mergedBatches, 0)
    assert.equal(off.stats.blockChunks, off.stats.blockBuckets)
    const still = parseWorld({ ...w, blocks: w.blocks.filter((b) => !b.dynamic), meshes: w.meshes.filter((m) => !m.dynamic), markers: [] })
    assert.equal(planBatches(still, compile(still), { batching: "off" }).batched, false, "off without dynamic elements = Forma 1.2")
    assert.equal(planBatches({ ...w, settings: { ...w.settings, export: { batching: "off" } } }, compile(w)).meshes.length, w.meshes.length)
    assert.equal(planBatches(w, compile(w), { instanceMin: 50 }).meshes.filter((b) => b.kind === "instanced").length, 0)
})

test("export: world.glb carries batches with IDs; markers, colliders and editor data unchanged", async () => {
    const w = fixture()
    const auto = await worldPack(w, { ...noLib, reproducible: true })
    const off = await worldPack(w, { ...noLib, reproducible: true, batching: "off" })
    const file = (p: typeof auto, n: string) => p.files.find((f) => f.name === n)!.data
    const ga = glbJson(file(auto, "world.glb")),
        go = glbJson(file(off, "world.glb"))
    const meshNodes = (g: Gltf) => g.nodes.filter((n) => n.mesh !== undefined)
    assert.equal(meshNodes(go).length, 3 + w.meshes.length, "off: ground + blockout bucket + dynamic lift + one node per mesh (as in 1.2)")
    assert.ok(meshNodes(ga).length < 14, "auto: " + meshNodes(ga).length + " mesh nodes")
    const inst = meshNodes(ga).filter((n) => n.extensions?.EXT_mesh_gpu_instancing)
    assert.equal(inst.length, 2)
    const ids = meshNodes(ga).flatMap((n) => (n.extras?.meshes as string[] | undefined) ?? (n.extras?.mesh ? [n.extras.mesh as string] : []))
    assert.deepEqual(ids.sort(), w.meshes.map((m) => m.id).sort(), "every mesh ID is still in the export")
    assert.ok(meshNodes(ga).some((n) => n.name === "block:lift" && n.extras?.dynamic === true))
    assert.ok(meshNodes(ga).some((n) => n.name === "mesh:door-mesh" && n.extras?.dynamic === true))
    assert.ok(meshNodes(ga).some((n) => /^L0_blockout#\d$/.test(n.name ?? "")), "chunk nodes")
    for (const f of ["markers.json", "colliders.json", "world.json", "nav.json", "lights.json"]) assert.deepEqual(file(auto, f), file(off, f), f)
    const m = auto.manifest as { stats: { drawCalls: number }; export: { batching?: { worldDrawCalls: number; instances: number } } }
    assert.equal(m.export.batching?.worldDrawCalls, meshNodes(ga).length)
    assert.equal(m.export.batching?.instances, 28)
    assert.equal(m.stats.drawCalls, meshNodes(ga).length)
    const still = parseWorld({ ...w, blocks: w.blocks.filter((b) => !b.dynamic), meshes: w.meshes.filter((m) => !m.dynamic), markers: [] })
    const plain = await worldPack(still, { ...noLib, reproducible: true, batching: "off" })
    assert.equal((plain.manifest as { export: Record<string, unknown> }).export.batching, undefined, "unchanged worlds keep the 1.2 manifest")
    // Same triangles either way (no geometry lost or duplicated).
    const tris = async (data: Uint8Array) => {
        const b = Buffer.from(data)
        const g = await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, "")
        let n = 0
        g.scene.traverse((o) => {
            const mesh = o as T.Mesh
            if (!mesh.isMesh) return
            const t = (mesh.geometry.index?.count ?? mesh.geometry.getAttribute("position").count) / 3
            n += t * ((o as T.InstancedMesh).isInstancedMesh ? (o as T.InstancedMesh).count : 1)
        })
        return n
    }
    assert.equal(await tris(file(auto, "world.glb")), await tris(file(off, "world.glb")))
    // Reproducible.
    const again = await worldPack(w, { ...noLib, reproducible: true })
    assert.deepEqual(file(again, "world.glb"), file(auto, "world.glb"))
})

test("runtime: loadWorld finds batched meshes, instances and dynamic blocks by ID", async (t) => {
    const w = fixture()
    const pack = await worldPack(w, { ...noLib, reproducible: true })
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-batch-"))
    for (const f of pack.files) fs.writeFileSync(path.join(dir, f.name), f.data)
    t.mock.method(globalThis, "fetch", async (url: string) => {
        const name = (typeof url === "string" ? url : (url as unknown as Request).url).split("/").pop()!
        const p = path.join(dir, name)
        return fs.existsSync(p) ? new Response(fs.readFileSync(p)) : new Response("missing", { status: 404 })
    })
    // GLTFLoader reports progress with ProgressEvent, which Node lacks.
    ;(globalThis as Record<string, unknown>).ProgressEvent ??= class extends Event {
        constructor(type: string, init: Record<string, unknown> = {}) {
            super(type)
            Object.assign(this, init)
        }
    }
    const { loadWorld } = await import("../forma-world.js")
    const scene = new T.Scene()
    const world = await loadWorld(scene, "http://local/pack/", { lights: false })
    const r = world.mesh("rock-5")
    assert.equal(r.batch, "instanced")
    assert.ok(r.mesh.isInstancedMesh)
    const expected = new T.Vector3(15, 0, 3)
    assert.ok(new T.Vector3().setFromMatrixPosition(r.matrix).distanceTo(expected) < 1e-4)
    assert.equal(world.mesh("unique-1").batch, "merged")
    assert.ok(world.mesh("door-mesh").mesh.isMesh)
    assert.equal(world.mesh("lift").mesh.userData.block, "lift")
    assert.equal(world.mesh("nope"), null)
    world.dispose()
})
