/**
 * Three.js runtime of the Scene workspace.
 *
 * SceneContent  geometry cache (one build per resolved asset, LOD1/2 via quality.level) + instanced LOD batches
 *               (runtime.js batchLevels with frustum culling and distance fade). Used by the editor, scenePreview and
 *               the benchmark. No DOM access.
 * SceneEngine   interactive viewport: renderer, orbit/fly navigation, perspective/orthographic cameras, selection,
 *               box selection, TransformControls, path/brush tools, environment presets, flythrough, real performance
 *               measurements and the benchmark.
 *
 * quality.ready must have resolved before SceneContent.sync() is called (use createEngine / await ready).
 */
import * as T from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { TransformControls } from "three/addons/controls/TransformControls.js"
import type { Entry } from "../../catalog"
import { build } from "../../model"
import { level, ready } from "../../quality"
import { batchLevels } from "../../runtime.js"
import { derive, pathPolyline, type Generated, type LocalBounds } from "./placement"
import { refString, type AssetRef, type Camera, type Environment, type Instance, type Scene, type Vec2, type Vec3 } from "./schema"
import { resolveAll, type Approvals, type ResolvedAsset } from "./validate"

export type SceneContext = { entries: Entry[]; approved: Approvals }
type Batch = ReturnType<typeof batchLevels>
export type AssetGeometry = { key: string; name: string; kind: string; lods: T.Mesh[]; sphere: T.Sphere; bounds: LocalBounds; bytes: number; triangles: [number, number, number] }
export type Item = {
    inst: Instance & { source?: Generated["source"] }
    key: string
    missing?: string
    matrix: T.Matrix4
    locked: boolean
}

const geometryBytes = (g: T.BufferGeometry) =>
    Object.values(g.attributes).reduce((t, a) => t + (a as T.BufferAttribute).array.byteLength, 0) + (g.index ? g.index.array.byteLength : 0)

