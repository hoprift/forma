/**
 * Terrain brushes. One stroke = one undo step: dabs edit working copies of the touched tiles and patch the live
 * composite for immediate feedback; end() hashes the changed tiles and returns the new world document. compose.ts
 * then recomposes the touched rectangles exactly.
 *
 * Height tools write deltas into a sculpt layer (non-destructive): raise, lower, smooth, flatten, set, ramp, terrace,
 * noise, erosion, plateau, stamp, restore. mask paints terrain.protect, hole paints terrain.holes, paint writes
 * (material, weight) into a paint layer. sample and pick (material pipette) only read.
 */
import { FormaError } from "../core/errors"
import { fractal, smoothstep } from "./noise"
import { prng } from "../scenes/placement"
import { thermalErosion, hydraulicErosion } from "./generate"
import { footprint, type Rect } from "./shapes"
import { STAMPS, type Layer, type Terrain } from "./schema"
import { TileEditor, newF32, newU8 } from "./tiles"
import type { TerrainState } from "./compose"
import type { World } from "../worlds/schema"

export const BRUSH_TOOLS = ["raise", "lower", "smooth", "flatten", "sample", "set", "ramp", "terrace", "noise", "erosion", "plateau", "stamp", "restore", "mask", "hole", "paint", "pick"] as const
export type BrushTool = (typeof BRUSH_TOOLS)[number]
export const FALLOFFS = ["smooth", "linear", "sphere", "tip", "constant"] as const
export const BRUSH_SHAPES = ["circle", "square", "noise", "ring", "star", "custom"] as const
export type BrushSettings = {
    tool: BrushTool
    radius: number
    /** 0..1 */
    strength: number
    /** Share of the radius at full strength (0..1). */
    hardness: number
    falloff: (typeof FALLOFFS)[number]
    /** Radians (square and patterned shapes). */
    rotation: number
    /** Dab spacing as a fraction of the radius. */
    spacing: number
    /** Random position and strength variation (0..1). */
    jitter: number
    heightLimit?: [number, number]
    slopeLimit?: [number, number]
    shape: (typeof BRUSH_SHAPES)[number]
    /** custom shape: alpha grid (row-major, size x size, 0..1). */
    alpha?: { size: number; data: number[] | Float32Array }
    /** flatten / set / plateau target and ramp start height. */
    height?: number
    /** terrace step height in metres. */
    step?: number
    stamp?: (typeof STAMPS)[number]
    material?: string
    /** Reverse the tool (lower instead of raise, erase mask/holes/paint). */
    invert?: boolean
    seed?: number
}
export const DEFAULT_BRUSH: BrushSettings = {
    tool: "raise",
    radius: 12,
    strength: 0.5,
    hardness: 0.3,
    falloff: "smooth",
    rotation: 0,
    spacing: 0.25,
    jitter: 0,
    shape: "circle",
    step: 3,
    stamp: "hill",
}

/** Falloff weight for normalised distance q (0 centre, 1 rim) and hardness. */
export function falloffWeight(q: number, hardness: number, curve: BrushSettings["falloff"]) {
    if (q >= 1) return 0
    if (q <= hardness) return 1
    const t = (q - hardness) / Math.max(1e-6, 1 - hardness)
    switch (curve) {
        case "linear":
            return 1 - t
        case "sphere":
            return Math.sqrt(Math.max(0, 1 - t * t))
        case "tip":
            return (1 - t) ** 3
        case "constant":
            return 1
        default:
            return 1 - smoothstep(0, 1, t)
    }
}
const patterns = new Map<string, (u: number, v: number) => number>()
/** Shape alpha at local brush coordinates u, v in [-1, 1] (before falloff). */
function shapeAlpha(b: BrushSettings): (u: number, v: number) => number {
    if (b.shape === "custom" && b.alpha) {
        const { size, data } = b.alpha
        return (u, v) => {
            const x = Math.min(size - 1, Math.max(0, Math.round(((u + 1) / 2) * (size - 1)))),
                y = Math.min(size - 1, Math.max(0, Math.round(((v + 1) / 2) * (size - 1))))
            return data[y * size + x]
        }
    }
    if (b.shape === "noise") {
        let f = patterns.get("noise")
        if (!f) {
            const n = fractal(97, { octaves: 3, persistence: 0.5, lacunarity: 2, ridged: 0, warp: 0, scale: 0.6 })
            patterns.set("noise", (f = (u, v) => smoothstep(0.35, 0.65, n(u, v))))
        }
        return f
    }
    if (b.shape === "ring") return (u, v) => 1 - smoothstep(0.12, 0.3, Math.abs(Math.hypot(u, v) - 0.65))
    if (b.shape === "star")
        return (u, v) => {
            const a = Math.atan2(v, u),
                r = Math.hypot(u, v)
            return r < 0.35 + 0.55 * Math.abs(Math.cos(2.5 * a)) ? 1 : 0
        }
    return () => 1
}

