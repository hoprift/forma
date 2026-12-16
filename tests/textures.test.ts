/**
 * Forma 1.3 procedural textures: software canvas + PNG in the recorder, fitted world projection, content-hash texture
 * assets, textures embedded in world.glb (no canvas in the game), import end to end.
 */
import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import zlib from "node:zlib"
import { execFileSync } from "node:child_process"
import * as T from "three"
// @ts-expect-error plain ES module without types
import { Canvas2D, parseColor } from "../tools/capture/canvas2d.mjs"
import { fitProjection } from "../src/import/convert"
import { projectUV } from "../src/worlds/mesh"
import { parseWorld } from "../src/worlds/schema"
import { worldPack } from "../src/worlds/export"
import { parseGlb } from "../src/worlds/glb"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-tex-"))
process.env.FORMA_WORLDS = path.join(tmp, "worlds")
process.env.FORMA_OUTPUT = path.join(tmp, "out")
process.env.FORMA_TEXTURES = path.join(tmp, "textures")

/** Decode our own RGBA PNG (filters 0-2) for checks. */
function decodePng(png: Buffer) {
    const w = png.readUInt32BE(16),
        h = png.readUInt32BE(20)
    const idat: Buffer[] = []
    for (let o = 8; o < png.length; ) {
        const len = png.readUInt32BE(o)
        if (png.toString("ascii", o + 4, o + 8) === "IDAT") idat.push(png.subarray(o + 8, o + 8 + len))
        o += 12 + len
    }
    const raw = zlib.inflateSync(Buffer.concat(idat))
    const out = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++) {
        const f = raw[y * (w * 4 + 1)]
        for (let i = 0; i < w * 4; i++) {
            const v = raw[y * (w * 4 + 1) + 1 + i]
            const left = i >= 4 ? out[y * w * 4 + i - 4] : 0,
                up = y ? out[(y - 1) * w * 4 + i] : 0
            out[y * w * 4 + i] = (v + (f === 1 ? left : f === 2 ? up : 0)) & 0xff
        }
    }
    return { w, h, data: out }
}

test("canvas: colours, anti-aliased fills, transforms, gradients and a lossless PNG", () => {
    assert.deepEqual(parseColor("#fff9ee88"), [255, 249, 238, 0x88 / 255])
    assert.deepEqual(parseColor("rgb(10 20 30 / 50%)"), [10, 20, 30, 0.5])
    assert.deepEqual(parseColor("hsl(0, 100%, 50%)")!.slice(0, 3).map(Math.round), [255, 0, 0])
    const cv = new Canvas2D()
    cv.width = cv.height = 32
    const ctx = cv.getContext("2d")
    ctx.fillStyle = "#336699"
    ctx.fillRect(0, 0, 32, 32)
    ctx.fillStyle = "#ffffff80"
    ctx.fillRect(4, 4, 8.5, 8) // half-covered column at x = 12
    ctx.save()
    ctx.translate(24, 24)
    ctx.rotate(Math.PI / 4)
    ctx.beginPath()
    ctx.roundRect(-4, -4, 8, 8, 2)
    ctx.fillStyle = "red"
    ctx.fill()
    ctx.restore()
    const g = ctx.createLinearGradient(0, 0, 32, 0)
    g.addColorStop(0, "#000000")
    g.addColorStop(1, "#ffffff")
    ctx.fillStyle = g
    ctx.fillRect(0, 30, 32, 2)
    const px = (x: number, y: number) => [...cv.data.subarray((y * 32 + x) * 4, (y * 32 + x) * 4 + 4)]
    assert.deepEqual(px(0, 0), [0x33, 0x66, 0x99, 255])
    assert.ok(px(6, 6)[0] > 0x90 && px(6, 6)[0] < 0xa0, "50 % white over blue")
    const edge = px(12, 6)[0]
    assert.ok(edge > 0x33 && edge < px(6, 6)[0], "anti-aliased half pixel")
    assert.deepEqual(px(24, 24).slice(0, 3), [255, 0, 0])
    assert.ok(px(2, 31)[0] < px(29, 31)[0], "gradient")
    assert.equal(cv.unsupported.size, 0)
    ctx.fillText("x", 0, 0)
    assert.equal(cv.unsupported.get("fillText"), 1)
    const dec = decodePng(cv.png())
    assert.equal(dec.w, 32)
    assert.deepEqual(dec.data, new Uint8Array(cv.data), "PNG round trip is lossless")
    assert.deepEqual(cv.png(), cv.png(), "deterministic")
})