/** One geometry (3 LODs) per resolved asset key. Built once, disposed when no longer used. */
export class GeometryCache {
    readonly map = new Map<string, AssetGeometry>()
    get(r: Extract<ResolvedAsset, { ok: true }>): AssetGeometry {
        const hit = this.map.get(r.key)
        if (hit) return hit
        const base = build(r.asset)
        base.castShadow = base.receiveShadow = true
        const lods = [base, level(base, 1), level(base, 2)]
        base.geometry.computeBoundingSphere()
        const b = base.geometry.boundingBox!
        const g: AssetGeometry = {
            key: r.key,
            name: r.asset.name,
            kind: r.asset.kind,
            lods,
            sphere: base.geometry.boundingSphere!.clone(),
            bounds: { min: b.min.toArray(), max: b.max.toArray() },
            bytes: lods.reduce((t, m) => t + geometryBytes(m.geometry), 0),
            triangles: lods.map((m) => (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3) as [number, number, number],
        }
        this.map.set(r.key, g)
        return g
    }
    prune(keep: Set<string>) {
        for (const [k, g] of this.map)
            if (!keep.has(k)) {
                for (const m of g.lods) {
                    m.geometry.dispose()
                    ;(m.material as T.Material).dispose()
                }
                this.map.delete(k)
            }
    }
    get bytes() {
        let t = 0
        for (const g of this.map.values()) t += g.bytes
        return t
    }
    dispose() {
        this.prune(new Set())
    }
}

const MISSING_KEY = "__missing__"
type Group = { key: string; items: Item[]; matrices: T.Matrix4[]; batch?: Batch; meshes?: T.Mesh[]; colors?: Float32Array }

/** Instanced content of one scene. */
export class SceneContent {
    readonly root = new T.Group()
    readonly cache = new GeometryCache()
    items: Item[] = []
    resolved = new Map<string, ResolvedAsset>()
    private groups = new Map<string, Group>()
    private placeholder: T.Mesh
    private deriveMemo = { input: "", ctx: undefined as SceneContext | undefined, out: [] as Generated[] }
    private lod: [number, number, number] = [24, 65, 210]
    private instancing = true
    constructor() {
        this.root.name = "Scene content"
        const geo = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
        this.placeholder = new T.Mesh(geo, new T.MeshStandardMaterial({ color: 0xff3b30, emissive: 0x6a0a05, transparent: true, opacity: 0.72, roughness: 0.6 }))
        this.placeholder.geometry.computeBoundingSphere()
    }
    boundsOf = (ref: AssetRef): LocalBounds | undefined => {
        const r = this.resolved.get(refString(ref))
        return r?.ok ? this.cache.get(r).bounds : undefined
    }
    /** Rebuild instance lists. Batches are reused when the per-asset counts are unchanged (fast path for drags). */
    sync(scene: Scene, ctx: SceneContext) {
        this.lod = scene.render.lodDistances
        const instancingChanged = this.instancing !== scene.render.instancing
        this.instancing = scene.render.instancing
        const refs = [...scene.instances.map((i) => i.ref), ...scene.paths.flatMap((p) => p.assets.map((a) => a.ref)), ...scene.scatters.flatMap((s) => s.assets.map((a) => a.ref))]
        this.resolved = resolveAll(refs, ctx.entries, ctx.approved)
        // Derived instances: memoised on everything placement reads.
        const input = JSON.stringify([scene.paths, scene.scatters, scene.rules, scene.rules.collision ? scene.instances : 0, [...this.resolved.values()].map((r) => r.key)])
        if (input !== this.deriveMemo.input || ctx !== this.deriveMemo.ctx) this.deriveMemo = { input, ctx, out: derive(scene, { boundsOf: this.boundsOf }) }
        const layerOf = new Map(scene.layers.map((l) => [l.id, l]))
        const groupOf = new Map(scene.groups.map((g) => [g.id, g]))
        const groupState = (id: string | undefined) => {
            let visible = true,
                locked = false
            for (let g = id ? groupOf.get(id) : undefined, n = 0; g && n < 64; g = g.parent ? groupOf.get(g.parent) : undefined, n++) {
                if (g.visible === false) visible = false
                if (g.locked) locked = true
            }
            return { visible, locked }
        }
        const items: Item[] = []
        for (const inst of [...scene.instances, ...this.deriveMemo.out] as Item["inst"][]) {
            const l = layerOf.get(inst.layer)
            const gs = groupState(inst.group)
            if (inst.hidden || l?.visible === false || !gs.visible) continue
            const r = this.resolved.get(refString(inst.ref))!
            const matrix = new T.Matrix4().compose(new T.Vector3(...inst.position), new T.Quaternion().setFromEuler(new T.Euler(...inst.rotation)), new T.Vector3(...inst.scale))
            items.push({ inst, key: r.ok ? r.key : MISSING_KEY, missing: r.ok ? undefined : r.message, matrix, locked: !!inst.locked || !!l?.locked || gs.locked })
        }
        this.items = items
        const byKey = new Map<string, Item[]>()
        for (const it of items) {
            const l = byKey.get(it.key)
            if (l) l.push(it)
            else byKey.set(it.key, [it])
        }
        for (const [key, g] of this.groups)
            if (!byKey.has(key) || byKey.get(key)!.length !== g.items.length || instancingChanged) {
                this.disposeGroup(g)
                this.groups.delete(key)
            }
        const [near, far, cutoff] = this.lod
        for (const [key, list] of byKey) {
            const existing = this.groups.get(key)
            if (existing) {
                existing.items = list
                list.forEach((it, i) => existing.matrices[i].copy(it.matrix))
                if (existing.colors) list.forEach((it, i) => existing.colors!.fill(it.inst.tint ?? 1, i * 3, i * 3 + 3))
                existing.meshes?.forEach((m, i) => m.matrix.copy(list[i].matrix))
                continue
            }
            const geo = key === MISSING_KEY ? undefined : this.cache.get(this.resolved.get(refString(list[0].inst.ref)) as Extract<ResolvedAsset, { ok: true }>)
            const lods = geo ? geo.lods : [this.placeholder, this.placeholder, this.placeholder]
            const matrices = list.map((it) => it.matrix.clone())
            const g: Group = { key, items: list, matrices }
            if (list.some((it) => it.inst.tint !== undefined)) {
                g.colors = new Float32Array(list.length * 3)
                list.forEach((it, i) => g.colors!.fill(it.inst.tint ?? 1, i * 3, i * 3 + 3))
            }
            if (this.instancing || key === MISSING_KEY) {
                g.batch = batchLevels(lods, matrices, near, far, cutoff, {
                    colors: g.colors,
                    frustum: true,
                    sphere: geo ? geo.sphere : this.placeholder.geometry.boundingSphere!,
                    fade: Math.min(20, cutoff * 0.1),
                })
                for (const b of g.batch.batches) {
                    b.castShadow = b.receiveShadow = key !== MISSING_KEY
                    b.userData.group = key
                }
                this.root.add(g.batch.root)
            } else {
                // Instancing off: one mesh (and one draw call) per instance at LOD0, with three.js frustum culling.
                g.meshes = list.map((it, i) => {
                    const m = new T.Mesh(lods[0].geometry, lods[0].material)
                    m.matrixAutoUpdate = false
                    m.matrix.copy(it.matrix)
                    m.castShadow = m.receiveShadow = true
                    m.userData.group = key
                    m.userData.slot = i
                    this.root.add(m)
                    return m
                })
            }
            this.groups.set(key, g)
        }
        const used = new Set<string>()
        for (const r of this.resolved.values()) if (r.ok) used.add(r.key)
        this.cache.prune(used)
        return {
            total: items.length,
            generated: this.deriveMemo.out.length,
            missing: items.filter((i) => i.missing).map((i) => ({ id: i.inst.id, message: i.missing! })),
        }
    }
    private disposeGroup(g: Group) {
        g.batch?.dispose()
        for (const m of g.meshes ?? []) m.removeFromParent()
    }
    /** LOD selection, frustum culling and fade. Returns the number of drawn instances. */
    update(camera: T.Camera) {
        let visible = 0
        for (const g of this.groups.values()) {
            if (g.batch) {
                g.batch.update(camera)
                for (const b of g.batch.batches) visible += b.count
            } else visible += g.meshes?.length ?? 0
        }
        return visible
    }
    /** Raycast. Returns the item under the ray (instanced hits are mapped back through batch slots). */
    pick(ray: T.Raycaster): Item | undefined {
        const targets: T.Object3D[] = []
        for (const g of this.groups.values()) {
            if (g.batch)
                for (const b of g.batch.batches)
                    if (b.count) {
                        // Instance matrices change every frame; the cached bounding volumes would be stale.
                        b.computeBoundingSphere()
                        b.computeBoundingBox()
                        targets.push(b)
                    }
            for (const m of g.meshes ?? []) targets.push(m)
        }
        const hit = ray.intersectObjects(targets, false)[0]
        if (!hit) return
        const g = this.groups.get(hit.object.userData.group as string)
        if (!g) return
        const slot = hit.object instanceof T.InstancedMesh ? (hit.object.userData.slots as Int32Array)[hit.instanceId!] : (hit.object.userData.slot as number)
        return g.items[slot]
    }
    /** World AABB of an item. */
    itemBox(it: Item, target = new T.Box3()) {
        const geo = it.key === MISSING_KEY ? undefined : this.cache.map.get(it.key)
        const b = geo ? new T.Box3(new T.Vector3(...geo.bounds.min), new T.Vector3(...geo.bounds.max)) : new T.Box3(new T.Vector3(-0.5, 0, -0.5), new T.Vector3(0.5, 1, 0.5))
        return target.copy(b).applyMatrix4(it.matrix)
    }
    bounds() {
        const box = new T.Box3(),
            tmp = new T.Box3()
        for (const it of this.items) box.union(this.itemBox(it, tmp))
        return box
    }
    get geometryBytes() {
        return this.cache.bytes + geometryBytes(this.placeholder.geometry)
    }
    get batchCount() {
        return this.groups.size
    }
    dispose() {
        for (const g of this.groups.values()) this.disposeGroup(g)
        this.groups.clear()
        this.cache.dispose()
        this.placeholder.geometry.dispose()
        ;(this.placeholder.material as T.Material).dispose()
        this.root.removeFromParent()
    }
}

// ---------- Environment ----------

type Preset = { bg: number; sky: number; groundLight: number; hemi: number; sun: number; sunI: number; dir: Vec3; fill: number; fillI: number; ground: number; grid: number; exposure: number }
export const ENVIRONMENTS: Record<Environment["preset"], Preset> = {
    day: { bg: 0xa9cbe6, sky: 0xe4f1ff, groundLight: 0x9a8a70, hemi: 1.35, sun: 0xfff1d6, sunI: 2.6, dir: [0.55, 1, 0.35], fill: 0xcfe6ff, fillI: 0.5, ground: 0x8f977d, grid: 0x5d6553, exposure: 1 },
    sunset: { bg: 0xd9946c, sky: 0xffc59a, groundLight: 0x553b55, hemi: 0.95, sun: 0xff9550, sunI: 2.4, dir: [1, 0.22, 0.25], fill: 0x8a7cff, fillI: 0.35, ground: 0x87705f, grid: 0x5e4c42, exposure: 1 },
    night: { bg: 0x0c1220, sky: 0x40548a, groundLight: 0x0c0c14, hemi: 0.55, sun: 0x9fb6ff, sunI: 0.75, dir: [-0.4, 1, 0.3], fill: 0x203050, fillI: 0.2, ground: 0x262b34, grid: 0x3a4250, exposure: 1.1 },
    studio: { bg: 0x2a2e35, sky: 0xfffaff, groundLight: 0xffe6de, hemi: 1.64, sun: 0xfff2d9, sunI: 2.24, dir: [5, 9, 5], fill: 0xd0eaff, fillI: 1.22, ground: 0x3a3e46, grid: 0x59606b, exposure: 1 },
}
/** Lights, background, ground and fog for one preset. Reapply on change; dispose removes everything it added. */
export class EnvironmentRig {
    readonly hemi = new T.HemisphereLight()
    readonly sun = new T.DirectionalLight()
    readonly fill = new T.DirectionalLight()
    readonly ground: T.Mesh<T.PlaneGeometry, T.MeshStandardMaterial>
    private shadows: Environment["shadows"] = "off"
    constructor(
        private scene: T.Scene,
        private renderer: T.WebGLRenderer
    ) {
        this.ground = new T.Mesh(new T.PlaneGeometry(4000, 4000), new T.MeshStandardMaterial({ roughness: 1 }))
        this.ground.rotation.x = -Math.PI / 2
        this.ground.position.y = -0.002
        this.ground.receiveShadow = true
        this.ground.name = "Ground"
        scene.add(this.hemi, this.sun, this.sun.target, this.fill, this.ground)
    }
    apply(env: Environment, focus: T.Box3) {
        const p = ENVIRONMENTS[env.preset]
        this.scene.background = new T.Color(p.bg)
        this.hemi.color.set(p.sky)
        this.hemi.groundColor.set(p.groundLight)
        this.hemi.intensity = p.hemi
        this.sun.color.set(p.sun)
        this.sun.intensity = p.sunI
        this.fill.color.set(p.fill)
        this.fill.intensity = p.fillI
        this.fill.position.set(-4, 5, -4)
        this.ground.material.color.set(p.ground)
        this.renderer.toneMappingExposure = p.exposure
        this.scene.fog = env.fog.enabled && env.fog.density > 0 ? new T.FogExp2(p.bg, env.fog.density) : null
        // Shadow camera covers the content (at most 400 m across) around its centre.
        const box = focus.isEmpty() ? new T.Box3(new T.Vector3(-20, 0, -20), new T.Vector3(20, 5, 20)) : focus
        const c = box.getCenter(new T.Vector3()),
            span = Math.min(200, Math.max(10, box.getSize(new T.Vector3()).length() / 2 + 4))
        const dir = new T.Vector3(...p.dir).normalize()
        this.sun.position.copy(c).addScaledVector(dir, span * 2)
        this.sun.target.position.copy(c)
        const on = env.shadows !== "off"
        if (on !== this.renderer.shadowMap.enabled || env.shadows !== this.shadows) {
            this.renderer.shadowMap.enabled = on
            this.renderer.shadowMap.type = env.shadows === "high" ? T.PCFSoftShadowMap : T.PCFShadowMap
            this.sun.shadow.map?.dispose()
            this.sun.shadow.map = null
            this.sun.shadow.mapSize.setScalar(env.shadows === "high" ? 4096 : 1024)
            this.scene.traverse((o) => {
                const m = (o as T.Mesh).material
                if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true
            })
        }
        this.shadows = env.shadows
        this.sun.castShadow = on
        Object.assign(this.sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 0.5, far: span * 5 })
        this.sun.shadow.camera.updateProjectionMatrix()
        this.sun.shadow.bias = -0.0004
        this.sun.shadow.normalBias = 0.02 * (span / 40)
        return p
    }
    dispose() {
        this.sun.shadow.dispose()
        this.ground.geometry.dispose()
        this.ground.material.dispose()
        this.scene.remove(this.hemi, this.sun, this.sun.target, this.fill, this.ground)
    }
}

