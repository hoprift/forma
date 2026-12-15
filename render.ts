import * as T from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { build } from "./model"
import { level, dispose } from "./quality"
import { type Asset } from "./catalog"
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
let small: T.WebGLRenderer
export function preview(a: Asset, view = "angle", res = 264, lod = 0) {
    small ??= new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
    small.setSize(res, res)
    const scene = new T.Scene(),
        base = build(a),
        m = lod ? level(base, lod) : base,
        camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 2000)
    light(scene)
    scene.add(m)
    const b = m.geometry.boundingBox!,
        center = b.getCenter(new T.Vector3())
    camera.position
        .set(...(({ front: [0, 0.01, 1], side: [1, 0.01, 0], top: [0, 1, 0.001] }[view] ?? [0.62, 0.47, 1]) as [number, number, number]))
        .normalize()
        .multiplyScalar(500)
        .add(center)
    camera.lookAt(center)
    camera.updateMatrixWorld()
    const size = b.clone().applyMatrix4(camera.matrixWorldInverse).getSize(new T.Vector3())
    camera.zoom = 1.84 / Math.max(size.x, size.y)
    camera.updateProjectionMatrix()
    small.render(scene, camera)
    if (lod) dispose(base)
    m.geometry.dispose()
    m.material.dispose()
    return small.domElement.toDataURL()
}
export function viewport(host: HTMLElement, axis: HTMLElement) {
    const r = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
    r.setPixelRatio(Math.min(devicePixelRatio, 2))
    r.shadowMap.enabled = true
    r.shadowMap.type = T.PCFShadowMap
    host.append(r.domElement)
    const scene = new T.Scene(),
        cam = new T.PerspectiveCamera(32, 1, 0.01, 4000),
        controls = new OrbitControls(cam, r.domElement)
    controls.maxPolarAngle = Math.PI * 0.5
    controls.screenSpacePanning = true
    const sun = light(scene)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    const floor = new T.Mesh(new T.PlaneGeometry(2000, 2000), new T.ShadowMaterial({ opacity: 0.34 }))
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.004
    floor.receiveShadow = true
    scene.add(floor)
    const grid = new T.GridHelper(160, 160, 0x8994a4, 0x8491a3)
    grid.material.transparent = true
    grid.material.opacity = 0.24
    scene.add(grid)
    scene.fog = new T.FogExp2(0x282e37, 0.046)
    let model: ReturnType<typeof build>,
        span = 1
    function draw() {
        r.render(scene, cam)
        const rot = new T.Quaternion().copy(cam.quaternion).invert()
        ;[
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
        ].forEach((v, i) => {
            const p = new T.Vector3(...v).applyQuaternion(rot),
                el = axis.children[i] as HTMLElement
            el.style.transform = "translate(" + p.x * 30 + "px," + -p.y * 30 + "px)"
            el.style.setProperty("--angle", Math.atan2(p.y, -p.x) + "rad")
            el.style.setProperty("--len", Math.hypot(p.x, p.y) * 30 + "px")
        })
    }
    function fit(view = "Perspective") {
        if (!model) return
        const b = model.geometry.boundingBox!,
            c = b.getCenter(new T.Vector3())
        const dir = new T.Vector3(...({ Front: [0, 0.08, 1], Right: [1, 0.08, 0], Top: [0, 1, 0.001] }[view] ?? [0.64, 0.46, 1])).normalize()
        cam.position.copy(c).addScaledVector(dir, span * 4)
        cam.lookAt(c)
        cam.updateMatrixWorld()
        const size = b.clone().applyMatrix4(cam.matrixWorldInverse).getSize(new T.Vector3())
        const dist = Math.max(size.y / 0.73, size.x / (cam.aspect * 0.86)) / (2 * Math.tan((cam.fov * Math.PI) / 360))
        controls.target.copy(c)
        cam.position.copy(c).addScaledVector(dir, dist)
        controls.minDistance = span * 0.28
        controls.maxDistance = span * 10
        controls.update()
        draw()
    }
    const obs = new ResizeObserver(() => {
        const w = host.clientWidth,
            h = host.clientHeight
        if (!w || !h) return
        r.setSize(w, h)
        cam.aspect = w / h
        cam.updateProjectionMatrix()
        fit()
    })
    obs.observe(host)
    const marker = new T.Mesh(new T.SphereGeometry(1, 12, 8), new T.MeshBasicMaterial({ color: 0xbafa62, depthTest: false }))
    marker.visible = false
    marker.renderOrder = 10
    scene.add(marker)
    controls.addEventListener("change", draw)
    function clear() {
        if (model) {
            scene.remove(model)
            model.geometry.dispose()
            model.material.dispose()
        }
    }
    return {
        fit,
        draw,
        controls,
        grid,
        r,
        cam,
        mark(p?: number[]) {
            marker.visible = !!p
            if (p) {
                marker.position.fromArray(p)
                marker.scale.setScalar(span * 0.015)
            }
            draw()
        },
        pick(e: MouseEvent) {
            const rect = r.domElement.getBoundingClientRect(),
                ray = new T.Raycaster()
            ray.setFromCamera(new T.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2), cam)
            const hit = ray.intersectObject(model)[0]
            if (!hit?.face) return
            return [hit.face.a, hit.face.b, hit.face.c]
                .map((i) => new T.Vector3().fromBufferAttribute(model.geometry.attributes.position, i))
                .sort((a, b) => a.distanceTo(hit.point) - b.distanceTo(hit.point))[0]
                .toArray()
        },
        set(a: Asset, reset: boolean, wire: boolean) {
            clear()
            model = build(a)
            model.material.wireframe = wire
            scene.add(model)
            span = Math.max(...model.geometry.boundingBox!.getSize(new T.Vector3()).toArray())
            grid.scale.setScalar(span / 5)
            ;(scene.fog as T.FogExp2).density = 0.087 / span
            sun.position.set(4, 8, 4).multiplyScalar(span)
            Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, far: span * 16 })
            sun.shadow.camera.updateProjectionMatrix()
            sun.shadow.normalBias = 0.002 * span
            if (reset) fit()
            else draw()
        },
        wire(on: boolean) {
            model.material.wireframe = on
            draw()
        },
        dispose() {
            marker.geometry.dispose()
            marker.material.dispose()
            obs.disconnect()
            controls.dispose()
            clear()
            grid.dispose()
            floor.geometry.dispose()
            floor.material.dispose()
            sun.shadow.dispose()
            r.dispose()
            r.domElement.remove()
        },
    }
}
/**
 * One PNG with several models in a grid, same camera direction and lighting for all cells.
 * normalize=false keeps the physical scale (largest model fills its cell, others smaller).
 */
