// Forma Three.js map recorder (child process). Never imported by the Forma server.
//
// Started by capture-threejs.mjs with Node's permission model (read-only file access to the game project and this
// folder, no writes, no child processes, no workers). It runs the map modules the game project lists in
// forma.config.json against a fresh THREE.Scene, records the scene graph before any batching, the collider callbacks,
// GLTFLoader loads and the primitives that went into merged geometry, samples the update function to find dynamic
// content, and prints one forma.capture JSON document to stdout.
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { pathToFileURL, fileURLToPath } from "node:url"
import { Canvas2D } from "./canvas2d.mjs"

const spec = JSON.parse(Buffer.from(process.argv[2], "base64").toString("utf8"))
const project = fs.realpathSync(spec.project)
const warnings = []
const warn = (code, message, extra = {}) => warnings.push({ code, message, ...extra })

// ---------- Three.js of the game project (same module instance as the map modules) ----------
const threeDir = fs.realpathSync(path.join(project, "node_modules", "three"))
const threePkg = JSON.parse(fs.readFileSync(path.join(threeDir, "package.json"), "utf8"))
const coreEntry = threePkg.exports["."].import ?? threePkg.exports["."].default ?? threePkg.exports["."]
const addonsPattern = threePkg.exports["./addons/*"] ?? "./examples/jsm/*"
const T = await import(pathToFileURL(path.join(threeDir, coreEntry)).href)
const addon = (p) => pathToFileURL(path.join(threeDir, addonsPattern.replace("*", p))).href
const { GLTFLoader } = await import(addon("loaders/GLTFLoader.js"))

// ---------- Minimal browser shims (no network; canvases draw in software, see canvas2d.mjs) ----------
const canvases = []
if (typeof globalThis.document === "undefined") {
    globalThis.document = {
        createElement: (tag) => {
            if (tag !== "canvas") throw new Error("document.createElement(" + tag + ") is not available while recording")
            const cv = new Canvas2D()
            canvases.push(cv)
            return cv
        },
    }
}
if (typeof globalThis.self === "undefined") globalThis.self = globalThis
if (typeof globalThis.window === "undefined") globalThis.window = globalThis

// ---------- Loader instrumentation ----------
const assets = []
const assetByFile = new Map()
const assetRoot = path.join(project, spec.assetRoot ?? "public")
function fileOf(url) {
    if (url.startsWith("file:")) return fileURLToPath(url)
    if (/^[a-z]+:/i.test(url)) throw new Error("Remote URL " + url + " is not loaded while recording")
    return url.startsWith("/") ? path.join(assetRoot, url) : path.join(project, url)
}
const rel = (f) => path.relative(project, f).replaceAll("\\", "/")
async function loadGltf(loader, url) {
    const file = fileOf(url)
    const bytes = fs.readFileSync(file)
    let idx = assetByFile.get(file)
    const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), path.dirname(file) + path.sep)
    if (idx === undefined) {
        idx = assets.length
        assetByFile.set(file, idx)
        const meshes = []
        gltf.scene.traverse((o) => {
            if (o.isMesh) meshes.push({ name: o.name, ...geometryFacts(o.geometry), material: materialFacts(o.material) })
        })
        assets.push({ url, file: rel(file), sha256: crypto.createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length, meshes })
    }
    gltf.scene.userData.__formaGlb = idx
    let n = 0
    gltf.scene.traverse((o) => {
        if (o.isMesh) {
            o.userData.__formaGlbMesh = idx + ":" + n++
            o.userData.__formaGlbMaterial = o.material?.uuid
        }
    })
    return gltf
}
GLTFLoader.prototype.loadAsync = function (url) {
    return loadGltf(this, String(url))
}
GLTFLoader.prototype.load = function (url, onLoad, _p, onError) {
    loadGltf(this, String(url)).then(onLoad, (e) => (onError ? onError(e) : console.error(e)))
}