// ---------- Flythrough ----------

export function flyPath(cams: Camera[], loop: boolean) {
    if (cams.length < 2) return undefined
    const pos = new T.CatmullRomCurve3(
        cams.map((c) => new T.Vector3(...c.position)),
        loop,
        "centripetal"
    )
    const tgt = new T.CatmullRomCurve3(
        cams.map((c) => new T.Vector3(...c.target)),
        loop,
        "centripetal"
    )
    const length = pos.getLength()
    return {
        length,
        /** Camera state at arc length d. */
        at(d: number) {
            const u = loop ? (((d / length) % 1) + 1) % 1 : Math.min(1, Math.max(0, d / length))
            const seg = u * (loop ? cams.length : cams.length - 1)
            const i = Math.floor(seg) % cams.length,
                f = seg - Math.floor(seg)
            const a = cams[i],
                b = cams[(i + 1) % cams.length] ?? a
            return { position: pos.getPointAt(u), target: tgt.getPointAt(u), fov: a.fov + (b.fov - a.fov) * f, done: !loop && u >= 1 }
        },
    }
}

// ---------- Interactive engine ----------

export type Tool = "select" | "move" | "rotate" | "scale" | "path" | "brush" | "erase"
export type EngineSelection = { instances: string[]; rule?: { kind: "path" | "scatter"; id: string }; point?: number }
export type PickResult = { kind: "instance"; id: string } | { kind: "rule"; rule: { kind: "path" | "scatter"; id: string } } | { kind: "point"; path: string; index: number } | null
export type TransformUpdate = { id: string; position: Vec3; rotation: Vec3; scale: Vec3 }
export type PerfStats = {
    fps: number | null
    cpuMs: number
    gpuMs: number | null
    gpuTimer: boolean
    calls: number
    triangles: number
    visible: number
    total: number
    batches: number
    geometryBytes: number
}
export type BenchRow = {
    count: number
    frames: number
    cpuMean: number
    cpuP95: number
    gpuMean: number | null
    gpuP95: number | null
    fps: number
    calls: number
    triangles: number
    instancing: boolean
}
export type EngineCallbacks = {
    onPick(pick: PickResult, e: { shift: boolean; ctrl: boolean }): void
    onBoxSelect(ids: string[], additive: boolean): void
    onTransformStart(): void
    onTransform(updates: TransformUpdate[]): void
    onPathPoint(path: string, index: number, position: Vec3): void
    onTransformEnd(commit: boolean): void
    /** Path tool and brushes: stroke on the ground plane. */
    onStroke(phase: "start" | "move" | "end", point: Vec3): void
    onFrame?(stats: PerfStats): void
}
type ViewMode = { projection: "perspective" | "orthographic"; navigation: "orbit" | "fly" }

const pct = (values: number[], p: number) => {
    if (!values.length) return 0
    const s = [...values].sort((a, b) => a - b)
    return s[Math.min(s.length - 1, Math.floor(p * s.length))]
}
const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0)

/** GPU time per frame via EXT_disjoint_timer_query_webgl2. Results arrive a few frames later. */
class GpuTimer {
    private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null
    private pending: WebGLQuery[] = []
    private active: WebGLQuery | null = null
    samples: number[] = []
    constructor(private gl: WebGL2RenderingContext) {
        this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2")
    }
    get available() {
        return !!this.ext
    }
    begin() {
        if (!this.ext || this.active || this.pending.length > 4) return
        const q = this.gl.createQuery()
        if (!q) return
        this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q)
        this.active = q
    }
    end() {
        if (!this.ext || !this.active) return
        this.gl.endQuery(this.ext.TIME_ELAPSED_EXT)
        this.pending.push(this.active)
        this.active = null
    }
    /** Collect finished queries. Returns the newest result in ms. */
    poll(): number | null {
        if (!this.ext) return null
        let last: number | null = null
        const disjoint = this.gl.getParameter(this.ext.GPU_DISJOINT_EXT)
        while (this.pending.length) {
            const q = this.pending[0]
            if (!this.gl.getQueryParameter(q, this.gl.QUERY_RESULT_AVAILABLE)) break
            this.pending.shift()
            if (!disjoint) {
                last = (this.gl.getQueryParameter(q, this.gl.QUERY_RESULT) as number) / 1e6
                this.samples.push(last)
                if (this.samples.length > 600) this.samples.shift()
            }
            this.gl.deleteQuery(q)
        }
        return last
    }
    get inFlight() {
        return this.pending.length
    }
    dispose() {
        for (const q of this.pending) this.gl.deleteQuery(q)
        if (this.active) this.gl.deleteQuery(this.active)
        this.pending = []
    }
}