type Target = { kind: "sculpt" | "paint"; layer: Layer } | { kind: "mask" } | { kind: "holes" }
export class Stroke {
    private heights?: TileEditor<Float32Array>
    private paint?: TileEditor<Uint8Array>
    private protect?: TileEditor<Uint8Array>
    private holes?: TileEditor<Uint8Array>
    private protectRead: TileEditor<Uint8Array>
    private last?: [number, number]
    private rnd: () => number
    private alpha: (u: number, v: number) => number
    private noise: (x: number, z: number) => number
    private matIndex = 0
    private target: Target
    rect?: Rect
    dabs = 0
    /** Height sampled by the sample tool or material picked by pick. */
    sampled?: number | string
    constructor(
        private state: TerrainState,
        private world: World,
        public b: BrushSettings,
        layerId?: string
    ) {
        const t = state.terrain
        this.rnd = prng(b.seed ?? 7)
        this.alpha = shapeAlpha(b)
        this.noise = fractal(b.seed ?? 11, { octaves: 4, persistence: 0.5, lacunarity: 2, ridged: 0, warp: 0, scale: Math.max(2, b.radius / 2) })
        this.protectRead = new TileEditor(state.store, t.protect, newU8())
        if (b.tool === "mask") this.target = { kind: "mask" }
        else if (b.tool === "hole") this.target = { kind: "holes" }
        else {
            const wantPaint = b.tool === "paint" || (b.tool === "restore" && layerId && t.layers.find((l) => l.id === layerId)?.kind === "paint")
            const layer = layerId ? t.layers.find((l) => l.id === layerId) : [...t.layers].reverse().find((l) => l.kind === (wantPaint ? "paint" : "sculpt"))
            if (!layer && b.tool !== "sample" && b.tool !== "pick") throw new FormaError("INVALID", "No " + (wantPaint ? "paint" : "sculpt") + " layer to edit. Add one with terrain_layer.")
            if (layer && layer.locked) throw new FormaError("INVALID", "Layer " + layer.id + " is locked")
            if (layer && b.tool !== "sample" && b.tool !== "pick" && layer.kind !== (wantPaint ? "paint" : "sculpt"))
                throw new FormaError("INVALID", "Tool " + b.tool + " needs a " + (wantPaint ? "paint" : "sculpt") + " layer, " + layer.id + " is " + layer.kind)
            this.target = { kind: wantPaint ? "paint" : "sculpt", layer: layer! }
        }
        if (b.tool === "paint") {
            const i = t.materials.findIndex((m) => m.id === (b.material ?? t.materials[0].id))
            if (i < 0) throw new FormaError("INVALID", "Unknown material " + b.material + ". Materials: " + t.materials.map((m) => m.id).join(", "))
            this.matIndex = i
        }
        void world
    }
    private editor() {
        const st = this.state,
            t = st.terrain
        if (this.target.kind === "sculpt") return (this.heights ??= new TileEditor(st.store, this.target.layer.tiles ?? {}, newF32))
        if (this.target.kind === "paint") return (this.paint ??= new TileEditor(st.store, this.target.layer.tiles ?? {}, newU8(2), 2))
        if (this.target.kind === "mask") return (this.protect ??= new TileEditor(st.store, t.protect, newU8()))
        return (this.holes ??= new TileEditor(st.store, t.holes, newU8()))
    }
    /** Move the brush; dabs are placed every spacing * radius along the way. Returns the changed rectangle. */
    moveTo(x: number, z: number): Rect | undefined {
        const step = Math.max(this.state.grid.cell * 0.5, this.b.radius * Math.max(0.02, this.b.spacing))
        let changed: Rect | undefined
        if (!this.last) {
            changed = this.dab(x, z)
            this.last = [x, z]
            return changed
        }
        const d = Math.hypot(x - this.last[0], z - this.last[1])
        if (d < step) return undefined
        const n = Math.floor(d / step)
        for (let k = 1; k <= n; k++) {
            const px = this.last[0] + ((x - this.last[0]) * k) / n,
                pz = this.last[1] + ((z - this.last[1]) * k) / n
            const r = this.dab(px, pz)
            if (r) changed = changed ? union(changed, r) : r
        }
        this.last = [x, z]
        return changed
    }
    /** One dab at (x, z). One-shot tools (stamp) should be called once per click. */
    dab(x0: number, z0: number): Rect | undefined {
        const b = this.b,
            st = this.state,
            g = st.grid,
            data = st.data
        if (b.tool === "sample") {
            this.sampled = data.heightAt(x0, z0)
            return undefined
        }
        if (b.tool === "pick") {
            this.sampled = data.materialAt(x0, z0).id
            return undefined
        }
        let x = x0,
            z = z0,
            str = b.strength
        if (b.jitter > 0) {
            x += (this.rnd() - 0.5) * b.jitter * b.radius
            z += (this.rnd() - 0.5) * b.jitter * b.radius
            str *= 1 - this.rnd() * b.jitter * 0.6
        }
        const r = b.radius
        const pad = b.tool === "smooth" || b.tool === "erosion" ? 2 : 0
        const win = st.win({ x0: x - r, z0: z - r, x1: x + r, z1: z + r }, pad)
        if (!win) return undefined
        this.dabs++
        const H = st.heights,
            nx = g.nx
        const ed = this.editor()
        const opacity = this.target.kind === "sculpt" || this.target.kind === "paint" ? Math.max(0.05, this.target.layer.opacity) : 1
        const rate = Math.max(0.03, r * 0.035) * str
        const sq = b.shape === "square"
        // Weights of this dab.
        const W = win.i1 - win.i0 + 1,
            Hh = win.j1 - win.j0 + 1
        const wts = new Float32Array(W * Hh)
        const cos = Math.cos(-b.rotation),
            sin = Math.sin(-b.rotation)
        for (let j = win.j0; j <= win.j1; j++)
            for (let i = win.i0; i <= win.i1; i++) {
                const px = g.origin[0] + i * g.cell,
                    pz = g.origin[1] + j * g.cell
                const dx = px - x,
                    dz = pz - z
                const u = (dx * cos - dz * sin) / r,
                    v = (dx * sin + dz * cos) / r
                const q = sq ? Math.max(Math.abs(u), Math.abs(v)) : Math.hypot(u, v)
                let w = falloffWeight(q, b.hardness, b.falloff)
                if (w <= 0) continue
                w *= this.alpha(u, v)
                const k = j * nx + i
                if (b.heightLimit && (H[k] < b.heightLimit[0] || H[k] > b.heightLimit[1])) continue
                if (b.slopeLimit) {
                    const s = data.slopeAt(px, pz)
                    if (s < b.slopeLimit[0] || s > b.slopeLimit[1]) continue
                }
                if (this.target.kind !== "mask" && this.target.kind !== "holes") w *= 1 - this.protectRead.get(g.gi + i, g.gj + j) / 255
                wts[(j - win.j0) * W + (i - win.i0)] = w
            }
        const each = (fn: (k: number, w: number, i: number, j: number) => void) => {
            for (let j = win.j0; j <= win.j1; j++)
                for (let i = win.i0; i <= win.i1; i++) {
                    const w = wts[(j - win.j0) * W + (i - win.i0)]
                    if (w > 0) fn(j * nx + i, w, i, j)
                }
        }
        // Height change -> sculpt delta (divided by layer opacity) and live composite.
        const apply = (k: number, i: number, j: number, dh: number) => {
            if (!dh) return
            const e = ed as TileEditor<Float32Array>
            e.set(g.gi + i, g.gj + j, e.get(g.gi + i, g.gj + j) + dh / opacity)
            H[k] += dh
        }
        const t = b.invert ? -1 : 1
        switch (b.tool) {
            case "raise":
            case "lower":
                each((k, w, i, j) => apply(k, i, j, (b.tool === "lower" ? -1 : 1) * t * rate * w))
                break
            case "smooth": {
                // Copy of the window (the brush window is padded by 2, so neighbours are inside).
                const src = new Float32Array(W * Hh)
                for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) src[j * W + i] = H[(win.j0 + j) * nx + win.i0 + i]
                each((k, w, i, j) => {
                    let s = 0,
                        c = 0
                    for (let dj = -1; dj <= 1; dj++)
                        for (let di = -1; di <= 1; di++) {
                            const a = i + di - win.i0,
                                bb = j + dj - win.j0
                            if (a < 0 || bb < 0 || a >= W || bb >= Hh) continue
                            s += src[bb * W + a]
                            c++
                        }
                    apply(k, i, j, (s / c - src[(j - win.j0) * W + (i - win.i0)]) * Math.min(1, str * 1.5) * w)
                })
                break
            }
            case "flatten":
            case "set":
            case "plateau": {
                const target = b.height ?? data.heightAt(x0, z0)
                const amt = b.tool === "set" ? Math.min(1, 0.5 + str) : Math.min(1, str * 0.6)
                each((k, w, i, j) => {
                    const d = target - H[k]
                    if (b.tool === "plateau" && d < 0) return
                    apply(k, i, j, d * amt * w)
                })
                break
            }
            case "terrace": {
                const step = Math.max(0.2, b.step ?? 3)
                each((k, w, i, j) => {
                    const q = H[k] / step
                    const f = q - Math.floor(q)
                    const target = (Math.floor(q) + smoothstep(0.75, 1, f)) * step
                    apply(k, i, j, (target - H[k]) * Math.min(1, str * 0.6) * w)
                })
                break
            }
            case "noise":
                each((k, w, i, j) => apply(k, i, j, (this.noise(g.origin[0] + i * g.cell, g.origin[1] + j * g.cell) - 0.5) * 2 * rate * w * t))
                break
            case "erosion": {
                // Erode a local copy of the composite, write the difference into the sculpt layer.
                const local = new Float32Array(W * Hh)
                for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) local[j * W + i] = H[(win.j0 + j) * nx + win.i0 + i]
                const before = local.slice()
                const wf = (kk: number) => wts[kk]
                thermalErosion(local, W, Hh, g.cell, Math.max(1, Math.round(4 * str)), 30, 0.5, undefined, wf)
                hydraulicErosion(local, W, Hh, g.cell, Math.round(60 * str * Math.max(1, (W * Hh) / 400)), 0.6, (b.seed ?? 1) + this.dabs, undefined, wf)
                each((k, _w, i, j) => apply(k, i, j, local[(j - win.j0) * W + (i - win.i0)] - before[(j - win.j0) * W + (i - win.i0)]))
                break
            }
            case "stamp": {
                const amp = (b.height ?? b.radius * 0.5) * str * t
                const kind = b.stamp ?? "hill"
                each((k, w, i, j) => {
                    const f = footprint([x, z], b.rotation, r, r * (kind === "ridge" || kind === "valley" ? 0.3 : 1), true, g.origin[0] + i * g.cell, g.origin[1] + j * g.cell)
                    const p = stampValue(kind, f.q, f.lx)
                    apply(k, i, j, p * amp * Math.min(1, w + 0.5))
                })
                break
            }
            case "restore": {
                if (this.target.kind === "paint") {
                    const e = ed as TileEditor<Uint8Array>
                    each((_k, w, i, j) => {
                        const cur = e.get(g.gi + i, g.gj + j, 1)
                        if (cur) e.set(g.gi + i, g.gj + j, Math.max(0, Math.round(cur - str * w * 255)), 1)
                        if (!e.get(g.gi + i, g.gj + j, 1)) e.set(g.gi + i, g.gj + j, 0, 0)
                    })
                    break
                }
                const e = ed as TileEditor<Float32Array>
                each((k, w, i, j) => {
                    const d = e.get(g.gi + i, g.gj + j)
                    if (!d) return
                    const nd = d * (1 - Math.min(1, str * w))
                    e.set(g.gi + i, g.gj + j, Math.abs(nd) < 1e-4 ? 0 : nd)
                    H[k] += (nd - d) * opacity
                })
                break
            }
            case "mask": {
                const e = ed as TileEditor<Uint8Array>
                each((_k, w, i, j) => {
                    const cur = e.get(g.gi + i, g.gj + j)
                    e.set(g.gi + i, g.gj + j, Math.max(0, Math.min(255, Math.round(cur + t * str * w * 255))))
                })
                break
            }
            case "hole": {
                const e = ed as TileEditor<Uint8Array>
                each((_k, w, i, j) => {
                    if (w < 0.5 || i >= nx - 1 || j >= g.nz - 1) return
                    e.set(g.gi + i, g.gj + j, b.invert ? 0 : 1)
                    st.holes[j * (nx - 1) + i] = b.invert ? 0 : 1
                })
                break
            }
            case "paint": {
                const e = ed as TileEditor<Uint8Array>
                const id = this.matIndex + 1
                each((k, w, i, j) => {
                    const gi = g.gi + i,
                        gj = g.gj + j
                    const cid = e.get(gi, gj, 0),
                        cw = e.get(gi, gj, 1)
                    const a = Math.round(str * w * 255 * 0.6)
                    if (b.invert) {
                        if (cid === id) e.set(gi, gj, Math.max(0, cw - a), 1)
                        return
                    }
                    if (cid === id || !cid) {
                        e.set(gi, gj, id, 0)
                        e.set(gi, gj, Math.min(255, cw + a), 1)
                    } else if (cw <= a) {
                        e.set(gi, gj, id, 0)
                        e.set(gi, gj, a - cw, 1)
                    } else e.set(gi, gj, cw - a, 1)
                    // Live preview of the dominant material.
                    const nw = e.get(gi, gj, 1)
                    if (e.get(gi, gj, 0) === id && nw > 127) {
                        st.matA[k] = this.matIndex
                        st.matT[k] = 0
                    }
                })
                break
            }
        }
        const rect = { x0: x - r - g.cell * 2, z0: z - r - g.cell * 2, x1: x + r + g.cell * 2, z1: z + r + g.cell * 2 }
        this.rect = this.rect ? union(this.rect, rect) : rect
        return rect
    }
    /** Ramp between two points with the brush radius as half width (one operation). */
    ramp(a: [number, number], bpt: [number, number], h0?: number, h1?: number): Rect | undefined {
        const st = this.state,
            g = st.grid,
            data = st.data
        const y0 = h0 ?? data.heightAt(a[0], a[1]),
            y1 = h1 ?? data.heightAt(bpt[0], bpt[1])
        const r = this.b.radius
        const rect = { x0: Math.min(a[0], bpt[0]) - r, z0: Math.min(a[1], bpt[1]) - r, x1: Math.max(a[0], bpt[0]) + r, z1: Math.max(a[1], bpt[1]) + r }
        const win = st.win(rect)
        if (!win) return undefined
        const ed = this.editor() as TileEditor<Float32Array>
        const opacity = this.target.kind === "sculpt" ? Math.max(0.05, this.target.layer.opacity) : 1
        const vx = bpt[0] - a[0],
            vz = bpt[1] - a[1]
        const len2 = vx * vx + vz * vz || 1e-9
        for (let j = win.j0; j <= win.j1; j++)
            for (let i = win.i0; i <= win.i1; i++) {
                const x = g.origin[0] + i * g.cell,
                    z = g.origin[1] + j * g.cell
                const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / len2))
                const d = Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t) / r
                const w = falloffWeight(d, this.b.hardness, this.b.falloff) * this.b.strength * (1 - this.protectRead.get(g.gi + i, g.gj + j) / 255)
                if (w <= 0) continue
                const k = j * g.nx + i
                const dh = (y0 + (y1 - y0) * t - st.heights[k]) * Math.min(1, w * 1.5)
                ed.set(g.gi + i, g.gj + j, ed.get(g.gi + i, g.gj + j) + dh / opacity)
                st.heights[k] += dh
            }
        this.dabs++
        this.rect = this.rect ? union(this.rect, rect) : rect
        return rect
    }
    /** Finish: hash changed tiles and return the new document (unchanged if nothing was edited). */
    end(): { world: World; rect?: Rect; tiles: number } {
        const w = this.world
        const t = w.terrain!
        let next: Terrain = t
        let tiles = 0
        if (this.heights?.changed.size || this.paint?.changed.size) {
            const layer = (this.target as { layer: Layer }).layer
            const ed = this.heights ?? this.paint!
            tiles += ed.changed.size
            const map = ed.commit()
            next = { ...t, layers: t.layers.map((l) => (l.id === layer.id ? { ...l, tiles: map } : l)) }
        }
        if (this.protect?.changed.size) {
            tiles += this.protect.changed.size
            next = { ...next, protect: this.protect.commit() }
        }
        if (this.holes?.changed.size) {
            tiles += this.holes.changed.size
            next = { ...next, holes: this.holes.commit() }
        }
        return { world: next === t ? w : { ...w, terrain: next }, rect: this.rect, tiles }
    }
}
function stampValue(kind: string, q: number, lx: number) {
    if (q >= 1) return 0
    const fall = 1 - smoothstep(0, 1, q)
    switch (kind) {
        case "crater":
            return (q < 0.8 ? -(1 - (q / 0.8) ** 2) * 0.7 : 0) + Math.exp(-(((q - 0.85) / 0.12) ** 2)) * 0.35
        case "mesa":
            return 1 - smoothstep(0.75, 1, q)
        case "basin":
        case "valley":
            return -fall
        case "volcano":
            return Math.pow(1 - q, 1.2) - (q < 0.18 ? (1 - q / 0.18) * 0.35 : 0)
        case "cliff":
            return lx > 0 ? 1 - smoothstep(0.7, 1, q) : 0
        case "mountain":
            return Math.pow(1 - q, 1.5)
        default:
            return fall
    }
}
const union = (a: Rect, b: Rect): Rect => ({ x0: Math.min(a.x0, b.x0), z0: Math.min(a.z0, b.z0), x1: Math.max(a.x1, b.x1), z1: Math.max(a.z1, b.z1) })
