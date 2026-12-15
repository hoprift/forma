/**
 * Model viewport engine. One WebGLRenderer for the lifetime of the Model workspace; React only calls methods.
 *
 * Coordinate frames: the built mesh is centred on the ground for export. For editing it is displayed in the recipe
 * frame (mesh.position = display offset), so moving one part never shifts the rest of the model on screen.
 * Debug view modes only swap display materials. The exported geometry is never touched.
 */
import * as T from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { TransformControls } from "three/addons/controls/TransformControls.js"
import { build, BASE } from "../../model"
import type { Asset } from "../../catalog"
import { displayOffset, frameOf, partAt, partBounds, rangesOf, subGeometry, explodedPositions } from "./bounds"
import { PointIndex, snapAnchors, snapValue, boxAnchors, type SnapSettings, type SnapHit } from "../core/snap"
import type { ViewMode } from "../editor/settings"
import { MeshEditOverlay, partToRecipe, selectedVerts, type EditState, type Picked, type EditSelection } from "./meshEdit"
import { type PolyMesh, type V3, proportionalWeights } from "../geometry/mesh"
import { groupChainMatrix } from "../geometry/stack"

export type Tool = "select" | "move" | "rotate" | "scale" | "vertex" | "measure" | "eyedropper" | "edit"
/** Single views or the four-way split (Blender: Toggle Quad View). Ortho views are technical, rotation is locked. */
export type Layout = "persp" | "front" | "right" | "top" | "quad"
type ViewCam = T.PerspectiveCamera | T.OrthographicCamera
export type DragResult =
    | { kind: "translate"; delta: [number, number, number] }
    | { kind: "rotate"; quaternion: T.Quaternion; center: T.Vector3 }
    | { kind: "scale"; factor: [number, number, number]; center: T.Vector3 }
export type EngineEvents = {
    pick(id: string | undefined, mode: "replace" | "toggle" | "add"): void
    boxSelect(ids: string[], additive: boolean): void
    dragStart(): void
    drag(r: DragResult): void
    dragEnd(cancelled: boolean): void
    vertex(p: [number, number, number] | undefined): void
    measure(points: T.Vector3[]): void
    eyedrop(color: string, part: string | undefined): void
    hover(id: string | undefined): void
    contextMenu(e: MouseEvent, id: string | undefined): void
    snapped(hit: SnapHit | undefined): void
    /** Edit mode: element picked (undefined = clicked empty space). */
    editPick(p: Picked | undefined, additive: boolean): void
    editBox(sel: EditSelection, additive: boolean): void
    /** Edit mode drag: transformed mesh (part coordinates), relative to the mesh at drag start. */
    meshDrag(mesh: PolyMesh): void
}
type Selectable = (id: string) => boolean

function light(scene: T.Scene) {
    scene.add(new T.HemisphereLight(0xfffaff, 0xffe6de, 1.64))
    const sun = new T.DirectionalLight(0xfff2d9, 2.24)
    sun.position.set(5, 9, 5)
    scene.add(sun)
    const fill = new T.DirectionalLight(0xd0eaff, 1.22)
    fill.position.set(-4, 5, -4)
    scene.add(fill)
    return sun
}
function matcapTexture() {
    const c = document.createElement("canvas")
    c.width = c.height = 128
    const g = c.getContext("2d")!
    const grad = g.createRadialGradient(48, 44, 6, 64, 64, 64)
    grad.addColorStop(0, "#ffffff")
    grad.addColorStop(0.35, "#c9cfd8")
    grad.addColorStop(0.8, "#5d6673")
    grad.addColorStop(1, "#262a31")
    g.fillStyle = grad
    g.fillRect(0, 0, 128, 128)
    const t = new T.CanvasTexture(c)
    t.colorSpace = T.SRGBColorSpace
    return t
}