// ---------- Geometry provenance: primitives and their transforms before merging ----------
const pool = []
const BG = T.BufferGeometry.prototype
const setAttribute = BG.setAttribute
BG.setAttribute = function (name, attr) {
    if (this.parameters && !this.userData.__formaPrim && /Geometry$/.test(this.type) && this.type !== "BufferGeometry")
        this.userData.__formaPrim = { type: this.type, parameters: plain(this.parameters) }
    return setAttribute.call(this, name, attr)
}
const applyMatrix4 = BG.applyMatrix4
BG.applyMatrix4 = function (m) {
    const r = applyMatrix4.call(this, m)
    if (this.userData.__formaPrim) {
        const prev = new T.Matrix4().fromArray(this.userData.__formaXf ?? new T.Matrix4().elements)
        this.userData.__formaXf = m.clone().multiply(prev).elements.slice()
        track(this)
    }
    return r
}
const toNonIndexed = BG.toNonIndexed
BG.toNonIndexed = function () {
    const out = toNonIndexed.call(this)
    if (out !== this && this.userData.__formaPrim) {
        out.userData.__formaPrim = this.userData.__formaPrim
        if (this.userData.__formaXf) out.userData.__formaXf = this.userData.__formaXf
        track(out)
    }
    return out
}
function track(g) {
    if (!g.userData.__formaTracked) {
        g.userData.__formaTracked = true
        pool.push(g)
    }
}
function plain(o) {
    const out = {}
    for (const [k, v] of Object.entries(o)) {
        if (typeof v === "number" || typeof v === "boolean" || typeof v === "string") out[k] = v
        else if (v && typeof v === "object" && Array.isArray(v) && v.every((x) => typeof x === "number")) out[k] = v
        else if (v && typeof v === "object" && "x" in v && "y" in v) out[k] = { x: v.x, y: v.y }
        else out[k] = v === undefined ? null : "[" + (v?.constructor?.name ?? typeof v) + "]"
    }
    return out
}

// ---------- Facts ----------
const r6 = (v) => Math.round(v * 1e6) / 1e6
const hex = (c) => "#" + c.getHexString()
function geometryFacts(g) {
    const p = g.attributes.position
    const tris = g.index ? g.index.count / 3 : p ? p.count / 3 : 0
    g.computeBoundingBox()
    const b = g.boundingBox
    return { vertices: p?.count ?? 0, triangles: Math.round(tris), bounds: b ? { min: [r6(b.min.x), r6(b.min.y), r6(b.min.z)], max: [r6(b.max.x), r6(b.max.y), r6(b.max.z)] } : null, fingerprint: fingerprint(g) }
}
/** Order- and index-independent geometry fingerprint: sorted hashes of the triangles' quantised corners. */
function fingerprint(g) {
    const p = g.attributes.position
    if (!p) return null
    const idx = g.index
    const n = idx ? idx.count : p.count
    const tri = []
    const q = (i) => {
        const j = idx ? idx.getX(i) : i
        return Math.round(p.getX(j) * 1e3) + "," + Math.round(p.getY(j) * 1e3) + "," + Math.round(p.getZ(j) * 1e3)
    }
    for (let i = 0; i + 2 < n; i += 3) tri.push([q(i), q(i + 1), q(i + 2)].sort().join(";"))
    tri.sort()
    return crypto.createHash("sha256").update(tri.join("|")).digest("hex").slice(0, 32)
}
const materialIds = new Map()
const materials = []
function materialFacts(m) {
    if (!m) return null
    if (Array.isArray(m)) return m.map(materialFacts)
    if (materialIds.has(m)) return materialIds.get(m)
    const id = materials.length
    materialIds.set(m, id)
    const f = { id, type: m.type, name: m.name || undefined }
    if (m.color) f.color = hex(m.color)
    for (const k of ["roughness", "metalness", "opacity", "transparent", "vertexColors", "flatShading", "side", "depthWrite"]) if (m[k] !== undefined) f[k] = m[k]
    if (m.fog === false) f.fog = false
    if (m.emissive && m.emissive.getHex()) f.emissive = hex(m.emissive)
    if (m.map) {
        const t = m.map
        const cv = t.image instanceof Canvas2D ? t.image : undefined
        // Canvas textures are recorded as pixels (textures[]); the sampling parameters travel with the material.
        f.map = cv
            ? { canvas: canvases.indexOf(cv), repeat: [t.repeat.x, t.repeat.y], offset: [t.offset.x, t.offset.y], rotation: t.rotation, center: [t.center.x, t.center.y], wrap: [t.wrapS, t.wrapT].map((w) => (w === T.RepeatWrapping ? "repeat" : w === T.MirroredRepeatWrapping ? "mirror" : "clamp")), flipY: t.flipY, srgb: t.colorSpace === T.SRGBColorSpace, anisotropy: t.anisotropy }
            : "texture"
    }
    if (m.isShaderMaterial) f.shader = crypto.createHash("sha256").update((m.vertexShader ?? "") + "\n" + (m.fragmentShader ?? "")).digest("hex").slice(0, 16)
    materials.push(f)
    return id
}
const b64 = (arr) => Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength).toString("base64")
/**
 * True when type, parameters and the tracked matrix reproduce the vertices. Code that edits a primitive's vertices
 * after construction (setXYZ, noise, bending) makes it raw geometry: rebuilding it as a block would lose the shape.
 */
