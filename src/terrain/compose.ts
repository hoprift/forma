/**
 * Terrain composition: the layer stack of world.terrain -> heights, holes and surface materials.
 *
 * Layers are applied bottom to top, each with visibility, opacity and an optional mask:
 *   generate     parametric landscape (cached by parameters), combined by replace / add / max / min
 *   sculpt       brush deltas from tiles
 *   shapes       flatten, plateau, ramp, stamp, terrace, noise, raise, smooth (holes from hole shapes)
 *   erosion      thermal / hydraulic erosion of everything below (cached as a delta)
 *   roads        grading to road and river profiles (terrain.roads)
 *   foundations  flat pads under buildings and free rooms, entrance aprons, basement openings
 *   water        lake beds of water bodies with carve > 0
 *   paint        painted materials (no height)
 * Then: clamp to [min, max], holes, materials (auto rules by height and slope, paint layers, road surfaces).
 *
 * TerrainState keeps the composite and its caches. update() compares the new document with the previous one and
 * recomposes only the affected rectangles where it can (tiles, shapes, roads, buildings, water bodies), so a brush
 * stroke never recomputes the whole landscape. Runs in Node (ops, export), the browser and workers.
 */
import { TerrainData } from "../../forma-terrain.js"
import { generateHeights, hydraulicErosion, PRESET_DEFS, thermalErosion } from "./generate"
import { simplex, smoothstep } from "./noise"
import { roadGrade, roadProfile, rasterRoad, ROAD_DEFAULTS, type RoadProfile } from "./roads"
import { grow, maskShapeWeight, rectsOverlap, rectUnion, shapeBounds, shapeEval, shapeWeight, footprint, type Rect } from "./shapes"
import { gridOf, TILE, type Grid, type Layer, type Terrain, type Tiles, type AutoRule, MAX_VERTICES } from "./schema"
import { parseKey, tileKey, type TileStore } from "./tiles"
import { FormaError } from "../core/errors"
import type { World } from "../worlds/schema"

/** Window of vertex indices (inclusive) in terrain-local grid coordinates. */
export type Win = { i0: number; j0: number; i1: number; j1: number }
export type Dirty = { all: boolean; heights: Rect[]; materials: Rect[] }
type Footprint = { rect: Rect; y: number; apron?: Rect; basement: boolean; id: string }

const json = (v: unknown) => JSON.stringify(v ?? null)
const heightLayer = (l: Layer) => l.kind !== "paint"

export class TerrainState {
    terrain!: Terrain
    grid!: Grid
    heights!: Float32Array
    holes!: Uint8Array
    matA!: Uint8Array
    matB!: Uint8Array
    matT!: Uint8Array
    /** Road surface overlay: material index + 1 and weight per vertex. */
    roadMat!: Uint8Array
    roadW!: Uint8Array
    data!: TerrainData
    roads: RoadProfile[] = []
    footprints: Footprint[] = []
    /** Composite below each road-layer evaluation (for profiles). */
    private gens = new Map<string, { key: string; heights: Float32Array }>()
    private erosion = new Map<string, { key: string; delta: Float32Array }>()
    private world?: World
    private gridKey = ""
    private stackKey = ""
    private parts = { roads: [] as string[], foundations: "", water: "", shapes: new Map<string, string[]>(), tiles: new Map<string, Tiles>(), holes: {} as Tiles, auto: "" }
    version = 0
    timings: Record<string, number> = {}
    constructor(
        public store: TileStore,
        private onUpdate?: (dirty: Dirty) => void
    ) {}

