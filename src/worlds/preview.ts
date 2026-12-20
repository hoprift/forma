/**
 * Headless world previews for agents (world_preview) and the export: renders several views of a world with the
 * scene environment presets and composes them into one labelled contact sheet.
 *
 * Views:
 *   iso_ne, iso_nw, iso_se, iso_sw   perspective 3/4 views from the corners
 *   top                              orthographic top view with roofs
 *   plan:<level>                     orthographic floor plan: storeys above hidden, ceilings and roofs removed
 *   eye                              eye height at the first spawn marker, looking along its yaw
 *   room:<id>                        cut-away view into one room from above its corner
 *   collision                        3/4 view with collider wireframes over a ghosted world
 *   overview                         high oblique view over a whole terrain
 * Worlds with terrain render it with roads, water and vegetation (blobs: the tile blobs the terrain references).
 */
import {particles,weatherPoints} from "./weather"
import * as T from "three"
import type { Entry } from "../../catalog"
import { ready } from "../../quality"
import { SceneContent, EnvironmentRig } from "../scenes/engine"
import { compile } from "./kit"
import { applyLevels, buildEditableMeshes, buildWorldLights, buildColliders, buildMarkers, buildSolids, disposeObject, propsScene } from "./mesh"
import { parseWorld, type World } from "./schema"
import { TerrainScene } from "../terrain/scene"
import { TileStore } from "../terrain/tiles"

export type WorldPreviewOptions = {
    focus?: { min: number[]; max: number[] }
    pins?: number[][]
    eyeHeight?: number
    views?: string[]
    portrait?: boolean
    cell?: number
    cols?: number
    markers?: boolean
    region?: { min: [number, number]; max: [number, number] }
    blobs?: Record<string, string>
}
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
export const DEFAULT_VIEWS = ["iso_se", "iso_nw", "top", "plan:0", "eye"]
let renderer: T.WebGLRenderer | undefined

