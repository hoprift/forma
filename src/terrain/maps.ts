/**
 * Raster views and heightmap I/O without a GPU: map (hillshaded materials with roads, water, buildings, markers),
 * height and slope heatmaps, walkability, materials; 16-bit PNG / RAW heightmaps and RGBA splatmaps. Used by
 * terrain_preview, terrain_export, the minimap and the export pack.
 */
import type { TerrainState } from "./compose"
import type { Rect } from "./shapes"
import type { World } from "../worlds/schema"
import { encodePng, decodePng, decodeRaw16, encodeRaw16 } from "./png"
import { TileEditor, newF32 } from "./tiles"
import type { Tiles } from "./schema"

export const MAP_VIEWS = ["map", "height", "slope", "walk", "materials", "contours"] as const
export type MapView = (typeof MAP_VIEWS)[number]
export type Raster = { width: number; height: number; data: Uint8Array }

const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
/** Height ramp: deep blue -> green -> ochre -> brown -> white. */
function heat(t: number): [number, number, number] {
    const stops: [number, [number, number, number]][] = [
        [0, [32, 60, 140]],
        [0.25, [60, 150, 90]],
        [0.5, [200, 190, 90]],
        [0.75, [150, 95, 60]],
        [1, [250, 250, 250]],
    ]
    t = Math.max(0, Math.min(1, t))
    for (let k = 1; k < stops.length; k++)
        if (t <= stops[k][0]) {
            const [a, ca] = stops[k - 1],
                [b, cb] = stops[k]
            const u = (t - a) / (b - a)
            return [ca[0] + (cb[0] - ca[0]) * u, ca[1] + (cb[1] - ca[1]) * u, ca[2] + (cb[2] - ca[2]) * u]
        }
    return stops[stops.length - 1][1]
}

/**
 * Render a view. px = longest side in pixels (the raster keeps the region's aspect). North (-z) is up, +x right.
 */
export function renderMap(state: TerrainState, world: World | undefined, view: MapView, opts: { px?: number; region?: Rect; slopeLimit?: number; contour?: number } = {}): Raster {
    const full = state.fullRect()
    const r = opts.region ? { x0: Math.max(full.x0, opts.region.x0), z0: Math.max(full.z0, opts.region.z0), x1: Math.min(full.x1, opts.region.x1), z1: Math.min(full.z1, opts.region.z1) } : full
    const W = r.x1 - r.x0,
        D = r.z1 - r.z0
    const px = Math.max(16, Math.min(2048, opts.px ?? 512))
    const width = Math.max(1, Math.round(W >= D ? px : (px * W) / D)),
        height = Math.max(1, Math.round(D >= W ? px : (px * D) / W))
    const mpp = W / width
    const data = new Uint8Array(width * height * 4)
    const t = state.terrain,
        d = state.data
    const stats = state.stats(opts.slopeLimit ?? 40)
    const lo = stats.min,
        hi = Math.max(stats.max, lo + 1)
    const sea = t.water.sea.enabled ? t.water.sea.level : -Infinity
    const pal = t.materials.map((m) => hex(m.color))
    const water = hex(t.water.shallow),
        deep = hex(t.water.deep)
    const tan = Math.tan(((opts.slopeLimit ?? 40) * Math.PI) / 180)
    const contour = opts.contour ?? Math.max(1, Math.round((hi - lo) / 20))
    const light = [-0.5, 0.75, -0.45]
    const ln = Math.hypot(light[0], light[1], light[2])
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const wx = r.x0 + (x + 0.5) * mpp,
                wz = r.z0 + (y + 0.5) * mpp
            const h = d.heightAt(wx, wz)
            const n = d.normalAt(wx, wz)
            const shade = Math.max(0.35, Math.min(1.25, 0.35 + (0.9 * (n[0] * light[0] + n[1] * light[1] + n[2] * light[2])) / ln))
            let c: [number, number, number]
            const slope = Math.sqrt(Math.max(0, 1 - n[1] * n[1])) / Math.max(1e-6, n[1])
            if (view === "height" || view === "contours") c = heat((h - lo) / (hi - lo)).map((v) => v * (0.6 + 0.4 * shade)) as [number, number, number]
            else if (view === "slope") {
                const a = (Math.atan(slope) * 180) / Math.PI
                c = heat(a / 60)
            } else if (view === "walk") c = slope <= tan ? [70, 170, 90] : [200, 70, 60]
            else {
                const m = d.materialAt(wx, wz)
                c = pal[m.index] ?? [128, 128, 128]
                if (view === "map") c = c.map((v) => v * shade) as [number, number, number]
            }
            if (view === "map" || view === "contours") {
                if (h < sea) {
                    const k = Math.min(1, (sea - h) / t.water.depthFade)
                    const wc = [water[0] + (deep[0] - water[0]) * k, water[1] + (deep[1] - water[1]) * k, water[2] + (deep[2] - water[2]) * k]
                    c = [c[0] * 0.25 + wc[0] * 0.75, c[1] * 0.25 + wc[1] * 0.75, c[2] * 0.25 + wc[2] * 0.75]
                }
            }
            if (view === "contours") {
                const hx = d.heightAt(wx + mpp, wz),
                    hz = d.heightAt(wx, wz + mpp)
                if (Math.floor(h / contour) !== Math.floor(hx / contour) || Math.floor(h / contour) !== Math.floor(hz / contour)) c = [30, 30, 30]
            }
            if (d.isHole(wx, wz)) c = [10, 10, 10]
            const k = (y * width + x) * 4
            data[k] = c[0]
            data[k + 1] = c[1]
            data[k + 2] = c[2]
            data[k + 3] = 255
        }
    if (view === "map" && world) overlays(state, world, r, mpp, width, height, data)
    return { width, height, data }
}

