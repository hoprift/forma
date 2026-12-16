/**
 * Forma 1.2 import and export fixes found during the Frostwerk migration:
 *   - primitives whose vertices were edited after construction (noise-displaced cones) stay raw geometry instead of
 *     being rebuilt as smooth blocks (recorder PRIMITIVE_EDITED, converter merges consecutive raw ranges),
 *   - blocks of one material with different colours share one mesh with vertex colours in world.glb.
 */
import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { parseCapture } from "../src/import/capture"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-edited-"))
process.env.FORMA_WORLDS = path.join(tmp, "worlds")
process.env.FORMA_OUTPUT = path.join(tmp, "out")
const game = path.join(tmp, "game")
fs.mkdirSync(game, { recursive: true })
fs.symlinkSync(path.resolve("node_modules"), path.join(game, "node_modules"), "junction")
fs.writeFileSync(path.join(game, "forma.config.json"), JSON.stringify({ projectId: "fixture", maps: [{ id: "peaks", capture: { steps: [{ module: "peaks.js", export: "createPeaks", args: ["scene", "solid"] }], samples: [0] } }] }))
fs.writeFileSync(
    path.join(game, "peaks.js"),
    `import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
export async function createPeaks(scene){
  const parts=[]
  const paint=(g,hex)=>{const c=new T.Color(hex),a=new Float32Array(g.attributes.position.count*3);for(let i=0;i<a.length;i+=3)c.toArray(a,i);g.deleteAttribute('uv');g.setAttribute('color',new T.BufferAttribute(a,3));return g}
  for(let i=0;i<2;i++){
    // A cone whose vertices are displaced afterwards, like the Frostwerk mountains.
    const g=new T.ConeGeometry(1,1,7,3).toNonIndexed()
    const p=g.attributes.position
    for(let j=0;j<p.count;j++)p.setXYZ(j,p.getX(j)*4,(.5+p.getY(j))*6+Math.sin(7*p.getZ(j)),p.getZ(j)*4)
    g.computeVertexNormals()
    parts.push(paint(g,0x41587b).translate(20+i*10,0,0))
  }
  parts.push(paint(new T.BoxGeometry(4,1,4).toNonIndexed(),0xc3def7).translate(0,-.5,0))
  parts.push(paint(new T.BoxGeometry(1,.01,8).toNonIndexed(),0xb4cee9).translate(2,.005,0))
  scene.add(new T.Mesh(mergeGeometries(parts),new T.MeshStandardMaterial({vertexColors:true,roughness:.8})))
}
`
)
const capFile = path.join(tmp, "cap.json")

test("recorder marks edited primitives as raw ranges, plain primitives stay rebuildable", () => {
    execFileSync(process.execPath, ["tools/capture/capture-threejs.mjs", "--project", game, "--map", "peaks", "--out", capFile], { encoding: "utf8" })
    const cap = parseCapture(JSON.parse(fs.readFileSync(capFile, "utf8")))
    assert.ok(cap.warnings.some((w) => w.code === "PRIMITIVE_EDITED"))
    const merged = cap.geometries.find((g) => g.merged)!
    const pieces = merged.merged!.pieces
    assert.equal(pieces.length, 4)
    assert.deepEqual(
        pieces.map((p) => !!p.raw),
        [true, true, false, false]
    )
    assert.ok(merged.data, "vertices of the edited ranges are recorded")
})

test("import: edited cones become one raw mesh with their colours, boxes become blocks; export bundles colours", async () => {
    const { call } = await import("../src/agents/ops")
    const imp = (await call("world_import", { capture: capFile, id: "peaks", name: "Peaks" })) as { counts: Record<string, number>; classified: Record<string, number> }
    assert.equal(imp.counts.meshes, 1)
    assert.equal(imp.counts.blocks, 2)
    assert.equal(imp.classified.cone, undefined, "no smooth cone blocks")
    const store = await import("../src/worlds/store")
    const w = store.get("peaks")
    const mesh = w.meshes[0]
    assert.match(mesh.name!, /edited cone ×2|edited cylinder ×2/)
    assert.ok(mesh.data.colors, "vertex colours kept")
    // The displacement survives: the base ring of a plain cone lies at y = 0, here sin(7z) moves it up to ±1 m.
    const P = new Float32Array(Uint8Array.from(Buffer.from(mesh.data.positions, "base64")).buffer)
    let low = 0
    for (let i = 1; i < P.length; i += 3) low = Math.min(low, P[i])
    assert.ok(low < -0.5, "displaced base " + low)
    // world.glb: the two differently coloured blocks share one mesh with vertex colours.
    const ex = (await call("world_export", { id: "peaks", reproducible: true })) as { dir: string }
    const glb = fs.readFileSync(path.join(ex.dir, "world.glb"))
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8")) as { meshes: { primitives: { attributes: Record<string, number> }[] }[] }
    assert.equal(json.meshes.length, 2, "one block mesh + one raw mesh")
    assert.ok(json.meshes.every((m) => "COLOR_0" in m.primitives[0].attributes))
})