export class ModelEngine {
    readonly renderer: T.WebGLRenderer
    readonly scene = new T.Scene()
    readonly persp = new T.PerspectiveCamera(32, 1, 0.01, 4000)
    readonly ortho: Record<"front" | "right" | "top", T.OrthographicCamera> = {
        front: new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 4000),
        right: new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 4000),
        top: new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 4000),
    }
    /** Camera of the active view (the one under the pointer in quad view). */
    camera: ViewCam = this.persp
    private layout: Layout = "persp"
    private targets = new Map<ViewCam, T.Vector3>()
    /** Half extents (world units) each ortho view must show, kept across resizes. */
    private orthoFit = new Map<ViewCam, { w: number; h: number }>()
    private edit?: EditState
    private editOverlay = new MeshEditOverlay()
    private editStart?: { mesh: PolyMesh; matrix: T.Matrix4; verts: number[]; weights: number[] }
    readonly orbit: OrbitControls
    readonly gizmo: TransformControls
    private gizmoHelper: T.Object3D
    private proxy = new T.Object3D()
    private sun: T.DirectionalLight
    private floor: T.Mesh
    readonly grid: T.GridHelper
    private model?: T.Mesh
    private asset?: Asset
    private materials: { main: T.MeshStandardMaterial; hidden: T.MeshBasicMaterial; debug?: T.Material }
    private overlays = new T.Group()
    private hoverMesh?: T.Mesh
    private selectMesh?: T.LineSegments
    private selectFill?: T.Mesh
    private wireMesh?: T.LineSegments
    private boxHelpers: T.Box3Helper[] = []
    private snapMarker: T.Mesh
    private guide: T.Line
    private measureLine: T.Line
    private measurePoints: T.Vector3[] = []
    private vertexMarker: T.Mesh
    private matcap?: T.Texture
    private span = 1
    private selection: string[] = []
    private hidden = new Set<string>()
    private explode = 0
    private mode: ViewMode = "material"
    private wireOverlay = false
    private showBoxes = false
    private tool: Tool = "select"
    private snap?: SnapSettings
    private pivotMode: "shared" | "individual" = "shared"
    private uniform = false
    private selectable: Selectable = () => true
    private dragging = false
    private cancelled = false
    private dragStart?: { pos: T.Vector3; quat: T.Quaternion; scale: T.Vector3; anchors: T.Vector3[]; index?: PointIndex; boxes: T.Box3[] }
    private pointer = new T.Vector2()
    private lastPointer?: PointerEvent
    private down?: { x: number; y: number; button: number; shift: boolean; ctrl: boolean; box: boolean }
    private boxEl: HTMLDivElement
    private obs: ResizeObserver
    private frame = 0
    private disposed = false
    private listeners: (() => void)[] = []

    constructor(
        private host: HTMLElement,
        private axis: HTMLElement | null,
        private events: Partial<EngineEvents>
    ) {
        const r = (this.renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }))
        r.setPixelRatio(Math.min(devicePixelRatio, 2))
        r.shadowMap.enabled = true
        r.shadowMap.type = T.PCFShadowMap
        host.append(r.domElement)
        r.domElement.tabIndex = 0
        r.domElement.setAttribute("aria-label", "3D viewport")
        this.ortho.top.up.set(0, 0, -1)
        for (const cam of [this.persp, ...Object.values(this.ortho)]) this.targets.set(cam, new T.Vector3())
        this.orbit = new OrbitControls(this.camera, r.domElement)
        this.orbit.maxPolarAngle = Math.PI * 0.5
        this.orbit.screenSpacePanning = true
        this.sun = light(this.scene)
        this.sun.castShadow = true
        this.sun.shadow.mapSize.set(2048, 2048)
        this.floor = new T.Mesh(new T.PlaneGeometry(2000, 2000), new T.ShadowMaterial({ opacity: 0.34 }))
        this.floor.rotation.x = -Math.PI / 2
        this.floor.position.y = -0.004
        this.floor.receiveShadow = true
        this.scene.add(this.floor)
        this.grid = new T.GridHelper(160, 160, 0x8994a4, 0x8491a3)
        ;(this.grid.material as T.Material).transparent = true
        ;(this.grid.material as T.Material).opacity = 0.24
        this.scene.add(this.grid)
        this.scene.fog = new T.FogExp2(0x282e37, 0.046)
        this.materials = {
            main: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, flatShading: true, side: T.DoubleSide }),
            hidden: new T.MeshBasicMaterial({ visible: false }),
        }
        this.scene.add(this.overlays)
        this.scene.add(this.editOverlay.group)
        this.scene.add(this.proxy)
        this.gizmo = new TransformControls(this.camera, r.domElement)
        this.gizmo.setSize(0.8)
        this.gizmoHelper = this.gizmo.getHelper()
        this.scene.add(this.gizmoHelper)
        this.gizmo.addEventListener("dragging-changed", (e) => this.onDragging(!!(e as unknown as { value: boolean }).value))
        this.gizmo.addEventListener("objectChange", () => this.onGizmoChange())
        this.gizmo.addEventListener("change", () => this.draw())
        this.orbit.addEventListener("change", () => this.draw())
        const marker = (color: number) => {
            const m = new T.Mesh(new T.SphereGeometry(1, 12, 8), new T.MeshBasicMaterial({ color, depthTest: false }))
            m.renderOrder = 20
            m.visible = false
            this.scene.add(m)
            return m
        }
        this.snapMarker = marker(0xffd54a)
        this.vertexMarker = marker(0xbafa62)
        const lineMat = (color: number) => new T.LineBasicMaterial({ color, depthTest: false, transparent: true })
        this.guide = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]), lineMat(0xffd54a))
        this.guide.visible = false
        this.guide.renderOrder = 19
        this.measureLine = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]), lineMat(0x7fb2ff))
        this.measureLine.visible = false
        this.measureLine.renderOrder = 19
        this.scene.add(this.guide, this.measureLine)
        this.boxEl = document.createElement("div")
        this.boxEl.className = "mv-marquee"
        host.append(this.boxEl)
        this.obs = new ResizeObserver(() => this.resize())
        this.obs.observe(host)
        this.bind()
    }

    // ---------- Public API ----------

    setAsset(a: Asset, fit = false) {
        this.asset = a
        if (this.dragging && this.model) {
            // During drags rebuild at most once per frame.
            this.scheduleRebuild()
            return
        }
        this.rebuild()
        if (fit) this.fit()
        else this.draw()
    }
    private rebuildQueued = false
    private scheduleRebuild() {
        if (this.rebuildQueued) return
        this.rebuildQueued = true
        requestAnimationFrame(() => {
            this.rebuildQueued = false
            if (!this.disposed) {
                this.rebuild(true)
                this.draw()
            }
        })
    }
    private rebuild(keepGizmo = false) {
        const a = this.asset
        if (!a) return
        let m: T.Mesh
        try {
            m = build(a)
        } catch {
            return
        }
        this.clearModel()
        // build() creates its own material; the engine uses shared display materials instead.
        ;(m.material as T.Material).dispose()
        this.model = m
        m.position.copy(displayOffset(m))
        const surf = a.surface ?? "Matte"
        this.materials.main.roughness = surf === "Polished" ? 0.2 : 0.88
        this.materials.main.metalness = surf === "Metal" ? 0.56 : 0
        this.scene.add(m)
        const size = m.geometry.boundingBox!.getSize(new T.Vector3())
        this.span = Math.max(size.x, size.y, size.z, 0.1)
        this.grid.scale.setScalar(this.span / 5)
        ;(this.scene.fog as T.FogExp2).density = 0.087 / this.span
        this.sun.position.set(4, 8, 4).multiplyScalar(this.span)
        Object.assign(this.sun.shadow.camera, {
            left: -this.span * 1.5,
            right: this.span * 1.5,
            top: this.span * 1.5,
            bottom: -this.span * 1.5,
            far: this.span * 20,
        })
        this.sun.shadow.camera.updateProjectionMatrix()
        this.sun.shadow.normalBias = 0.002 * this.span
        this.applyDisplay()
        this.refreshEdit()
        this.refreshOverlays(keepGizmo)
    }
    /** Parts whose display is hidden (outliner visibility, isolation). Display only. */
    setHidden(ids: Set<string>) {
        this.hidden = ids
        this.applyDisplay()
        this.refreshOverlays(this.dragging)
        this.draw()
    }
    setSelectable(fn: Selectable) {
        this.selectable = fn
    }
    setSelection(ids: string[]) {
        if (ids.join() === this.selection.join()) return
        this.selection = ids
        this.refreshOverlays(false)
        this.draw()
    }
    setView(opts: { mode?: ViewMode; wireOverlay?: boolean; boxes?: boolean; grid?: boolean; explode?: number }) {
        if (opts.mode !== undefined) this.mode = opts.mode
        if (opts.wireOverlay !== undefined) this.wireOverlay = opts.wireOverlay
        if (opts.boxes !== undefined) this.showBoxes = opts.boxes
        if (opts.grid !== undefined) this.grid.visible = opts.grid
        if (opts.explode !== undefined) this.explode = opts.explode
        this.applyDisplay()
        this.refreshOverlays(this.dragging)
        this.draw()
    }
    setTool(tool: Tool, opts: { space: "world" | "local"; snap: SnapSettings; pivot: "shared" | "individual"; uniform: boolean }) {
        this.tool = tool
        this.snap = opts.snap
        this.pivotMode = opts.pivot
        this.uniform = opts.uniform
        this.gizmo.setSpace(opts.space)
        const on = opts.snap.enabled
        this.gizmo.setRotationSnap(on ? (opts.snap.angle * Math.PI) / 180 : null)
        this.gizmo.setScaleSnap(on && !opts.snap.modes.length ? opts.snap.scale : on ? opts.snap.scale : null)
        this.gizmo.setTranslationSnap(null)
        if (tool === "move" || tool === "rotate" || tool === "scale") this.gizmo.setMode(tool === "move" ? "translate" : tool)
        const nav =
            tool === "select" || tool === "edit"
                ? { LEFT: -1 as unknown as T.MOUSE, MIDDLE: T.MOUSE.PAN, RIGHT: T.MOUSE.ROTATE }
                : { LEFT: T.MOUSE.ROTATE, MIDDLE: T.MOUSE.DOLLY, RIGHT: T.MOUSE.PAN }
        this.orbit.mouseButtons = nav as typeof this.orbit.mouseButtons
        if (tool !== "measure") this.clearMeasure()
        if (tool !== "vertex") this.vertexMarker.visible = false
        this.refreshEdit()
        this.host.style.cursor = tool === "vertex" || tool === "measure" ? "crosshair" : tool === "eyedropper" ? "copy" : "default"
        this.refreshOverlays(false)
        this.draw()
    }
    /** Navigation mapping of the left mouse button for the legacy Orbit/Pan/Zoom buttons. */
    setNavigation(nav: "orbit" | "pan" | "zoom") {
        if (this.tool === "select" || this.tool === "edit") return
        this.orbit.mouseButtons = { ...this.orbit.mouseButtons, LEFT: nav === "pan" ? T.MOUSE.PAN : nav === "zoom" ? T.MOUSE.DOLLY : T.MOUSE.ROTATE }
    }
    markVertex(p?: number[]) {
        this.vertexMarker.visible = !!p
        if (p && this.model) {
            this.vertexMarker.position.fromArray(p).add(this.model.position)
            this.vertexMarker.scale.setScalar(this.span * 0.015)
        }
        this.draw()
    }
    fit(view = "Perspective", target?: T.Box3) {
        const b = target ?? this.worldBox()
        if (!b || b.isEmpty()) return
        const cams: ViewCam[] = this.layout === "quad" ? [this.persp, ...Object.values(this.ortho)] : [this.camera]
        for (const cam of cams) this.fitCamera(cam, view, b)
        this.orbit.target.copy(this.targets.get(this.camera)!)
        this.orbit.minDistance = this.span * 0.05
        this.orbit.maxDistance = this.span * 12
        this.orbit.update()
        this.draw()
    }
    private get aspect() {
        return Math.max(1e-3, this.host.clientWidth) / Math.max(1e-3, this.host.clientHeight)
    }
    private fitCamera(cam: ViewCam, view: string, b: T.Box3) {
        const c = b.getCenter(new T.Vector3())
        const span = Math.max(...b.getSize(new T.Vector3()).toArray(), 0.05)
        if (cam instanceof T.OrthographicCamera) {
            const dir = cam === this.ortho.top ? new T.Vector3(0, 1, 0) : cam === this.ortho.right ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 0, 1)
            cam.position.copy(c).addScaledVector(dir, Math.max(span * 10, 20))
            cam.lookAt(c)
            cam.updateMatrixWorld()
            const size = b.clone().applyMatrix4(cam.matrixWorldInverse).getSize(new T.Vector3())
            // Generous margin: toolbars overlay the bottom of the lower quad views.
            this.orthoFit.set(cam, { w: size.x / 0.8 / 2, h: size.y / 0.62 / 2 })
            const h = Math.max(size.y / 0.62, size.x / (this.aspect * 0.8)) / 2
            Object.assign(cam, { top: h, bottom: -h, left: -h * this.aspect, right: h * this.aspect, zoom: 1 })
            cam.updateProjectionMatrix()
            this.targets.get(cam)!.copy(c)
            return
        }
        const current = cam.position.clone().sub(this.targets.get(cam)!)
        const dir =
            view === "current" && current.lengthSq() > 1e-9
                ? current.normalize()
                : new T.Vector3(
                      ...((
                          { Front: [0, 0.08, 1], Right: [1, 0.08, 0], Top: [0, 1, 0.001], Back: [0, 0.08, -1], Left: [-1, 0.08, 0] } as Record<string, number[]>
                      )[view] ?? [0.64, 0.46, 1])
                  ).normalize()
        cam.position.copy(c).addScaledVector(dir, span * 4)
        cam.lookAt(c)
        cam.updateMatrixWorld()
        const size = b.clone().applyMatrix4(cam.matrixWorldInverse).getSize(new T.Vector3())
        const dist = Math.max(size.y / 0.73, size.x / (cam.aspect * 0.86)) / (2 * Math.tan((cam.fov * Math.PI) / 360))
        cam.position.copy(c).addScaledVector(dir, Math.max(dist, span * 0.6))
        this.targets.get(cam)!.copy(c)
    }
    /** Switch between perspective, the three technical ortho views and the quad view. */
    setLayout(layout: Layout) {
        const before = this.layout
        this.layout = layout
        this.activate(layout === "quad" ? (before === "quad" ? this.camera : this.persp) : layout === "persp" ? this.persp : this.ortho[layout])
        if (before !== layout) {
            const b = this.worldBox()
            if (b && !b.isEmpty()) for (const cam of Object.values(this.ortho)) if (layout === "quad" || cam === this.camera) this.fitCamera(cam, "Front", b)
            this.orbit.target.copy(this.targets.get(this.camera)!)
            this.orbit.update()
        }
        this.syncGizmoViewport()
        this.render()
    }
    getLayout() {
        return this.layout
    }
    private activate(cam: ViewCam) {
        if (cam === this.camera) return
        this.targets.get(this.camera)!.copy(this.orbit.target)
        this.camera = cam
        this.orbit.object = cam
        this.orbit.target.copy(this.targets.get(cam)!)
        this.orbit.enableRotate = cam === this.persp
        this.gizmo.camera = cam
        this.orbit.update()
        this.syncGizmoViewport()
    }
    /** Viewports in CSS pixels from the canvas' top-left corner. */
    private viewports(): { cam: ViewCam; x: number; y: number; w: number; h: number }[] {
        const W = this.host.clientWidth,
            H = this.host.clientHeight
        if (this.layout !== "quad") return [{ cam: this.camera, x: 0, y: 0, w: W, h: H }]
        const w = W / 2,
            h = H / 2
        return [
            { cam: this.ortho.top, x: 0, y: 0, w, h },
            { cam: this.persp, x: w, y: 0, w, h },
            { cam: this.ortho.front, x: 0, y: h, w, h },
            { cam: this.ortho.right, x: w, y: h, w, h },
        ]
    }
    private viewport(cam: ViewCam = this.camera) {
        const all = this.viewports()
        return all.find((v) => v.cam === cam) ?? all[0]
    }
    private syncGizmoViewport() {
        const g = this.gizmo as unknown as { viewport: T.Vector4 | null }
        if (this.layout !== "quad") g.viewport = null
        else {
            const v = this.viewport()
            g.viewport = new T.Vector4(v.x, this.host.clientHeight - v.y - v.h, v.w, v.h)
        }
    }
    /** Quad view: the view under the pointer becomes active for orbit, gizmo and picking. */
    private activateAt(e: { clientX: number; clientY: number }) {
        if (this.layout !== "quad" || this.dragging) return
        const rect = this.renderer.domElement.getBoundingClientRect()
        const x = e.clientX - rect.left,
            y = e.clientY - rect.top
        const vp = this.viewports().find((v) => x >= v.x && x < v.x + v.w && y >= v.y && y < v.y + v.h)
        if (vp && vp.cam !== this.camera) {
            this.activate(vp.cam)
            this.placeGizmo()
            this.draw()
        }
    }

    // ---------- Edit mode (mesh parts) ----------

    /** Edit-mode state from the UI (mesh, element mode, selection, proportional editing). undefined leaves edit mode. */
    setEdit(state: EditState | undefined) {
        this.edit = state
        this.refreshEdit()
        if (!this.dragging) this.placeGizmo()
        this.draw()
    }
    private editMatrix() {
        if (!this.edit || !this.model || !this.asset) return undefined
        const m = partToRecipe(this.asset, this.edit.part)
        if (!m) return undefined
        return new T.Matrix4().makeTranslation(this.model.position.x, this.model.position.y, this.model.position.z).multiply(frameOf(this.model)).multiply(m)
    }
    private refreshEdit() {
        const mat = this.tool === "edit" ? this.editMatrix() : undefined
        this.editOverlay.update(mat ? this.edit : undefined, mat ?? new T.Matrix4())
        const main = this.materials.main
        if (main.polygonOffset !== !!mat) {
            // Push the surface back a little so cage edges on the surface stay visible.
            main.polygonOffset = !!mat
            main.polygonOffsetFactor = 1
            main.polygonOffsetUnits = 1
            main.needsUpdate = true
        }
    }
    private occluded = (p: T.Vector3) => {
        if (!this.model || this.mode === "xray" || this.mode === "wireframe") return false
        const ndc = p.clone().project(this.camera)
        const r = new T.Raycaster()
        r.setFromCamera(new T.Vector2(ndc.x, ndc.y), this.camera)
        const hit = r.intersectObject(this.model)[0]
        return !!hit && hit.distance < r.ray.origin.distanceTo(p) - this.span * 0.004
    }
    private projectPx = (p: T.Vector3) => {
        const v = p.clone().project(this.camera)
        const vp = this.viewport()
        return { x: vp.x + ((v.x + 1) / 2) * vp.w, y: vp.y + ((1 - v.y) / 2) * vp.h, z: v.z }
    }
    focusSelection() {
        const b = this.selectionBox()
        this.fit("current", b && !b.isEmpty() ? b : undefined)
    }
    /** World-space bounding boxes of parts (display frame). */
    partBoxes() {
        if (!this.model) return new Map<string, T.Box3>()
        const boxes = partBounds(this.model, "mesh")
        for (const b of boxes.values()) b.translate(this.model.position)
        return boxes
    }
    /** Bounding box of the current selection in recipe units (for the inspector dimension readout). */
    /** Geometry with the stored (non-exploded) positions for measurements. */
    private pristine() {
        const m = this.model!
        const orig = m.geometry.userData.original as Float32Array | undefined
        if (!orig) return m
        const g = new T.BufferGeometry()
        g.setAttribute("position", new T.BufferAttribute(orig, 3))
        return { geometry: g, userData: m.userData }
    }
    selectionSize() {
        if (!this.model || !this.selection.length) return undefined
        const boxes = partBounds(this.pristine(), "recipe")
        const u = new T.Box3()
        for (const id of this.selection) if (boxes.get(id)) u.union(boxes.get(id)!)
        return u.isEmpty() ? undefined : u
    }
    recipeBounds() {
        return this.model ? partBounds(this.pristine(), "recipe") : new Map<string, T.Box3>()
    }
    toRecipe(world: T.Vector3) {
        if (!this.model) return world.clone()
        // world = display offset + frame(recipe) → recipe = frame^-1 (world - offset)
        return world.clone().sub(this.model.position).applyMatrix4(frameOf(this.model).invert())
    }
    toWorld(recipe: T.Vector3) {
        if (!this.model) return recipe.clone()
        return recipe.clone().applyMatrix4(frameOf(this.model)).add(this.model.position)
    }
    screenshot() {
        this.draw()
        return this.renderer.domElement.toDataURL("image/png")
    }
    draw() {
        if (this.disposed || this.frame) return
        this.frame = requestAnimationFrame(() => {
            this.frame = 0
            this.render()
        })
    }
    /** Immediate render (used by tests and screenshots). */
    /** Measured CPU time of the last render call and number of frames rendered (render on demand). */
    readonly perf = { frames: 0, cpuMs: 0, drawCalls: 0, triangles: 0 }
    render() {
        if (this.disposed) return
        const t0 = performance.now()
        const r = this.renderer
        if (this.layout === "quad") {
            const H = this.host.clientHeight
            let calls = 0,
                tris = 0
            r.setScissorTest(true)
            const gizmoShown = this.gizmoHelper.visible
            for (const vp of this.viewports()) {
                r.setViewport(vp.x, H - vp.y - vp.h, vp.w, vp.h)
                r.setScissor(vp.x, H - vp.y - vp.h, vp.w, vp.h)
                // The gizmo is oriented for the active camera only.
                this.gizmoHelper.visible = gizmoShown && vp.cam === this.camera
                this.renderView(vp.cam)
                calls += r.info.render.calls
                tris += r.info.render.triangles
            }
            r.setScissorTest(false)
            r.setViewport(0, 0, this.host.clientWidth, H)
            this.gizmoHelper.visible = gizmoShown
            this.perf.drawCalls = calls
            this.perf.triangles = tris
        } else {
            this.renderView(this.camera)
            this.perf.drawCalls = r.info.render.calls
            this.perf.triangles = r.info.render.triangles
        }
        this.perf.cpuMs = performance.now() - t0
        this.perf.frames++
        if (!this.axis) return
        const rot = this.camera.quaternion.clone().invert()
        ;[
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
        ].forEach((v, i) => {
            const p = new T.Vector3(...v).applyQuaternion(rot),
                el = this.axis!.children[i] as HTMLElement | undefined
            if (!el) return
            el.style.transform = "translate(" + p.x * 30 + "px," + -p.y * 30 + "px)"
            el.style.setProperty("--angle", Math.atan2(p.y, -p.x) + "rad")
            el.style.setProperty("--len", Math.hypot(p.x, p.y) * 30 + "px")
        })
    }
    /** Ortho cameras sit far away from the model, so distance fog would darken them: render them without fog. */
    private renderView(cam: ViewCam) {
        const fog = this.scene.fog
        if (cam instanceof T.OrthographicCamera) this.scene.fog = null
        this.renderer.render(this.scene, cam)
        this.scene.fog = fog
    }
    get isDragging() {
        return this.dragging
    }
    /** Escape during a gizmo drag: restore the start state. */
    cancelDrag() {
        if (!this.dragging) return false
        this.cancelled = true
        this.dragging = false
        this.orbit.enabled = true
        this.events.dragEnd?.(true)
        this.clearSnapGuide()
        this.refreshOverlays(false)
        return true
    }
    dispose() {
        this.disposed = true
        cancelAnimationFrame(this.frame)
        for (const off of this.listeners) off()
        this.obs.disconnect()
        this.gizmo.detach()
        this.gizmo.dispose()
        this.orbit.dispose()
        this.clearModel()
        this.clearOverlays()
        this.editOverlay.clear()
        for (const o of [this.snapMarker, this.vertexMarker]) {
            o.geometry.dispose()
            ;(o.material as T.Material).dispose()
        }
        for (const l of [this.guide, this.measureLine]) {
            l.geometry.dispose()
            ;(l.material as T.Material).dispose()
        }
        this.materials.main.dispose()
        this.materials.hidden.dispose()
        this.materials.debug?.dispose()
        this.matcap?.dispose()
        this.grid.geometry.dispose()
        ;(this.grid.material as T.Material).dispose()
        this.floor.geometry.dispose()
        ;(this.floor.material as T.Material).dispose()
        this.sun.shadow.dispose()
        this.renderer.dispose()
        this.renderer.domElement.remove()
        this.boxEl.remove()
    }

    // ---------- Display ----------

    private displayMaterial(): T.Material {
        this.materials.debug?.dispose()
        this.materials.debug = undefined
        const side = T.DoubleSide
        switch (this.mode) {
            case "solid":
                return (this.materials.debug = new T.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.8, flatShading: true, side }))
            case "wireframe":
                return (this.materials.debug = new T.MeshBasicMaterial({ color: 0xbfc6d0, wireframe: true }))
            case "flat":
                return (this.materials.debug = new T.MeshBasicMaterial({ vertexColors: true, side }))
            case "normals":
                return (this.materials.debug = new T.MeshNormalMaterial({ flatShading: true, side }))
            case "matcap":
                this.matcap ??= matcapTexture()
                return (this.materials.debug = new T.MeshMatcapMaterial({ matcap: this.matcap, flatShading: true, side }))
            case "xray":
                return (this.materials.debug = new T.MeshStandardMaterial({
                    vertexColors: true,
                    transparent: true,
                    opacity: 0.35,
                    depthWrite: false,
                    flatShading: true,
                    side,
                }))
            case "orientation":
                return (this.materials.debug = new T.ShaderMaterial({
                    side,
                    vertexShader: "void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
                    fragmentShader: "void main(){gl_FragColor=gl_FrontFacing?vec4(0.25,0.45,0.95,1.0):vec4(0.9,0.22,0.2,1.0);}",
                }))
            default:
                return this.materials.main
        }
    }
    private applyDisplay() {
        const m = this.model
        if (!m) return
        const mat = this.displayMaterial()
        const g = m.geometry
        // Exploded view: display-only copy of the positions. Triangle order stays, so part ranges stay valid.
        if (this.explode > 0) {
            g.userData.original ??= (g.attributes.position.array as Float32Array).slice()
            const tmp = new T.BufferGeometry()
            tmp.setAttribute("position", new T.BufferAttribute(g.userData.original as Float32Array, 3))
            ;(g.attributes.position.array as Float32Array).set(explodedPositions({ geometry: tmp, userData: m.userData }, this.explode))
            tmp.dispose()
            g.attributes.position.needsUpdate = true
            g.computeBoundingSphere()
        } else if (g.userData.original) {
            ;(g.attributes.position.array as Float32Array).set(g.userData.original as Float32Array)
            delete g.userData.original
            g.attributes.position.needsUpdate = true
            g.computeBoundingSphere()
        }
        g.clearGroups()
        const ranges = rangesOf(m)
        if (this.hidden.size) {
            for (const r of ranges) g.addGroup(r.start * 3, r.count * 3, this.hidden.has(r.part) ? 1 : 0)
            m.material = [mat, this.materials.hidden]
        } else m.material = mat
        m.castShadow = m.receiveShadow = this.mode === "material" || this.mode === "solid"
    }

    private clearModel() {
        if (!this.model) return
        this.scene.remove(this.model)
        this.model.geometry.dispose()
        this.model = undefined
    }
    private clearOverlays() {
        for (const o of [...this.overlays.children]) {
            this.overlays.remove(o)
            const x = o as T.Mesh
            x.geometry?.dispose()
            ;(x.material as T.Material | undefined)?.dispose()
        }
        this.hoverMesh = this.selectMesh = this.selectFill = this.wireMesh = undefined
        this.boxHelpers = []
    }
    private refreshOverlays(keepGizmo: boolean) {
        this.clearOverlays()
        const m = this.model
        if (!m) {
            this.gizmo.detach()
            return
        }
        this.overlays.position.copy(m.position)
        const ranges = rangesOf(m)
        const sel = new Set(this.selection)
        const chosen = ranges.filter((r) => sel.has(r.part) && !this.hidden.has(r.part))
        if (chosen.length) {
            const geo = subGeometry(m, chosen)
            const edges = new T.EdgesGeometry(geo, 25)
            this.selectMesh = new T.LineSegments(edges, new T.LineBasicMaterial({ color: 0xbbf572, depthTest: false, transparent: true, opacity: 0.95 }))
            this.selectMesh.renderOrder = 15
            this.selectFill = new T.Mesh(
                geo,
                new T.MeshBasicMaterial({
                    color: 0xbbf572,
                    transparent: true,
                    opacity: 0.12,
                    depthWrite: false,
                    side: T.DoubleSide,
                    polygonOffset: true,
                    polygonOffsetFactor: -1,
                })
            )
            this.overlays.add(this.selectFill, this.selectMesh)
        }
        if (this.wireOverlay && this.mode !== "wireframe") {
            const w = new T.WireframeGeometry(m.geometry)
            this.wireMesh = new T.LineSegments(w, new T.LineBasicMaterial({ color: 0x101317, transparent: true, opacity: 0.45 }))
            this.overlays.add(this.wireMesh)
        }
        if (this.showBoxes) {
            const boxes = partBounds(m, "mesh")
            const whole = m.geometry.boundingBox!.clone()
            for (const [id, b] of [...boxes, ["__all", whole] as const]) {
                if (this.hidden.has(id)) continue
                const h = new T.Box3Helper(b, id === "__all" ? 0x7fb2ff : sel.has(id) ? 0xbbf572 : 0x8994a4)
                this.boxHelpers.push(h)
                this.overlays.add(h)
            }
        }
        if (!keepGizmo) this.placeGizmo()
    }
    private worldBox() {
        if (!this.model) return undefined
        return this.model.geometry.boundingBox!.clone().translate(this.model.position)
    }
    private selectionBox() {
        if (!this.model || !this.selection.length) return undefined
        const boxes = this.partBoxes()
        const u = new T.Box3()
        for (const id of this.selection) if (boxes.get(id)) u.union(boxes.get(id)!)
        return u
    }
    private placeGizmo() {
        if (this.tool === "edit") {
            const c = this.edit ? this.editOverlay.centre() : undefined
            if (!c) {
                this.gizmo.detach()
                return
            }
            this.gizmo.setMode(this.edit!.transform === "move" ? "translate" : this.edit!.transform)
            this.proxy.position.copy(c)
            this.proxy.quaternion.identity()
            this.proxy.scale.set(1, 1, 1)
            this.proxy.updateMatrixWorld()
            this.gizmo.attach(this.proxy)
            return
        }
        const editable = this.selection.filter((id) => id !== BASE && this.selectable(id))
        const transform = this.tool === "move" || this.tool === "rotate" || this.tool === "scale"
        if (!transform || !editable.length || !this.model || !this.asset?.parts) {
            this.gizmo.detach()
            return
        }
        const box = this.selectionBox()
        if (!box || box.isEmpty()) {
            this.gizmo.detach()
            return
        }
        // Single part: gizmo at its pivot (part.at) with its rotation for local space. Several: bounding-box centre.
        const single = editable.length === 1 ? this.asset.parts.find((p, i) => (p.id ?? "p" + i) === editable[0]) : undefined
        if (single) {
            const parent = single.group ? groupChainMatrix(this.asset.groups, single.group) : new T.Matrix4()
            this.proxy.position.copy(this.toWorld(new T.Vector3(...single.at).applyMatrix4(parent)))
            this.proxy.quaternion
                .setFromEuler(new T.Euler(single.pitch ?? 0, single.yaw ?? 0, single.roll ?? 0, "YXZ"))
                .premultiply(new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(parent)))
        } else {
            this.proxy.position.copy(box.getCenter(new T.Vector3()))
            this.proxy.quaternion.identity()
        }
        this.proxy.scale.set(1, 1, 1)
        this.proxy.updateMatrixWorld()
        this.gizmo.attach(this.proxy)
    }

    // ---------- Gizmo drags ----------

    private onDragging(on: boolean) {
        this.orbit.enabled = !on
        if (on) {
            this.cancelled = false
            this.dragging = true
            const box = this.selectionBox() ?? new T.Box3()
            const sel = new Set(this.selection)
            const m = this.model!
            // Snap targets exclude the moving parts.
            const pos = new Float32Array(m.geometry.attributes.position.array as Float32Array)
            for (let i = 0; i < pos.length; i += 3) {
                pos[i] += m.position.x
                pos[i + 1] += m.position.y
                pos[i + 2] += m.position.z
            }
            const needIndex = !!this.snap?.enabled && this.snap.modes.some((x) => x === "vertex" || x === "edge")
            const index = needIndex
                ? new PointIndex(pos, Math.max(this.span / 40, 0.01), (tri) => !sel.has(partAt(m, tri) ?? "") && !this.hidden.has(partAt(m, tri) ?? ""))
                : undefined
            const boxes = [...this.partBoxes()].filter(([id]) => !sel.has(id) && !this.hidden.has(id)).map(([, b]) => b)
            this.dragStart = {
                pos: this.proxy.position.clone(),
                quat: this.proxy.quaternion.clone(),
                scale: this.proxy.scale.clone(),
                anchors: box.isEmpty() ? [] : boxAnchors(box),
                index,
                boxes,
            }
            this.editStart = undefined
            const matrix = this.tool === "edit" ? this.editMatrix() : undefined
            if (matrix && this.edit) {
                const { mesh, mode, selection, proportional } = this.edit
                const verts = selectedVerts(mesh, mode, selection)
                const set = new Set(verts)
                const weights = proportional.enabled
                    ? proportionalWeights(mesh, verts, proportional.radius, proportional.falloff)
                    : mesh.v.map((_, i) => (set.has(i) ? 1 : 0))
                this.editStart = { mesh, matrix, verts, weights }
            }
            this.events.dragStart?.()
        } else {
            const wasCancelled = this.cancelled
            if (this.dragging) {
                this.dragging = false
                this.events.dragEnd?.(wasCancelled)
            }
            this.cancelled = false
            this.dragStart = undefined
            this.editStart = undefined
            this.clearSnapGuide()
            this.rebuild()
            this.draw()
        }
    }
    private onGizmoChange() {
        if (!this.dragging || this.cancelled || !this.dragStart || !this.model) return
        const s = this.dragStart
        const mode = this.gizmo.getMode()
        if (this.editStart) return this.editDrag(mode)
        if (mode === "translate") {
            const world = this.proxy.position.clone().sub(s.pos)
            let hit: SnapHit | undefined
            const snap = this.snap
            if (snap?.enabled) {
                const threshold = this.camera.position.distanceTo(this.proxy.position) * 0.03
                const anchors = s.anchors.map((a) => a.clone().add(world))
                const modes = snap.modes.filter((x) => x !== "grid" && x !== "surface")
                hit = snapAnchors(anchors, { vertex: s.index, boxes: s.boxes, ground: 0 }, modes, threshold)
                if (!hit && snap.modes.includes("surface") && this.lastPointer) hit = this.surfaceSnap(anchors)
                if (hit) world.add(hit.delta)
                else if (snap.modes.includes("grid")) {
                    // Grid snapping on the pivot position in recipe units.
                    const target = this.toRecipe(s.pos.clone().add(world))
                    target.set(snapValue(target.x, snap.grid), snapValue(target.y, snap.grid), snapValue(target.z, snap.grid))
                    world.copy(this.toWorld(target).sub(s.pos))
                }
            }
            this.proxy.position.copy(s.pos).add(world)
            this.showSnap(hit)
            const lin = frameOf(this.model).setPosition(0, 0, 0)
            const delta = world.clone().applyMatrix4(lin.invert())
            this.events.drag?.({ kind: "translate", delta: [delta.x, delta.y, delta.z] })
        } else if (mode === "rotate") {
            const q = this.proxy.quaternion.clone().multiply(s.quat.clone().invert())
            const center = this.pivotMode === "shared" ? this.toRecipe(s.pos) : (undefined as unknown as T.Vector3)
            this.events.drag?.({ kind: "rotate", quaternion: q, center })
        } else {
            const k = this.proxy.scale.clone()
            if (this.uniform) {
                const v = [k.x, k.y, k.z].find((x) => Math.abs(x - 1) > 1e-6) ?? 1
                k.setScalar(v)
                this.proxy.scale.copy(k)
            }
            const center = this.pivotMode === "shared" ? this.toRecipe(s.pos) : (undefined as unknown as T.Vector3)
            this.events.drag?.({ kind: "scale", factor: [Math.max(k.x, 0.001), Math.max(k.y, 0.001), Math.max(k.z, 0.001)], center })
        }
    }
    /** Component transform in edit mode: world transform X becomes matrix^-1 · X · matrix in part space. */
    private editDrag(mode: string) {
        const s = this.dragStart!,
            e = this.editStart!
        const c = s.pos
        let X: T.Matrix4
        if (mode === "translate") {
            const d = this.proxy.position.clone().sub(c)
            if (this.snap?.enabled && this.snap.modes.includes("grid")) {
                // Grid steps in part units along the world axes.
                const g = this.snap.grid
                d.set(snapValue(d.x, g), snapValue(d.y, g), snapValue(d.z, g))
                this.proxy.position.copy(c).add(d)
            }
            X = new T.Matrix4().makeTranslation(d.x, d.y, d.z)
        } else {
            const pre = new T.Matrix4().makeTranslation(c.x, c.y, c.z),
                post = new T.Matrix4().makeTranslation(-c.x, -c.y, -c.z)
            const core =
                mode === "rotate"
                    ? new T.Matrix4().makeRotationFromQuaternion(this.proxy.quaternion.clone().multiply(s.quat.clone().invert()))
                    : new T.Matrix4().makeScale(this.proxy.scale.x, this.proxy.scale.y, this.proxy.scale.z)
            X = pre.multiply(core).multiply(post)
        }
        const L = e.matrix.clone().invert().multiply(X).multiply(e.matrix)
        const p = new T.Vector3()
        const v = e.mesh.v.map((q, i) => {
            const w = e.weights[i]
            if (!w) return q
            p.set(...q).applyMatrix4(L)
            return [q[0] + (p.x - q[0]) * w, q[1] + (p.y - q[1]) * w, q[2] + (p.z - q[2]) * w].map((x) => +x.toFixed(5)) as V3
        })
        this.events.meshDrag?.({ v, f: e.mesh.f })
    }
    private surfaceSnap(anchors: T.Vector3[]): SnapHit | undefined {
        if (!this.model || !this.lastPointer) return undefined
        const ray = this.ray(this.lastPointer)
        const sel = new Set(this.selection)
        const hit = ray.intersectObject(this.model).find((h) => h.faceIndex !== undefined && !sel.has(partAt(this.model!, h.faceIndex!) ?? ""))
        if (!hit) return undefined
        // Drop the selection's lowest anchor onto the surface point.
        const low = anchors.reduce((m, a) => (a.y < m.y ? a : m), anchors[0])
        if (!low) return undefined
        const centre = anchors[8] ?? low
        const from = new T.Vector3(centre.x, low.y, centre.z)
        return { mode: "surface", point: hit.point.clone(), delta: hit.point.clone().sub(from) }
    }
    private showSnap(hit?: SnapHit) {
        this.events.snapped?.(hit)
        if (!hit) return this.clearSnapGuide()
        this.snapMarker.visible = true
        this.snapMarker.position.copy(hit.point)
        this.snapMarker.scale.setScalar(this.span * 0.012)
        if (hit.guide) {
            this.guide.geometry.setFromPoints(hit.guide)
            this.guide.visible = true
        } else this.guide.visible = false
    }
    private clearSnapGuide() {
        this.snapMarker.visible = false
        this.guide.visible = false
    }

    // ---------- Pointer input ----------

    private ray(e: { clientX: number; clientY: number }) {
        const rect = this.renderer.domElement.getBoundingClientRect()
        const vp = this.viewport()
        this.pointer.set(((e.clientX - rect.left - vp.x) / vp.w) * 2 - 1, 1 - ((e.clientY - rect.top - vp.y) / vp.h) * 2)
        const r = new T.Raycaster()
        r.setFromCamera(this.pointer, this.camera)
        return r
    }
    /** First visible, selectable part under the pointer. */
    private hitPart(e: { clientX: number; clientY: number }) {
        if (!this.model) return undefined
        for (const h of this.ray(e).intersectObject(this.model)) {
            const id = partAt(this.model, h.faceIndex ?? -1)
            if (!id || this.hidden.has(id)) continue
            return { id, hit: h }
        }
        return undefined
    }
    private bind() {
        const el = this.renderer.domElement
        const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => {
            el.addEventListener(type, fn as EventListener)
            this.listeners.push(() => el.removeEventListener(type, fn as EventListener))
        }
        // Capture phase: the quad view under the pointer must be active before orbit and gizmo see the event.
        const activate = (e: PointerEvent) => (!e.buttons || e.type === "pointerdown" ? this.activateAt(e) : undefined)
        el.addEventListener("pointerdown", activate, { capture: true })
        el.addEventListener("pointermove", activate, { capture: true })
        this.listeners.push(() => {
            el.removeEventListener("pointerdown", activate, { capture: true })
            el.removeEventListener("pointermove", activate, { capture: true })
        })
        on("pointerdown", (e) => {
            el.focus({ preventScroll: true })
            this.lastPointer = e
            if (this.gizmo.axis && this.gizmo.object) return
            const box = e.button === 0 && (this.tool === "edit" || ((this.tool === "select" || e.shiftKey) && !this.hitPart(e)))
            this.down = { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, box }
            if (box) {
                this.orbit.enabled = false
                el.setPointerCapture(e.pointerId)
            }
        })
        on("pointermove", (e) => {
            this.lastPointer = e
            const d = this.down
            if (d?.box) {
                const rect = this.host.getBoundingClientRect()
                const x0 = Math.min(d.x, e.clientX) - rect.left,
                    y0 = Math.min(d.y, e.clientY) - rect.top
                Object.assign(this.boxEl.style, {
                    display: "block",
                    left: x0 + "px",
                    top: y0 + "px",
                    width: Math.abs(e.clientX - d.x) + "px",
                    height: Math.abs(e.clientY - d.y) + "px",
                })
                return
            }
            if (d || this.dragging || e.buttons) return
            this.hover(e)
        })
        on("pointerleave", () => this.setHover(undefined))
        on("pointerup", (e) => {
            const d = this.down
            this.down = undefined
            if (!d) return
            const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4
            if (d.box) {
                this.boxEl.style.display = "none"
                this.orbit.enabled = !this.dragging
                if (moved) return this.boxSelect(d, e, d.shift || d.ctrl)
            }
            if (moved || d.button !== 0) return
            this.click(e, d)
        })
        on("contextmenu", (e) => {
            e.preventDefault()
            if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4) return
            this.events.contextMenu?.(e, this.hitPart(e)?.id)
        })
        on("dblclick", (e) => {
            if (this.hitPart(e)) this.focusSelection()
        })
    }
    private hoverId?: string
    private hoverQueued = false
    private hover(e: PointerEvent) {
        if (this.hoverQueued) return
        this.hoverQueued = true
        requestAnimationFrame(() => {
            this.hoverQueued = false
            if (this.disposed) return
            const id = this.tool === "vertex" || this.tool === "measure" || this.tool === "edit" ? undefined : this.hitPart(e)?.id
            this.setHover(id && this.selectable(id) ? id : undefined)
        })
    }
    private setHover(id?: string) {
        if (id === this.hoverId) return
        this.hoverId = id
        this.events.hover?.(id)
        if (this.hoverMesh) {
            this.overlays.remove(this.hoverMesh)
            this.hoverMesh.geometry.dispose()
            ;(this.hoverMesh.material as T.Material).dispose()
            this.hoverMesh = undefined
        }
        if (id && this.model && !this.selection.includes(id)) {
            const geo = subGeometry(
                this.model,
                rangesOf(this.model).filter((r) => r.part === id)
            )
            this.hoverMesh = new T.Mesh(
                geo,
                new T.MeshBasicMaterial({
                    color: 0xffffff,
                    transparent: true,
                    opacity: 0.14,
                    depthWrite: false,
                    side: T.DoubleSide,
                    polygonOffset: true,
                    polygonOffsetFactor: -1,
                })
            )
            this.overlays.add(this.hoverMesh)
        }
        this.draw()
    }
    private click(e: PointerEvent, d: { shift: boolean; ctrl: boolean }) {
        if (this.tool === "edit") {
            const rect = this.renderer.domElement.getBoundingClientRect()
            const picked = this.editOverlay.pick(this.ray(e), { x: e.clientX - rect.left, y: e.clientY - rect.top }, this.projectPx, this.occluded)
            this.events.editPick?.(picked, d.shift || d.ctrl)
            return
        }
        const hit = this.hitPart(e)
        if (this.tool === "vertex") {
            if (!hit?.hit.face || !this.model) return this.events.vertex?.(undefined)
            const p = this.model.geometry.attributes.position
            const local = hit.hit.point.clone().sub(this.model.position)
            const f = hit.hit.face
            const best = [f.a, f.b, f.c].map((i) => new T.Vector3().fromBufferAttribute(p, i)).sort((a, b) => a.distanceTo(local) - b.distanceTo(local))[0]
            this.events.vertex?.(best.toArray().map((v) => +v.toFixed(5)) as [number, number, number])
            return
        }
        if (this.tool === "measure") {
            if (!hit) return
            let point = hit.hit.point.clone()
            // Prefer a nearby vertex so measurements are exact.
            if (hit.hit.face && this.model) {
                const p = this.model.geometry.attributes.position
                const f = hit.hit.face
                const v = [f.a, f.b, f.c]
                    .map((i) => new T.Vector3().fromBufferAttribute(p, i).add(this.model!.position))
                    .sort((a, b) => a.distanceTo(point) - b.distanceTo(point))[0]
                if (v.distanceTo(point) < this.camera.position.distanceTo(point) * 0.02) point = v
            }
            this.measurePoints = this.measurePoints.length >= 2 ? [point] : [...this.measurePoints, point]
            this.drawMeasure()
            this.events.measure?.(this.measurePoints.map((p) => this.toRecipe(p)))
            return
        }
        if (this.tool === "eyedropper") {
            if (!hit?.hit.face || !this.model) return
            const c = this.model.geometry.attributes.color
            const col = new T.Color().fromBufferAttribute(c as T.BufferAttribute, hit.hit.face.a)
            this.events.eyedrop?.("#" + col.getHexString(), hit.id)
            return
        }
        const id = hit && this.selectable(hit.id) && hit.id !== BASE ? hit.id : undefined
        this.events.pick?.(id, d.ctrl ? "toggle" : d.shift ? "add" : "replace")
    }
    private boxSelect(d: { x: number; y: number }, e: PointerEvent, additive: boolean) {
        if (!this.model) return
        const rect = this.renderer.domElement.getBoundingClientRect()
        if (this.tool === "edit") {
            const x0 = Math.min(d.x, e.clientX) - rect.left,
                x1 = Math.max(d.x, e.clientX) - rect.left,
                y0 = Math.min(d.y, e.clientY) - rect.top,
                y1 = Math.max(d.y, e.clientY) - rect.top
            this.events.editBox?.(this.editOverlay.inRect({ x0, x1, y0, y1 }, this.projectPx, this.occluded), additive)
            return
        }
        const vp = this.viewport()
        const nx = (x: number) => ((x - rect.left - vp.x) / vp.w) * 2 - 1,
            ny = (y: number) => 1 - ((y - rect.top - vp.y) / vp.h) * 2
        const x0 = Math.min(nx(d.x), nx(e.clientX)),
            x1 = Math.max(nx(d.x), nx(e.clientX)),
            y0 = Math.min(ny(d.y), ny(e.clientY)),
            y1 = Math.max(ny(d.y), ny(e.clientY))
        const ids: string[] = []
        for (const [id, b] of this.partBoxes()) {
            if (id === BASE || this.hidden.has(id) || !this.selectable(id)) continue
            const c = b.getCenter(new T.Vector3()).project(this.camera)
            if (c.z < 1 && c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1) ids.push(id)
        }
        this.events.boxSelect?.(ids, additive)
    }
    private drawMeasure() {
        const pts = this.measurePoints
        this.measureLine.visible = pts.length === 2
        if (pts.length === 2) this.measureLine.geometry.setFromPoints(pts)
        this.snapMarker.visible = pts.length > 0
        if (pts.length) {
            this.snapMarker.position.copy(pts.at(-1)!)
            this.snapMarker.scale.setScalar(this.span * 0.01)
        }
        this.draw()
    }
    clearMeasure() {
        this.measurePoints = []
        this.measureLine.visible = false
        this.snapMarker.visible = false
    }
    /** Screen position of a world point (for HTML labels). */
    project(p: T.Vector3) {
        const q = this.projectPx(p)
        return { x: q.x, y: q.y, visible: q.z < 1 }
    }
    private resize() {
        const w = this.host.clientWidth,
            h = this.host.clientHeight
        if (!w || !h) return
        this.renderer.setSize(w, h)
        this.persp.aspect = w / h
        this.persp.updateProjectionMatrix()
        for (const cam of Object.values(this.ortho)) {
            // Keep everything that was visible: the new frustum covers the old width and height.
            const fit = this.orthoFit.get(cam) ?? { w: (cam.right - cam.left) / 2, h: (cam.top - cam.bottom) / 2 }
            const half = Math.max(fit.h, fit.w / (w / h))
            Object.assign(cam, { top: half, bottom: -half, left: -half * (w / h), right: half * (w / h) })
            cam.updateProjectionMatrix()
        }
        this.syncGizmoViewport()
        this.render()
    }
}
