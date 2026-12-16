/**
 * Import fidelity fixes from the Hafen benchmark (1.3.0): sky domes (gradient vertex colours, unlit, back side, no fog,
 * no depth writes), planes thickened behind their face, and block shadow flags honoured by the export.
 */
import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { parseWorld } from "../src/worlds/schema"
import { compile, solidBounds } from "../src/worlds/kit"
import { worldPack } from "../src/worlds/export"
import { parseGlb } from "../src/worlds/glb"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-rs-"))
process.env.FORMA_WORLDS = path.join(tmp, "worlds")
process.env.FORMA_OUTPUT = path.join(tmp, "out")
process.env.FORMA_TEXTURES = path.join(tmp, "textures")

type Gltf = {
    nodes: { name?: string; mesh?: number; extras?: Record<string, unknown> }[]
    meshes: { primitives: { attributes: Record<string, number>; indices?: number; material?: number }[] }[]
    materials: { name?: string; extensions?: Record<string, unknown>; extras?: Record<string, unknown>; doubleSided?: boolean }[]
    accessors: { bufferView: number; byteOffset?: number; count: number; componentType: number; type: string }[]
    bufferViews: { byteOffset?: number; byteLength: number }[]
}
const packGlb = async (w: ReturnType<typeof parseWorld>) => {
    const pack = await worldPack(w, { entries: [], approved: () => undefined, reproducible: true })
    return parseGlb(pack.files.find((f) => f.name === "world.glb")!.data)
}

test("import: a gradient sky dome stays a coloured, unlit, inward-facing mesh without fog", async () => {
    const game = path.join(tmp, "game")
    fs.mkdirSync(game, { recursive: true })
    fs.symlinkSync(path.resolve("node_modules"), path.join(game, "node_modules"), "junction")
    fs.writeFileSync(path.join(game, "forma.config.json"), JSON.stringify({ projectId: "fixture", maps: [{ id: "sky", capture: { steps: [{ module: "sky.js", export: "createSky", args: ["scene"] }], samples: [0] } }] }))
    fs.writeFileSync(
        path.join(game, "sky.js"),
        `import * as T from 'three'
export function createSky(scene){
  const g=new T.SphereGeometry(50,16,12), cols=[]
  for(let i=0;i<g.attributes.position.count;i++){const t=Math.max(0,g.attributes.position.getY(i)/50);cols.push(...new T.Color(0xfff8dd).lerp(new T.Color(0x4abaf9),t).toArray())}
  g.setAttribute('color',new T.Float32BufferAttribute(cols,3))
  scene.add(new T.Mesh(g,new T.MeshBasicMaterial({side:T.BackSide,vertexColors:true,fog:false,depthWrite:false})))
  const floor=new T.Mesh(new T.PlaneGeometry(10,10),new T.MeshStandardMaterial({color:0xccbbaa})); floor.rotation.x=-Math.PI/2; scene.add(floor)
  const one=new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshStandardMaterial({color:0x336699})); one.position.y=.5; scene.add(one)
}
`
    )
    const capFile = path.join(tmp, "cap.json")
    execFileSync(process.execPath, ["tools/capture/capture-threejs.mjs", "--project", game, "--map", "sky", "--out", capFile], { encoding: "utf8" })
    const cap = JSON.parse(fs.readFileSync(capFile, "utf8"))
    assert.ok(cap.warnings.some((x: { code: string }) => x.code === "PRIMITIVE_COLORS"))
    const skyMat = cap.materials.find((m: { type: string }) => m.type === "MeshBasicMaterial")
    assert.equal(skyMat.fog, false)
    assert.equal(skyMat.side, 1)
    const { call } = await import("../src/agents/ops")
    await call("world_import", { capture: capFile, id: "sky", name: "Sky" })
    const { get } = await import("../src/worlds/store")
    const w = get("sky")
    const sky = w.meshes.find((m) => w.materials[m.material]?.side === "back")!
    assert.ok(sky && sky.data.colors, "raw mesh with vertex colours")
    assert.deepEqual(
        { unlit: w.materials[sky.material].unlit, fog: w.materials[sky.material].fog, depthWrite: w.materials[sky.material].depthWrite },
        { unlit: true, fog: false, depthWrite: false }
    )
    // The floor plane: top face exactly where the plane was, the 2 cm grow downwards.
    const floor = w.blocks.find((b) => b.id.startsWith("plane"))!
    const fb = solidBounds(compile(w).solids.find((s) => s.src === floor.id)!)
    assert.ok(Math.abs(fb.max[1]) < 1e-6 && Math.abs(fb.min[1] + 0.02) < 1e-6, "plane spans y -0.02..0, was " + fb.min[1] + ".." + fb.max[1])
    // Export: KHR_materials_unlit, fog/depthWrite as extras, normals pointing inwards (reversed winding).
    const { json, bin } = await packGlb(w)
    const g = json as unknown as Gltf
    const node = g.nodes.find((n) => n.extras?.mesh === sky.id)!
    const prim = g.meshes[node.mesh!].primitives[0]
    const mat = g.materials[prim.material!]
    assert.ok(mat.extensions?.KHR_materials_unlit, "unlit")
    assert.deepEqual(mat.extras, { fog: false, depthWrite: false })
    assert.notEqual(mat.doubleSided, true)
    const acc = (i: number) => {
        const a = g.accessors[i]
        const v = g.bufferViews[a.bufferView]
        return new Float32Array(bin.buffer, bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), a.count * 3)
    }
    const P = acc(prim.attributes.POSITION),
        N = acc(prim.attributes.NORMAL)
    let inward = 0
    for (let i = 0; i < P.length; i += 3) if (P[i] * N[i] + P[i + 1] * N[i + 1] + P[i + 2] * N[i + 2] < 0) inward++
    assert.ok(inward > (P.length / 3) * 0.95, "normals face the centre")
})

test("export: blocks without shadows get their own mesh and shadow extras; worlds without such blocks are unchanged", async () => {
    const base = { format: "forma.world", version: 1, id: "sh", name: "Sh", revision: 1, rooms: [], materials: { stone: { color: "#cccccc" } } }
    const blocks = [
        { id: "quay", position: [0, 0, 0], size: [4, 1, 4], material: "stone" },
        { id: "sea", position: [10, 0, 0], size: [20, 0.1, 20], material: "stone", shadow: { cast: false, receive: false } },
    ]
    const { json } = await packGlb(parseWorld({ ...base, blocks }))
    const nodes = (json as unknown as Gltf).nodes.filter((n) => n.extras?.material === "stone")
    assert.equal(nodes.length, 2)
    const off = nodes.find((n) => /_shadowOff$/.test(n.name ?? ""))!
    assert.deepEqual([off.extras!.cast, off.extras!.receive], [false, false])
    assert.equal(nodes.find((n) => n !== off)!.extras!.cast, undefined)
    // Full shadow flags spelled out = no flags: same bytes as before.
    const a = await worldPack(parseWorld({ ...base, blocks: [blocks[0]] }), { entries: [], approved: () => undefined, reproducible: true })
    const b = await worldPack(parseWorld({ ...base, blocks: [{ ...blocks[0], shadow: { cast: true, receive: true } }] }), { entries: [], approved: () => undefined, reproducible: true })
    assert.deepEqual(b.files.find((f) => f.name === "world.glb")!.data, a.files.find((f) => f.name === "world.glb")!.data)
})
