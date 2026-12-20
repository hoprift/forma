import {particles,weatherPoints} from "./weather"
/**
 * Viewport of the World workspace: renderer, orbit camera, gizmo, picking, placement ghost, storey visibility,
 * collision view and the player reference. The React side owns the document; this class only displays it and reports
 * picks, placements and finished gizmo drags.
 * Terrain (world.terrain): chunked heightfield with LOD, roads, water and vegetation (TerrainScene). Terrain modes:
 * "brush" (left drag = stroke, right drag = orbit, middle = pan, cursor ring follows the surface) and "points" (clicks
 * on the surface are reported, e.g. road points, lake outlines, stamps, measuring). Also an orthographic top view and
 * a first-person walk test (WASD/arrows, mouse drag to look, Shift to run, Esc leaves) that follows the terrain and
 * floors at the exact same heights the runtime and the colliders use.
 */
import * as T from "three"
import { implicitFloor, loadKern, type PlaySession } from "./play"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { TransformControls } from "three/addons/controls/TransformControls.js"
import type { Entry } from "../../catalog"
import { EnvironmentRig, SceneContent } from "../scenes/engine"
import { elementBounds, type Box3 as WBox } from "./analyze"
import { compile, type Compiled } from "./kit"
import { applyLevels, buildColliders, buildEditableMeshes, buildMarkers, buildSolids, buildWorldLights, disposeObject, playerFigure, propsScene, sourceOf } from "./mesh"
import { worldMatrixOf } from "./transform-edit"
import {refString} from "../scenes/schema"
import type { Collection, Vec3, World } from "./schema"
import { TerrainScene, type TerrainView } from "../terrain/scene"
import { editorStore, terrainHashes } from "../terrain/client"
import { stylePreview, type PreviewQuality } from "./style-preview"
import type { EnvironmentStyle } from "./schema"

export type TerrainMode = "off" | "brush" | "points"
export type Hover = { point: Vec3; height: number; slope: number; material?: string; onTerrain: boolean }
export type PerfStats = {
    fps: number
    calls: number
    triangles: number
    geometries: number
    textures: number
    heapMB?: number
    terrainMB: number
    chunks: number
    visible: number
    pending: number
    foliage: number
    instances: number
}

