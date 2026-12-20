/**
 * Everything a world's terrain shows in three.js: LOD chunks, roads and bridges, water, vegetation (instanced library
 * assets through SceneContent) and the analysis overlays (height, slope, walkability, materials, LOD levels, contour
 * lines, wireframe, chunk borders, collision). Used by the World workspace viewport, the render page (previews) and
 * the GLB export. setWorld() updates incrementally: only chunks inside changed rectangles are rebuilt.
 */
import * as T from "three"
import type { Entry } from "../../catalog"
import { SceneContent } from "../scenes/engine"
import { parseScene, SCENE_FORMAT, type Scene } from "../scenes/schema"
import { textureLayers } from "./textures"
import { terrainTextures, TerrainChunks, materialColor, linearColor } from "../../forma-terrain.js"
import { TerrainState, type Dirty } from "./compose"
import { buildRoads, buildWater, waterMaterial } from "./meshes"
import { foliageScene } from "./foliage"
import type { TileStore } from "./tiles"
import type { Rect } from "./shapes"
import type { World } from "../worlds/schema"

export const OVERLAYS = ["none", "height", "slope", "walk", "materials", "lod", "collision"] as const
export type Overlay = (typeof OVERLAYS)[number]
export type TerrainView = { overlay: Overlay; contours: number; wireframe: boolean; bounds: boolean; foliage: boolean; water: boolean; slopeLimit: number }
export const DEFAULT_TERRAIN_VIEW: TerrainView = { overlay: "none", contours: 0, wireframe: false, bounds: false, foliage: true, water: true, slopeLimit: 40 }
type Library = { entries: Entry[]; approved: (id: string) => number | undefined }

const LOD_COLORS = [0x3fb950, 0x58a6ff, 0xd29922, 0xdb6d28, 0xf85149, 0xa371f7]
const json = JSON.stringify