export class SceneEngine {
    readonly renderer: T.WebGLRenderer
    readonly scene = new T.Scene()
    readonly content = new SceneContent()
    readonly persp = new T.PerspectiveCamera(50, 1, 0.1, 6000)
    readonly ortho = new T.OrthographicCamera(-1, 1, 1, -1, -3000, 6000)
    camera: T.PerspectiveCamera | T.OrthographicCamera = this.persp
    readonly orbit: OrbitControls
    readonly transform: TransformControls
    private env: EnvironmentRig
    private grid: T.GridHelper
    private overlay = new T.Group()
    private selBoxes: T.LineSegments
    private brushRing: T.LineLoop
    private pivot = new T.Object3D()
    private gpu: GpuTimer
    private observer: ResizeObserver
    private raf = 0
    private dirty = true
    private disposed = false
    private sceneDoc?: Scene
    private ctx?: SceneContext
    private selection: EngineSelection = { instances: [] }
    private tool: Tool = "select"
    private space: "local" | "world" = "world"
    private view: ViewMode = { projection: "perspective", navigation: "orbit" }
    private dragStart?: { pivot: T.Matrix4; items: { id: string; matrix: T.Matrix4 }[]; point?: { path: string; index: number } }
    private cancelled = false
    private pointer?: { x: number; y: number; id: number; shift: boolean; ctrl: boolean; mode: "click" | "box" | "stroke" | "gizmo" | "look" }
    private boxEl: HTMLDivElement
    private keys = new Set<string>()
    private lookActive = false
    private frameTimes: number[] = []
    private cpuSamples: number[] = []
    private lastStats?: PerfStats
    private fly?: { path: ReturnType<typeof flyPath>; d: number; speed: number; playing: boolean; last: number }
    private bench?: { busy: boolean }
    private brush = { radius: 6, visible: false }
    continuous = false
    active = true
    statsEvery = 15
    private frameNo = 0
    private listeners: [EventTarget, string, EventListener][] = []
    info = { total: 0, generated: 0, missing: [] as { id: string; message: string }[] }

