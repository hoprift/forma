/**
 * The single WebGLRenderer of the Quality workspace. Tabs install a frame callback and draw one or more
 * scissored views into the shared canvas. The loop only renders when invalidated or in continuous mode,
 * and is stopped completely while the workspace is hidden.
 */
import * as T from "three"

export type Rect = { x: number; y: number; w: number; h: number }
export type Frame = (dt: number) => void

export class Stage {
    readonly renderer: T.WebGLRenderer
    readonly canvas: HTMLCanvasElement
    width = 0
    height = 0
    /** Re-render every animation frame (spin, drive). */
    continuous = false
    private frame?: Frame
    private dirty = true
    private running = false
    private last = 0
    private host?: HTMLElement
    private observer: ResizeObserver
    private resizeListeners = new Set<() => void>()

    constructor() {
        this.renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
        this.renderer.setPixelRatio(Math.min(1.5, devicePixelRatio))
        this.canvas = this.renderer.domElement
        this.canvas.tabIndex = 0
        this.observer = new ResizeObserver(() => this.invalidate())
    }
    attach(host: HTMLElement) {
        if (this.host === host) return
        if (this.host) this.observer.unobserve(this.host)
        this.host = host
        host.append(this.canvas)
        this.observer.observe(host)
        this.invalidate()
    }
    setRunning(on: boolean) {
        if (on === this.running) return
        this.running = on
        this.last = performance.now()
        this.renderer.setAnimationLoop(on ? (t) => this.tick(t) : null)
        if (on) this.invalidate()
    }
    setFrame(frame: Frame | undefined) {
        this.frame = frame
        this.continuous = false
        this.invalidate()
    }
    onResize(fn: () => void) {
        this.resizeListeners.add(fn)
        return () => void this.resizeListeners.delete(fn)
    }
    invalidate() {
        this.dirty = true
    }
    private measure() {
        const w = this.host?.clientWidth ?? 0,
            h = this.host?.clientHeight ?? 0
        if (w && h && (w !== this.width || h !== this.height)) {
            this.width = w
            this.height = h
            this.renderer.setSize(w, h)
            for (const fn of this.resizeListeners) fn()
            this.dirty = true
        }
        return !!(w && h)
    }
    private tick(time: number) {
        const dt = Math.min(0.1, (time - this.last) / 1000)
        this.last = time
        if (!this.measure()) return
        if (!this.dirty && !this.continuous) return
        this.dirty = false
        this.renderFrame(dt)
    }
    private renderFrame(dt: number) {
        const r = this.renderer
        r.setRenderTarget(null)
        r.setScissorTest(false)
        r.setViewport(0, 0, this.width, this.height)
        r.setClearColor(0x15181d, 1)
        r.clear()
        this.frame?.(dt)
    }
    /** Restrict drawing to a view rectangle (CSS px, origin bottom left). */
    view(rect: Rect) {
        const r = this.renderer
        r.setScissorTest(true)
        r.setViewport(rect.x, rect.y, rect.w, rect.h)
        r.setScissor(rect.x, rect.y, rect.w, rect.h)
    }
    /** n equal columns (side by side). */
    columns(n: number): Rect[] {
        const w = this.width / n
        return Array.from({ length: n }, (_, i) => ({ x: Math.round(i * w), y: 0, w: Math.round((i + 1) * w) - Math.round(i * w), h: this.height }))
    }
    /** Render the current frame synchronously and return it as PNG data URL. */
    capture() {
        if (!this.measure()) return undefined
        this.renderFrame(0)
        return this.canvas.toDataURL("image/png")
    }
    dispose() {
        this.setRunning(false)
        this.observer.disconnect()
        this.resizeListeners.clear()
        this.frame = undefined
        this.renderer.dispose()
        this.canvas.remove()
    }
}

/** Studio preview lighting, same values as light() in render.ts so drafts are judged under the editor's light. */
export function studioLights(scene: T.Scene, intensity = 1) {
    const hemi = new T.HemisphereLight(0xfffaff, 0xffe6de, 1.64 * intensity)
    const sun = new T.DirectionalLight(0xfff2d9, 2.24 * intensity)
    sun.position.set(5, 9, 5)
    const fill = new T.DirectionalLight(0xd0eaff, 1.22 * intensity)
    fill.position.set(-4, 5, -4)
    scene.add(hemi, sun, fill)
    return {
        set(k: number) {
            hemi.intensity = 1.64 * k
            sun.intensity = 2.24 * k
            fill.intensity = 1.22 * k
        },
    }
}

/** Ground grid sized to a model span. Caller disposes. */
export function groundGrid(span: number) {
    const size = Math.max(4, Math.ceil(span * 6))
    const grid = new T.GridHelper(size, Math.min(120, size * 2), 0x5d6776, 0x3b424d)
    const m = grid.material as T.Material
    m.transparent = true
    m.opacity = 0.55
    return grid
}

/** Place a perspective camera so that a box fits the given aspect, looking along dir. */
export function fitCamera(cam: T.PerspectiveCamera, box: T.Box3, dir: T.Vector3, target: T.Vector3, margin = 1.25) {
    const sphere = box.getBoundingSphere(new T.Sphere())
    const fov = (cam.fov * Math.PI) / 180
    // Before the first resize the stage has no size yet; assume a square view then.
    const aspect = Number.isFinite(cam.aspect) && cam.aspect > 0 ? cam.aspect : 1
    const fovX = 2 * Math.atan(Math.tan(fov / 2) * aspect)
    const dist = (sphere.radius * margin) / Math.sin(Math.min(fov, fovX) / 2)
    target.copy(sphere.center)
    cam.position.copy(sphere.center).addScaledVector(dir.clone().normalize(), dist)
    cam.near = Math.max(0.01, dist / 200)
    cam.far = dist * 50 + 2000
    cam.lookAt(target)
    cam.updateProjectionMatrix()
    return dist
}

/** Dispose a mesh and its material(s). */
export function disposeMesh(m: T.Mesh | T.LineSegments | undefined) {
    if (!m) return
    m.removeFromParent()
    m.geometry.dispose()
    const mat = m.material as T.Material | T.Material[]
    for (const x of Array.isArray(mat) ? mat : [mat]) x.dispose()
}