test("projection: fitted tile and offset reproduce a plane's UVs with repeat and offset", () => {
    // A 32 x 42 m ground plane lying flat at z = 0, texture repeat 4 x 5.25 (8 m tiles).
    const g = new T.PlaneGeometry(32, 42)
    const M = new T.Matrix4().makeRotationX(-Math.PI / 2)
    const map = { canvas: 0, repeat: [4, 5.25], offset: [0.1, 0], rotation: 0, center: [0, 0], wrap: ["repeat", "repeat"], flipY: true, srgb: true, anisotropy: 8 } as const
    const fit = fitProjection(g, M, map as never)!
    assert.deepEqual(fit.tile, [8, 8])
    assert.equal(fit.approx, undefined)
    // Every vertex: projected UV equals the original sampling coordinate modulo 1.
    const ng = g.toNonIndexed().applyMatrix4(M)
    const uv = projectUV(ng.getAttribute("position").array, { id: "0".repeat(64), tile: fit.tile, offset: fit.offset, wrap: "repeat" })
    const orig = g.toNonIndexed().getAttribute("uv")
    for (let i = 0; i < orig.count; i++) {
        const fr = (v: number) => ((v % 1) + 1) % 1
        assert.ok(Math.abs(fr(uv[i * 2]) - fr(orig.getX(i) * 4 + 0.1)) < 1e-4 || Math.abs(Math.abs(fr(uv[i * 2]) - fr(orig.getX(i) * 4 + 0.1)) - 1) < 1e-4)
        assert.ok(Math.abs(fr(uv[i * 2 + 1]) - fr(orig.getY(i) * 5.25)) < 1e-4 || Math.abs(Math.abs(fr(uv[i * 2 + 1]) - fr(orig.getY(i) * 5.25)) - 1) < 1e-4)
    }
    // A box carries the texture on several faces: reported as an approximation.
    assert.match(fitProjection(new T.BoxGeometry(2, 2, 2), new T.Matrix4(), map as never)!.approx ?? "", /several faces/)
})

test("texture store: content hash IDs, one file per image", async () => {
    const { putTexture, listTextures, getTexture } = await import("../src/textures/store")
    const cv = new Canvas2D()
    cv.width = cv.height = 8
    cv.getContext("2d").fillRect(0, 0, 4, 4)
    const a = putTexture(cv.png(), { name: "checker", source: "a" })
    const b = putTexture(cv.png(), { source: "b" })
    assert.equal(a.created, true)
    assert.equal(b.created, false)
    assert.equal(a.texture.id, b.texture.id)
    assert.deepEqual(listTextures().find((t) => t.id === a.texture.id)!.sources, ["a", "b"])
    assert.ok(getTexture(a.texture.id))
    assert.throws(() => putTexture(Buffer.from("not a png")), /Not a PNG/)
})

test("export: textured blocks get world UVs and the PNG embedded once; untextured worlds unchanged", async () => {
    const { putTexture } = await import("../src/textures/store")
    const cv = new Canvas2D()
    cv.width = cv.height = 16
    cv.getContext("2d").fillRect(0, 0, 8, 8)
    const png = cv.png()
    const id = putTexture(png).texture.id
    const base = { format: "forma.world", version: 1, id: "tex", name: "Tex", revision: 1, rooms: [], blocks: [{ id: "floor", position: [0, 0, 0], size: [16, 0.02, 16], material: "paving" }, { id: "kerb", position: [10, 0, 0], size: [2, 0.2, 2], material: "paving2" }] }
    const w = parseWorld({ ...base, materials: { paving: { color: "#ffffff", texture: { id, tile: [8, 8], offset: [0, 0.625] } }, paving2: { color: "#dddddd", texture: { id, tile: [4, 4] } } } })
    const opts = { entries: [], approved: () => undefined, reproducible: true, textures: (x: string) => (x === id ? new Uint8Array(png) : undefined) }
    const pack = await worldPack(w, opts)
    const glb = pack.files.find((f) => f.name === "world.glb")!.data
    const { json, bin } = parseGlb(glb)
    const j = json as unknown as { images: { bufferView: number }[]; textures: unknown[]; materials: { name: string; pbrMetallicRoughness?: { baseColorTexture?: unknown } }[]; meshes: { primitives: { attributes: Record<string, number> }[] }[]; bufferViews: { byteOffset: number; byteLength: number }[] }
    assert.equal(j.images.length, 1, "one image for two materials")
    assert.equal(j.textures.length, 2)
    assert.ok(j.materials.filter((m) => m.pbrMetallicRoughness?.baseColorTexture).length >= 2)
    assert.ok(j.meshes.every((m) => "TEXCOORD_0" in m.primitives[0].attributes || !/paving/.test(JSON.stringify(m))))
    const view = j.bufferViews[j.images[0].bufferView]
    assert.deepEqual(Buffer.from(bin.subarray(view.byteOffset, view.byteOffset + view.byteLength)), Buffer.from(png), "PNG bytes as stored")
    const again = await worldPack(w, opts)
    assert.deepEqual(again.files.find((f) => f.name === "world.glb")!.data, glb, "reproducible")
    // Missing texture bytes: exported untextured instead of failing.
    const bare = await worldPack(w, { ...opts, textures: () => undefined })
    assert.equal((parseGlb(bare.files.find((f) => f.name === "world.glb")!.data).json as { images?: unknown[] }).images, undefined)
})

