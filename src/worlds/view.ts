/**
 * Viewport of the World workspace: renderer, orbit camera, gizmo, picking, placement ghost, storey visibility,
 * collision view and the player reference. The React side owns the document; this class only displays it and reports
 * picks, placements and finished gizmo drags.
 */
import * as T from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { TransformControls } from "three/addons/controls/TransformControls.js"
import type { Entry } from "../../catalog"
import { EnvironmentRig, SceneContent } from "../scenes/engine"
import { elementBounds, type Box3 as WBox } from "./analyze"
import { compile, type Compiled } from "./kit"
import { applyLevels, buildColliders, buildMarkers, buildSolids, disposeObject, playerFigure, propsScene, sourceOf } from "./mesh"
import type { Collection, Vec3, World } from "./schema"

export type Sel = { coll: Collection; id: string } | undefined
export type ViewState = { collision: boolean; player: boolean; markers: boolean; cut?: number; hidden: number[]; snap: boolean; covers: boolean }
export type ViewCallbacks = {
    pick(sel: Sel, additive: boolean): void
    place(point: Vec3, normal: Vec3): void
    hover?(point: Vec3 | undefined): void
    moved(delta: Vec3, yaw: number): void
}
export class WorldView {
    readonly renderer: T.WebGLRenderer
    readonly scene = new T.Scene()
    readonly camera = new T.PerspectiveCamera(50, 1, 0.05, 5000)
    readonly orbit: OrbitControls
    readonly gizmo: TransformControls
    private env: EnvironmentRig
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
    private bounds = new Map<string, WBox>()
    private view: ViewState = { collision: false, player: false, markers: true, hidden: [], snap: true, covers: true }
    private sel: Sel
    private dirty = true
    private raf = 0
    private active = true
    private ro: ResizeObserver
    private down?: { x: number; y: number }
    private dragStart?: { p: T.Vector3; yaw: number }
    placing = false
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
            if (on) this.dragStart = { p: this.proxy.position.clone(), yaw: this.proxy.rotation.y }
            else if (this.dragStart) {
                const d = this.proxy.position.clone().sub(this.dragStart.p)
                const yaw = this.proxy.rotation.y - this.dragStart.yaw
                this.dragStart = undefined
                if (d.lengthSq() > 1e-8 || Math.abs(yaw) > 1e-6) this.cb.moved([d.x, d.y, d.z], yaw)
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
        const el = r.domElement
        el.addEventListener("pointerdown", this.onDown)
        el.addEventListener("pointerup", this.onUp)
        el.addEventListener("pointermove", this.onMove)
        el.addEventListener("pointerleave", () => ((this.ghost.visible = false), this.invalidate()))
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
    private loop = () => {
        this.raf = requestAnimationFrame(this.loop)
        if (!this.active || !this.dirty) return
        this.dirty = false
        this.props.update(this.camera)
        this.renderer.render(this.scene, this.camera)
    }
    private resize() {
        const w = Math.max(1, this.host.clientWidth),
            h = Math.max(1, this.host.clientHeight)
        this.renderer.setSize(w, h, false)
        this.camera.aspect = w / h
        this.camera.updateProjectionMatrix()
        this.invalidate()
    }
    /** Rebuild all world geometry. */
    setWorld(w: World, library: { entries: Entry[]; approved: (id: string) => number | undefined }) {
        const first = !this.world
        this.world = w
        if (this.geo) (this.scene.remove(this.geo), disposeObject(this.geo))
        const c = (this.compiled = compile(w))
        this.geo = buildSolids(w, c, { shadows: w.environment.shadows !== "off" })
        this.scene.add(this.geo)
        this.props.sync(propsScene(w), { entries: library.entries, approved: library.approved })
        this.bounds = elementBounds(w)
        this.rebuildOverlays()
        const box = new T.Box3().setFromObject(this.geo)
        this.env.apply(w.environment, box)
        this.grid.visible = true
        this.applyView()
        if (first) this.frame()
        this.updateSelection()
        this.invalidate()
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
                const ghost = ((m.userData.ghostMaterial as T.Material | undefined) ??= Object.assign((m.material as T.MeshStandardMaterial).clone(), { transparent: true, opacity: 0.25, depthWrite: false }))
                m.material = ghost
            }
        })
        this.props.root.visible = !this.view.collision
    }
    setTool(mode: "translate" | "rotate") {
        this.gizmo.setMode(mode)
        this.gizmo.showX = this.gizmo.showZ = mode === "translate"
        this.gizmo.showY = true
        this.invalidate()
    }
    setSelection(sel: Sel) {
        this.sel = sel
        this.updateSelection()
    }
    private updateSelection() {
        const sel = this.sel
        const b = sel ? this.bounds.get(sel.coll + ":" + sel.id) : undefined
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
            this.proxy.position.set(...el.position)
            this.proxy.rotation.set(0, el.yaw ?? 0, 0)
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
        if (box.isEmpty()) return
        const c = box.getCenter(new T.Vector3())
        const r = Math.max(2, box.getSize(new T.Vector3()).length() / 2)
        const dir = this.camera.position.clone().sub(this.orbit.target)
        if (dir.lengthSq() < 1e-6) dir.set(1, 0.8, 1)
        this.camera.position.copy(c).add(dir.normalize().multiplyScalar(r / Math.sin((25 * Math.PI) / 180)))
        this.orbit.target.copy(c)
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
        rc.setFromCamera(ndc, this.camera)
        return rc
    }
    /** Surface under the pointer: world geometry (visible) or the ground plane. */
    private surface(e: PointerEvent): { point: T.Vector3; normal: T.Vector3; hit?: T.Intersection } | undefined {
        const rc = this.ray(e)
        const objs: T.Object3D[] = []
        this.geo?.traverse((o) => (o as T.Mesh).isMesh && o.visible && objs.push(o))
        const hit = rc.intersectObjects(objs, false).find((h) => isVisible(h.object))
        if (hit) return { point: hit.point, normal: hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new T.Vector3(0, 1, 0), hit }
        const p = new T.Vector3()
        return rc.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), p) ? { point: p, normal: new T.Vector3(0, 1, 0) } : undefined
    }
    private onDown = (e: PointerEvent) => {
        if (e.button !== 0) return
        this.down = { x: e.clientX, y: e.clientY }
    }
    private onUp = (e: PointerEvent) => {
        if (e.button !== 0 || !this.down || this.gizmo.dragging) return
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
        const src = s?.hit ? sourceOf(s.hit) : undefined
        if (!src || src === "ground") return this.cb.pick(undefined, false)
        this.cb.pick(this.selOf(src), e.shiftKey)
    }
    private onMove = (e: PointerEvent) => {
        if (!this.placing) return
        const s = this.surface(e)
        if (!s) return
        this.ghost.visible = true
        this.ghost.position.copy(s.point)
        if (s.normal.y < 0.5) this.ghost.position.y = 0
        const g = this.world?.settings.grid ?? 0.5
        if (this.view.snap) (this.ghost.position.x = Math.round(s.point.x / g) * g), (this.ghost.position.z = Math.round(s.point.z / g) * g)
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
        for (const c of ["rooms", "buildings", "modules", "blocks", "props", "markers", "colliders"] as Collection[]) if ((w[c] as { id: string }[]).some((x) => x.id === src)) return { coll: c, id: src }
        return undefined
    }
    dispose() {
        cancelAnimationFrame(this.raf)
        this.ro.disconnect()
        this.gizmo.detach()
        this.gizmo.dispose()
        this.orbit.dispose()
        if (this.geo) disposeObject(this.geo)
        if (this.colliders) disposeObject(this.colliders)
        if (this.markers) disposeObject(this.markers)
        if (this.player) disposeObject(this.player)
        this.props.dispose()
        this.env.dispose()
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