export function contactSheet(items: { asset: Asset; label: string; lod?: number }[], view = "angle", cell = 256, cols = 4, normalize = true) {
    const rows = Math.ceil(items.length / cols)
    const canvas = document.createElement("canvas")
    canvas.width = cols * cell
    canvas.height = rows * (cell + 24)
    const ctx = canvas.getContext("2d")!
    ctx.fillStyle = "#1b1d22"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const spans = items.map((it) => {
        const m = build(it.asset)
        const s = Math.max(...m.geometry.boundingBox!.getSize(new T.Vector3()).toArray())
        dispose(m)
        return s
    })
    const largest = Math.max(...spans)
    items.forEach((it, i) => {
        preview(it.asset, view, cell, it.lod ?? 0)
        const k = normalize ? 1 : spans[i] / largest
        const x = (i % cols) * cell,
            y = Math.floor(i / cols) * (cell + 24)
        const size = cell * k
        // preview() leaves the frame in the shared renderer (preserveDrawingBuffer), so it can be copied directly.
        ctx.drawImage(small.domElement, x + (cell - size) / 2, y + (cell - size), size, size)
        ctx.fillStyle = "#c9ced6"
        ctx.font = "12px Inter, sans-serif"
        ctx.fillText(it.label.slice(0, Math.floor(cell / 7)), x + 8, y + cell + 16)
    })
    return canvas.toDataURL("image/png")
}

/**
 * Labeled contact sheet for assets_sheet: one row per asset, one column per view, same studio light and materials
 * as preview(). Reference rows get an accent label. Same physical scale across the sheet unless normalize is set.
 */