function rebuildsExactly(g) {
    const prim = g.userData.__formaPrim
    const Ctor = prim && REGENERABLE.has(prim.type) ? T[prim.type] : undefined
    const P = g.attributes.position?.array
    if (!Ctor || !P) return true
    let r
    try {
        r = new Ctor(...Object.values(prim.parameters))
    } catch {
        return true
    }
    // Originals of the patched methods: the rebuilt geometry must not enter the provenance pool.
    if (!g.index && r.index) r = toNonIndexed.call(r)
    if (g.userData.__formaXf) applyMatrix4.call(r, new T.Matrix4().fromArray(g.userData.__formaXf))
    const Q = r.attributes.position.array
    if (Q.length !== P.length) return false
    let scale = 1e-6
    for (let i = 0; i < P.length; i++) scale = Math.max(scale, Math.abs(P[i]))
    for (let i = 0; i < P.length; i++) if (Math.abs(P[i] - Q[i]) > 1e-5 * scale + 1e-6) return false
    return true
}
// Primitives Forma rebuilds exactly from type and parameters; others (Extrude, Lathe, Shape, Tube ...) need raw data.
const REGENERABLE = new Set(["BoxGeometry", "CylinderGeometry", "ConeGeometry", "SphereGeometry", "PlaneGeometry", "CircleGeometry", "RingGeometry", "TorusGeometry", "TorusKnotGeometry", "DodecahedronGeometry", "IcosahedronGeometry", "OctahedronGeometry", "TetrahedronGeometry", "PolyhedronGeometry", "CapsuleGeometry"])
function uniformColors(g) {
    const C = g.attributes.color
    if (!C) return true
    for (let i = 1; i < C.count; i++) for (let k = 0; k < 3; k++) if (Math.abs(C.getComponent(i, k) - C.getComponent(0, k)) > 0.5 / 255) return false
    return true
}
function rawData(g) {
    const P = g.attributes.position.array
    const C = g.attributes.color
    const d = { positions: b64(new Float32Array(P)) }
    if (g.index) d.index = b64(Uint32Array.from(g.index.array))
    if (C) d.colors = Buffer.from(Uint8Array.from({ length: C.count * 3 }, (_, i) => Math.round(Math.min(1, Math.max(0, C.array[i])) * 255))).toString("base64")
    return d
}