function overlays(state: TerrainState, w: World, r: Rect, mpp: number, width: number, height: number, data: Uint8Array) {
    const put = (x: number, z: number, c: [number, number, number], a = 1) => {
        const px = Math.floor((x - r.x0) / mpp),
            py = Math.floor((z - r.z0) / mpp)
        if (px < 0 || py < 0 || px >= width || py >= height) return
        const k = (py * width + px) * 4
        data[k] = data[k] * (1 - a) + c[0] * a
        data[k + 1] = data[k + 1] * (1 - a) + c[1] * a
        data[k + 2] = data[k + 2] * (1 - a) + c[2] * a
    }
    const fill = (x0: number, z0: number, x1: number, z1: number, c: [number, number, number], a = 1) => {
        for (let z = z0; z <= z1; z += mpp * 0.7) for (let x = x0; x <= x1; x += mpp * 0.7) put(x, z, c, a)
    }
    // Roads: centre lines with their width.
    for (const p of state.roads) {
        const col: [number, number, number] = p.kind === "river" ? [60, 120, 170] : p.kind === "asphalt" ? [70, 72, 76] : p.kind === "rail" ? [90, 70, 60] : [170, 150, 120]
        for (const s of p.samples) {
            const hw = Math.max(mpp * 0.6, s.w / 2)
            for (let o = -hw; o <= hw; o += mpp * 0.6) put(s.x - s.tz * o, s.z + s.tx * o, s.bridge ? [140, 110, 80] : col, 0.9)
        }
    }
    for (const b of w.buildings) fill(b.min[0], b.min[1], b.min[0] + b.size[0], b.min[1] + b.size[1], [170, 70, 50], 0.9)
    for (const rm of w.rooms) if (!rm.building) fill(rm.min[0], rm.min[1], rm.min[0] + rm.size[0], rm.min[1] + rm.size[1], [190, 110, 70], 0.8)
    for (const b of w.blocks) fill(b.position[0] - b.size[0] / 2, b.position[2] - b.size[2] / 2, b.position[0] + b.size[0] / 2, b.position[2] + b.size[2] / 2, [150, 150, 160], 0.8)
    for (const m of w.markers) fill(m.position[0] - 1.2, m.position[2] - 1.2, m.position[0] + 1.2, m.position[2] + 1.2, m.kind === "spawn" ? [255, 220, 40] : [240, 80, 200], 1)
}

/** Several rasters side by side (8 px gaps) in one PNG. */
export function contactSheet(rasters: Raster[], gap = 8): Uint8Array {
    const width = rasters.reduce((s, r) => s + r.width, 0) + gap * (rasters.length - 1)
    const height = Math.max(...rasters.map((r) => r.height))
    const out = new Uint8Array(width * height * 4).fill(32)
    let ox = 0
    for (const r of rasters) {
        for (let y = 0; y < r.height; y++) out.set(r.data.subarray(y * r.width * 4, (y + 1) * r.width * 4), (y * width + ox) * 4)
        ox += r.width + gap
    }
    for (let k = 3; k < out.length; k += 4) out[k] = 255
    return encodePng(width, height, out, { bits: 8, channels: 4 })
}