export class TerrainScene {
    readonly root = new T.Group()
    readonly state: TerrainState
    chunks?: TerrainChunks
    readonly foliage = new SceneContent()
    private roads?: T.Group
    private water?: T.Group
    private waterMat?: T.MeshStandardMaterial
    private boundsHelper?: T.Group
    private material: T.MeshStandardMaterial
    private contourUniform = { value: 0 }
    private lodMats = LOD_COLORS.map((c) => new T.MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true }))
    private textureKey = ""
    private releaseTextures?: () => void
    private updateTextures() {
        if (!this.chunks) return
        const t = this.state.terrain
        const active = t.style === "smooth" && this.view.overlay === "none" && t.materials.some((m) => m.texture)
        const key = active ? json(t.materials.map((m) => [m.texture, m.scale])) : ""
        if (key === this.textureKey) return
        this.releaseTextures?.()
        const layers = active ? textureLayers(t.materials, this.state.store) : []
        this.textureKey = key
        this.releaseTextures = layers.length ? terrainTextures(this.material, layers) : undefined
        Object.assign(this.chunks.opts, { textures: layers })
        for (const chunk of this.chunks.chunks.values()) chunk.dirty = true
    }
    private keys = { roads: "", water: "", foliage: "", palette: "", style: "" }
    private view: TerrainView = { ...DEFAULT_TERRAIN_VIEW }
    private world?: World
    private library?: Library
    instances = 0
    /** Last update time of the foliage derivation (ms). */
    timings: Record<string, number> = {}
    // Edits can compose several times before React delivers the document to the viewport.
    private changes: Dirty = { all: false, heights: [], materials: [] }
    constructor(store: TileStore) {
        this.state = new TerrainState(store, (d) => {
            this.changes.all ||= d.all
            this.changes.heights.push(...d.heights)
            this.changes.materials.push(...d.materials)
        })
        this.root.name = "Terrain scene"
        this.foliage.root.name = "Vegetation"
        this.root.add(this.foliage.root)
        this.material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true })
        this.material.name = "terrain"
        // Contour lines in the fragment shader (crisp at every LOD): uniform uContour = interval in metres, 0 = off.
        const uniforms = { uContour: this.contourUniform }
        this.material.onBeforeCompile = (sh) => {
            Object.assign(sh.uniforms, uniforms)
            sh.vertexShader = sh.vertexShader
                .replace("#include <common>", "#include <common>\nvarying float vWorldY;")
                .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWorldY = (modelMatrix * vec4(transformed, 1.0)).y;")
            sh.fragmentShader = sh.fragmentShader
                .replace("#include <common>", "#include <common>\nvarying float vWorldY;\nuniform float uContour;")
                .replace(
                    "#include <dithering_fragment>",
                    "#include <dithering_fragment>\nif (uContour > 0.0) { float f = vWorldY / uContour; float l = 1.0 - smoothstep(0.0, fwidth(f) * 1.2, abs(fract(f + 0.5) - 0.5)); float fm = f / 5.0; float lm = 1.0 - smoothstep(0.0, fwidth(fm) * 1.8, abs(fract(fm + 0.5) - 0.5)); gl_FragColor.rgb *= 1.0 - 0.45 * max(l, lm); }"
                )
        }
        this.material.customProgramCacheKey = () => "forma-terrain"
    }
    get terrain() {
        return this.world?.terrain
    }
    /** Load or update a world. Returns what changed (undefined if the world has no terrain). */
    setWorld(w: World, library: Library, opts: { foliage?: boolean } = {}): Dirty | undefined {
        this.world = w
        this.library = library
        const t = w.terrain
        if (!t) {
            this.clear()
            return undefined
        }
        this.state.update(w)
        const d = this.changes
        this.changes = { all: false, heights: [], materials: [] }
        const palette = json(t.materials.map((m) => m.color))
        if (d.all || !this.chunks || this.chunks.size !== t.chunk) {
            this.chunks?.dispose()
            if (this.chunks) this.chunks.root.removeFromParent()
            this.textureKey = "reset"
            this.chunks = new TerrainChunks(this.state.data, { chunk: t.chunk, style: t.style, lodDistances: t.lod.distances, viewDistance: t.lod.view, material: this.material, shadows: true })
            this.material.flatShading = t.style !== "smooth"
            this.material.needsUpdate = true
            this.root.add(this.chunks.root)
            this.keys.palette = palette
            this.keys.style = t.style
            this.applyColor()
        } else {
            Object.assign(this.chunks.opts, { lodDistances: t.lod.distances, viewDistance: t.lod.view })
            this.state.data.palette = t.materials
            if (palette !== this.keys.palette) {
                this.keys.palette = palette
                this.applyColor()
            }
            if (t.style !== this.keys.style) {
                this.keys.style = t.style
                this.chunks.setStyle(t.style)
            }
            for (const r of [...d.heights, ...d.materials]) this.chunks.markDirty(r.x0, r.z0, r.x1, r.z1)
        }
        this.rebuildRoads(d)
        this.rebuildWater(d)
        if (opts.foliage !== false) this.syncFoliage(d)
        this.applyView()
        return d
    }
    /** Live edits during a stroke: heights in rect changed in the state arrays; rebuild those chunks only. */
    patched(r: Rect) {
        this.chunks?.markDirty(r.x0, r.z0, r.x1, r.z1)
    }
    private rebuildRoads(d: Dirty) {
        const t = this.state.terrain
        const key = json([t.roads, t.water, this.state.roads.map((p) => p.samples.length)])
        const touched = d.all || d.heights.some((r) => this.state.roads.some((p) => p.bounds.x0 <= r.x1 && r.x0 <= p.bounds.x1 && p.bounds.z0 <= r.z1 && r.z0 <= p.bounds.z1))
        if (key === this.keys.roads && !touched && this.roads) return
        this.keys.roads = key
        if (this.roads) (this.roads.removeFromParent(), disposeGroup(this.roads, [this.waterMat]))
        this.ensureWaterMat()
        this.roads = buildRoads(this.state, this.waterMat)
        this.root.add(this.roads)
    }
    private ensureWaterMat() {
        const w = this.state.terrain.water
        const key = json([w.opacity, w.reflect, w.style])
        if (!this.waterMat || this.waterMat.userData.key !== key) {
            this.waterMat?.dispose()
            this.waterMat = waterMaterial(w)
            this.waterMat.userData.key = key
        }
        const u = this.waterMat.userData.uniforms as { uWaves: { value: number }; uSpeed: { value: number } }
        u.uWaves.value = w.waves
        u.uSpeed.value = w.speed
    }
    private rebuildWater(d: Dirty) {
        const w = this.state.terrain.water
        const key = json(w)
        if (key === this.keys.water && !d.all && !d.heights.length && this.water) return
        this.keys.water = key
        if (this.water) (this.water.removeFromParent(), disposeGroup(this.water, [this.waterMat]))
        this.ensureWaterMat()
        this.water = buildWater(this.state, this.waterMat)
        this.water.visible = this.view.water
        this.root.add(this.water)
    }
    /** Vegetation and road props as instanced library assets (rederived when rules or the ground change). */
    syncFoliage(d?: Dirty) {
        if (!this.world?.terrain || !this.library) return
        const t = this.world.terrain
        const key = json([t.foliage, t.roads.map((r) => r.props), t.regions, t.water, this.world.blocks, this.world.buildings, this.world.rooms])
        if (key === this.keys.foliage && d && !d.all && !d.heights.length && !d.materials.length) return
        this.keys.foliage = key
        const t0 = performance.now()
        this.foliage.sync(this.foliageScene(), { entries: this.library.entries, approved: this.library.approved })
        this.timings.foliage = performance.now() - t0
    }
    foliageScene(): Scene {
        const sc = foliageScene(this.world!, this.state)
        this.instances = sc.instances.length
        return sc
    }
    setView(v: Partial<TerrainView>) {
        const old = this.view
        this.view = { ...old, ...v }
        if (old.overlay !== this.view.overlay || old.slopeLimit !== this.view.slopeLimit) this.applyColor()
        this.applyView()
    }
    getView() {
        return this.view
    }
    /** The editor can substitute the ocean without hiding inland lakes or rivers. */
    previewSea(replace: boolean) {
        for (const mesh of this.water?.children ?? []) if (mesh.userData.water === "sea") mesh.visible = !replace
    }
    get surfaceMaterial() {
        return this.material
    }
    private applyColor() {
        if (!this.chunks) return
        const d = this.state.data
        const v = this.view
        const s = this.state.stats(v.slopeLimit)
        const lo = s.min,
            hi = Math.max(s.max, lo + 1)
        const tan = Math.tan((v.slopeLimit * Math.PI) / 180)
        const slopeAt = (i: number, j: number) => Math.hypot((d.h(i + 1, j) - d.h(i - 1, j)) / (2 * d.cell), (d.h(i, j + 1) - d.h(i, j - 1)) / (2 * d.cell))
        const base = materialColor(d)
        const ramp = [linearColor("#203c8c"), linearColor("#3c965a"), linearColor("#c8be5a"), linearColor("#96603c"), linearColor("#fafafa")]
        const heat = (t: number, out: number[]) => {
            t = Math.min(0.9999, Math.max(0, t)) * (ramp.length - 1)
            const k = Math.floor(t),
                f = t - k
            for (let c = 0; c < 3; c++) out[c] = ramp[k][c] + (ramp[k + 1][c] - ramp[k][c]) * f
        }
        const green = linearColor("#46aa5a"),
            red = linearColor("#c8463c"),
            hole = linearColor("#101010")
        let fn: ((i: number, j: number, out: number[]) => void) | undefined
        switch (v.overlay) {
            case "height":
                fn = (i, j, out) => heat((d.h(i, j) - lo) / (hi - lo), out)
                break
            case "slope":
                fn = (i, j, out) => heat(Math.atan(slopeAt(i, j)) / (Math.PI / 3), out)
                break
            case "walk":
            case "collision":
                fn = (i, j, out) => {
                    const c = d.holes && i < d.nx - 1 && j < d.nz - 1 && d.holes[j * (d.nx - 1) + i] ? hole : slopeAt(i, j) <= tan ? green : red
                    out[0] = c[0]
                    out[1] = c[1]
                    out[2] = c[2]
                }
                break
            case "materials":
                // Flat material colours without lighting variation (palette check).
                fn = base
                break
            default:
                fn = undefined
        }
        this.chunks.setColor(fn)
        ;(this.chunks.opts as { jitter?: number }).jitter = v.overlay === "none" ? undefined : 0
    }
    private applyView() {
        this.updateTextures()
        const v = this.view
        this.contourUniform.value = v.contours
        this.material.wireframe = v.wireframe || v.overlay === "collision"
        if (this.water) this.water.visible = v.water
        this.foliage.root.visible = v.foliage && v.overlay !== "collision"
        if (this.roads) this.roads.visible = v.overlay !== "collision"
        if (this.boundsHelper) (this.boundsHelper.removeFromParent(), disposeGroup(this.boundsHelper))
        this.boundsHelper = undefined
        if (v.bounds && this.chunks) {
            const g = new T.Group()
            const mat = new T.LineBasicMaterial({ color: 0xffd33d, transparent: true, opacity: 0.6, depthTest: false })
            for (const c of this.chunks.chunks.values()) {
                const b = c.box.clone()
                b.max.y += 0.2
                const h = new T.Box3Helper(b, 0xffd33d)
                h.material = mat
                g.add(h)
            }
            g.renderOrder = 20
            this.boundsHelper = g
            this.root.add(g)
        }
    }
    /** Per frame: chunk LOD and culling, vegetation LOD, water waves. Returns render statistics. */
    update(camera: T.Camera, time = performance.now() / 1000) {
        if (!this.chunks) return undefined
        const s = this.chunks.update(camera)
        if (this.view.overlay === "lod")
            for (const c of this.chunks.chunks.values()) {
                if (!c.mesh) continue
                c.mesh.material = this.lodMats[Math.min(this.lodMats.length - 1, Math.log2(c.step) | 0)]
            }
        else for (const c of this.chunks.chunks.values()) if (c.mesh && c.mesh.material !== this.material) c.mesh.material = this.material
        const drawn = this.foliage.update(camera)
        if (this.waterMat) (this.waterMat.userData.uniforms as { uTime: { value: number } }).uTime.value = time
        return { ...s, foliage: drawn, instances: this.instances }
    }
    /** Is anything still waiting for a rebuild (call update again next frame)? */
    get pending() {
        return !!this.chunks && this.chunks.stats.pending > 0
    }
    /** Ray against the terrain heightfield (exact, independent of the displayed LOD). */
    raycast(ray: T.Ray, maxDist = 20000): { point: T.Vector3; normal: T.Vector3; distance: number } | undefined {
        if (!this.world?.terrain) return undefined
        const d = this.state.data
        const hit = d.raycast([ray.origin.x, ray.origin.y, ray.origin.z], [ray.direction.x, ray.direction.y, ray.direction.z], maxDist)
        if (!hit) return undefined
        const n = d.normalAt(hit.point[0], hit.point[2])
        return { point: new T.Vector3(...(hit.point as [number, number, number])), normal: new T.Vector3(n[0], n[1], n[2]), distance: hit.distance }
    }
    bounds(): T.Box3 {
        const b = new T.Box3()
        if (!this.chunks) return b
        for (const c of this.chunks.chunks.values()) b.union(c.box)
        return b
    }
    get geometryBytes() {
        return (this.chunks?.stats.bytes ?? 0) + this.foliage.geometryBytes
    }
    clear() {
        this.releaseTextures?.()
        this.releaseTextures = undefined
        this.textureKey = ""
        this.chunks?.dispose()
        this.chunks?.root.removeFromParent()
        this.chunks = undefined
        if (this.roads) (this.roads.removeFromParent(), disposeGroup(this.roads, [this.waterMat]))
        if (this.water) (this.water.removeFromParent(), disposeGroup(this.water, [this.waterMat]))
        if (this.boundsHelper) (this.boundsHelper.removeFromParent(), disposeGroup(this.boundsHelper))
        this.roads = this.water = this.boundsHelper = undefined
        this.foliage.sync(parseScene({ format: SCENE_FORMAT, id: "terrain_foliage", name: "Vegetation", instances: [] }), { entries: [], approved: () => undefined })
        this.keys = { roads: "", water: "", foliage: "", palette: "", style: "" }
    }
    dispose() {
        this.clear()
        this.foliage.dispose()
        this.material.dispose()
        this.waterMat?.dispose()
        for (const m of this.lodMats) m.dispose()
        this.root.removeFromParent()
    }
}
/** Dispose geometries and materials of a group (keeping shared materials). */
function disposeGroup(g: T.Object3D, keep: (T.Material | undefined)[] = []) {
    const shared = new Set(keep.filter(Boolean))
    g.traverse((o) => {
        const m = o as T.Mesh
        if (m.geometry) m.geometry.dispose()
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []
        for (const x of mats) if (!shared.has(x) && x.name !== "terrain_roads") x.dispose()
    })
}