export function labeledSheet(
    items: { asset: Asset; label: string; sub?: string; lod?: number; reference?: boolean }[],
    views: string[] = ["angle"],
    cell = 224,
    normalize = false
) {
    const head = 22,
        foot = 34
    const canvas = document.createElement("canvas")
    canvas.width = views.length * cell
    canvas.height = head + items.length * (cell + foot)
    const ctx = canvas.getContext("2d")!
    ctx.fillStyle = "#1b1d22"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.font = "11px Inter, sans-serif"
    ctx.fillStyle = "#8a919c"
    views.forEach((v, c) => ctx.fillText(v.toUpperCase(), c * cell + 8, 15))
    const spans = items.map((it) => {
        const m = build(it.asset)
        const s = Math.max(...m.geometry.boundingBox!.getSize(new T.Vector3()).toArray())
        dispose(m)
        return s
    })
    const largest = Math.max(...spans)
    items.forEach((it, r) => {
        const y = head + r * (cell + foot)
        if (it.reference) {
            ctx.fillStyle = "#2a2f22"
            ctx.fillRect(0, y, canvas.width, cell + foot)
        }
        const k = normalize ? 1 : Math.max(0.12, spans[r] / largest)
        views.forEach((v, c) => {
            preview(it.asset, v, cell, it.lod ?? 0)
            const size = cell * k
            ctx.drawImage(small.domElement, c * cell + (cell - size) / 2, y + (cell - size), size, size)
        })
        ctx.font = "12px Inter, sans-serif"
        ctx.fillStyle = it.reference ? "#c8f169" : "#e3e6ea"
        ctx.fillText(((it.reference ? "REF · " : "") + it.label).slice(0, Math.floor((canvas.width - 16) / 7)), 8, y + cell + 15)
        if (it.sub) {
            ctx.font = "10px ui-monospace, monospace"
            ctx.fillStyle = "#8a919c"
            ctx.fillText(it.sub.slice(0, Math.floor((canvas.width - 16) / 6)), 8, y + cell + 28)
        }
    })
    return canvas.toDataURL("image/png")
}

const DIFF_VIEWS: Record<string, [number, number, number]> = {
    angle: [0.62, 0.47, 1],
    back: [-0.62, 0.47, -1],
    front: [0, 0.01, 1],
    side: [1, 0.01, 0],
    top: [0, 1, 0.001],
}
/** Mesh placed in recipe space, so before and after share one coordinate frame even when the bounds move. */
function inRecipeSpace(a: Asset) {
    const m = build(a)
    const f = m.userData.frame as number[] | undefined
    if (f) {
        m.applyMatrix4(new T.Matrix4().fromArray(f).invert())
        m.updateMatrixWorld(true)
    }
    return m
}
function pixels(scene: T.Scene, camera: T.Camera, res: number) {
    small.setSize(res, res)
    small.render(scene, camera)
    const c = document.createElement("canvas")
    c.width = c.height = res
    const ctx = c.getContext("2d")!
    ctx.drawImage(small.domElement, 0, 0)
    return { canvas: c, data: ctx.getImageData(0, 0, res, res).data }
}
/**
 * Visual difference of two recipes for agents. Both are rendered with the studio light from the same cameras, framed
 * on their common bounds. Per view: share of changed pixels and the changed box. The PNG shows only the changed
 * region of the most changed views (before | after | changes in red), so an agent looks at what moved, not at
 * everything again. Returns png null when nothing visible changed.
 */