// ---------- Collider callbacks ----------
const colliders = []
const moduleFiles = new Set(spec.steps.map((s) => fs.realpathSync(path.join(project, s.module))))
function callSite() {
    const lines = (new Error().stack ?? "").split("\n").slice(2)
    for (const l of lines) {
        const m = /\((.*):(\d+):(\d+)\)$/.exec(l) ?? /at (.*):(\d+):(\d+)$/.exec(l)
        if (!m) continue
        let f = m[1]
        try {
            f = f.startsWith("file:") ? fileURLToPath(f) : f
        } catch {}
        if (f.includes("node_modules") || f === fileURLToPath(import.meta.url)) continue
        return rel(f) + ":" + m[2]
    }
    return undefined
}
function colliderCallback(name) {
    return (...args) => {
        if (args.length >= 6 && args.slice(0, 6).every((v) => typeof v === "number")) {
            const [x, y, z, w, h, d] = args
            colliders.push({ callback: name, kind: "box", center: [x, y, z].map(r6), size: [w, h, d].map(r6), site: callSite(), seq: colliders.length })
        } else if (args[0]?.isBox3) {
            const b = args[0]
            colliders.push({ callback: name, kind: "box", center: [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2].map(r6), size: [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z].map(r6), site: callSite(), seq: colliders.length })
        } else warn("COLLIDER_ARGS", "Collider callback " + name + " called with unsupported arguments", { site: callSite() })
    }
}

// ---------- Run the map modules ----------
const scene = new T.Scene()
const updates = []
const results = []
// Scene objects a step returns (returns: "dynamic" moves them at runtime, "reference" only names them): path in the
// return value, the object and the scalar data next to it (e.g. {root, radius}) plus the object's own scalar userData.
const returnedRefs = []
function collectReturned(value, source, mode) {
    let n = 0
    const scalars = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([k, v]) => !k.startsWith("__") && k.length <= 32 && (typeof v === "number" ? Number.isFinite(v) : typeof v === "string" ? v.length <= 200 : typeof v === "boolean")).slice(0, 16))
    const walk = (v, p, holder, depth) => {
        if (!v || typeof v !== "object" || returnedRefs.length >= 2000) return
        if (v.isObject3D) {
            if (v === scene) return
            returnedRefs.push({ source, path: p || "$", mode, object: v, data: { ...scalars(holder), ...scalars(v.userData) } })
            n++
            return
        }
        if (depth >= 3) return
        if (Array.isArray(v)) v.forEach((x, i) => walk(x, p + "[" + i + "]", v === value ? undefined : v, depth + 1))
        else for (const [k, x] of Object.entries(v)) walk(x, p + "." + k, v, depth + 1)
    }
    walk(value, "", undefined, 0)
    return n
}
for (const step of spec.steps) {
    const file = fs.realpathSync(path.join(project, step.module))
    if (!moduleFiles.has(file)) throw new Error("Module not allowed: " + step.module)
    const mod = await import(pathToFileURL(file).href)
    const fn = mod[step.export]
    if (typeof fn !== "function") throw new Error(step.module + " has no export " + step.export)
    const args = (step.args ?? ["scene", "solid"]).map((a) => (a === "scene" ? scene : a === "solid" || a === "box" ? colliderCallback(a) : a === "null" ? null : a))
    const out = await fn(...args)
    results.push({ module: step.module, export: step.export, returns: typeof out === "function" ? "function" : Array.isArray(out) ? "array" : out === undefined ? "undefined" : typeof out })
    if (typeof out === "function") updates.push(out)
    if ((step.returns === "dynamic" || step.returns === "reference") && out && typeof out === "object") {
        const found = collectReturned(out, step.module + "." + step.export, step.returns)
        warn(step.returns === "dynamic" ? "DYNAMIC_RESULT" : "REFERENCE_RESULT", step.module + "." + step.export + " returns " + found + " scene object(s) (" + (Array.isArray(out) ? out.length + " entries" : "object") + "); imported as " + (step.returns === "dynamic" ? "dynamic elements" : "references") + " with object markers")
    }
}