    constructor(
        private host: HTMLElement,
        private cb: EngineCallbacks
    ) {
        const r = (this.renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" }))
        r.setPixelRatio(Math.min(devicePixelRatio, 2))
        r.toneMapping = T.NoToneMapping
        r.domElement.className = "sc-canvas"
        host.append(r.domElement)
        this.gpu = new GpuTimer(r.getContext() as WebGL2RenderingContext)
        this.scene.add(this.content.root, this.overlay)
        this.env = new EnvironmentRig(this.scene, r)
        this.grid = new T.GridHelper(400, 200, 0x000000, 0x000000)
        const gm = this.grid.material as T.LineBasicMaterial
        gm.transparent = true
        gm.opacity = 0.28
        gm.depthWrite = false
        this.scene.add(this.grid)
        this.persp.position.set(28, 22, 34)
        this.orbit = new OrbitControls(this.persp, r.domElement)
        this.orbit.maxPolarAngle = Math.PI * 0.495
        this.orbit.screenSpacePanning = false
        this.orbit.addEventListener("change", this.invalidate)
        this.transform = new TransformControls(this.persp, r.domElement)
        this.transform.setSize(0.85)
        this.scene.add(this.transform.getHelper())
        this.scene.add(this.pivot)
        this.transform.addEventListener("change", this.invalidate)
        this.transform.addEventListener("dragging-changed", (e) => this.onDragging(!!(e as unknown as { value: boolean }).value))
        this.transform.addEventListener("objectChange", () => this.onObjectChange())
        this.selBoxes = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ color: 0xbbf572, depthTest: false, transparent: true }))
        this.selBoxes.renderOrder = 10
        this.selBoxes.frustumCulled = false
        this.brushRing = new T.LineLoop(
            new T.BufferGeometry().setFromPoints(Array.from({ length: 64 }, (_, i) => new T.Vector3(Math.cos((i / 64) * Math.PI * 2), 0.05, Math.sin((i / 64) * Math.PI * 2)))),
            new T.LineBasicMaterial({ color: 0xbbf572, depthTest: false, transparent: true })
        )
        this.brushRing.visible = false
        this.brushRing.renderOrder = 11
        this.scene.add(this.selBoxes, this.brushRing)
        this.boxEl = document.createElement("div")
        this.boxEl.className = "sc-marquee"
        this.boxEl.hidden = true
        host.append(this.boxEl)
        const el = r.domElement
        this.listen(el, "pointerdown", (e) => this.onPointerDown(e as PointerEvent))
        this.listen(el, "pointermove", (e) => this.onPointerMove(e as PointerEvent))
        this.listen(el, "pointerup", (e) => this.onPointerUp(e as PointerEvent))
        this.listen(el, "pointerleave", () => {
            this.brushRing.visible = false
            this.invalidate()
        })
        this.listen(el, "contextmenu", (e) => e.preventDefault())
        this.listen(el, "wheel", (e) => this.onWheel(e as WheelEvent))
        this.listen(host, "keydown", (e) => this.keys.add((e as KeyboardEvent).code))
        this.listen(host, "keyup", (e) => this.keys.delete((e as KeyboardEvent).code))
        this.listen(window, "blur", () => this.keys.clear())
        this.observer = new ResizeObserver(() => this.resize())
        this.observer.observe(host)
        this.resize()
        this.raf = requestAnimationFrame(this.loop)
    }
    private listen(t: EventTarget, type: string, fn: EventListener) {
        t.addEventListener(type, fn)
        this.listeners.push([t, type, fn])
    }
    invalidate = () => {
        this.dirty = true
    }
    get flying() {
        return this.lookActive
    }
    get gpuTimerAvailable() {
        return this.gpu.available
    }
    get dragging() {
        return !!this.dragStart
    }

    // ----- Document -----

    setScene(scene: Scene, ctx: SceneContext) {
        const envChanged = !this.sceneDoc || JSON.stringify(this.sceneDoc.environment) !== JSON.stringify(scene.environment) || this.ctx !== ctx
        this.sceneDoc = scene
        this.ctx = ctx
        this.info = this.content.sync(scene, ctx)
        if (envChanged) this.applyEnvironment()
        this.refreshOverlay()
        this.invalidate()
        return this.info
    }
    private applyEnvironment() {
        if (!this.sceneDoc) return
        const p = this.env.apply(this.sceneDoc.environment, this.content.bounds())
        const gm = this.grid.material as T.LineBasicMaterial
        gm.color.set(p.grid)
    }
    setSelection(sel: EngineSelection) {
        this.selection = sel
        this.refreshOverlay()
        this.invalidate()
    }
    setTool(tool: Tool) {
        this.tool = tool
        if (tool === "move" || tool === "rotate" || tool === "scale") this.transform.setMode(tool === "move" ? "translate" : tool)
        this.orbit.mouseButtons.LEFT = tool === "path" || tool === "brush" || tool === "erase" ? null : T.MOUSE.ROTATE
        this.brushRing.visible = false
        this.refreshOverlay()
        this.invalidate()
    }
    setSpace(space: "local" | "world") {
        this.space = space
        this.transform.setSpace(space)
        this.refreshOverlay()
        this.invalidate()
    }
    setSnap(snap: { enabled: boolean; grid: number; angle: number }) {
        this.transform.setTranslationSnap(snap.enabled ? snap.grid : null)
        this.transform.setRotationSnap(snap.enabled ? (snap.angle * Math.PI) / 180 : null)
        this.transform.setScaleSnap(snap.enabled ? 0.1 : null)
    }
    setBrush(radius: number) {
        this.brush.radius = radius
        this.brushRing.scale.setScalar(radius)
        this.invalidate()
    }
    setGrid(visible: boolean) {
        this.grid.visible = visible
        this.invalidate()
    }

    // ----- Overlays: selection boxes, paths, stamps, exclusion zones, gizmo -----

    private overlayDisposables: { geometry: T.BufferGeometry; material: T.Material }[] = []
    private refreshOverlay() {
        for (const o of this.overlayDisposables) {
            o.geometry.dispose()
            o.material.dispose()
        }
        this.overlayDisposables = []
        this.overlay.clear()
        const doc = this.sceneDoc
        if (!doc) return
        const sel = this.selection
        const line = (pts: Vec3[], color: number, loop = false, opacity = 1) => {
            const geometry = new T.BufferGeometry().setFromPoints(pts.map((p) => new T.Vector3(...p)))
            const material = new T.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity })
            const l = loop ? new T.LineLoop(geometry, material) : new T.Line(geometry, material)
            l.renderOrder = 9
            this.overlay.add(l)
            this.overlayDisposables.push({ geometry, material })
            return l
        }
        const circle = (c: Vec2, r: number, y = 0.06) => Array.from({ length: 48 }, (_, i) => [c[0] + Math.cos((i / 48) * Math.PI * 2) * r, y, c[1] + Math.sin((i / 48) * Math.PI * 2) * r] as Vec3)
        // Paths
        for (const p of doc.paths) {
            if (p.hidden) continue
            const selected = sel.rule?.kind === "path" && sel.rule.id === p.id
            line(
                pathPolyline(p).map((q) => [q[0], q[1] + 0.08, q[2]] as Vec3),
                selected ? 0xbbf572 : 0x7fb2ff,
                false,
                selected ? 1 : 0.6
            )
            if (selected) {
                const geometry = new T.SphereGeometry(1, 12, 8)
                const material = new T.MeshBasicMaterial({ color: 0xbbf572, depthTest: false })
                const selMat = new T.MeshBasicMaterial({ color: 0xffffff, depthTest: false })
                this.overlayDisposables.push({ geometry, material }, { geometry: new T.BufferGeometry(), material: selMat })
                p.points.forEach((q, index) => {
                    const m = new T.Mesh(geometry, sel.point === index ? selMat : material)
                    m.position.set(...q)
                    m.scale.setScalar(0.35)
                    m.renderOrder = 12
                    m.userData.point = { path: p.id, index }
                    this.overlay.add(m)
                })
            }
        }
        // Scatter stamps of the selected rule
        for (const s of doc.scatters) {
            if (!(sel.rule?.kind === "scatter" && sel.rule.id === s.id)) continue
            for (const st of s.stamps) line(circle(st.center, st.radius), st.erase ? 0xff6b5e : 0xbbf572, true, 0.85)
        }
        // Exclusion zones
        for (const z of doc.rules.exclusions) {
            if ("radius" in z) line(circle(z.center, z.radius, 0.04), 0xff6b5e, true, 0.7)
            else
                line(
                    [
                        [z.min[0], 0.04, z.min[1]],
                        [z.max[0], 0.04, z.min[1]],
                        [z.max[0], 0.04, z.max[1]],
                        [z.min[0], 0.04, z.max[1]],
                    ],
                    0xff6b5e,
                    true,
                    0.7
                )
        }
        // Selection boxes
        const ids = new Set(sel.instances)
        const pts: number[] = []
        const tmp = new T.Box3()
        let n = 0
        for (const it of this.content.items) {
            if (n > 800) break
            const ruleSel = sel.rule && it.inst.source?.id === sel.rule.id
            if (!ids.has(it.inst.id) && !ruleSel) continue
            n++
            const b = this.content.itemBox(it, tmp)
            const c = [b.min, b.max]
            for (const [a, bb] of [
                [0, 1],
                [1, 3],
                [3, 2],
                [2, 0],
                [4, 5],
                [5, 7],
                [7, 6],
                [6, 4],
                [0, 4],
                [1, 5],
                [2, 6],
                [3, 7],
            ])
                for (const k of [a, bb]) pts.push(c[k & 1].x, c[(k >> 1) & 1].y, c[(k >> 2) & 1].z)
        }
        this.selBoxes.geometry.dispose()
        this.selBoxes.geometry = new T.BufferGeometry()
        this.selBoxes.geometry.setAttribute("position", new T.Float32BufferAttribute(pts, 3))
        ;(this.selBoxes.material as T.LineBasicMaterial).color.set(sel.rule ? 0x7fb2ff : 0xbbf572)
        this.attachGizmo()
    }
    private attachGizmo() {
        if (this.dragStart) return
        const doc = this.sceneDoc
        const gizmoTool = this.tool === "move" || this.tool === "rotate" || this.tool === "scale"
        const sel = this.selection
        if (doc && sel.rule?.kind === "path" && sel.point !== undefined) {
            const p = doc.paths.find((x) => x.id === sel.rule!.id)
            const q = p?.points[sel.point]
            if (q && !p.locked) {
                this.pivot.position.set(...q)
                this.pivot.quaternion.identity()
                this.pivot.scale.setScalar(1)
                this.pivot.updateMatrixWorld()
                this.transform.setMode("translate")
                this.transform.attach(this.pivot)
                return
            }
        }
        const items = this.content.items.filter((it) => sel.instances.includes(it.inst.id) && !it.locked && !it.inst.source)
        if (!gizmoTool || !items.length) {
            this.transform.detach()
            return
        }
        this.transform.setMode(this.tool === "move" ? "translate" : (this.tool as "rotate" | "scale"))
        const c = new T.Vector3()
        for (const it of items) c.add(new T.Vector3().setFromMatrixPosition(it.matrix))
        c.divideScalar(items.length)
        this.pivot.position.copy(c)
        if (items.length === 1) this.pivot.quaternion.setFromRotationMatrix(new T.Matrix4().extractRotation(items[0].matrix))
        else this.pivot.quaternion.identity()
        this.pivot.scale.setScalar(1)
        this.pivot.updateMatrixWorld()
        this.transform.attach(this.pivot)
    }
    private onDragging(on: boolean) {
        this.orbit.enabled = !on && this.view.navigation === "orbit"
        if (on) {
            this.cancelled = false
            const sel = this.selection
            this.dragStart = {
                pivot: this.pivot.matrixWorld.clone(),
                items: this.content.items.filter((it) => sel.instances.includes(it.inst.id) && !it.locked && !it.inst.source).map((it) => ({ id: it.inst.id, matrix: it.matrix.clone() })),
                point: sel.rule?.kind === "path" && sel.point !== undefined ? { path: sel.rule.id, index: sel.point } : undefined,
            }
            this.cb.onTransformStart()
        } else if (this.dragStart) {
            this.dragStart = undefined
            this.cb.onTransformEnd(!this.cancelled)
            this.cancelled = false
            this.refreshOverlay()
        }
    }
    private onObjectChange() {
        const start = this.dragStart
        if (!start || this.cancelled) return
        this.pivot.updateMatrixWorld()
        if (start.point) {
            const p = this.pivot.position
            this.cb.onPathPoint(start.point.path, start.point.index, [+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4)])
            return
        }
        const delta = this.pivot.matrixWorld.clone().multiply(start.pivot.clone().invert())
        const pos = new T.Vector3(),
            q = new T.Quaternion(),
            s = new T.Vector3(),
            e = new T.Euler()
        const r = (v: number) => +v.toFixed(5)
        this.cb.onTransform(
            start.items.map((it) => {
                new T.Matrix4().multiplyMatrices(delta, it.matrix).decompose(pos, q, s)
                e.setFromQuaternion(q, "XYZ")
                return { id: it.id, position: [r(pos.x), r(pos.y), r(pos.z)], rotation: [r(e.x), r(e.y), r(e.z)], scale: [r(Math.max(0.001, s.x)), r(Math.max(0.001, s.y)), r(Math.max(0.001, s.z))] }
            })
        )
    }
    /** Escape during a gizmo drag: restore the start state and end the drag without an undo step. */
    cancelDrag() {
        if (!this.dragStart) return false
        this.cancelled = true
        this.transform.reset()
        this.transform.pointerUp(null as unknown as Parameters<TransformControls["pointerUp"]>[0])
        return true
    }

    // ----- Pointer input -----

    private ndc(clientX: number, clientY: number) {
        const rect = this.renderer.domElement.getBoundingClientRect()
        return new T.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2)
    }
    private ray(clientX: number, clientY: number) {
        const ray = new T.Raycaster()
        ray.setFromCamera(this.ndc(clientX, clientY), this.camera)
        return ray
    }
    /** Intersection with the ground plane y = 0. */
    groundPoint(clientX: number, clientY: number): Vec3 | null {
        const hit = this.ray(clientX, clientY).ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), new T.Vector3())
        if (!hit || hit.length() > 5000) return null
        return [+hit.x.toFixed(3), 0, +hit.z.toFixed(3)]
    }
    private capture(id: number) {
        try {
            this.renderer.domElement.setPointerCapture(id)
        } catch {
            // Pointer already released (or synthetic); the stroke still works without capture.
        }
    }
    private onPointerDown(e: PointerEvent) {
        this.host.focus({ preventScroll: true })
        if (e.button === 2 && this.view.navigation === "fly") {
            this.pointer = { x: e.clientX, y: e.clientY, id: e.pointerId, shift: false, ctrl: false, mode: "look" }
            this.lookActive = true
            this.capture(e.pointerId)
            return
        }
        if (e.button !== 0) return
        if (this.transform.axis !== null && this.transform.object) {
            this.pointer = { x: e.clientX, y: e.clientY, id: e.pointerId, shift: false, ctrl: false, mode: "gizmo" }
            return
        }
        const base = { x: e.clientX, y: e.clientY, id: e.pointerId, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey }
        if (this.tool === "path" || this.tool === "brush" || this.tool === "erase") {
            // Path tool: clicking a control point selects it instead of adding a new one.
            const hitPoint = this.pickOverlayPoint(e.clientX, e.clientY)
            if (hitPoint && this.tool === "path") {
                this.cb.onPick({ kind: "point", ...hitPoint }, { shift: false, ctrl: false })
                return
            }
            const g = this.groundPoint(e.clientX, e.clientY)
            if (!g) return
            this.pointer = { ...base, mode: "stroke" }
            this.capture(e.pointerId)
            this.cb.onStroke("start", g)
            return
        }
        if (e.shiftKey) {
            this.orbit.enabled = false
            this.pointer = { ...base, mode: "box" }
            this.capture(e.pointerId)
            return
        }
        this.pointer = { ...base, mode: "click" }
    }
    private onPointerMove(e: PointerEvent) {
        if ((this.tool === "brush" || this.tool === "erase") && !this.lookActive) {
            const g = this.groundPoint(e.clientX, e.clientY)
            this.brushRing.visible = !!g
            if (g) this.brushRing.position.set(g[0], 0, g[2])
            ;(this.brushRing.material as T.LineBasicMaterial).color.set(this.tool === "erase" ? 0xff6b5e : 0xbbf572)
            this.invalidate()
        }
        const p = this.pointer
        if (!p || p.id !== e.pointerId) return
        if (p.mode === "look") {
            const dx = e.clientX - p.x,
                dy = e.clientY - p.y
            p.x = e.clientX
            p.y = e.clientY
            const eul = new T.Euler().setFromQuaternion(this.camera.quaternion, "YXZ")
            eul.y -= dx * 0.004
            eul.x = Math.max(-1.55, Math.min(1.55, eul.x - dy * 0.004))
            this.camera.quaternion.setFromEuler(eul)
            this.syncCameras(this.camera)
            this.invalidate()
            return
        }
        if (p.mode === "stroke") {
            const g = this.groundPoint(e.clientX, e.clientY)
            if (g) this.cb.onStroke("move", g)
            return
        }
        if (p.mode === "box") {
            const rect = this.host.getBoundingClientRect()
            Object.assign(this.boxEl.style, {
                left: Math.min(p.x, e.clientX) - rect.left + "px",
                top: Math.min(p.y, e.clientY) - rect.top + "px",
                width: Math.abs(e.clientX - p.x) + "px",
                height: Math.abs(e.clientY - p.y) + "px",
            })
            this.boxEl.hidden = false
        }
    }
    private onPointerUp(e: PointerEvent) {
        const p = this.pointer
        if (!p || p.id !== e.pointerId) return
        this.pointer = undefined
        if (this.renderer.domElement.hasPointerCapture(e.pointerId)) this.renderer.domElement.releasePointerCapture(e.pointerId)
        if (p.mode === "look") {
            this.lookActive = false
            return
        }
        if (p.mode === "stroke") {
            const g = this.groundPoint(e.clientX, e.clientY)
            this.cb.onStroke("end", g ?? [0, 0, 0])
            return
        }
        if (p.mode === "box") {
            this.boxEl.hidden = true
            this.orbit.enabled = this.view.navigation === "orbit"
            const a = this.ndc(p.x, p.y),
                b = this.ndc(e.clientX, e.clientY)
            if (Math.abs(e.clientX - p.x) < 4 && Math.abs(e.clientY - p.y) < 4) return this.click(e, p)
            const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)],
                [y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)]
            const v = new T.Vector3()
            const ids: string[] = []
            for (const it of this.content.items) {
                if (it.inst.source || it.locked) continue
                v.setFromMatrixPosition(it.matrix).project(this.camera)
                if (v.z < 1 && v.x >= x0 && v.x <= x1 && v.y >= y0 && v.y <= y1) ids.push(it.inst.id)
            }
            this.cb.onBoxSelect(ids, true)
            return
        }
        if (p.mode === "click" && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4) this.click(e, p)
    }
    private pickOverlayPoint(clientX: number, clientY: number) {
        const ray = this.ray(clientX, clientY)
        const pts = this.overlay.children.filter((o) => o.userData.point)
        const hit = ray.intersectObjects(pts, false)[0]
        return hit ? (hit.object.userData.point as { path: string; index: number }) : undefined
    }
    private click(e: PointerEvent, p: { shift: boolean; ctrl: boolean }) {
        const point = this.pickOverlayPoint(e.clientX, e.clientY)
        if (point) return this.cb.onPick({ kind: "point", ...point }, p)
        const it = this.content.pick(this.ray(e.clientX, e.clientY))
        if (!it || (it.locked && !it.inst.source)) return this.cb.onPick(null, p)
        if (it.inst.source) return this.cb.onPick({ kind: "rule", rule: { kind: it.inst.source.kind, id: it.inst.source.id } }, p)
        this.cb.onPick({ kind: "instance", id: it.inst.id }, p)
    }
    private onWheel(e: WheelEvent) {
        if (this.view.navigation !== "fly") return
        e.preventDefault()
        const dir = new T.Vector3()
        this.camera.getWorldDirection(dir)
        this.camera.position.addScaledVector(dir, -Math.sign(e.deltaY) * 2)
        this.syncCameras(this.camera)
        this.invalidate()
    }

    // ----- Cameras -----

    setView(view: Partial<ViewMode>) {
        const prev = this.view
        this.view = { ...prev, ...view }
        if (this.view.projection !== prev.projection) {
            const from = this.camera
            this.camera = this.view.projection === "orthographic" ? this.ortho : this.persp
            this.camera.position.copy(from.position)
            this.camera.quaternion.copy(from.quaternion)
            this.orbit.object = this.camera
            this.transform.camera = this.camera
            this.resize()
        }
        this.orbit.enabled = this.view.navigation === "orbit"
        if (this.view.navigation === "orbit" && prev.navigation === "fly") {
            // Re-centre the orbit target in front of the camera.
            const dir = new T.Vector3()
            this.camera.getWorldDirection(dir)
            const dist = Math.max(5, this.camera.position.y / Math.max(0.2, -dir.y))
            this.orbit.target.copy(this.camera.position).addScaledVector(dir, Math.min(dist, 200))
        }
        this.orbit.update()
        this.invalidate()
    }
    /** Keep the orthographic frustum consistent with the perspective view at the orbit distance. */
    private syncCameras(from: T.Camera) {
        for (const c of [this.persp, this.ortho])
            if (c !== from) {
                c.position.copy(from.position)
                c.quaternion.copy(from.quaternion)
            }
        this.updateOrtho()
    }
    private updateOrtho() {
        const w = this.host.clientWidth || 1,
            h = this.host.clientHeight || 1
        const dist = this.camera.position.distanceTo(this.orbit.target)
        const half = Math.max(0.5, dist * Math.tan((this.persp.fov * Math.PI) / 360))
        Object.assign(this.ortho, { left: (-half * w) / h, right: (half * w) / h, top: half, bottom: -half })
        this.ortho.updateProjectionMatrix()
    }
    cameraState(): Omit<Camera, "id" | "name"> {
        const c = this.camera
        let target = this.orbit.target.clone()
        if (this.view.navigation === "fly") {
            const dir = new T.Vector3()
            c.getWorldDirection(dir)
            target = c.position.clone().addScaledVector(dir, 20)
        }
        const r = (v: T.Vector3) => v.toArray().map((x) => +x.toFixed(3)) as Vec3
        return { type: this.view.projection, position: r(c.position), target: r(target), fov: +this.persp.fov.toFixed(2), zoom: +this.camera.zoom.toFixed(3) }
    }
    goTo(cam: Pick<Camera, "position" | "target" | "fov" | "type" | "zoom">) {
        this.stopFlythrough()
        this.persp.fov = cam.fov
        this.persp.updateProjectionMatrix()
        if (cam.type !== this.view.projection) this.setView({ projection: cam.type })
        this.camera.position.set(...cam.position)
        this.orbit.target.set(...cam.target)
        this.camera.lookAt(this.orbit.target)
        this.camera.zoom = cam.zoom
        this.syncCameras(this.camera)
        this.camera.updateProjectionMatrix()
        this.orbit.update()
        this.invalidate()
    }
    setFov(fov: number) {
        this.persp.fov = fov
        this.persp.updateProjectionMatrix()
        this.updateOrtho()
        this.invalidate()
    }
    /** Frame a box (selection or whole content). */
    frame(box?: T.Box3) {
        const b = box && !box.isEmpty() ? box : this.content.bounds()
        if (b.isEmpty()) b.set(new T.Vector3(-10, 0, -10), new T.Vector3(10, 4, 10))
        const c = b.getCenter(new T.Vector3()),
            radius = Math.max(1, b.getSize(new T.Vector3()).length() / 2)
        const dir = this.camera.position.clone().sub(this.orbit.target)
        if (dir.lengthSq() < 1e-6) dir.set(0.6, 0.5, 0.8)
        dir.normalize()
        const dist = radius / Math.sin((this.persp.fov * Math.PI) / 360)
        this.orbit.target.copy(c)
        this.camera.position.copy(c).addScaledVector(dir, Math.min(dist * 1.05, 3000))
        this.camera.lookAt(c)
        this.camera.zoom = 1
        this.syncCameras(this.camera)
        this.camera.updateProjectionMatrix()
        this.orbit.update()
        this.invalidate()
    }
    focusSelection(ids: string[]) {
        const box = new T.Box3(),
            tmp = new T.Box3()
        const set = new Set(ids)
        for (const it of this.content.items) if (set.has(it.inst.id) || (this.selection.rule && it.inst.source?.id === this.selection.rule.id)) box.union(this.content.itemBox(it, tmp))
        this.frame(box)
    }
    playFlythrough(cams: Camera[], speed: number, loop: boolean) {
        const path = flyPath(cams, loop)
        if (!path) return false
        this.fly = { path, d: 0, speed, playing: true, last: performance.now() }
        if (this.view.projection !== "perspective") this.setView({ projection: "perspective" })
        this.orbit.enabled = false
        return true
    }
    pauseFlythrough(paused: boolean) {
        if (!this.fly) return
        this.fly.playing = !paused
        this.fly.last = performance.now()
    }
    setFlySpeed(speed: number) {
        if (this.fly) this.fly.speed = speed
    }
    stopFlythrough() {
        if (!this.fly) return
        this.fly = undefined
        this.orbit.enabled = this.view.navigation === "orbit"
        this.orbit.update()
    }
    get flythroughState() {
        return this.fly ? { playing: this.fly.playing, progress: this.fly.path ? this.fly.d / this.fly.path.length : 0 } : undefined
    }

    // ----- Frame loop -----

    private resize() {
        const w = this.host.clientWidth,
            h = this.host.clientHeight
        if (!w || !h) return
        this.renderer.setSize(w, h)
        this.persp.aspect = w / h
        this.persp.updateProjectionMatrix()
        this.updateOrtho()
        this.invalidate()
    }
    private stepCamera(dt: number) {
        if (this.fly?.playing && this.fly.path) {
            this.fly.d += this.fly.speed * dt
            const s = this.fly.path.at(this.fly.d)
            this.persp.position.copy(s.position)
            this.persp.lookAt(s.target)
            this.persp.fov = s.fov
            this.persp.updateProjectionMatrix()
            this.orbit.target.copy(s.target)
            if (s.done) this.fly.playing = false
            return true
        }
        if (this.view.navigation === "fly" && this.lookActive && this.keys.size) {
            const speed = (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 40 : 12) * dt
            const fwd = new T.Vector3(),
                right = new T.Vector3()
            this.camera.getWorldDirection(fwd)
            right.crossVectors(fwd, this.camera.up).normalize()
            const move = new T.Vector3()
            if (this.keys.has("KeyW")) move.add(fwd)
            if (this.keys.has("KeyS")) move.sub(fwd)
            if (this.keys.has("KeyD")) move.add(right)
            if (this.keys.has("KeyA")) move.sub(right)
            if (this.keys.has("KeyE")) move.y += 1
            if (this.keys.has("KeyQ")) move.y -= 1
            if (move.lengthSq()) {
                this.camera.position.addScaledVector(move.normalize(), speed)
                this.syncCameras(this.camera)
                return true
            }
        }
        return false
    }
    private lastFrame = performance.now()
    private loop = (now: number) => {
        if (this.disposed) return
        this.raf = requestAnimationFrame(this.loop)
        const dt = Math.min(0.1, (now - this.lastFrame) / 1000)
        this.lastFrame = now
        if (!this.active || this.bench?.busy) return
        const moved = this.stepCamera(dt)
        const continuous = this.continuous || !!this.fly?.playing || (this.lookActive && this.keys.size > 0)
        if (!this.dirty && !moved && !continuous) {
            this.frameTimes = []
            return
        }
        this.dirty = false
        this.renderFrame(now, continuous)
    }
    /** Update + render with real CPU timing and (if supported) GPU timer queries. */
    private renderFrame(now: number, continuous: boolean) {
        const t0 = performance.now()
        const visible = this.content.update(this.camera)
        this.gpu.begin()
        this.renderer.render(this.scene, this.camera)
        this.gpu.end()
        const cpu = performance.now() - t0
        this.cpuSamples.push(cpu)
        if (this.cpuSamples.length > 120) this.cpuSamples.shift()
        if (continuous) {
            this.frameTimes.push(now)
            while (this.frameTimes.length > 2 && now - this.frameTimes[0] > 1000) this.frameTimes.shift()
        }
        const gpuMs = this.gpu.poll()
        const info = this.renderer.info.render
        const fps = continuous && this.frameTimes.length > 10 ? ((this.frameTimes.length - 1) * 1000) / (this.frameTimes.at(-1)! - this.frameTimes[0]) : null
        this.lastStats = {
            fps,
            cpuMs: mean(this.cpuSamples.slice(-30)),
            gpuMs: gpuMs ?? (this.gpu.samples.length ? mean(this.gpu.samples.slice(-30)) : null),
            gpuTimer: this.gpu.available,
            calls: info.calls,
            triangles: info.triangles,
            visible,
            total: this.content.items.length,
            batches: this.content.batchCount,
            geometryBytes: this.content.geometryBytes,
        }
        if (this.cb.onFrame && (++this.frameNo % this.statsEvery === 0 || !continuous)) this.cb.onFrame(this.lastStats)
    }
    get stats() {
        return this.lastStats
    }
    /** Current frame as PNG data URL. */
    snapshot() {
        this.renderFrame(performance.now(), false)
        return this.renderer.domElement.toDataURL("image/png")
    }

    // ----- Benchmark -----

    /**
     * Real measurement: N copies of one asset on a grid, camera orbit for a fixed number of frames per count.
     * The editor content is hidden while it runs. Times come from performance.now() and GPU timer queries.
     */
    async benchmark(r: Extract<ResolvedAsset, { ok: true }>, counts: number[], frames: number, onProgress?: (msg: string) => void): Promise<BenchRow[]> {
        if (this.bench?.busy) throw Error("Benchmark already running")
        this.bench = { busy: true }
        const doc = this.sceneDoc
        const [near, far, cutoff] = doc?.render.lodDistances ?? [24, 65, 210]
        const instancing = doc?.render.instancing ?? true
        const geo = this.content.cache.get(r)
        const size = new T.Vector3(...geo.bounds.max).sub(new T.Vector3(...geo.bounds.min))
        const step = Math.max(size.x, size.z) + 1.5
        const rows: BenchRow[] = []
        const saved = { pos: this.camera.position.clone(), target: this.orbit.target.clone(), transform: this.transform.object }
        this.content.root.visible = false
        this.overlay.visible = this.selBoxes.visible = false
        this.transform.detach()
        const nextFrame = () => new Promise<number>((res) => requestAnimationFrame(res))
        try {
            for (const count of counts) {
                onProgress?.("Benchmark: " + count + " instances")
                const side = Math.ceil(Math.sqrt(count))
                const matrices = Array.from({ length: count }, (_, i) => new T.Matrix4().makeTranslation(((i % side) - side / 2) * step, 0, (Math.floor(i / side) - side / 2) * step))
                const root = new T.Group()
                let batch: Batch | undefined
                if (instancing) {
                    batch = batchLevels(geo.lods, matrices, near, far, cutoff, { frustum: true, sphere: geo.sphere, fade: Math.min(20, cutoff * 0.1) })
                    for (const b of batch.batches) b.castShadow = b.receiveShadow = true
                    root.add(batch.root)
                } else
                    for (const m of matrices) {
                        const mesh = new T.Mesh(geo.lods[0].geometry, geo.lods[0].material)
                        mesh.matrixAutoUpdate = false
                        mesh.matrix.copy(m)
                        mesh.castShadow = mesh.receiveShadow = true
                        root.add(mesh)
                    }
                this.scene.add(root)
                const radius = (side * step) / 2
                const orbitR = Math.max(12, radius * 1.25),
                    height = Math.max(6, radius * 0.55)
                const cpu: number[] = [],
                    stamps: number[] = []
                let calls = 0,
                    tris = 0
                this.gpu.samples = []
                const total = frames + 20
                for (let f = 0; f < total; f++) {
                    const now = await nextFrame()
                    const a = (f / total) * Math.PI * 2
                    this.camera.position.set(Math.cos(a) * orbitR, height, Math.sin(a) * orbitR)
                    this.camera.lookAt(0, 0, 0)
                    this.syncCameras(this.camera)
                    const t0 = performance.now()
                    batch?.update(this.camera)
                    const measuring = f >= 20
                    if (measuring) this.gpu.begin()
                    this.renderer.render(this.scene, this.camera)
                    if (measuring) this.gpu.end()
                    const dt = performance.now() - t0
                    this.gpu.poll()
                    if (measuring) {
                        cpu.push(dt)
                        stamps.push(now)
                        calls += this.renderer.info.render.calls
                        tris += this.renderer.info.render.triangles
                    }
                }
                // Let outstanding GPU queries finish.
                for (let k = 0; k < 30 && this.gpu.inFlight; k++) {
                    await nextFrame()
                    this.gpu.poll()
                }
                const gpu = this.gpu.samples.slice()
                rows.push({
                    count,
                    frames: cpu.length,
                    cpuMean: +mean(cpu).toFixed(3),
                    cpuP95: +pct(cpu, 0.95).toFixed(3),
                    gpuMean: this.gpu.available && gpu.length ? +mean(gpu).toFixed(3) : null,
                    gpuP95: this.gpu.available && gpu.length ? +pct(gpu, 0.95).toFixed(3) : null,
                    fps: +(((stamps.length - 1) * 1000) / (stamps.at(-1)! - stamps[0])).toFixed(1),
                    calls: Math.round(calls / cpu.length),
                    triangles: Math.round(tris / cpu.length),
                    instancing,
                })
                batch?.dispose()
                root.removeFromParent()
                root.clear()
            }
        } finally {
            this.content.root.visible = true
            this.overlay.visible = this.selBoxes.visible = true
            this.camera.position.copy(saved.pos)
            this.orbit.target.copy(saved.target)
            this.camera.lookAt(this.orbit.target)
            this.syncCameras(this.camera)
            this.orbit.update()
            this.bench = { busy: false }
            this.attachGizmo()
            this.invalidate()
        }
        return rows
    }

    dispose() {
        if (this.disposed) return
        this.disposed = true
        cancelAnimationFrame(this.raf)
        for (const [t, type, fn] of this.listeners) t.removeEventListener(type, fn)
        this.observer.disconnect()
        this.transform.detach()
        this.transform.getHelper().removeFromParent()
        this.transform.dispose()
        this.orbit.dispose()
        this.gpu.dispose()
        for (const o of this.overlayDisposables) {
            o.geometry.dispose()
            o.material.dispose()
        }
        this.selBoxes.geometry.dispose()
        ;(this.selBoxes.material as T.Material).dispose()
        this.brushRing.geometry.dispose()
        ;(this.brushRing.material as T.Material).dispose()
        this.grid.dispose()
        this.env.dispose()
        this.content.dispose()
        this.renderer.renderLists.dispose()
        this.renderer.dispose()
        this.renderer.forceContextLoss()
        this.renderer.domElement.remove()
        this.boxEl.remove()
    }
}
/** Create the engine after the mesh simplifier is ready (LOD generation needs it). */
export async function createEngine(host: HTMLElement, cb: EngineCallbacks) {
    await ready
    return new SceneEngine(host, cb)
}