export function visualDiff(before: Asset, after: Asset, views: string[] = ["angle", "back", "front", "top"], res = 256, top = 2) {
    small ??= new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
    const a = inRecipeSpace(before),
        b = inRecipeSpace(after)
    const box = new T.Box3().setFromObject(a).union(new T.Box3().setFromObject(b))
    const center = box.getCenter(new T.Vector3())
    const results: { view: string; ratio: number; bbox: [number, number, number, number] | null; shots?: [HTMLCanvasElement, HTMLCanvasElement, Uint8Array] }[] = []
    for (const view of views) {
        const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 2000)
        camera.position
            .set(...(DIFF_VIEWS[view] ?? DIFF_VIEWS.angle))
            .normalize()
            .multiplyScalar(500)
            .add(center)
        camera.lookAt(center)
        camera.updateMatrixWorld()
        const size = box.clone().applyMatrix4(camera.matrixWorldInverse).getSize(new T.Vector3())
        camera.zoom = 1.84 / Math.max(size.x, size.y)
        camera.updateProjectionMatrix()
        const shot = (m: T.Mesh) => {
            const scene = new T.Scene()
            light(scene)
            scene.add(m)
            const p = pixels(scene, camera, res)
            scene.remove(m)
            return p
        }
        const pa = shot(a),
            pb = shot(b)
        const mask = new Uint8Array(res * res)
        let changed = 0,
            covered = 0,
            x0 = res,
            y0 = res,
            x1 = -1,
            y1 = -1
        for (let i = 0; i < res * res; i++) {
            const k = i * 4
            if (pa.data[k + 3] > 8 || pb.data[k + 3] > 8) covered++
            const d = Math.max(Math.abs(pa.data[k] - pb.data[k]), Math.abs(pa.data[k + 1] - pb.data[k + 1]), Math.abs(pa.data[k + 2] - pb.data[k + 2]), Math.abs(pa.data[k + 3] - pb.data[k + 3]))
            if (d > 28) {
                mask[i] = 1
                changed++
                const x = i % res,
                    y = (i / res) | 0
                if (x < x0) x0 = x
                if (y < y0) y0 = y
                if (x > x1) x1 = x
                if (y > y1) y1 = y
            }
        }
        // Ratio of the model's silhouette that changed; anti-aliasing noise below 0.2 % counts as unchanged.
        const ratio = covered ? changed / covered : 0
        results.push({ view, ratio: +ratio.toFixed(4), bbox: ratio > 0.002 ? [x0, y0, x1 - x0 + 1, y1 - y0 + 1] : null, shots: ratio > 0.002 ? [pa.canvas, pb.canvas, mask] : undefined })
    }
    dispose(a)
    dispose(b)
    const shown = results.filter((r) => r.bbox).sort((x, y) => y.ratio - x.ratio).slice(0, top)
    let png: string | null = null
    if (shown.length) {
        const cell = 192,
            head = 18
        const canvas = document.createElement("canvas")
        canvas.width = cell * 3
        canvas.height = shown.length * (cell + head)
        const ctx = canvas.getContext("2d")!
        ctx.fillStyle = "#1b1d22"
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        shown.forEach((r, row) => {
            const [bx, by, bw, bh] = r.bbox!
            // Square crop around the change with a margin, at least a quarter of the frame for context.
            const side = Math.min(res, Math.max(res / 4, bw, bh) * 1.35)
            const cx = Math.min(Math.max(bx + bw / 2 - side / 2, 0), res - side),
                cy = Math.min(Math.max(by + bh / 2 - side / 2, 0), res - side)
            const [ca, cb, mask] = r.shots!
            const overlay = document.createElement("canvas")
            overlay.width = overlay.height = res
            const o = overlay.getContext("2d")!
            o.globalAlpha = 0.35
            o.drawImage(cb, 0, 0)
            o.globalAlpha = 1
            const img = o.getImageData(0, 0, res, res)
            for (let i = 0; i < mask.length; i++)
                if (mask[i]) {
                    img.data[i * 4] = 255
                    img.data[i * 4 + 1] = 64
                    img.data[i * 4 + 2] = 64
                    img.data[i * 4 + 3] = 255
                }
            o.putImageData(img, 0, 0)
            const y = row * (cell + head)
            ;[ca, cb, overlay].forEach((src, col) => ctx.drawImage(src, cx, cy, side, side, col * cell, y + head, cell, cell))
            ctx.fillStyle = "#c9ced6"
            ctx.font = "11px Inter, sans-serif"
            ctx.fillText(r.view.toUpperCase() + " · before | after | changed " + (r.ratio * 100).toFixed(1) + " %", 6, y + 13)
        })
        png = canvas.toDataURL("image/png")
    }
    return { views: results.map((r) => ({ view: r.view, ratio: r.ratio, bbox: r.bbox })), png }
}