// ---------- Scene graph ----------
scene.updateMatrixWorld(true)
const objects = []
const ids = new Map()
const geometries = []
const geometryIds = new Map()
function geometryRecord(g) {
    if (geometryIds.has(g)) return geometryIds.get(g)
    const id = geometries.length
    geometryIds.set(g, id)
    const rec = { id, ...geometryFacts(g) }
    if (g.userData.__formaPrim && !rebuildsExactly(g)) {
        warn("PRIMITIVE_EDITED", "Geometry " + id + " (" + g.userData.__formaPrim.type + ") was edited after construction; imported as raw mesh")
        if (g.attributes.position) rec.data = rawData(g)
    } else if (g.userData.__formaPrim && !uniformColors(g)) {
        // A primitive with a colour gradient (e.g. a sky dome): the colours are data, so it is kept as a raw mesh.
        warn("PRIMITIVE_COLORS", "Geometry " + id + " (" + g.userData.__formaPrim.type + ") has per-vertex colours; imported as raw mesh with vertex colours")
        if (g.attributes.position) rec.data = rawData(g)
    } else if (g.userData.__formaPrim) {
        rec.primitive = { ...g.userData.__formaPrim, matrix: g.userData.__formaXf ?? null }
        if (!REGENERABLE.has(rec.primitive.type) && g.attributes.position) rec.data = rawData(g)
        const C = g.attributes.color
        if (C) rec.primitive.color = "#" + new T.Color(C.getX(0), C.getY(0), C.getZ(0)).getHexString()
    }
    geometries.push(rec)
    return id
}
function stripUserData(u) {
    const out = {}
    for (const [k, v] of Object.entries(u ?? {})) if (!k.startsWith("__forma")) out[k] = v
    return Object.keys(out).length ? JSON.parse(JSON.stringify(out)) : undefined
}
const m16 = (m) => m.elements.map(r6)
scene.traverse((o) => {
    const id = objects.length
    ids.set(o, id)
    const rec = { id, parent: o.parent ? ids.get(o.parent) : -1, type: o.type, name: o.name || undefined, matrix: m16(o.matrix), world: m16(o.matrixWorld) }
    if (!o.visible) rec.visible = false
    if (o.castShadow) rec.castShadow = true
    if (o.receiveShadow) rec.receiveShadow = true
    if (o.frustumCulled === false) rec.frustumCulled = false
    const ud = stripUserData(o.userData)
    if (ud) rec.userData = ud
    if (o.userData.__formaGlb !== undefined) rec.glb = o.userData.__formaGlb
    if (o.isMesh || o.isPoints || o.isLine) {
        rec.geometry = geometryRecord(o.geometry)
        rec.material = materialFacts(o.material)
        if (o.userData.__formaGlbMesh) {
            rec.glbMesh = o.userData.__formaGlbMesh
            if (o.material?.uuid !== o.userData.__formaGlbMaterial) rec.materialOverride = true
        }
        if (o.isInstancedMesh) {
            rec.instances = { count: o.count, matrices: b64(o.instanceMatrix.array.slice(0, o.count * 16)) }
            if (o.instanceColor) rec.instances.colors = b64(o.instanceColor.array.slice(0, o.count * 3))
        }
    }
    if (o.isLight) {
        rec.light = { color: hex(o.color), intensity: o.intensity }
        if (o.groundColor) rec.light.groundColor = hex(o.groundColor)
        for (const k of ["distance", "decay", "angle", "penumbra"]) if (o[k] !== undefined) rec.light[k] = o[k]
        if (o.target) {
            o.target.updateMatrixWorld(true)
            rec.light.target = [o.target.matrixWorld.elements[12], o.target.matrixWorld.elements[13], o.target.matrixWorld.elements[14]].map(r6)
        }
        if (o.castShadow && o.shadow) {
            const c = o.shadow.camera
            rec.light.shadow = { mapSize: o.shadow.mapSize.x, bias: o.shadow.bias, normalBias: o.shadow.normalBias, camera: { left: c.left, right: c.right, top: c.top, bottom: c.bottom, near: c.near, far: c.far } }
        }
    }
    objects.push(rec)
})

