/**
 * Runtime objects (1.3.0): scene objects a capture step returns become object markers; with returns: "dynamic" their
 * group is dynamic and exported as one movable node (world.group(id)), with "reference" they are only named.
 */
import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import * as T from "three"
import { planBatches } from "../src/worlds/batch"
import { compile } from "../src/worlds/kit"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-ro-"))
process.env.FORMA_WORLDS = path.join(tmp, "worlds")
process.env.FORMA_OUTPUT = path.join(tmp, "out")
process.env.FORMA_TEXTURES = path.join(tmp, "textures")

test("returned objects: markers, dynamic groups, one node per group, world.group() at runtime", async (t) => {
    const game = path.join(tmp, "game")
    fs.mkdirSync(game, { recursive: true })
    fs.symlinkSync(path.resolve("node_modules"), path.join(game, "node_modules"), "junction")
    fs.writeFileSync(
        path.join(game, "forma.config.json"),
        JSON.stringify({
            projectId: "fixture",
            maps: [
                {
                    id: "range",
                    capture: {
                        steps: [
                            { module: "range.js", export: "createTargets", args: ["scene"], returns: "dynamic" },
                            { module: "range.js", export: "createStands", args: ["scene"], returns: "reference" },
                        ],
                        samples: [0],
                    },
                },
            ],
        })
    )
    fs.writeFileSync(
        path.join(game, "range.js"),
        `import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
export function createTargets(scene){
  const out=[]
  for(const [x,travel] of [[2,.5],[5,1.2]]){
    const root=new T.Group(); root.position.set(x,1.5,-10); root.userData.travel=travel
    const parts=[0.5,0.3].map((r,i)=>{const g=new T.CylinderGeometry(r,r,.05,24).toNonIndexed();g.rotateX(Math.PI/2);g.translate(0,0,i*.03);return g})
    root.add(new T.Mesh(mergeGeometries(parts),new T.MeshBasicMaterial({color:0xd35b39})))
    scene.add(root); out.push({root,radius:.5})
  }
  return out
}
export function createStands(scene){
  const g=new T.Group()
  for(let i=0;i<3;i++){const m=new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshStandardMaterial({color:0x888888}));m.position.set(i*2,.5,0);g.add(m)}
  scene.add(g); return g
}
`
    )
    const capFile = path.join(tmp, "cap.json")
    execFileSync(process.execPath, ["tools/capture/capture-threejs.mjs", "--project", game, "--map", "range", "--out", capFile], { encoding: "utf8" })
    const cap = JSON.parse(fs.readFileSync(capFile, "utf8"))
    assert.deepEqual(
        cap.returned.map((r: { path: string; mode: string; data?: Record<string, unknown> }) => [r.path, r.mode, r.data?.radius, r.data?.travel]),
        [
            ["[0].root", "dynamic", 0.5, 0.5],
            ["[1].root", "dynamic", 0.5, 1.2],
            ["$", "reference", undefined, undefined],
        ]
    )
    const { call } = await import("../src/agents/ops")
    const r = (await call("world_import", { capture: capFile, id: "range", name: "Range" })) as { counts: Record<string, number> }
    assert.equal(r.counts.objectMarkers, 3)
    const { get } = await import("../src/worlds/store")
    const w = get("range")
    const objs = w.markers.filter((m) => m.kind === "object")
    const targets = objs.filter((m) => m.data?.group)
    assert.equal(targets.length, 2)
    assert.deepEqual(targets[1].position, [5, 1.5, -10])
    assert.equal(targets[1].data!.travel, 1.2)
    for (const m of targets) assert.equal(w.groups.find((g) => g.id === m.data!.group)!.dynamic, true)
    const ref = objs.find((m) => m.data?.ref)!
    assert.match(String(ref.data!.ref), /^group:/)
    assert.ok(!w.groups.find((g) => "group:" + g.id === ref.data!.ref)!.dynamic, "references stay static")
    // An object marker at its pivot is not blocked by its own target.
    const { validateWorld } = await import("../src/worlds/analyze")
    assert.deepEqual(validateWorld(w).warnings.filter((x) => x.code === "MARKER_BLOCKED" && targets.some((m) => m.id === x.id)), [])
    // Plan: the disc blocks belong to their group; the stands are batched as usual.
    const plan = planBatches(w, compile(w))
    const discBlocks = Object.entries(plan.dynamic.groups ?? {})
    assert.ok(discBlocks.length >= 4)
    assert.equal(new Set(discBlocks.map(([, g]) => g)).size, 2)

    // Export and load with the runtime: world.group(id) moves the whole disc.
    const exp = (await call("world_export", { id: "range", reproducible: true, runtime: true })) as { dir: string }
    t.mock.method(globalThis, "fetch", async (url: string) => {
        const name = (typeof url === "string" ? url : (url as unknown as Request).url).split("/").pop()!
        const p = path.join(exp.dir, name)
        return fs.existsSync(p) ? new Response(fs.readFileSync(p)) : new Response("missing", { status: 404 })
    })
    ;(globalThis as Record<string, unknown>).ProgressEvent ??= class extends Event {
        constructor(type: string, init: Record<string, unknown> = {}) {
            super(type)
            Object.assign(this, init)
        }
    }
    const { loadWorld } = await import("../forma-world.js")
    const scene = new T.Scene()
    const world = await loadWorld(scene, "http://local/pack/", { lights: false })
    const node = world.group(String(targets[1].data!.group))
    assert.ok(node, "group node")
    scene.updateMatrixWorld(true)
    const before = new T.Box3().setFromObject(node)
    assert.ok(before.getCenter(new T.Vector3()).distanceTo(new T.Vector3(5, 1.5, -10)) < 0.1, "disc at its pivot")
    node.position.x += 1.2
    scene.updateMatrixWorld(true)
    const after = new T.Box3().setFromObject(node)
    assert.ok(Math.abs(after.min.x - before.min.x - 1.2) < 1e-4, "moves as one")
    assert.equal(world.group("nope"), null)
    world.dispose()
})
