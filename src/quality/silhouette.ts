/**
 * Silhouette measurement with real GPU coverage: every mesh is rendered flat white on black into an offscreen
 * WebGLRenderTarget from a given camera and read back with readRenderTargetPixels.
 *
 * The camera models a game screen of SCREEN_HEIGHT px at the given vertical FOV. Only the screen region around the
 * model is rendered (camera view offset), at native screen resolution when the model is up to `size` px large,
 * otherwise uniformly downscaled to fit `size`. The returned scale says which one happened.
 */
import * as T from "three"
import { SCREEN_ASPECT, SCREEN_HEIGHT, coverage, maskFromRGBA, maskIoU } from "./lodMath"

export type SilhouetteView = { position: T.Vector3; target: T.Vector3; fov: number }
export type SilhouetteResult = {
    /** Masks per mesh, w × h, 1 = covered. */
    masks: Uint8Array[]
    w: number
    h: number
    /** Render scale relative to the reference screen (1 = native pixels). */
    scale: number
    /** Covered pixels per mesh, converted to reference screen pixels. */
    pixels: number[]
    /** Projected height of the union bounds on the reference screen, px. */
    screenHeight: number
}

export class SilhouetteProbe {
    private target: T.WebGLRenderTarget
    private material = new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide })
    private scene = new T.Scene()
    private cam = new T.PerspectiveCamera(50, SCREEN_ASPECT, 0.05, 5000)
    private buffer: Uint8Array

    constructor(
        private renderer: T.WebGLRenderer,
        private size = 384
    ) {
        this.target = new T.WebGLRenderTarget(size, size, { samples: 0, depthBuffer: true })
        this.buffer = new Uint8Array(size * size * 4)
        this.scene.overrideMaterial = this.material
        this.scene.background = null
    }

    measure(meshes: T.Mesh[], view: SilhouetteView): SilhouetteResult {
        const r = this.renderer
        const cam = this.cam
        cam.fov = view.fov
        cam.aspect = SCREEN_ASPECT
        cam.position.copy(view.position)
        cam.lookAt(view.target)
        cam.clearViewOffset()
        cam.near = 0.05
        cam.far = view.position.distanceTo(view.target) * 4 + 1000
        cam.updateProjectionMatrix()
        cam.updateMatrixWorld()
        // Union bounds of all meshes in world space, projected to the reference screen.
        const box = new T.Box3()
        for (const m of meshes) {
            m.updateMatrixWorld()
            m.geometry.computeBoundingBox()
            box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld))
        }
        const H = SCREEN_HEIGHT,
            W = H * SCREEN_ASPECT
        let x0 = Infinity,
            x1 = -Infinity,
            y0 = Infinity,
            y1 = -Infinity,
            behind = false
        const v = new T.Vector3()
        for (let i = 0; i < 8; i++) {
            v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)
            const view4 = v.clone().applyMatrix4(cam.matrixWorldInverse)
            if (view4.z > -cam.near) behind = true
            v.project(cam)
            const px = ((v.x + 1) / 2) * W,
                py = ((1 - v.y) / 2) * H
            x0 = Math.min(x0, px)
            x1 = Math.max(x1, px)
            y0 = Math.min(y0, py)
            y1 = Math.max(y1, py)
        }
        if (behind) {
            x0 = 0
            y0 = 0
            x1 = W
            y1 = H
        }
        x0 = Math.max(0, Math.floor(x0) - 2)
        y0 = Math.max(0, Math.floor(y0) - 2)
        x1 = Math.min(W, Math.ceil(x1) + 2)
        y1 = Math.min(H, Math.ceil(y1) + 2)
        const bw = Math.max(1, x1 - x0),
            bh = Math.max(1, y1 - y0)
        const scale = Math.min(1, this.size / Math.max(bw, bh))
        const w = Math.max(1, Math.min(this.size, Math.ceil(bw * scale))),
            h = Math.max(1, Math.min(this.size, Math.ceil(bh * scale)))
        cam.setViewOffset(W * scale, H * scale, x0 * scale, y0 * scale, w, h)
        cam.updateProjectionMatrix()

        const prevTarget = r.getRenderTarget(),
            prevColor = r.getClearColor(new T.Color()),
            prevAlpha = r.getClearAlpha(),
            prevScissor = r.getScissorTest()
        const rt = this.target
        rt.viewport.set(0, 0, w, h)
        rt.scissor.set(0, 0, w, h)
        rt.scissorTest = true
        const masks: Uint8Array[] = [],
            pixels: number[] = []
        r.setRenderTarget(rt)
        r.setClearColor(0x000000, 1)
        for (const m of meshes) {
            const parent = m.parent,
                visible = m.visible
            this.scene.add(m)
            m.visible = true
            r.clear()
            r.render(this.scene, cam)
            r.readRenderTargetPixels(rt, 0, 0, w, h, this.buffer)
            const mask = maskFromRGBA(this.buffer, w * h)
            masks.push(mask)
            pixels.push(Math.round(coverage(mask) / (scale * scale)))
            this.scene.remove(m)
            m.visible = visible
            if (parent) parent.add(m)
        }
        r.setRenderTarget(prevTarget)
        r.setClearColor(prevColor, prevAlpha)
        r.setScissorTest(prevScissor)
        cam.clearViewOffset()
        return { masks, w, h, scale, pixels, screenHeight: Math.round(bh) }
    }

    /** IoU of each mesh against the first one. */
    compare(meshes: T.Mesh[], view: SilhouetteView) {
        const res = this.measure(meshes, view)
        return { ...res, iou: res.masks.map((m) => maskIoU(res.masks[0], m)) }
    }

    dispose() {
        this.target.dispose()
        this.material.dispose()
    }
}