export type Sel = { coll: Collection; id: string } | undefined
export type ViewState = { collision: boolean; player: boolean; markers: boolean; cut?: number; hidden: number[]; snap: boolean; covers: boolean }
export type ViewCallbacks = {
    pick(sel: Sel, additive: boolean): void
    place(point: Vec3, normal: Vec3): void
    hover?(point: Vec3 | undefined): void
    /** Finished gizmo drag in world space: translation, rotation about +y, scale factors along the local axes. */
    moved(delta: Vec3, yaw: number, scale?: Vec3): void
    /** Terrain brush stroke (mode "brush"). */
    stroke?(phase: "start" | "move" | "end", point: Vec3 | undefined, mods: { shift: boolean; ctrl: boolean; alt: boolean }): void
    /** Click on a surface in mode "points" (double click = finish). */
    point?(point: Vec3, mods: { shift: boolean; ctrl: boolean; alt: boolean; double: boolean }): void
    /** Pointer over the surface (always reported, throttled to frames). */
    probe?(h: Hover | undefined): void
    /** Ctrl+wheel in brush mode (radius change; deltaY sign). */
    brushWheel?(dir: number, shift: boolean): void
    walkEnded?(): void
}
export class WorldView {
    readonly renderer: T.WebGLRenderer
    readonly scene = new T.Scene()
    readonly camera = new T.PerspectiveCamera(50, 1, 0.05, 20000)
    readonly top = new T.OrthographicCamera(-50, 50, 50, -50, 0.1, 40000)
    readonly terrain = new TerrainScene(editorStore)
    private cam: T.Camera = this.camera
    private terrainOn = false
    private mode: TerrainMode = "off"
    private ring: T.LineLoop
    private inner: T.LineLoop
    private brush = { radius: 10, hardness: 0.3 }
    private stroking = false
    private measure: T.Line
    private pathLine: T.Line
    private walk?: { yaw: number; pitch: number; keys: Set<string>; vy: number; last: number; drag?: { x: number; y: number } }
    private frames = { n: 0, t: performance.now(), fps: 0 }
    private probePending?: PointerEvent
    perf?: PerfStats
    readonly orbit: OrbitControls
    readonly gizmo: TransformControls
    private env: EnvironmentRig
    private styled?: ReturnType<typeof stylePreview>
    private quality: PreviewQuality = "medium"
    private pendingStyle?: EnvironmentStyle
    private dynamicSea = false
    previewOcean(enabled: boolean) {
        this.dynamicSea = enabled
        this.previewEnvironment(this.pendingStyle, this.quality)
    }
    private focusBox = new T.Box3()
    previewEnvironment(style: EnvironmentStyle | undefined, level: PreviewQuality) {
        this.quality = level
        this.pendingStyle = style
        if (!this.world) return
        if (style && this.cam === this.camera && this.terrain.getView().overlay === "none") {
            this.styled ??= stylePreview(this.scene, this.renderer, this.env, this.terrain, this.props)
            this.styled.apply(style, level, this.dynamicSea)
        } else if (this.styled) {
            this.styled.dispose()
            this.styled = undefined
            this.env.apply(this.world.environment, this.focusBox)
            this.applyAuthored(this.world)
        }
        this.invalidate()
    }
    private grid: T.GridHelper
    private geo?: T.Group
    private colliders?: T.Group
    private markers?: T.Group
    private props = new SceneContent()
    private player?: T.Group
    private ghost: T.Mesh
    private selBox: T.Box3Helper
    private proxy = new T.Object3D()
    private world?: World
    private compiled?: Compiled
    readonly geometryOf=(p:World["props"][number])=>{
        const r=p.ref&&this.props.resolved.get(refString(p.ref))
        return r?.ok?this.props.cache.get(r).lods[0].geometry:undefined
    }
    readonly boundsOf: import("./kit").PropBounds = p=>p.ref?this.props.boundsOf(p.ref):undefined
    private play?: PlaySession
    private restore?: () => void
    private disposed = false
    async playKern(spawnId?: string,drive=false) {
        const w = this.world
        if (!w || !this.compiled || this.walk) return false
        const start = await loadKern()
        if (this.disposed || !this.active || w !== this.world || this.walk) return false
        const pos=this.camera.position.clone(), target=this.orbit.target.clone(), top=this.cam===this.top
        const marker=w.markers.find(m=>m.kind==="spawn"&&m.id===spawnId)??w.markers.find(m=>m.kind==="spawn")
        const spawn:Vec3=marker?.position??[target.x,implicitFloor(w)?0:this.groundAt(target.x,target.z,target.y+2),target.z]
        this.play=start(w,this.compiled,spawn,this.terrainOn?this.terrain.state:undefined,drive,marker?.yaw??0)
        this.restore=()=>{this.camera.position.copy(pos);this.orbit.target.copy(target);this.setTopView(top);this.orbit.update()}
        this.setWalk(true)
        if(marker && this.walk) (this.walk as {yaw:number}).yaw=marker.yaw
        return true
    }
    pauseKern(){if(this.play)return this.play.paused=!this.play.paused}
    resetKern(){this.play?.reset()}
    private bounds = new Map<string, WBox>()
    private view: ViewState = { collision: false, player: false, markers: true, hidden: [], snap: true, covers: true }
    private sel: Sel
    private dirty = true
    private raf = 0
    private active = true
    private ro: ResizeObserver
    private down?: { x: number; y: number }
    private dragStart?: { p: T.Vector3; q: T.Quaternion }
    private authored?: T.Group
    placing = false
    private framedTerrain = false
    constructor(
        private host: HTMLElement,
        private cb: ViewCallbacks
    ) {
        const r = (this.renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }))
        r.setPixelRatio(Math.min(devicePixelRatio, 2))
        r.toneMapping = T.ACESFilmicToneMapping
        r.domElement.className = "wd-canvas"
        host.append(r.domElement)
        this.env = new EnvironmentRig(this.scene, r)
        this.env.ground.visible = false
        this.grid = new T.GridHelper(200, 400, 0x000000, 0x000000)
        const gm = this.grid.material as T.LineBasicMaterial
        gm.transparent = true
        gm.opacity = 0.18
        gm.depthWrite = false
        this.grid.position.y = 0.005
        this.scene.add(this.grid, this.props.root, this.proxy)
        this.camera.position.set(22, 18, 26)
        this.orbit = new OrbitControls(this.camera, r.domElement)
        this.orbit.maxPolarAngle = Math.PI * 0.495
        this.orbit.addEventListener("change", this.invalidate)
        this.gizmo = new TransformControls(this.camera, r.domElement)
        this.gizmo.setSize(0.8)
        this.gizmo.showY = true
        this.scene.add(this.gizmo.getHelper())
        this.gizmo.addEventListener("change", this.invalidate)
        this.gizmo.addEventListener("dragging-changed", (e) => {
            const on = !!(e as unknown as { value: boolean }).value
            this.orbit.enabled = !on
            if (on) {
                this.dragStart = { p: this.proxy.position.clone(), q: this.proxy.quaternion.clone() }
                this.proxy.scale.set(1, 1, 1)
            } else if (this.dragStart) {
                const d = this.proxy.position.clone().sub(this.dragStart.p)
                // Rotation about world +y between start and end (the rotate gizmo only shows the y ring).
                const dq = this.proxy.quaternion.clone().multiply(this.dragStart.q.clone().invert())
                const fwd = new T.Vector3(1, 0, 0).applyQuaternion(dq)
                const yaw = Math.abs(dq.w) > 1 - 1e-9 ? 0 : Math.atan2(-fwd.z, fwd.x)
                const sc = this.proxy.scale
                const scale: Vec3 | undefined = Math.abs(sc.x - 1) + Math.abs(sc.y - 1) + Math.abs(sc.z - 1) > 1e-6 ? [sc.x, sc.y, sc.z] : undefined
                this.dragStart = undefined
                this.proxy.scale.set(1, 1, 1)
                if (d.lengthSq() > 1e-8 || Math.abs(yaw) > 1e-6 || scale) this.cb.moved([d.x, d.y, d.z], yaw, scale)
            }
        })
        this.ghost = new T.Mesh(new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new T.MeshBasicMaterial({ color: 0xbbf572, transparent: true, opacity: 0.35, depthWrite: false }))
        this.ghost.visible = false
        this.ghost.renderOrder = 30
        this.scene.add(this.ghost)
        this.selBox = new T.Box3Helper(new T.Box3(), 0xbbf572)
        ;(this.selBox.material as T.LineBasicMaterial).depthTest = false
        this.selBox.renderOrder = 25
        this.selBox.visible = false
        this.scene.add(this.selBox)
        this.scene.add(this.terrain.root)
        const ringMat = new T.LineBasicMaterial({ color: 0xbbf572, depthTest: false, transparent: true })
        this.ring = new T.LineLoop(new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(new Float32Array(96 * 3), 3)), ringMat)
        this.inner = new T.LineLoop(
            new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(new Float32Array(96 * 3), 3)),
            new T.LineBasicMaterial({ color: 0xbbf572, depthTest: false, transparent: true, opacity: 0.45 })
        )
        this.measure = new T.Line(new T.BufferGeometry(), new T.LineBasicMaterial({ color: 0xffd166, depthTest: false }))
        this.pathLine = new T.Line(new T.BufferGeometry(), new T.LineBasicMaterial({ color: 0x7dd3fc, depthTest: false }))
        for (const o of [this.ring, this.inner, this.measure, this.pathLine]) {
            o.renderOrder = 40
            o.visible = false
            o.frustumCulled = false
            this.scene.add(o)
        }
        this.top.position.set(0, 1000, 0)
        this.top.up.set(0, 0, -1)
        this.top.lookAt(0, 0, 0)
        const el = r.domElement
        el.addEventListener("pointerdown", this.onDown)
        el.addEventListener("pointerup", this.onUp)
        el.addEventListener("pointermove", this.onMove)
        el.addEventListener("pointerleave", () => ((this.ghost.visible = false), (this.ring.visible = this.inner.visible = false), this.cb.probe?.(undefined), this.invalidate()))
        el.addEventListener("dblclick", this.onDbl)
        el.addEventListener("wheel", this.onWheel, { passive: false, capture: true })
        el.addEventListener("contextmenu", (e) => this.mode !== "off" && e.preventDefault())
        this.ro = new ResizeObserver(() => this.resize())
        this.ro.observe(host)
        this.resize()
        this.loop()
    }
    invalidate = () => {
        this.dirty = true
    }
    setActive(on: boolean) {
        this.active = on
        if (on) this.invalidate()
    }
    private rain?: ReturnType<typeof weatherPoints>
    private effects:ReturnType<typeof particles>=[]
    private clearRain(){
        for(const points of this.effects){
            points.removeFromParent()
            points.geometry.dispose()
            points.material.dispose()
        }
        this.effects=[]
        this.rain?.removeFromParent()
        this.rain?.geometry.dispose()
        this.rain?.material.dispose()
        this.rain=undefined
    }
    private loop = () => {
        this.raf = requestAnimationFrame(this.loop)
        if (!this.active) return
        const now = performance.now()
        if (this.walk) this.stepWalk(now)
        if (this.probePending) this.runProbe()
        // Water waves animate; terrain chunks rebuild within a per-frame budget.
        if (this.terrainOn && (this.terrain.pending || this.waterAnimated())) this.dirty = true
        for(const points of this.effects){
            points.material.uniforms.t.value=now/1000
            this.dirty=true
        }
        if(this.rain){
            this.rain.position.copy(this.cam.position)
            this.rain.material.uniforms.t.value=now/1000
            this.dirty=true
        }
        if (!this.dirty && !this.styled) return
        this.dirty = false
        const cam = this.cam
        this.props.update(cam)
        const ts = this.terrainOn ? this.terrain.update(cam, now / 1000) : undefined
        if (this.terrain.pending) this.dirty = true
        if (this.terrainOn && this.world && this.scene.fog instanceof T.FogExp2) {
            const distance = this.walk ? 1 : cam.position.distanceTo(this.orbit.target)
            this.scene.fog.density = Math.min(this.world.environment.fog.density, 0.45 / Math.max(1, distance))
        }
        if (this.styled) this.styled.render(this.camera, this.walk ? this.camera.position : this.orbit.target, now / 1000)
        else this.renderer.render(this.scene, cam)
        // Performance statistics (overlay).
        const f = this.frames
        f.n++
        if (now - f.t > 500) {
            f.fps = Math.round((f.n * 1000) / (now - f.t))
            f.n = 0
            f.t = now
        }
        const info = this.renderer.info
        const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
        this.perf = {
            fps: f.fps,
            calls: info.render.calls,
            triangles: info.render.triangles,
            geometries: info.memory.geometries,
            textures: info.memory.textures,
            heapMB: mem ? Math.round(mem.usedJSHeapSize / 1048576) : undefined,
            terrainMB: Math.round((this.terrain.geometryBytes / 1048576) * 10) / 10,
            chunks: ts?.chunks ?? 0,
            visible: ts?.visible ?? 0,
            pending: ts?.pending ?? 0,
            foliage: ts?.foliage ?? 0,
            instances: ts?.instances ?? 0,
        }
    }
    private waterAnimated() {
        const t = this.world?.terrain
        return !!t && this.terrain.getView().water && t.water.waves > 0 && (t.water.sea.enabled || t.water.bodies.length > 0 || t.roads.some((r) => r.kind === "river"))
    }
    private resize() {
        const w = Math.max(1, this.host.clientWidth),
            h = Math.max(1, this.host.clientHeight)
        this.renderer.setSize(w, h, false)
        this.camera.aspect = w / h
        this.camera.updateProjectionMatrix()
        this.fitTop()
        this.invalidate()
    }
    /** Rebuild all world geometry. */
    setWorld(w: World, library: { entries: Entry[]; approved: (id: string) => number | undefined }) {
        this.styled?.dispose()
        this.styled = undefined
        if (this.play) this.setWalk(false)
        const first = !this.world || this.world.id !== w.id
        this.world = w
        if (this.geo) (this.scene.remove(this.geo), disposeObject(this.geo))
        this.props.sync(propsScene(w), { entries: library.entries, approved: library.approved })
        const c = (this.compiled = compile(w,{boundsOf:this.boundsOf}))
        this.geo = buildSolids(w, c, { shadows: w.environment.shadows !== "off" })
        if (w.meshes.length) this.geo.add(buildEditableMeshes(w, { shadows: w.environment.shadows !== "off" }))
        this.scene.add(this.geo)
        this.bounds = elementBounds(w,{boundsOf:this.boundsOf})
        this.rebuildOverlays()
        const box = new T.Box3().setFromObject(this.geo)
        this.terrainOn = false
        if (w.terrain && !editorStore.missing(terrainHashes(w.terrain)).length) {
            this.terrain.setWorld(w, library)
            this.terrainOn = true
            box.union(this.terrain.bounds())
        } else this.terrain.setWorld({ ...w, terrain: undefined }, library)
        this.clearRain()
        this.effects=particles(w.atmosphere)
        for(const points of this.effects)this.scene.add(points)
        if(w.atmosphere?.weather==="rain" || w.atmosphere?.weather==="snow"){
            this.rain=weatherPoints(w.atmosphere.weather,w.atmosphere.wind)
            this.scene.add(this.rain)
        }
        this.focusBox.copy(box)
        this.env.apply(w.environment, box)
        this.applyAuthored(w)
        this.previewEnvironment(w.environment.style, this.quality)
        this.grid.visible = !w.terrain
        this.applyView()
        if (first || (this.terrainOn && !this.framedTerrain)) (this.frame(), (this.framedTerrain = this.terrainOn))
        this.updateSelection()
        this.invalidate()
    }
    /** Authored environment of imported worlds: background, fog colour/mode, world.lights instead of the preset rig. */
    private applyAuthored(w: World) {
        if (this.authored) (this.scene.remove(this.authored), this.authored.traverse((o) => (o as T.Light).dispose?.()))
        const e = w.environment
        if (e.background) this.scene.background = new T.Color(e.background)
        if (e.fog.enabled && e.fogMode === "linear") this.scene.fog = new T.Fog(e.fogColor ?? e.background ?? "#ffffff", e.fogNear ?? 1, e.fogFar ?? 1000)
        else if (this.scene.fog && e.fogColor) this.scene.fog.color.set(e.fogColor)
        const preset = e.presetLights !== false
        this.env.hemi.visible = this.env.sun.visible = this.env.fill.visible = preset
        this.renderer.toneMappingExposure = e.exposure ?? this.renderer.toneMappingExposure
        this.authored = buildWorldLights(w, { shadows: e.shadows !== "off" })
        this.scene.add(this.authored)
    }
    private rebuildOverlays() {
        if (!this.world || !this.compiled) return
        if (this.colliders) (this.scene.remove(this.colliders), disposeObject(this.colliders), (this.colliders = undefined))
        if (this.view.collision) this.scene.add((this.colliders = buildColliders(this.compiled)))
        if (this.markers) (this.scene.remove(this.markers), disposeObject(this.markers), (this.markers = undefined))
        if (this.view.markers) this.scene.add((this.markers = buildMarkers(this.world, this.world.settings.player.height)))
        if (this.player) (this.scene.remove(this.player), disposeObject(this.player))
        const pos = this.player?.position.clone()
        this.player = playerFigure(this.world.settings.player)
        if (pos) this.player.position.copy(pos)
        else this.player.position.set(0, 0, 0)
        this.player.visible = this.view.player
        this.scene.add(this.player)
    }
    setView(v: ViewState) {
        const overlay = v.collision !== this.view.collision || v.markers !== this.view.markers
        this.view = v
        if (overlay) this.rebuildOverlays()
        if (this.player) this.player.visible = v.player
        this.applyView()
        this.gizmo.setTranslationSnap(v.snap ? (this.world?.settings.grid ?? 0.5) : null)
        this.gizmo.setRotationSnap(v.snap ? Math.PI / 12 : null)
        this.invalidate()
    }
    private applyView() {
        if (!this.geo) return
        applyLevels(this.geo, { cut: this.view.cut, hidden: new Set(this.view.hidden), covers: this.view.covers })
        // Geometry made translucent in collision view so wireframes read clearly.
        this.geo.traverse((o) => {
            const m = o as T.Mesh
            if (!m.isMesh) return
            m.material = (m.userData.baseMaterial ??= m.material) as T.Material
            if (this.view.collision) {
                const ghost = ((m.userData.ghostMaterial as T.Material | undefined) ??= Object.assign((m.material as T.MeshStandardMaterial).clone(), {
                    transparent: true,
                    opacity: 0.25,
                    depthWrite: false,
                }))
                m.material = ghost
            }
        })
        this.props.root.visible = !this.view.collision
    }
    setTerrainView(v: Partial<TerrainView>) {
        if (v.overlay && this.styled) this.previewEnvironment(undefined, this.quality)
        this.terrain.setView(v)
        if (v.overlay) this.previewEnvironment(this.world?.environment.style, this.quality)
        this.invalidate()
    }
    /** Terrain interaction mode; the brush radius drives the cursor ring. */
    setTerrainMode(mode: TerrainMode, brush?: { radius: number; hardness: number }) {
        this.mode = mode
        if (brush) this.brush = brush
        if (mode !== "brush") this.ring.visible = this.inner.visible = false
        this.orbit.mouseButtons = mode === "brush" ? { LEFT: null, MIDDLE: T.MOUSE.PAN, RIGHT: T.MOUSE.ROTATE } : { LEFT: T.MOUSE.ROTATE, MIDDLE: T.MOUSE.DOLLY, RIGHT: T.MOUSE.PAN }
        if (mode !== "off") this.gizmo.detach()
        else this.updateSelection()
        this.invalidate()
    }
    /** Measuring tape / path preview: a polyline on the surface (empty hides it). */
    setMeasure(points: Vec3[], kind: "measure" | "path" = "measure") {
        const line = kind === "measure" ? this.measure : this.pathLine
        line.visible = points.length > 1
        const pos: number[] = []
        const d = this.terrainOn ? this.terrain.state.data : undefined
        for (let k = 0; k + 1 < points.length; k++) {
            const [a, b] = [points[k], points[k + 1]]
            const n = d ? Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / Math.max(0.5, d.cell))) : 1
            for (let q = k ? 1 : 0; q <= n; q++) {
                const x = a[0] + ((b[0] - a[0]) * q) / n,
                    z = a[2] + ((b[2] - a[2]) * q) / n
                const y = d && d.inside(x, z) && kind === "path" ? d.heightAt(x, z) + 0.3 : a[1] + ((b[1] - a[1]) * q) / n + 0.05
                pos.push(x, y, z)
            }
        }
        line.geometry.dispose()
        line.geometry = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3))
        this.invalidate()
    }
    /** Orthographic top view on/off. */
    setTopView(on: boolean) {
        if (on === (this.cam === this.top)) return
        const target = this.orbit.target.clone()
        if (on) {
            this.cam = this.top
            this.top.position.set(target.x, 2000, target.z + 0.001)
            const span = this.camera.position.distanceTo(target)
            this.top.zoom = 1
            this.topSpan = Math.max(10, span)
            this.fitTop()
            this.orbit.object = this.top
            this.orbit.enableRotate = false
            this.orbit.screenSpacePanning = true
        } else {
            this.cam = this.camera
            this.orbit.object = this.camera
            this.orbit.enableRotate = true
        }
        this.previewEnvironment(this.pendingStyle, this.quality)
        this.orbit.update()
        this.invalidate()
    }
    private topSpan = 200
    private fitTop() {
        const w = Math.max(1, this.host.clientWidth),
            h = Math.max(1, this.host.clientHeight)
        const s = this.topSpan / 2
        this.top.left = (-s * w) / h
        this.top.right = (s * w) / h
        this.top.top = s
        this.top.bottom = -s
        this.top.updateProjectionMatrix()
    }
    get isTopView() {
        return this.cam === this.top
    }
    /** Camera position and target (saved cameras). */
    getCamera(): { position: Vec3; target: Vec3; top: boolean; zoom: number } {
        const c = this.cam === this.top ? this.top : this.camera
        return { position: c.position.toArray() as Vec3, target: this.orbit.target.toArray() as Vec3, top: this.cam === this.top, zoom: this.top.zoom }
    }
    setCamera(v: { position: Vec3; target: Vec3; top?: boolean; zoom?: number }) {
        this.setTopView(!!v.top)
        if (v.top) {
            this.top.position.set(v.position[0], 2000, v.position[2] + 0.001)
            this.top.zoom = v.zoom ?? 1
            this.top.updateProjectionMatrix()
        } else this.camera.position.set(...v.position)
        this.orbit.target.set(...v.target)
        this.orbit.update()
        this.invalidate()
    }
    /** Look at a point from the current direction at a distance that shows radius r. */
    focus(x: number, z: number, r = 40) {
        const y = this.terrainOn && this.terrain.state.data.inside(x, z) ? this.terrain.state.data.heightAt(x, z) : 0
        this.frame({ min: [x - r, y - r * 0.2, z - r], max: [x + r, y + r * 0.2, z + r] })
    }
    /** First-person walk test on terrain and floors (Esc or walk(false) leaves). */
    setWalk(on: boolean) {
        if (on === !!this.walk) return
        if (on) {
            const t = this.orbit.target
            const dir = t.clone().sub(this.camera.position)
            this.setTopView(false)
            this.walk = { yaw: Math.atan2(-dir.x, -dir.z), pitch: 0, keys: new Set(), vy: 0, last: performance.now() }
            const spawn = this.world?.markers.find((m) => m.kind === "spawn")
            const p = spawn ? new T.Vector3(...spawn.position) : t.clone()
            this.camera.position.set(p.x, this.groundAt(p.x, p.z, p.y + 2) + this.eye(), p.z)
            this.orbit.enabled = false
            window.addEventListener("keydown", this.onWalkKey, true)
            window.addEventListener("keyup", this.onWalkKey, true)
        } else {
            window.removeEventListener("keydown", this.onWalkKey, true)
            window.removeEventListener("keyup", this.onWalkKey, true)
            const fwd = new T.Vector3(0, 0, -1).applyEuler(new T.Euler(this.walk!.pitch, this.walk!.yaw, 0, "YXZ"))
            this.orbit.target.copy(this.camera.position).addScaledVector(fwd, 10)
            this.walk = undefined
            this.play?.dispose()
            this.play=undefined
            this.orbit.enabled = true
            this.orbit.update()
            this.restore?.()
            this.restore=undefined
            this.cb.walkEnded?.()
        }
        this.invalidate()
    }
    get walking() {
        return !!this.walk
    }
    private eye() {
        return (this.world?.settings.player.height ?? 1.8) * 0.93
    }
    /** Highest walkable surface below y: terrain (exact) or world geometry (floors, stairs). */
    private groundAt(x: number, z: number, fromY: number) {
        let y = -Infinity
        if (this.terrainOn && this.terrain.state.data.inside(x, z) && !this.terrain.state.data.isHole(x, z)) y = this.terrain.state.data.heightAt(x, z)
        if (this.geo) {
            const rc = new T.Raycaster(new T.Vector3(x, fromY, z), new T.Vector3(0, -1, 0), 0, 400)
            const objs: T.Object3D[] = []
            this.geo.traverse((o) => (o as T.Mesh).isMesh && isVisible(o) && !/_grass|_sand/.test(o.name) && objs.push(o))
            const hit = rc.intersectObjects(objs, false)[0]
            if (hit && hit.point.y > y) y = hit.point.y
        }
        return Number.isFinite(y) ? y : 0
    }
    private onWalkKey = (e: KeyboardEvent) => {
        if (!this.walk) return
        if ((e.target as HTMLElement)?.closest?.("input, textarea, select")) return
        const k = e.key.toLowerCase()
        if (e.type === "keydown" && k === "escape") {
            e.stopPropagation()
            return this.setWalk(false)
        }
        if (!["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift", " "].includes(k)) return
        e.preventDefault()
        e.stopPropagation()
        if (e.type === "keydown") {
            if (k === " " && this.walk.vy === 0) this.walk.vy = 4.5
            this.walk.keys.add(k)
        } else this.walk.keys.delete(k)
    }
    private stepWalk(now: number) {
        const w = this.walk!
        const dt = Math.min(0.1, (now - w.last) / 1000)
        w.last = now
        const k = w.keys
        const f = (k.has("w") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0)
        const r = (k.has("d") || k.has("arrowright") ? 1 : 0) - (k.has("a") || k.has("arrowleft") ? 1 : 0)
        const speed = (k.has("shift") ? 9 : 4.2) * dt
        const p = this.camera.position
        const eye = this.eye()
        const feet = p.y - eye
        if(this.play){
            if(this.play.drive){
                const [x,y,z]=this.play.step(dt,r,f,false,k.has(" "))
                this.camera.position.set(x,y+1,z)
                this.camera.rotation.set(w.pitch,this.play.heading+Math.PI,0,"YXZ")
                this.dirty=true
                return
            }
            const [x,y,z]=this.play.step(dt,-Math.sin(w.yaw)*f+Math.cos(w.yaw)*r,-Math.cos(w.yaw)*f-Math.sin(w.yaw)*r,k.has("shift"),k.has(" "))
            p.set(x,y+this.world!.settings.player.eye,z)
            this.camera.rotation.set(w.pitch,w.yaw,0,"YXZ")
            this.dirty=true
            return
        }
        const nx = p.x + (-Math.sin(w.yaw) * f + Math.cos(w.yaw) * r) * speed,
            nz = p.z + (-Math.cos(w.yaw) * f - Math.sin(w.yaw) * r) * speed
        // Step height 0.45 m; steeper or higher obstacles block (terrain slope above the walk limit too).
        const g = this.groundAt(nx, nz, feet + 0.45 + 0.05)
        const tooSteep = this.terrainOn && this.terrain.state.data.inside(nx, nz) && this.terrain.state.data.slopeAt(nx, nz) > (this.terrain.getView().slopeLimit ?? 40) + 15 && g > feet + 0.05
        if ((f || r) && g <= feet + 0.45 && !tooSteep) ((p.x = nx), (p.z = nz))
        const ground = this.groundAt(p.x, p.z, feet + 0.45 + 0.05)
        w.vy -= 9.81 * dt
        let y = feet + w.vy * dt
        if (y <= ground) ((y = ground), (w.vy = 0))
        p.y = y + eye
        this.camera.rotation.set(w.pitch, w.yaw, 0, "YXZ")
        this.dirty = true
    }
    setTool(mode: "translate" | "rotate" | "scale") {
        this.gizmo.setMode(mode)
        this.gizmo.setSpace(mode === "scale" ? "local" : "world")
        this.gizmo.showX = this.gizmo.showZ = mode !== "rotate"
        this.gizmo.showY = true
        this.invalidate()
    }
    setSelection(sel: Sel) {
        this.sel = sel
        this.updateSelection()
    }
    private updateSelection() {
        const sel = this.sel
        const w0 = this.world
        const el0 = sel && w0 ? (w0[sel.coll] as { id: string; position?: Vec3 }[]).find((x) => x.id === sel.id) : undefined
        // Groups and lights have no geometry of their own: a small box at their origin.
        const b = sel ? (this.bounds.get(sel.coll + ":" + sel.id) ?? (el0?.position ? { min: el0.position.map((v) => v - 0.25) as Vec3, max: el0.position.map((v) => v + 0.25) as Vec3 } : undefined)) : undefined
        if (!sel || !b) {
            this.gizmo.detach()
            this.selBox.visible = false
            this.invalidate()
            return
        }
        this.selBox.box.set(new T.Vector3(...b.min), new T.Vector3(...b.max))
        this.selBox.visible = true
        const w = this.world!
        const el = (w[sel.coll] as { id: string; position?: Vec3; yaw?: number }[]).find((x) => x.id === sel.id)
        if (el?.position) {
            // World pose of the element (parents, quaternions, pivots); moved() converts back to its own fields.
            const m = worldMatrixOf(w, el as never)
            m.decompose(this.proxy.position, this.proxy.quaternion, new T.Vector3())
            this.proxy.scale.set(1, 1, 1)
        } else {
            this.proxy.position.set((b.min[0] + b.max[0]) / 2, b.min[1] + (sel.coll === "rooms" ? w.settings.slab : 0), (b.min[2] + b.max[2]) / 2)
            this.proxy.rotation.set(0, 0, 0)
        }
        if (!this.gizmo.dragging) this.gizmo.attach(this.proxy)
        this.invalidate()
    }
    /** Ghost box for the placement tool (bottom-centre position, size, yaw). */
    setGhost(size: Vec3 | undefined) {
        this.placing = !!size
        if (!size) this.ghost.visible = false
        else this.ghost.scale.set(...size)
        this.invalidate()
    }
    setPlayer(p: Vec3) {
        this.player?.position.set(...p)
        this.invalidate()
    }
    frame(b?: WBox) {
        const box = b ? new T.Box3(new T.Vector3(...b.min), new T.Vector3(...b.max)) : this.geo ? contentBox(this.geo) : new T.Box3(new T.Vector3(-10, 0, -10), new T.Vector3(10, 4, 10))
        if (!b && this.terrainOn) box.union(this.terrain.bounds())
        if (box.isEmpty()) return
        const c = box.getCenter(new T.Vector3())
        const r = Math.max(2, box.getSize(new T.Vector3()).length() / 2)
        const dir = this.camera.position.clone().sub(this.orbit.target)
        if (dir.lengthSq() < 1e-6) dir.set(1, 0.8, 1)
        this.camera.position.copy(c).add(dir.normalize().multiplyScalar(r / Math.sin((25 * Math.PI) / 180)))
        this.orbit.target.copy(c)
        if (this.cam === this.top) {
            this.top.position.set(c.x, 2000, c.z + 0.001)
            this.topSpan = Math.max(10, r * 2)
            this.top.zoom = 1
            this.fitTop()
        }
        this.orbit.update()
        this.invalidate()
    }
    frameSelection() {
        const b = this.sel ? this.bounds.get(this.sel.coll + ":" + this.sel.id) : undefined
        this.frame(b)
    }
    private ray(e: PointerEvent) {
        const rect = this.renderer.domElement.getBoundingClientRect()
        const ndc = new T.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
        const rc = new T.Raycaster()
        rc.setFromCamera(ndc, this.cam)
        return rc
    }
    /** Surface under the pointer: world geometry (visible) or the ground plane. */
    private surface(e: PointerEvent): { point: T.Vector3; normal: T.Vector3; hit?: T.Intersection; terrain?: boolean } | undefined {
        const rc = this.ray(e)
        const objs: T.Object3D[] = []
        this.geo?.traverse((o) => (o as T.Mesh).isMesh && o.visible && objs.push(o))
        const hit = rc.intersectObjects(objs, false).find((h) => isVisible(h.object))
        const th = this.terrainOn ? this.terrain.raycast(rc.ray) : undefined
        if (th && (!hit || th.distance < hit.distance)) return { point: th.point, normal: th.normal, terrain: true }
        if (hit) return { point: hit.point, normal: hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new T.Vector3(0, 1, 0), hit }
        if (this.terrainOn) return undefined
        const p = new T.Vector3()
        return rc.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), p) ? { point: p, normal: new T.Vector3(0, 1, 0) } : undefined
    }
    private mods = (e: MouseEvent) => ({ shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey })
    private onDown = (e: PointerEvent) => {
        if (this.walk) {
            this.walk.drag = { x: e.clientX, y: e.clientY }
            this.renderer.domElement.setPointerCapture(e.pointerId)
            return
        }
        if (e.button !== 0) return
        this.down = { x: e.clientX, y: e.clientY }
        if (this.mode === "brush") {
            const s = this.surface(e)
            if (!s?.terrain) return
            this.stroking = true
            this.renderer.domElement.setPointerCapture(e.pointerId)
            this.cb.stroke?.("start", [s.point.x, s.point.y, s.point.z], this.mods(e))
        }
    }
    private onDbl = (e: MouseEvent) => {
        if (this.mode !== "points") return
        const s = this.surface(e as PointerEvent)
        if (s) this.cb.point?.([s.point.x, s.point.y, s.point.z], { ...this.mods(e), double: true })
    }
    private onWheel = (e: WheelEvent) => {
        if (this.mode === "brush" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            e.stopPropagation()
            this.cb.brushWheel?.(Math.sign(e.deltaY), e.shiftKey)
        } else if (this.cam === this.top) {
            // Orthographic zoom keeps the span consistent for the minimap and saved cameras.
            this.invalidate()
        }
    }
    /** Cursor ring conforming to the terrain. */
    private placeRing(p: T.Vector3) {
        const d = this.terrain.state.data
        for (const [line, r] of [
            [this.ring, this.brush.radius],
            [this.inner, Math.max(0.2, this.brush.radius * this.brush.hardness)],
        ] as const) {
            const a = line.geometry.getAttribute("position") as T.BufferAttribute
            for (let k = 0; k < 96; k++) {
                const t = (k / 96) * Math.PI * 2
                const x = p.x + Math.cos(t) * r,
                    z = p.z + Math.sin(t) * r
                a.setXYZ(k, x, (d.inside(x, z) ? d.heightAt(x, z) : p.y) + 0.15, z)
            }
            a.needsUpdate = true
            line.geometry.computeBoundingSphere()
            line.visible = true
        }
    }
    private runProbe() {
        const e = this.probePending!
        this.probePending = undefined
        const s = this.surface(e)
        if (!s) return this.cb.probe?.(undefined)
        const p = s.point
        if (this.mode === "brush" && s.terrain) (this.placeRing(p), this.invalidate())
        else if (this.mode === "brush") ((this.ring.visible = this.inner.visible = false), this.invalidate())
        if (this.stroking) this.cb.stroke?.("move", [p.x, p.y, p.z], this.mods(e))
        const d = this.terrainOn ? this.terrain.state.data : undefined
        const on = !!d && d.inside(p.x, p.z)
        const mat = on ? d!.materialAt(p.x, p.z) : undefined
        this.cb.probe?.({
            point: [p.x, p.y, p.z],
            height: on ? d!.heightAt(p.x, p.z) : p.y,
            slope: on ? d!.slopeAt(p.x, p.z) : (Math.acos(Math.min(1, s.normal.y)) * 180) / Math.PI,
            material: mat?.name ?? mat?.id,
            onTerrain: !!s.terrain,
        })
    }
    private onUp = (e: PointerEvent) => {
        if (this.walk) {
            this.walk.drag = undefined
            return
        }
        if (this.stroking) {
            this.stroking = false
            this.down = undefined
            this.cb.stroke?.("end", undefined, this.mods(e))
            return
        }
        if (e.button !== 0 || !this.down || this.gizmo.dragging) return
        if (this.mode === "points") {
            const moved = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4
            this.down = undefined
            if (moved || e.detail > 1) return
            const s = this.surface(e)
            if (s) this.cb.point?.([s.point.x, s.point.y, s.point.z], { ...this.mods(e), double: false })
            return
        }
        if (this.mode === "brush") return
        const moved = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4
        this.down = undefined
        if (moved || (this.gizmo as unknown as { axis: string | null }).axis) return
        if (this.placing) {
            const s = this.surface(e)
            if (s) this.cb.place([s.point.x, s.point.y, s.point.z], [s.normal.x, s.normal.y, s.normal.z])
            return
        }
        // Markers first (they sit on top of geometry), then world geometry.
        const rc = this.ray(e)
        if (this.markers) {
            const mh = rc.intersectObject(this.markers, true)[0]
            if (mh) return this.cb.pick({ coll: "markers", id: mh.object.userData.marker as string }, e.shiftKey)
        }
        const s = this.surface(e)
        const src = s?.hit ? (sourceOf(s.hit) ?? (s.hit.object.userData.worldMesh as string | undefined)) : undefined
        if (!src || src === "ground") return this.cb.pick(undefined, false)
        this.cb.pick(this.selOf(src), e.shiftKey)
    }
    private onMove = (e: PointerEvent) => {
        if (this.walk?.drag) {
            this.walk.yaw -= (e.clientX - this.walk.drag.x) * 0.004
            this.walk.pitch = Math.max(-1.4, Math.min(1.4, this.walk.pitch - (e.clientY - this.walk.drag.y) * 0.004))
            this.walk.drag = { x: e.clientX, y: e.clientY }
            this.dirty = true
            return
        }
        // Surface probe (readout, brush ring, stroke) once per frame.
        if (this.cb.probe || this.mode !== "off") this.probePending = e
        if (this.stroking) return
        if (!this.placing) return
        const s = this.surface(e)
        if (!s) return
        this.ghost.visible = true
        this.ghost.position.copy(s.point)
        if (s.normal.y < 0.5) this.ghost.position.y = 0
        const g = this.world?.settings.grid ?? 0.5
        if (this.view.snap) ((this.ghost.position.x = Math.round(s.point.x / g) * g), (this.ghost.position.z = Math.round(s.point.z / g) * g))
        this.cb.hover?.([s.point.x, s.point.y, s.point.z])
        this.invalidate()
    }
    moveGhost(p: Vec3, yaw = 0) {
        this.ghost.position.set(...p)
        this.ghost.rotation.y = yaw
        this.invalidate()
    }
    private selOf(src: string): Sel {
        const w = this.world!
        for (const c of ["rooms", "buildings", "modules", "blocks", "props", "meshes", "markers", "colliders"] as Collection[])
            if ((w[c] as { id: string }[]).some((x) => x.id === src)) return { coll: c, id: src }
        return undefined
    }
    dispose() {
        this.disposed=true
        this.styled?.dispose()
        cancelAnimationFrame(this.raf)
        if (this.walk) this.setWalk(false)
        this.terrain.dispose()
        for (const o of [this.ring, this.inner, this.measure, this.pathLine]) (o.geometry.dispose(), (o.material as T.Material).dispose())
        this.ro.disconnect()
        this.gizmo.detach()
        this.gizmo.dispose()
        this.orbit.dispose()
        if (this.geo) disposeObject(this.geo)
        if (this.colliders) disposeObject(this.colliders)
        if (this.markers) disposeObject(this.markers)
        if (this.player) disposeObject(this.player)
        this.props.dispose()
        if (this.authored) this.scene.remove(this.authored)
        this.env.dispose()
        this.clearRain()
        this.renderer.dispose()
        this.renderer.domElement.remove()
    }
}
function isVisible(o: T.Object3D) {
    for (let x: T.Object3D | null = o; x; x = x.parent) if (!x.visible) return false
    return true
}
function contentBox(g: T.Object3D) {
    const box = new T.Box3()
    g.traverse((o) => {
        const m = o as T.Mesh
        if (m.isMesh && !/_grass|_sand/.test(m.name)) box.union(new T.Box3().setFromObject(m))
    })
    return box
}
