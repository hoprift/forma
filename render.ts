import * as T from "three"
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