test("import: a map's canvas texture becomes a texture asset and a textured material", async () => {
    const game = path.join(tmp, "game")
    fs.mkdirSync(game, { recursive: true })
    fs.symlinkSync(path.resolve("node_modules"), path.join(game, "node_modules"), "junction")
    fs.writeFileSync(path.join(game, "forma.config.json"), JSON.stringify({ projectId: "fixture", maps: [{ id: "court", capture: { steps: [{ module: "court.js", export: "createCourt", args: ["scene"] }], samples: [0] } }] }))
    fs.writeFileSync(
        path.join(game, "court.js"),
        `import * as T from 'three'
export function createCourt(scene){
  const canvas=document.createElement('canvas'); canvas.width=canvas.height=64
  const ctx=canvas.getContext('2d'); ctx.fillStyle='#be9e7d'; ctx.fillRect(0,0,64,64)
  for(let i=0;i<4;i++){ctx.beginPath();ctx.roundRect(i*16+1,1,14,10,2);ctx.fillStyle='hsl('+(33+i)+' 48% 80%)';ctx.fill()}
  const tex=new T.CanvasTexture(canvas); tex.wrapS=tex.wrapT=T.RepeatWrapping; tex.repeat.set(4,5.25); tex.colorSpace=T.SRGBColorSpace
  const ground=new T.Mesh(new T.PlaneGeometry(32,42),new T.MeshStandardMaterial({map:tex})); ground.rotation.x=-Math.PI/2; scene.add(ground)
  const court=ground.clone(); court.geometry=new T.PlaneGeometry(32,7); const t2=tex.clone(); t2.repeat.set(4,.875)
  court.material=ground.material.clone(); court.material.map=t2; court.position.z=-24.5; scene.add(court)
}
`
    )
    const capFile = path.join(tmp, "cap.json")
    execFileSync(process.execPath, ["tools/capture/capture-threejs.mjs", "--project", game, "--map", "court", "--out", capFile], { encoding: "utf8" })
    const cap = JSON.parse(fs.readFileSync(capFile, "utf8"))
    assert.equal(cap.textures.length, 1, "the clone shares the canvas: one texture")
    assert.ok(!cap.warnings.some((x: { code: string }) => x.code === "CANVAS_TEXTURE"))
    const { call } = await import("../src/agents/ops")
    const r = (await call("world_import", { capture: capFile, id: "court", name: "Court" })) as { counts: Record<string, number> }
    assert.equal(r.counts.blocks, 2)
    const { get } = await import("../src/worlds/store")
    const w = get("court")
    const textured = Object.values(w.materials).filter((m) => m.texture)
    assert.equal(textured.length, 2, "ground and court need different offsets")
    assert.deepEqual(textured.map((m) => m.texture!.tile), [
        [8, 8],
        [8, 8],
    ])
    assert.deepEqual(textured.map((m) => m.texture!.offset[1]).sort(), [0.375, 0.625])
    assert.equal(new Set(textured.map((m) => m.texture!.id)).size, 1)
    const list = (await call("texture_list", { query: "court" })) as { count: number; textures: unknown[][] }
    assert.equal(list.count, 1, "named after the map, stored once")
    assert.equal(list.textures[0][0], textured[0].texture!.id.slice(0, 12))
    assert.equal(list.textures[0][2], 64)
    const exp = (await call("world_export", { id: "court", reproducible: true })) as { dir: string }
    const { json } = parseGlb(new Uint8Array(fs.readFileSync(path.join(exp.dir, "world.glb"))))
    assert.equal((json as { images?: unknown[] }).images?.length, 1)
})