// Merged geometry: find the primitives it was made of (sequential exact match of the position buffers).
for (const rec of geometries) {
    if (rec.primitive) continue
    const o = objects.find((x) => x.geometry === rec.id)
    const g = [...geometryIds.entries()].find(([, v]) => v === rec.id)[0]
    if (g.userData.__formaGlbMeshSource || objects.some((x) => x.geometry === rec.id && x.glbMesh)) continue
    const P = g.attributes.position?.array
    if (!P) continue
    const byFirst = new Map()
    for (const piece of pool) {
        if (piece.userData.__formaUsed || piece === g) continue
        const a = piece.attributes.position?.array
        if (!a || !a.length) continue
        const k = a[0] + "," + a[1] + "," + a[2]
        if (!byFirst.has(k)) byFirst.set(k, [])
        byFirst.get(k).push(piece)
    }
    const pieces = []
    let off = 0
    const C = g.attributes.color
    while (off < P.length) {
        const k = P[off] + "," + P[off + 1] + "," + P[off + 2]
        const cand = (byFirst.get(k) ?? []).find((pc) => {
            if (pc.userData.__formaUsed) return false
            const a = pc.attributes.position.array
            if (off + a.length > P.length) return false
            for (let i = 0; i < a.length; i++) if (a[i] !== P[off + i]) return false
            return true
        })
        if (!cand) break
        cand.userData.__formaUsed = true
        const v0 = off / 3
        const color = C ? "#" + new T.Color(C.getX(v0), C.getY(v0), C.getZ(v0)).getHexString() : undefined
        // An edited primitive stays a raw range of the merged buffer (its vertices are in rec.data).
        if (!rebuildsExactly(cand)) pieces.push({ type: cand.userData.__formaPrim.type, raw: true, start: v0, vertices: cand.attributes.position.count })
        else pieces.push({ ...cand.userData.__formaPrim, matrix: cand.userData.__formaXf ?? null, start: v0, vertices: cand.attributes.position.count, ...(color ? { color } : {}) })
        off += cand.attributes.position.array.length
    }
    if (pieces.length) {
        rec.merged = { pieces, coverage: off / P.length }
        const edited = pieces.filter((pc) => pc.raw).length
        if (edited) warn("PRIMITIVE_EDITED", "Merged geometry " + rec.id + " (" + (o?.name ?? "unnamed") + "): " + edited + " primitives were edited after construction; imported as raw mesh ranges")
        if (off < P.length) warn("MERGE_PARTIAL", "Merged geometry " + rec.id + " (" + (o?.name ?? "unnamed") + "): " + pieces.length + " primitives recognised, " + Math.round((1 - off / P.length) * 100) + " % of the vertices are raw")
    }
    // Raw data for geometry that is neither from a GLB nor fully rebuilt from primitives.
    const covered = pieces.length && off >= P.length && pieces.every((pc) => !pc.raw && REGENERABLE.has(pc.type))
    if (!covered) {
        const bytes = P.byteLength + (g.index?.array.byteLength ?? 0) + (C ? C.count * 3 : 0)
        if (bytes <= (spec.maxRawBytes ?? 6_000_000)) {
            rec.data = { positions: b64(new Float32Array(P)) }
            if (g.index) rec.data.index = b64(Uint32Array.from(g.index.array))
            if (C) rec.data.colors = Buffer.from(Uint8Array.from({ length: C.count * 3 }, (_, i) => Math.round(Math.min(1, Math.max(0, C.array[i])) * 255))).toString("base64")
            if (pieces.length) rec.data.rawFrom = off / 3
        } else warn("RAW_TOO_LARGE", "Geometry " + rec.id + " has " + bytes + " bytes of raw data; only its facts are recorded")
    }
}