    /** Load a world (first call composes everything). Returns what changed since the previous call. */
    update(world: World): Dirty {
        const dirty = this.compose(world)
        this.onUpdate?.(dirty)
        return dirty
    }
    private compose(world: World): Dirty {
        const t = world.terrain
        if (!t) throw new FormaError("INVALID", "World " + world.id + " has no terrain")
        const prev = this.terrain
        this.world = world
        this.terrain = t
        const grid = gridOf(t)
        if (grid.nx * grid.nz > MAX_VERTICES) throw new FormaError("INVALID", "Terrain grid " + grid.nx + " x " + grid.nz + " is too large; use a larger cell size")
        const gk = json([grid, t.min, t.max])
        const stack = json(t.layers.map((l) => ({ ...l, tiles: undefined, shapes: undefined })))
        const autoKey = json([t.auto, t.materials.map((m) => m.id), t.layers.find((l) => l.kind === "generate")?.gen?.preset])
        const full = !prev || gk !== this.gridKey || stack !== this.stackKey
        this.grid = grid
        this.version++
        if (full) {
            this.gridKey = gk
            this.stackKey = stack
            this.alloc()
            this.composeAll()
            this.remember()
            this.parts.auto = autoKey
            return { all: true, heights: [], materials: [] }
        }
        // Incremental: collect changed rectangles.
        const heights: Rect[] = []
        const materials: Rect[] = []
        const tileRect = (key: string): Rect => {
            const [tx, tz] = parseKey(key)
            const c = grid.cell
            return { x0: tx * TILE * c, z0: tz * TILE * c, x1: (tx * TILE + TILE - 1) * c, z1: (tz * TILE + TILE - 1) * c }
        }
        for (const l of t.layers) {
            const old = this.parts.tiles.get(l.id) ?? {}
            const now = l.tiles ?? {}
            for (const k of new Set([...Object.keys(old), ...Object.keys(now)])) if (old[k] !== now[k]) (l.kind === "paint" ? materials : heights).push(tileRect(k))
            if (l.kind === "shapes") {
                const oldS = this.parts.shapes.get(l.id) ?? []
                const nowS = (l.shapes ?? []).map((s) => json(s))
                const os = new Set(oldS),
                    ns = new Set(nowS)
                for (const s of oldS) if (!ns.has(s)) heights.push(shapeBounds(JSON.parse(s)))
                for (const s of nowS) if (!os.has(s)) heights.push(shapeBounds(JSON.parse(s)))
            }
        }
        const holesOld = this.parts.holes
        for (const k of new Set([...Object.keys(holesOld), ...Object.keys(t.holes)])) if (holesOld[k] !== t.holes[k]) heights.push(tileRect(k))
        const fpKey = json([world.buildings, world.rooms.filter((r) => !r.building && r.level === 0), t.foundations])
        if (fpKey !== this.parts.foundations) for (const f of [...this.footprints, ...this.computeFootprints(world)]) heights.push(grow(rectUnion(f.apron, f.rect), t.foundations.blend + 1))
        const waterKey = json(t.water.bodies)
        if (waterKey !== this.parts.water) for (const b of [...(prev?.water.bodies ?? []), ...t.water.bodies]) heights.push(polyBounds(b.points, 8))
        // Roads whose definition changed or whose ground changed get a new profile. A profile samples the terrain
        // below the roads layer along the whole road, so the recompute rectangle covers every such road completely.
        const oldJson = new Map(this.roads.map((p, i) => [p.id, this.parts.roads[i]]))
        const redo = new Set<string>()
        for (const r of t.roads) if (oldJson.get(r.id) !== json(r)) redo.add(r.id)
        for (const p of this.roads) if (!t.roads.some((r) => r.id === p.id)) redo.add(p.id)
        // A road needs a new profile only if the ground changed within its corridor (not just its bounding box).
        if (heights.length)
            for (const p of this.roads) {
                const reach = p.half + p.blend + 12
                if (heights.some((h) => rectsOverlap(h, p.bounds) && p.samples.some((s) => s.x >= h.x0 - reach && s.x <= h.x1 + reach && s.z >= h.z0 - reach && s.z <= h.z1 + reach))) redo.add(p.id)
            }
        let roadRect: Rect | undefined
        for (const p of this.roads) if (redo.has(p.id)) roadRect = rectUnion(roadRect, p.bounds)
        for (const r of t.roads) if (redo.has(r.id)) roadRect = rectUnion(roadRect, roadBoundsApprox(r))
        if (roadRect) heights.push(roadRect)
        if (fpKey !== this.parts.foundations) this.footprints = this.computeFootprints(world)
        if (autoKey !== this.parts.auto) {
            this.parts.auto = autoKey
            materials.push(this.fullRect())
        }
        if (!heights.length && !materials.length) return { all: false, heights, materials }
        const merged = mergeRects(heights)
        // The rectangle containing the changed roads goes first, so later rectangles use the new profiles.
        merged.sort((a, b) => (roadRect && rectsOverlap(b, roadRect) ? 1 : 0) - (roadRect && rectsOverlap(a, roadRect) ? 1 : 0))
        for (const r of merged) this.composeRect(r, { roads: roadRect && rectsOverlap(r, roadRect) ? redo : undefined })
        for (const r of mergeRects([...materials, ...merged])) this.materialsRect(r)
        this.remember()
        return { all: false, heights: merged, materials: mergeRects([...materials, ...merged]) }
    }
    private remember() {
        const t = this.terrain,
            w = this.world!
        this.parts.tiles = new Map(t.layers.map((l) => [l.id, { ...(l.tiles ?? {}) }]))
        this.parts.shapes = new Map(t.layers.filter((l) => l.kind === "shapes").map((l) => [l.id, (l.shapes ?? []).map((s) => json(s))]))
        this.parts.holes = { ...t.holes }
        this.parts.roads = t.roads.map((r) => json(r))
        this.parts.foundations = json([w.buildings, w.rooms.filter((r) => !r.building && r.level === 0), t.foundations])
        this.parts.water = json(t.water.bodies)
    }
    private alloc() {
        const { nx, nz } = this.grid
        const n = nx * nz
        if (!this.heights || this.heights.length !== n) {
            this.heights = new Float32Array(n)
            this.matA = new Uint8Array(n)
            this.matB = new Uint8Array(n)
            this.matT = new Uint8Array(n)
            this.roadMat = new Uint8Array(n)
            this.roadW = new Uint8Array(n)
            this.holes = new Uint8Array(Math.max(0, (nx - 1) * (nz - 1)))
        }
        this.data = new TerrainData({
            nx,
            nz,
            cell: this.grid.cell,
            origin: this.grid.origin,
            heights: this.heights,
            holes: this.holes,
            matA: this.matA,
            matB: this.matB,
            matT: this.matT,
            palette: this.terrain.materials,
        })
        // Keep generator caches whose keys still match.
        for (const [id] of this.gens) if (!this.terrain.layers.some((l) => l.id === id)) this.gens.delete(id)
    }
    fullRect(): Rect {
        const g = this.grid
        return { x0: g.origin[0], z0: g.origin[1], x1: g.origin[0] + (g.nx - 1) * g.cell, z1: g.origin[1] + (g.nz - 1) * g.cell }
    }
    win(r: Rect, pad = 0): Win | undefined {
        const g = this.grid
        const i0 = Math.max(0, Math.floor((r.x0 - g.origin[0]) / g.cell) - pad),
            i1 = Math.min(g.nx - 1, Math.ceil((r.x1 - g.origin[0]) / g.cell) + pad)
        const j0 = Math.max(0, Math.floor((r.z0 - g.origin[1]) / g.cell) - pad),
            j1 = Math.min(g.nz - 1, Math.ceil((r.z1 - g.origin[1]) / g.cell) + pad)
        return i1 < i0 || j1 < j0 ? undefined : { i0, j0, i1, j1 }
    }
    /** Generator key of a layer for a terrain (same as genFor computes after update). */
    private genKey(t: Terrain, g: NonNullable<Layer["gen"]>) {
        return json([g, json([gridOf(t), t.min, t.max])])
    }
    /** Heights of a generate layer computed elsewhere (Web Worker) for the given terrain document. */
    primeGen(t: Terrain, layerId: string, heights: Float32Array) {
        const l = t.layers.find((x) => x.id === layerId)
        if (l?.gen) this.gens.set(layerId, { key: this.genKey(t, l.gen), heights })
    }
    hasGen(t: Terrain, layerId: string) {
        const l = t.layers.find((x) => x.id === layerId)
        return !!l?.gen && this.gens.get(layerId)?.key === this.genKey(t, l.gen)
    }
    private genFor(l: Layer) {
        const g = l.gen!
        const key = json([g, this.gridKey])
        let c = this.gens.get(l.id)
        if (!c || c.key !== key) {
            const t0 = now()
            c = { key, heights: generateHeights(g, this.grid, this.terrain, this.store) }
            this.gens.set(l.id, c)
            this.timings["gen:" + l.id] = now() - t0
        }
        return c.heights
    }
    /** Full composition: every layer over the whole grid; refreshes road profiles, footprints and erosion. */
    composeAll() {
        const t0 = now()
        this.composeRect(this.fullRect(), true)
        this.materialsRect(this.fullRect())
        this.timings.compose = now() - t0
    }
    /**
     * Recompose heights and holes inside a rectangle (world metres). refresh recomputes every road profile, footprint
     * and erosion delta; opts.roads recomputes only the listed road profiles (they must lie inside the rectangle).
     */
    composeRect(r: Rect, refresh: boolean | { roads?: Set<string> } = false) {
        const redoRoads = typeof refresh === "object" ? refresh.roads : undefined
        refresh = refresh === true
        const win = this.win(r, 1)
        if (!win) return
        const g = this.grid,
            t = this.terrain,
            H = this.heights
        const { nx } = g
        for (let j = win.j0; j <= win.j1; j++) H.fill(0, j * nx + win.i0, j * nx + win.i1 + 1)
        if (refresh) this.roadW.fill(0)
        else for (let j = win.j0; j <= win.j1; j++) this.roadW.fill(0, j * nx + win.i0, j * nx + win.i1 + 1)
        const extent = this.fullRect()
        for (const l of t.layers) {
            if (!l.visible || l.opacity <= 0 || !heightLayer(l)) continue
            const weight = this.maskFn(l, extent)
            switch (l.kind) {
                case "generate": {
                    const src = this.genFor(l)
                    const mode = l.gen!.mode
                    for (let j = win.j0; j <= win.j1; j++)
                        for (let i = win.i0; i <= win.i1; i++) {
                            const k = j * nx + i
                            const a = l.opacity * weight(i, j)
                            if (a <= 0) continue
                            const v = src[k]
                            H[k] =
                                mode === "add" ? H[k] + v * a : mode === "max" ? H[k] + (Math.max(H[k], v) - H[k]) * a : mode === "min" ? H[k] + (Math.min(H[k], v) - H[k]) * a : H[k] + (v - H[k]) * a
                        }
                    break
                }
                case "sculpt":
                    this.eachTile(l.tiles, win, (k, v, i, j) => {
                        if (v !== 0) H[k] += v * l.opacity * weight(i, j)
                    })
                    break
                case "shapes": {
                    const sample = (x: number, z: number) => this.data.heightAt(x, z)
                    for (const s of l.shapes ?? []) {
                        if (s.kind === "hole") continue
                        const b = shapeBounds(s)
                        const sw = this.win(b)
                        if (!sw || !overlapsWin(sw, win)) continue
                        const ww = intersect(sw, win)
                        if (s.kind === "smooth") {
                            this.smoothWindow(ww, shapeWeight(s), l.opacity * s.strength, weight)
                            continue
                        }
                        const f = shapeEval(s, sample)
                        for (let j = ww.j0; j <= ww.j1; j++) {
                            const z = g.origin[1] + j * g.cell
                            for (let i = ww.i0; i <= ww.i1; i++) {
                                const k = j * nx + i
                                const x = g.origin[0] + i * g.cell
                                const v = f(x, z, H[k])
                                if (v !== H[k]) H[k] += (v - H[k]) * l.opacity * weight(i, j)
                            }
                        }
                    }
                    break
                }
                case "erosion": {
                    const e = l.erosion ?? { thermal: 20, hydraulic: 0, talus: 35, strength: 0.5, seed: 1 }
                    let c = this.erosion.get(l.id)
                    if (refresh || !c || c.key !== json([e, this.gridKey])) {
                        const before = H.slice()
                        const work = H.slice()
                        const t0 = now()
                        if (e.thermal) thermalErosion(work, g.nx, g.nz, g.cell, e.thermal, e.talus, e.strength)
                        if (e.hydraulic) hydraulicErosion(work, g.nx, g.nz, g.cell, e.hydraulic, e.strength, e.seed)
                        const delta = new Float32Array(work.length)
                        for (let k = 0; k < work.length; k++) delta[k] = work[k] - before[k]
                        c = { key: json([e, this.gridKey]), delta }
                        this.erosion.set(l.id, c)
                        this.timings["erosion:" + l.id] = now() - t0
                    }
                    const d = c.delta
                    for (let j = win.j0; j <= win.j1; j++)
                        for (let i = win.i0; i <= win.i1; i++) {
                            const k = j * nx + i
                            H[k] += d[k] * l.opacity * weight(i, j)
                        }
                    break
                }
                case "roads": {
                    if (refresh || this.roads.length !== t.roads.length || redoRoads?.size) this.computeRoads(refresh ? undefined : redoRoads)
                    const roadMats = new Map(t.materials.map((m, i) => [m.id, i + 1]))
                    for (const p of this.roads) {
                        if (!rectsOverlap(p.bounds, r)) continue
                        const road = t.roads.find((x) => x.id === p.id)!
                        const mat = roadMats.get(road.material ?? ROAD_DEFAULTS[p.kind].material) ?? 0
                        rasterRoad(p, nx, g.origin, g.cell, win, (k, d, y, half) => {
                            const i = k % nx,
                                j = (k / nx) | 0
                            if (p.grade) {
                                const { target, w } = roadGrade(p, d, y, half)
                                const a = w * l.opacity * weight(i, j)
                                H[k] += (target - H[k]) * a
                            }
                            if (mat && p.kind !== "fence" && p.kind !== "guardrail") {
                                const mw = d <= half - 0.3 ? 1 : 1 - smoothstep(half - 0.3, half + (p.kind === "river" ? 2.5 : 0.9), d)
                                const v = Math.round(mw * 255)
                                if (v > this.roadW[k]) {
                                    this.roadW[k] = v
                                    this.roadMat[k] = mat
                                }
                            }
                        })
                    }
                    break
                }
                case "foundations": {
                    if (!t.foundations.enabled) break
                    if (refresh || !this.footprints.length) this.footprints = this.computeFootprints(this.world!)
                    const blend = t.foundations.blend
                    for (const f of this.footprints) {
                        for (const rr of f.apron ? [f.rect, f.apron] : [f.rect]) {
                            const fw = this.win(grow(rr, blend))
                            if (!fw || !overlapsWin(fw, win)) continue
                            const ww = intersect(fw, win)
                            const hx = (rr.x1 - rr.x0) / 2,
                                hz = (rr.z1 - rr.z0) / 2
                            const c: [number, number] = [(rr.x0 + rr.x1) / 2, (rr.z0 + rr.z1) / 2]
                            for (let j = ww.j0; j <= ww.j1; j++)
                                for (let i = ww.i0; i <= ww.i1; i++) {
                                    const k = j * nx + i
                                    const fp = footprint(c, 0, hx, hz, false, g.origin[0] + i * g.cell, g.origin[1] + j * g.cell)
                                    const w = fp.d <= 0 ? 1 : 1 - smoothstep(0, blend, fp.d)
                                    if (w > 0) H[k] += (f.y - H[k]) * w * l.opacity * weight(i, j)
                                }
                        }
                    }
                    break
                }
                case "water":
                    this.carveWater(win, l.opacity, weight)
                    break
            }
        }
        // Clamp.
        for (let j = win.j0; j <= win.j1; j++)
            for (let i = win.i0; i <= win.i1; i++) {
                const k = j * nx + i
                H[k] = H[k] < t.min ? t.min : H[k] > t.max ? t.max : H[k]
            }
        this.holesWin(win)
    }
    /** Road profiles from the current composite (called at the roads layer, so it samples the terrain below it). */
    private computeRoads(only?: Set<string>) {
        const t = this.terrain
        const out: RoadProfile[] = []
        const t0 = now()
        const old = new Map(this.roads.map((p) => [p.id, p]))
        for (const r of t.roads) {
            const keep = only && !only.has(r.id) ? old.get(r.id) : undefined
            out.push(keep ?? roadProfile(r, (x, z) => this.data.heightAt(x, z), this.grid.cell, out))
        }
        this.roads = out
        this.timings.roads = now() - t0
    }
    computeFootprints(w: World): Footprint[] {
        const f = this.terrain.foundations
        const out: Footprint[] = []
        for (const b of w.buildings) {
            const rect = { x0: b.min[0] - f.margin, z0: b.min[1] - f.margin, x1: b.min[0] + b.size[0] + f.margin, z1: b.min[1] + b.size[1] + f.margin }
            let apron: Rect | undefined
            if (f.apron > 0) {
                const cx = b.min[0] + b.size[0] / 2,
                    cz = b.min[1] + b.size[1] / 2,
                    hw = Math.min(3, Math.max(b.size[0], b.size[1]) / 2)
                if (b.entrance === "s") apron = { x0: cx - hw, z0: rect.z1, x1: cx + hw, z1: rect.z1 + f.apron }
                else if (b.entrance === "n") apron = { x0: cx - hw, z0: rect.z0 - f.apron, x1: cx + hw, z1: rect.z0 }
                else if (b.entrance === "e") apron = { x0: rect.x1, z0: cz - hw, x1: rect.x1 + f.apron, z1: cz + hw }
                else apron = { x0: rect.x0 - f.apron, z0: cz - hw, x1: rect.x0, z1: cz + hw }
            }
            const basement = w.rooms.some((r) => r.building === b.id && r.level < 0)
            out.push({ id: b.id, rect, y: b.y - 0.12, apron, basement })
        }
        for (const r of w.rooms)
            if (!r.building && r.level === 0 && r.floorSlab)
                out.push({
                    id: r.id,
                    rect: { x0: r.min[0] - f.margin, z0: r.min[1] - f.margin, x1: r.min[0] + r.size[0] + f.margin, z1: r.min[1] + r.size[1] + f.margin },
                    y: r.y - 0.12,
                    basement: false,
                })
        return out
    }
    private carveWater(win: Win, opacity: number, weight: (i: number, j: number) => number) {
        const g = this.grid,
            H = this.heights
        for (const b of this.terrain.water.bodies) {
            if (!b.carve) continue
            const bw = this.win(polyBounds(b.points, 6))
            if (!bw || !overlapsWin(bw, win)) continue
            const ww = intersect(bw, win)
            for (let j = ww.j0; j <= ww.j1; j++)
                for (let i = ww.i0; i <= ww.i1; i++) {
                    const x = g.origin[0] + i * g.cell,
                        z = g.origin[1] + j * g.cell
                    const d = polyDistance(b.points, x, z) // negative inside
                    const k = j * g.nx + i
                    if (d < 0) {
                        const depth = b.carve * smoothstep(0, Math.max(2, b.carve * 3), -d)
                        const target = b.level - 0.4 - depth
                        if (target < H[k]) H[k] += (target - H[k]) * opacity * weight(i, j)
                    } else if (d < 5) {
                        // Banks slope down to the shore.
                        const target = b.level - 0.4 + d * 0.35
                        if (target < H[k]) H[k] += (target - H[k]) * (1 - d / 5) * opacity * weight(i, j)
                    }
                }
        }
    }
    private smoothWindow(ww: Win, wfn: (x: number, z: number) => number, amount: number, weight: (i: number, j: number) => number) {
        const g = this.grid,
            H = this.heights,
            nx = g.nx
        const W = ww.i1 - ww.i0 + 1,
            Hh = ww.j1 - ww.j0 + 1
        const copy = new Float32Array(W * Hh)
        for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) copy[j * W + i] = H[(ww.j0 + j) * nx + ww.i0 + i]
        for (let j = 0; j < Hh; j++)
            for (let i = 0; i < W; i++) {
                let s = 0,
                    c = 0
                for (let dj = -2; dj <= 2; dj++)
                    for (let di = -2; di <= 2; di++) {
                        const a = i + di,
                            b = j + dj
                        if (a < 0 || b < 0 || a >= W || b >= Hh) continue
                        s += copy[b * W + a]
                        c++
                    }
                const k = (ww.j0 + j) * nx + ww.i0 + i
                const w = wfn(g.origin[0] + (ww.i0 + i) * g.cell, g.origin[1] + (ww.j0 + j) * g.cell) * amount * weight(ww.i0 + i, ww.j0 + j)
                H[k] += (s / c - H[k]) * w
            }
    }
    /** Holes inside a window: painted hole tiles, hole shapes and basement openings. */
    private holesWin(win: Win) {
        const g = this.grid,
            t = this.terrain,
            nx = g.nx,
            cx = nx - 1
        if (cx <= 0) return
        const i1 = Math.min(win.i1, nx - 2),
            j1 = Math.min(win.j1, g.nz - 2)
        for (let j = win.j0; j <= j1; j++) this.holes.fill(0, j * cx + win.i0, j * cx + i1 + 1)
        this.eachTile(t.holes, { ...win, i1, j1 }, (_k, v, i, j) => {
            if (v) this.holes[j * cx + i] = 1
        })
        for (const l of t.layers) {
            if (l.kind !== "shapes" || !l.visible) continue
            for (const s of l.shapes ?? []) {
                if (s.kind !== "hole") continue
                const sw = this.win(shapeBounds(s))
                if (!sw || !overlapsWin(sw, win)) continue
                const ww = intersect(sw, { ...win, i1, j1 })
                const wf = shapeWeight({ ...s, blend: 0 })
                for (let j = ww.j0; j <= Math.min(ww.j1, j1); j++)
                    for (let i = ww.i0; i <= Math.min(ww.i1, i1); i++) if (wf(g.origin[0] + (i + 0.5) * g.cell, g.origin[1] + (j + 0.5) * g.cell) >= 1) this.holes[j * cx + i] = 1
            }
        }
        if (t.foundations.enabled && t.layers.some((l) => l.kind === "foundations" && l.visible))
            for (const f of this.footprints) {
                if (!f.basement) continue
                const inner = grow(f.rect, -(t.foundations.margin + 0.3))
                const fw = this.win(inner)
                if (!fw || !overlapsWin(fw, win)) continue
                const ww = intersect(fw, { ...win, i1, j1 })
                for (let j = ww.j0; j < Math.min(ww.j1, j1); j++) for (let i = ww.i0; i < Math.min(ww.i1, i1); i++) this.holes[j * cx + i] = 1
            }
    }
    /** Materials inside a rectangle: auto rules, paint layers, road surfaces. */
    materialsRect(r: Rect) {
        const win = this.win(r, 1)
        if (!win) return
        const g = this.grid,
            t = this.terrain,
            H = this.heights,
            nx = g.nx
        const ids = t.materials.map((m) => m.id)
        const idx = new Map(ids.map((id, i) => [id, i]))
        const preset = t.layers.find((l) => l.kind === "generate")?.gen?.preset ?? "flat"
        const rules: AutoRule[] = t.auto.length ? t.auto : PRESET_DEFS[preset].auto
        const compiled = rules.map((ru) => ({ ru, m: idx.get(ru.material) ?? -1 })).filter((x) => x.m >= 0)
        const noise = simplex(t.seed + 4242)
        const paints = t.layers.filter((l) => l.kind === "paint" && l.visible && l.opacity > 0 && l.tiles && Object.keys(l.tiles).length)
        const weights = new Float32Array(ids.length)
        const c2 = 2 * g.cell
        const extent = this.fullRect()
        const paintTiles = paints.map((l) => ({ l, weight: this.maskFn(l, extent) }))
        for (let j = win.j0; j <= win.j1; j++) {
            const z = g.origin[1] + j * g.cell
            for (let i = win.i0; i <= win.i1; i++) {
                const k = j * nx + i
                const x = g.origin[0] + i * g.cell
                const h = H[k]
                const dx = (H[j * nx + Math.min(nx - 1, i + 1)] - H[j * nx + Math.max(0, i - 1)]) / c2
                const dz = (H[Math.min(g.nz - 1, j + 1) * nx + i] - H[Math.max(0, j - 1) * nx + i]) / c2
                const slope = (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI
                weights.fill(0)
                const nz = noise(x / 9, z / 9)
                let first = true
                for (const { ru, m } of compiled) {
                    let w = ru.weight
                    const wob = nz * ru.noise * Math.max(1, ru.blend)
                    if (ru.height) w *= band(h + wob, ru.height[0], ru.height[1], ru.blend)
                    if (ru.slope) w *= band(slope + wob * 0.6, ru.slope[0], ru.slope[1], ru.blend)
                    if (first) {
                        weights[m] = 1
                        first = false
                        continue
                    }
                    if (w <= 0) continue
                    for (let q = 0; q < weights.length; q++) weights[q] *= 1 - w
                    weights[m] += w
                }
                for (const { l, weight } of paintTiles) {
                    const v = this.tileValue(l.tiles!, g.gi + i, g.gj + j, 2)
                    if (!v || !v[0]) continue
                    const m = v[0] - 1
                    const w = (v[1] / 255) * l.opacity * weight(i, j)
                    if (m >= weights.length || w <= 0) continue
                    for (let q = 0; q < weights.length; q++) weights[q] *= 1 - w
                    weights[m] += w
                }
                if (this.roadW[k]) {
                    const w = this.roadW[k] / 255,
                        m = this.roadMat[k] - 1
                    if (m >= 0 && m < weights.length) {
                        for (let q = 0; q < weights.length; q++) weights[q] *= 1 - w
                        weights[m] += w
                    }
                }
                let a = 0,
                    b = -1
                for (let q = 1; q < weights.length; q++) if (weights[q] > weights[a]) a = q
                for (let q = 0; q < weights.length; q++) if (q !== a && (b < 0 || weights[q] > weights[b])) b = q
                const wa = weights[a],
                    wb = b >= 0 ? weights[b] : 0
                this.matA[k] = a
                this.matB[k] = b >= 0 ? b : a
                this.matT[k] = wa + wb > 0 ? Math.round((wb / (wa + wb)) * 255) : 0
            }
        }
    }
    /** Weight function (local vertex indices) of a layer mask. */
    maskFn(l: Layer, extent: Rect): (i: number, j: number) => number {
        const m = l.mask
        if (!m || m.kind === "none") return () => 1
        const g = this.grid
        if (m.kind === "painted") {
            const tiles = m.tiles ?? {}
            return (i, j) => {
                const v = this.tileValue(tiles, g.gi + i, g.gj + j, 1)
                const w = v ? v[0] / 255 : 0
                return m.invert ? 1 - w : w
            }
        }
        if (m.kind === "height" || m.kind === "slope") {
            const [lo, hi] = m.range ?? [0, 100]
            const H = this.heights
            return (i, j) => {
                let v: number
                if (m.kind === "height") v = H[j * g.nx + i]
                else {
                    const dx = (this.data.h(i + 1, j) - this.data.h(i - 1, j)) / (2 * g.cell)
                    const dz = (this.data.h(i, j + 1) - this.data.h(i, j - 1)) / (2 * g.cell)
                    v = (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI
                }
                const w = band(v, lo, hi, m.falloff)
                return m.invert ? 1 - w : w
            }
        }
        return (i, j) => maskShapeWeight(m, g.origin[0] + i * g.cell, g.origin[1] + j * g.cell, extent)
    }
    /** Visit every stored tile value inside a window. */
    eachTile(tiles: Tiles | undefined, win: Win, fn: (k: number, v: number, i: number, j: number) => void, channels = 1) {
        if (!tiles) return
        const g = this.grid
        for (const [key, h] of Object.entries(tiles)) {
            const [tx, tz] = parseKey(key)
            const ti0 = tx * TILE - g.gi,
                tj0 = tz * TILE - g.gj
            const a0 = Math.max(win.i0, ti0),
                a1 = Math.min(win.i1, ti0 + TILE - 1)
            const b0 = Math.max(win.j0, tj0),
                b1 = Math.min(win.j1, tj0 + TILE - 1)
            if (a1 < a0 || b1 < b0) continue
            const arr = this.store.get(h)
            for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) fn(j * g.nx + i, arr[((j - tj0) * TILE + (i - ti0)) * channels], i, j)
        }
    }
    /** Raw tile values at a global vertex (all channels) or undefined. */
    tileValue(tiles: Tiles, gi: number, gj: number, channels: number) {
        const tx = Math.floor(gi / TILE),
            tz = Math.floor(gj / TILE)
        const h = tiles[tileKey(tx, tz)]
        if (!h) return undefined
        const arr = this.store.get(h)
        const k = ((gj - tz * TILE) * TILE + (gi - tx * TILE)) * channels
        return channels === 1 ? [arr[k]] : [arr[k], arr[k + 1]]
    }
    /**
     * Heights of the composite with one layer (and everything above it) removed: used by Restore, merge and the
     * ground height of terrain-linked buildings (below foundations).
     */
    heightsBelow(layerId: string, r: Rect): { win: Win; heights: Float32Array } | undefined {
        const idx = this.terrain.layers.findIndex((l) => l.id === layerId)
        if (idx < 0) return undefined
        const saved = this.terrain
        const savedH = this.heights.slice()
        const savedHoles = this.holes.slice()
        const savedRoadW = this.roadW.slice()
        try {
            this.terrain = { ...saved, layers: saved.layers.slice(0, idx) }
            const win = this.win(r, 1)
            if (!win) return undefined
            this.composeRect(r)
            const W = win.i1 - win.i0 + 1
            const out = new Float32Array(W * (win.j1 - win.j0 + 1))
            for (let j = win.j0; j <= win.j1; j++) for (let i = win.i0; i <= win.i1; i++) out[(j - win.j0) * W + i - win.i0] = this.heights[j * this.grid.nx + i]
            return { win, heights: out }
        } finally {
            this.terrain = saved
            this.heights.set(savedH)
            this.holes.set(savedHoles)
            this.roadW.set(savedRoadW)
        }
    }
    /** Whole-grid statistics: min, max, mean height and the share of walkable vertices for a slope limit. */
    stats(slopeLimit = 40) {
        const g = this.grid,
            H = this.heights
        let lo = Infinity,
            hi = -Infinity,
            sum = 0,
            walk = 0
        const tan = Math.tan((slopeLimit * Math.PI) / 180)
        for (let j = 0; j < g.nz; j++)
            for (let i = 0; i < g.nx; i++) {
                const k = j * g.nx + i
                const h = H[k]
                if (h < lo) lo = h
                if (h > hi) hi = h
                sum += h
                const dx = (this.data.h(i + 1, j) - this.data.h(i - 1, j)) / (2 * g.cell)
                const dz = (this.data.h(i, j + 1) - this.data.h(i, j - 1)) / (2 * g.cell)
                if (Math.hypot(dx, dz) <= tan) walk++
            }
        let holes = 0
        for (const v of this.holes) holes += v
        return { min: lo, max: hi, mean: sum / H.length, walkable: walk / H.length, holes }
    }
    /** Share of each material (dominant per vertex). */
    coverage() {
        const counts = new Array(this.terrain.materials.length).fill(0)
        for (let k = 0; k < this.matA.length; k++) counts[this.matT[k] > 127 ? this.matB[k] : this.matA[k]]++
        const n = this.matA.length
        return Object.fromEntries(this.terrain.materials.map((m, i) => [m.id, counts[i] / n]).filter(([, v]) => (v as number) > 0.001))
    }
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now())
/** 1 inside [lo, hi], soft edges over blend. */
export function band(v: number, lo: number, hi: number, blend: number) {
    const b = Math.max(1e-6, blend)
    return smoothstep(lo - b, lo + b * 0.25, v) * (1 - smoothstep(hi - b * 0.25, hi + b, v))
}
const overlapsWin = (a: Win, b: Win) => a.i0 <= b.i1 && b.i0 <= a.i1 && a.j0 <= b.j1 && b.j0 <= a.j1
const intersect = (a: Win, b: Win): Win => ({ i0: Math.max(a.i0, b.i0), j0: Math.max(a.j0, b.j0), i1: Math.min(a.i1, b.i1), j1: Math.min(a.j1, b.j1) })
/** Merge overlapping rectangles (keeps the recompute area small but avoids double work). */
export function mergeRects(rs: Rect[]): Rect[] {
    const out: Rect[] = []
    for (const r of rs) {
        let cur = { ...r }
        for (let i = out.length - 1; i >= 0; i--)
            if (rectsOverlap(out[i], grow(cur, 2))) {
                cur = rectUnion(cur, out[i])
                out.splice(i, 1)
            }
        out.push(cur)
    }
    return out.length > 1 && out.length !== rs.length ? mergeRects(out) : out
}
export function polyBounds(pts: [number, number][], pad = 0): Rect {
    let x0 = Infinity,
        z0 = Infinity,
        x1 = -Infinity,
        z1 = -Infinity
    for (const [x, z] of pts) {
        x0 = Math.min(x0, x)
        z0 = Math.min(z0, z)
        x1 = Math.max(x1, x)
        z1 = Math.max(z1, z)
    }
    return { x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad }
}
/** Signed distance to a polygon outline (negative inside). */
export function polyDistance(pts: [number, number][], x: number, z: number) {
    let inside = false,
        best = Infinity
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, zi] = pts[i],
            [xj, zj] = pts[j]
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
        const vx = xj - xi,
            vz = zj - zi
        const t = Math.max(0, Math.min(1, ((x - xi) * vx + (z - zi) * vz) / (vx * vx + vz * vz || 1e-9)))
        best = Math.min(best, Math.hypot(x - xi - vx * t, z - zi - vz * t))
    }
    return inside ? -best : best
}

/** Conservative bounds of a road before its profile exists (control points plus width, blend and curve overshoot). */
export function roadBoundsApprox(r: Terrain["roads"][number]): Rect {
    const d = ROAD_DEFAULTS[r.kind]
    const w = Math.max(r.width ?? d.width, ...(r.widths ?? [0]))
    return polyBounds(
        r.points.map((p) => [p[0], p[1]] as [number, number]),
        w / 2 + (r.blend ?? d.blend) + 12
    )
}
