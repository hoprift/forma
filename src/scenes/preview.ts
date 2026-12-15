/**
 * Offscreen scene render for the headless /render page (scene_preview op) and the ZIP export.
 * Same content pipeline (SceneContent) and environment presets as the editor viewport.
 */
import * as T from "three"
import type { Entry } from "../../catalog"
import { ready } from "../../quality"
import { SceneContent, EnvironmentRig } from "./engine"
import { parseScene, type Camera } from "./schema"

export type PreviewCamera = Partial<Pick<Camera, "type" | "fov" | "zoom">> & Pick<Camera, "position" | "target">
export type PreviewOptions = {
    /** Saved camera ID or name, or an explicit camera. Default: frame all content from a 3/4 view. */
    camera?: string | PreviewCamera
    width?: number
    height?: number
}
let renderer: T.WebGLRenderer | undefined

/**
 * Render a scene to a PNG data URL.
 * approvals maps asset ID -> approved revision (plain object so it can cross page.evaluate).
 */
export async function scenePreview(sceneInput: unknown, entries: Entry[], approvals: Record<string, number>, opts: PreviewOptions = {}): Promise<string> {
    await ready
    const scene = parseScene(sceneInput)
    const width = Math.max(16, Math.min(4096, Math.round(opts.width ?? 1280))),
        height = Math.max(16, Math.min(4096, Math.round(opts.height ?? 720)))
    renderer ??= new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(1)
    renderer.setSize(width, height, false)
    const three = new T.Scene()
    const content = new SceneContent()
    const env = new EnvironmentRig(three, renderer)
    three.add(content.root)
    try {
        content.sync(scene, { entries, approved: (id) => approvals[id] })
        env.apply(scene.environment, content.bounds())
        const saved =
            typeof opts.camera === "string" ? scene.cameras.find((c) => c.id === opts.camera || c.name.toLowerCase() === (opts.camera as string).toLowerCase()) : opts.camera
        if (typeof opts.camera === "string" && !saved) throw Error("Unknown camera " + opts.camera + ". Saved: " + (scene.cameras.map((c) => c.name).join(", ") || "none"))
        let camera: T.PerspectiveCamera | T.OrthographicCamera
        const aspect = width / height
        if (saved) {
            const fov = saved.fov ?? 50
            if (saved.type === "orthographic") {
                const dist = new T.Vector3(...saved.position).distanceTo(new T.Vector3(...saved.target))
                const half = Math.max(0.5, dist * Math.tan((fov * Math.PI) / 360))
                camera = new T.OrthographicCamera(-half * aspect, half * aspect, half, -half, -3000, 6000)
                camera.zoom = saved.zoom ?? 1
            } else camera = new T.PerspectiveCamera(fov, aspect, 0.1, 6000)
            camera.position.set(...saved.position)
            camera.lookAt(new T.Vector3(...saved.target))
        } else {
            camera = new T.PerspectiveCamera(45, aspect, 0.1, 6000)
            const box = content.bounds()
            if (box.isEmpty()) box.set(new T.Vector3(-10, 0, -10), new T.Vector3(10, 4, 10))
            const c = box.getCenter(new T.Vector3()),
                r = Math.max(1, box.getSize(new T.Vector3()).length() / 2)
            camera.position.copy(c).add(new T.Vector3(0.62, 0.5, 0.82).normalize().multiplyScalar(r / Math.sin((45 * Math.PI) / 360)))
            camera.lookAt(c)
        }
        camera.updateProjectionMatrix()
        camera.updateMatrixWorld()
        content.update(camera)
        renderer.render(three, camera)
        return renderer.domElement.toDataURL("image/png")
    } finally {
        env.dispose()
        content.dispose()
        renderer.renderLists.dispose()
    }
}