// ---------- Dynamic content: sample the update functions ----------
const snapshot = () => {
    scene.updateMatrixWorld(true)
    const s = new Map()
    scene.traverse((o) => {
        let key = o.matrixWorld.elements.map((v) => v.toFixed(5)).join(",") + (o.visible ? "" : "|hidden")
        if (o.isInstancedMesh) key += "|" + crypto.createHash("sha1").update(Buffer.from(o.instanceMatrix.array.buffer)).digest("hex")
        s.set(o, key)
    })
    return s
}
const dynamic = []
const samples = []
if (updates.length) {
    const before = snapshot()
    const times = spec.samples ?? [0, 1, 9]
    for (const t of times) {
        for (const u of updates) u(t, 1 / 60)
        const snap = snapshot()
        const rec = { t, instances: {} }
        scene.traverse((o) => {
            if (o.isInstancedMesh && ids.has(o) && before.get(o) !== snap.get(o)) rec.instances[ids.get(o)] = b64(o.instanceMatrix.array.slice(0, o.count * 16))
        })
        samples.push(rec)
        for (const [o, k] of snap) {
            if (!ids.has(o)) {
                if (!dynamic.some((d) => d.created === o.name)) dynamic.push({ object: -1, created: o.name || o.type, reason: "created by the update function" })
                continue
            }
            if (before.get(o) !== k && !dynamic.some((d) => d.object === ids.get(o))) dynamic.push({ object: ids.get(o), name: o.name || undefined, type: o.type, reason: o.isInstancedMesh ? "instance matrices change over time" : "transform or visibility changes over time" })
        }
    }
}

// ---------- Environment ----------
const environment = {}
if (scene.background?.isColor) environment.background = hex(scene.background)
else if (scene.background) environment.background = { type: scene.background.isTexture ? "texture" : "other" }
if (scene.fog) environment.fog = scene.fog.isFogExp2 ? { type: "exp2", color: hex(scene.fog.color), density: scene.fog.density } : { type: "linear", color: hex(scene.fog.color), near: scene.fog.near, far: scene.fog.far }

// ---------- Canvas textures used by materials: PNG pixels, content hash ----------
const textures = []
for (const f of materials) {
    if (!f.map || typeof f.map !== "object") continue
    const cv = canvases[f.map.canvas]
    let t = textures.find((x) => x.canvas === f.map.canvas)
    if (!t) {
        const png = cv.png()
        t = { canvas: f.map.canvas, width: cv.width, height: cv.height, sha256: crypto.createHash("sha256").update(png).digest("hex"), png: png.toString("base64") }
        textures.push(t)
        if (cv.unsupported.size) warn("CANVAS_UNSUPPORTED", "Canvas " + f.map.canvas + " used drawing calls the recorder does not render: " + [...cv.unsupported].map(([k, n]) => k + " x" + n).join(", ") + "; the texture is approximate")
    }
}
for (const cv of canvases) if (!textures.some((t) => canvases[t.canvas] === cv)) warn("CANVAS_UNUSED", "A canvas (" + cv.width + "x" + cv.height + ") is not used as a material map; it is not imported")
const moduleHashes = Object.fromEntries(spec.steps.map((s) => [s.module, crypto.createHash("sha256").update(fs.readFileSync(path.join(project, s.module))).digest("hex")]))
const doc = {
    format: "forma.capture",
    version: 1,
    recorder: "forma-recorder/1",
    source: { project: spec.projectId, map: spec.map, steps: spec.steps.map((s) => ({ module: s.module, export: s.export })), commit: spec.commit, moduleHashes, assetRoot: spec.assetRoot ?? "public" },
    hints: spec.hints ?? [],
    assets,
    materials,
    textures,
    geometries,
    objects,
    colliders,
    environment,
    dynamic,
    ...(returnedRefs.length ? { returned: returnedRefs.filter((r) => ids.has(r.object)).map((r) => ({ source: r.source, path: r.path, mode: r.mode, object: ids.get(r.object), ...(Object.keys(r.data).length ? { data: r.data } : {}) })) } : {}),
    samples,
    results,
    warnings,
    stats: { objects: objects.length, meshes: objects.filter((o) => o.geometry !== undefined).length, instancedMeshes: objects.filter((o) => o.instances).length, lights: objects.filter((o) => o.light).length, colliders: colliders.length, glbFiles: assets.length, canvasTextures: textures.length, primitivesInMerges: geometries.reduce((s, g) => s + (g.merged?.pieces.length ?? 0), 0) },
}
process.stdout.write(JSON.stringify(doc))