export async function worldPreview(
    worldInput: unknown,
    entries: Entry[],
    approvals: Record<string, number>,
    opts: WorldPreviewOptions = {}
): Promise<string> {
    await ready
    const w: World = parseWorld(worldInput)
    const views = (opts.views?.length ? opts.views : DEFAULT_VIEWS).slice(0, 16)
    const cell = Math.max(128, Math.min(1024, Math.round(opts.cell ?? 480)))
    const cols = Math.max(1, Math.min(views.length, opts.cols ?? Math.min(3, views.length)))
    const rows = Math.ceil(views.length / cols)
    const ch = Math.round(cell * (opts.portrait ? 16 / 9 : 0.75))
    renderer ??= new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(1)
    renderer.setSize(cell, ch, false)
    renderer.toneMapping = T.ACESFilmicToneMapping
    const three = new T.Scene()
    const props = new SceneContent()
    three.add(props.root)
    props.sync(propsScene(w), { entries, approved: (id) => approvals[id] })
    const c = compile(w, { ground: true, boundsOf: (p) => (p.ref ? props.boundsOf(p.ref) : undefined) })
    const geo = buildSolids(w, c, { shadows: w.environment.shadows !== "off" })
    geo.add(buildEditableMeshes(w), buildWorldLights(w, { shadows: w.environment.shadows !== "off" }))
    three.add(geo)
    const markers = opts.markers === false ? undefined : buildMarkers(w, w.settings.player.height)
    if (markers) three.add(markers)
    const colliders = views.includes("collision") ? buildColliders(c) : undefined
    let terrain: TerrainScene | undefined
    if (w.terrain) {
        const store = new TileStore()
        for (const [h, data] of Object.entries(opts.blobs ?? {})) store.putBytes(h, b64(data))
        terrain = new TerrainScene(store)
        terrain.setWorld(w, { entries, approved: (id) => approvals[id] })
        three.add(terrain.root)
    }
    const effects=particles(w.atmosphere)
    for(const points of effects)three.add(points)
    const weather=w.atmosphere?.weather
    const rain=weather==="snow" || weather==="rain" ? weatherPoints(weather,w.atmosphere!.wind) : undefined
    if(rain) three.add(rain)
    const env = new EnvironmentRig(three, renderer)
    env.ground.visible = false
    const box = new T.Box3().setFromObject(geo)
    // Frame the content without the ground slab.
    const content = new T.Box3()
    geo.traverse((o) => {
        const m = o as T.Mesh
        if (m.isMesh && !m.name.includes("_grass") && !m.name.includes("_sand")) content.union(new T.Box3().setFromObject(m))
    })
    props.root.updateMatrixWorld(true)
    content.union(props.bounds())
    if (terrain) content.union(terrain.bounds())
    if (opts.region)
        content.set(
            new T.Vector3(opts.region.min[0], 0, opts.region.min[1]),
            new T.Vector3(opts.region.max[0], Math.max(3, content.max.y), opts.region.max[1])
        )
    if (opts.focus) content.set(new T.Vector3().fromArray(opts.focus.min), new T.Vector3().fromArray(opts.focus.max))
    if (content.isEmpty()) content.copy(box.isEmpty() ? new T.Box3(new T.Vector3(-10, 0, -10), new T.Vector3(10, 4, 10)) : box)
    renderer.toneMappingExposure = 1
    env.apply(w.environment, content)
    if (w.environment.background) three.background = new T.Color(w.environment.background)
    if (three.fog && w.environment.fogColor) three.fog.color.set(w.environment.fogColor)
    env.hemi.visible = env.sun.visible = env.fill.visible = w.environment.presetLights !== false
    renderer.toneMappingExposure = w.environment.exposure ?? renderer.toneMappingExposure
    const canvas = document.createElement("canvas")
    canvas.width = cols * cell
    canvas.height = rows * ch
    const ctx = canvas.getContext("2d")!
    ctx.fillStyle = "#1b1d22"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const center = content.getCenter(new T.Vector3())
    const size = content.getSize(new T.Vector3())
    const radius = Math.max(4, size.length() / 2)
    const aspect = cell / ch
    const baseFog = three.fog instanceof T.FogExp2 ? three.fog.density : 0
    try {
        for (let i = 0; i < views.length; i++) {
            const v = views[i]
            let label = v
            let camera: T.Camera
            applyLevels(geo, {})
            if (colliders) colliders.removeFromParent()
            if (v === "overview") {
                const cam = new T.PerspectiveCamera(45, aspect, 0.5, 20000)
                cam.position.copy(center).add(new T.Vector3(0.15, 0.9, 1).normalize().multiplyScalar(radius * 1.9))
                cam.lookAt(center)
                camera = cam
            } else if (v.startsWith("iso") || v === "collision") {
                const dir = { iso_ne: [1, 0.75, -1], iso_nw: [-1, 0.75, -1], iso_se: [1, 0.75, 1], iso_sw: [-1, 0.75, 1], collision: [1, 0.8, 1] }[
                    v as "iso_ne"
                ] ?? [1, 0.75, 1]
                const cam = new T.PerspectiveCamera(40, aspect, 0.1, 20000)
                cam.position.copy(center).add(new T.Vector3(...dir).normalize().multiplyScalar(radius / Math.sin((20 * Math.PI) / 180)))
                cam.lookAt(center)
                camera = cam
                if (v === "collision" && colliders) {
                    three.add(colliders)
                    label = opts.focus ? "collision" : "collision (" + c.colliders.length + ")"
                }
            } else if (v === "top" || v.startsWith("plan")) {
                const level = v.startsWith("plan") ? Number(v.split(":")[1] ?? 0) : undefined
                if (level !== undefined) applyLevels(geo, { cut: level })
                const half = Math.max(size.x / aspect, size.z) / 2 + 1.5
                const cam = new T.OrthographicCamera(-half * aspect, half * aspect, half, -half, 0.1, 20000)
                cam.position.set(center.x, content.max.y + 50, center.z + 0.001)
                cam.up.set(0, 0, -1)
                cam.lookAt(center.x, 0, center.z)
                camera = cam
                if (level !== undefined) label = "plan level " + level
            } else if (v === "player") {
                const cam = new T.PerspectiveCamera(70, aspect, 0.05, 6000)
                cam.position.set(center.x, content.min.y + (opts.eyeHeight ?? w.settings.player.eye), content.max.z + Math.max(2, size.x * 0.5))
                cam.lookAt(center)
                camera = cam
            } else if (v === "eye") {
                const s = w.markers.find((m) => m.kind === "spawn")
                const cam = new T.PerspectiveCamera(70, aspect, 0.05, 6000)
                if (s) {
                    const eye = new T.Vector3(s.position[0], s.position[1] + w.settings.player.eye, s.position[2])
                    cam.position.copy(eye)
                    cam.lookAt(eye.clone().add(new T.Vector3(Math.sin(s.yaw), -0.05, Math.cos(s.yaw))))
                    if (markers) markers.visible = false
                    label = "eye @ " + s.id
                } else {
                    cam.position.set(center.x, 1.65, content.max.z + 6)
                    cam.lookAt(center.x, 1.6, center.z)
                    label = "eye (no spawn)"
                }
                camera = cam
            } else if (v.startsWith("room:")) {
                const r = w.rooms.find((x) => x.id === v.slice(5))
                if (!r) throw Error("Unknown room " + v.slice(5))
                applyLevels(geo, { cut: r.level })
                const rc = new T.Vector3(r.min[0] + r.size[0] / 2, r.y + 0.8, r.min[1] + r.size[1] / 2)
                const span = Math.max(r.size[0], r.size[1])
                const cam = new T.PerspectiveCamera(50, aspect, 0.05, 2000)
                cam.position.copy(rc).add(new T.Vector3(0.7, 1.25, 0.9).normalize().multiplyScalar(span * 1.25 + 2))
                cam.lookAt(rc)
                camera = cam
                label = "room " + r.id + " (" + r.fn + ")"
            } else throw Error("Unknown view " + v + ". Views: iso_ne iso_nw iso_se iso_sw top plan:<level> eye room:<id> collision overview")
            ;(camera as T.PerspectiveCamera).updateProjectionMatrix?.()
            camera.updateMatrixWorld()
            // Landscape views from far away: cap the exponential fog by the camera distance so the terrain stays visible.
            if (three.fog instanceof T.FogExp2 && (terrain || weather))
                three.fog.density = Math.min(baseFog, 0.45 / Math.max(1, camera.position.distanceTo(center)))
            props.update(camera)
            if (terrain) for (let k = 0; k < 64 && (k === 0 || terrain.pending); k++) terrain.update(camera, 0)
            if(rain){
                rain.visible=camera instanceof T.PerspectiveCamera
                rain.position.copy(camera.position)
            }
            renderer.render(three, camera)
            if (markers) markers.visible = opts.markers !== false
            const x = (i % cols) * cell,
                y = Math.floor(i / cols) * ch
            ctx.drawImage(renderer.domElement, x, y)
            ctx.fillStyle = "rgba(15,17,21,0.72)"
            ctx.font = "600 13px Inter, system-ui, sans-serif"
            const tw = ctx.measureText(label).width
            ctx.fillRect(x + 6, y + 6, tw + 42, 22)
            ctx.fillStyle = "#e8ebef"
            ctx.fillText(i + 1 + " · " + label, x + 13, y + 22)
            opts.pins?.forEach((point, j) => {
                const p = new T.Vector3().fromArray(point).project(camera)
                if (Math.abs(p.x) > 0.93 || Math.abs(p.y) > 0.9 || Math.abs(p.z) > 1) return
                const px = x + ((1 + p.x) * cell) / 2,
                    py = y + ((1 - p.y) * ch) / 2
                ctx.beginPath()
                ctx.arc(px, py, 10, 0, Math.PI * 2)
                ctx.fillStyle = "#b91c1c"
                ctx.fill()
                ctx.fillStyle = "white"
                ctx.fillText(String(j + 1), px - ctx.measureText(String(j + 1)).width / 2, py + 5)
            })
        }
        return canvas.toDataURL("image/png")
    } finally {
        for(const points of effects){points.geometry.dispose();points.material.dispose()}
        rain?.geometry.dispose()
        rain?.material.dispose()
        env.dispose()
        props.dispose()
        terrain?.dispose()
        disposeObject(geo)
        if (markers) disposeObject(markers)
        if (colliders) disposeObject(colliders)
        renderer.renderLists.dispose()
    }
}