/** Heights as 16-bit values over [lo, hi] (whole grid, row-major, north row first). */
export function heights16(state: TerrainState) {
    const H = state.heights
    let lo = Infinity,
        hi = -Infinity
    for (const v of H) {
        if (v < lo) lo = v
        if (v > hi) hi = v
    }
    if (hi - lo < 1e-3) hi = lo + 1
    const out = new Uint16Array(H.length)
    for (let k = 0; k < H.length; k++) out[k] = Math.round(((H[k] - lo) / (hi - lo)) * 65535)
    return { values: out, min: lo, max: hi, width: state.grid.nx, height: state.grid.nz }
}
export function exportHeightmap(state: TerrainState, format: "png" | "raw") {
    const h = heights16(state)
    const bytes = format === "png" ? encodePng(h.width, h.height, h.values, { bits: 16, channels: 1 }) : encodeRaw16(h.values)
    return { bytes, min: h.min, max: h.max, width: h.width, height: h.height }
}
/** RGBA splatmaps: one PNG per 4 material slots (weights of the two strongest materials per vertex). */
export function exportSplats(state: TerrainState): { name: string; bytes: Uint8Array; materials: string[] }[] {
    const t = state.terrain,
        g = state.grid
    const n = g.nx * g.nz
    const out: { name: string; bytes: Uint8Array; materials: string[] }[] = []
    const used = new Set<number>()
    for (let k = 0; k < n; k++) {
        used.add(state.matA[k])
        if (state.matT[k]) used.add(state.matB[k])
    }
    for (let s = 0; s * 4 < t.materials.length; s++) {
        if (![0, 1, 2, 3].some((c) => used.has(s * 4 + c))) continue
        const data = new Uint8Array(n * 4)
        for (let k = 0; k < n; k++) {
            const wb = state.matT[k],
                wa = 255 - wb
            const a = state.matA[k] - s * 4,
                b = state.matB[k] - s * 4
            if (a >= 0 && a < 4) data[k * 4 + a] += wa
            if (b >= 0 && b < 4 && wb) data[k * 4 + b] = Math.min(255, data[k * 4 + b] + wb)
        }
        out.push({ name: "splat_" + s + ".png", bytes: encodePng(g.nx, g.nz, data, { bits: 8, channels: 4 }), materials: t.materials.slice(s * 4, s * 4 + 4).map((m) => m.id) })
    }
    return out
}

/**
 * Decode a heightmap (PNG 8/16 bit or little-endian RAW16) and resample it onto the terrain grid as absolute heights
 * between lo and hi. Returns tiles for a generate layer with preset "image".
 */
export function importHeightmap(
    state: TerrainState,
    bytes: Uint8Array,
    o: { format?: "png" | "raw"; width?: number; height?: number; min: number; max: number }
): { tiles: Tiles; width: number; height: number } {
    let width: number, height: number, v: Uint16Array, maxv: number
    const isPng = o.format ? o.format === "png" : bytes[0] === 0x89 && bytes[1] === 0x50
    if (isPng) {
        const img = decodePng(bytes)
        width = img.width
        height = img.height
        maxv = (1 << img.bits) - 1
        v = new Uint16Array(width * height)
        for (let k = 0; k < v.length; k++) v[k] = img.data[k * img.channels]
    } else {
        v = decodeRaw16(bytes)
        width = o.width ?? Math.round(Math.sqrt(v.length))
        height = o.height ?? Math.round(v.length / width)
        if (width * height !== v.length) throw new Error("RAW size " + v.length + " does not match " + width + " x " + height)
        maxv = 65535
    }
    const g = state.grid
    const ed = new TileEditor(state.store, {}, newF32)
    const sx = (width - 1) / Math.max(1, g.nx - 1),
        sz = (height - 1) / Math.max(1, g.nz - 1)
    for (let j = 0; j < g.nz; j++)
        for (let i = 0; i < g.nx; i++) {
            const fx = i * sx,
                fz = j * sz
            const x0 = Math.floor(fx),
                z0 = Math.floor(fz)
            const x1 = Math.min(width - 1, x0 + 1),
                z1 = Math.min(height - 1, z0 + 1)
            const u = fx - x0,
                w = fz - z0
            const a = v[z0 * width + x0] * (1 - u) + v[z0 * width + x1] * u
            const b = v[z1 * width + x0] * (1 - u) + v[z1 * width + x1] * u
            const val = o.min + ((a * (1 - w) + b * w) / maxv) * (o.max - o.min)
            ed.set(g.gi + i, g.gj + j, val)
        }
    return { tiles: ed.commit(), width, height }
}
