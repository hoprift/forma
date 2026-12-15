/**
 * Parametric landscape generators. A generate layer stores only its parameters (schema.gen); its heights are
 * recomputed from them whenever needed and cached by parameter hash, so settings stay editable and manual sculpting
 * on other layers survives regeneration.
 *
 * Pipeline per layer: fractal noise (fBm / ridged, optional domain warp) -> height curve -> island, coast and valley
 * masks -> terraces -> thermal and hydraulic erosion. All of it is deterministic for a seed.
 */
import { fractal, smoothstep, lerp } from "./noise"
import { prng } from "../scenes/placement"
import { gen as genSchema, type AutoRule, type Gen, type Preset, type Terrain, type Grid } from "./schema"
import type { TileStore } from "./tiles"
import { TILE } from "./schema"
import { parseKey } from "./tiles"

type PresetDef = { gen: Partial<Gen>; auto: AutoRule[]; sea?: number; biome?: string; label: string }
const r = (material: string, o: Partial<AutoRule> = {}): AutoRule => ({ material, blend: 4, noise: 0.3, weight: 1, ...o })
/** Rock on steep slopes, dirt on medium ones: shared by most presets. */
const slopes = (rock = 34, dirt = 24) => [r("dirt", { slope: [dirt, 90], blend: 5 }), r("rock", { slope: [rock, 90], blend: 4, noise: 0.2 })]
export const PRESET_DEFS: Record<Preset, PresetDef> = {
    flat: { label: "Flat", gen: { relief: 0, octaves: 1 }, auto: [r("grass")] },
    rolling_hills: {
        label: "Rolling Hills",
        gen: { relief: 28, scale: 240, octaves: 5, persistence: 0.45, warp: 0.15, curve: 1.1 },
        auto: [r("grass"), r("dry_grass", { height: [18, 999], blend: 6, noise: 0.6, weight: 0.6 }), ...slopes()],
    },
    mountains: {
        label: "Mountains",
        gen: { relief: 220, scale: 520, octaves: 6, ridged: 0.7, warp: 0.3, curve: 1.6, erosion: { thermal: 12, hydraulic: 40000, talus: 38, strength: 0.5 } },
        auto: [
            r("grass"),
            r("forest_floor", { height: [20, 120], blend: 15, noise: 0.5 }),
            ...slopes(32, 22),
            r("gravel", { height: [140, 9999], blend: 12 }),
            r("snow", { height: [175, 9999], blend: 10, slope: [0, 40] }),
        ],
    },
    alpine: {
        label: "Alpine",
        gen: { relief: 380, scale: 680, octaves: 7, ridged: 0.85, warp: 0.35, curve: 1.8, erosion: { thermal: 16, hydraulic: 60000, talus: 40, strength: 0.55 } },
        auto: [r("grass"), ...slopes(33, 24), r("gravel", { height: [180, 9999], blend: 20 }), r("snow", { height: [230, 9999], blend: 18, slope: [0, 42] })],
    },
    desert: {
        label: "Desert",
        gen: { relief: 32, scale: 320, octaves: 5, ridged: 0.25, warp: 0.55, curve: 1.2 },
        auto: [r("sand"), r("gravel", { slope: [16, 90], blend: 4 }), r("rock", { slope: [30, 90], blend: 4 })],
    },
    canyon: {
        label: "Canyon",
        gen: {
            relief: 70,
            scale: 360,
            octaves: 6,
            ridged: 0.35,
            warp: 0.3,
            valley: 0.7,
            curve: 0.75,
            terraces: { steps: 7, sharpness: 0.75 },
            erosion: { thermal: 4, hydraulic: 0, talus: 45, strength: 0.4 },
        },
        auto: [r("sand"), r("dirt", { slope: [18, 90] }), r("rock", { slope: [28, 90], blend: 3, noise: 0.15 })],
    },
    island: {
        label: "Island",
        gen: { relief: 70, base: -6, scale: 260, octaves: 6, ridged: 0.3, warp: 0.25, island: 1, curve: 1.35 },
        sea: 0,
        auto: [r("grass"), r("sand", { height: [-999, 2.2], blend: 1.5, noise: 0.4 }), ...slopes()],
    },
    coastline: {
        label: "Coastline",
        gen: { relief: 45, base: 6, scale: 260, octaves: 6, warp: 0.3, coast: "s", curve: 1.2 },
        sea: 0,
        auto: [r("grass"), r("sand", { height: [-999, 2.5], blend: 1.5, noise: 0.4 }), ...slopes()],
    },
    forest: {
        label: "Forest",
        gen: { relief: 34, scale: 200, octaves: 6, persistence: 0.5, warp: 0.2 },
        auto: [r("forest_floor"), r("grass", { slope: [0, 8], blend: 3, noise: 0.6, weight: 0.7 }), ...slopes()],
        biome: "forest",
    },
    valley: {
        label: "Valley",
        gen: { relief: 110, scale: 420, octaves: 6, ridged: 0.4, valley: 0.85, curve: 1.4, erosion: { thermal: 8, hydraulic: 20000, talus: 36, strength: 0.5 } },
        auto: [r("grass"), ...slopes(32, 22), r("gravel", { height: [80, 9999], blend: 10 })],
    },
    rocky: {
        label: "Rocky Landscape",
        gen: { relief: 46, scale: 140, octaves: 7, ridged: 0.6, warp: 0.2, curve: 1.1, erosion: { thermal: 10, hydraulic: 0, talus: 35, strength: 0.5 } },
        auto: [r("gravel"), r("dry_grass", { slope: [0, 12], blend: 3, noise: 0.6 }), ...slopes(28, 18)],
    },
    urban_outskirts: {
        label: "Urban Outskirts",
        gen: { relief: 9, scale: 320, octaves: 4, persistence: 0.4 },
        auto: [r("grass"), r("dry_grass", { height: [4, 999], blend: 3, noise: 0.7, weight: 0.5 }), r("dirt", { slope: [14, 90] }), r("rock", { slope: [30, 90] })],
    },
    mediterranean: {
        label: "Mediterranean",
        gen: { relief: 48, base: 4, scale: 280, octaves: 6, ridged: 0.25, warp: 0.3, coast: "s", curve: 1.3, erosion: { thermal: 6, hydraulic: 15000, talus: 36, strength: 0.45 } },
        sea: 0,
        auto: [
            r("dry_grass"),
            r("grass", { height: [2, 22], slope: [0, 14], blend: 5, noise: 0.6, weight: 0.8 }),
            r("sand", { height: [-999, 2.4], blend: 1.2, noise: 0.4 }),
            r("gravel", { slope: [22, 90], blend: 4 }),
            r("rock", { slope: [32, 90], blend: 4, noise: 0.2 }),
        ],
        biome: "mediterranean",
    },
    tropical: {
        label: "Tropical",
        gen: { relief: 75, base: -4, scale: 240, octaves: 6, ridged: 0.4, warp: 0.35, island: 0.8, curve: 1.5 },
        sea: 0,
        auto: [r("grass"), r("forest_floor", { height: [8, 60], blend: 8, noise: 0.5 }), r("sand", { height: [-999, 2.2], blend: 1.2 }), ...slopes(38, 28)],
        biome: "tropical",
    },
    image: { label: "Imported heightmap", gen: { relief: 0 }, auto: [r("grass"), ...slopes()] },
}
/** Full generator parameters for a preset with overrides (seed, relief ...). */
export function presetGen(preset: Preset, over: Partial<Gen> = {}): Gen {
    const d = PRESET_DEFS[preset].gen
    return genSchema.parse({ ...d, ...over, preset, erosion: { ...(d.erosion ?? {}), ...(over.erosion ?? {}) }, terraces: { ...(d.terraces ?? {}), ...(over.terraces ?? {}) } })
}

/**
 * Heights of one generate layer over the whole grid (Float32Array, row-major).
 * store is needed for preset "image" (absolute heights in tiles).
 */
export function generateHeights(g: Gen, grid: Grid, terrain: Pick<Terrain, "size" | "min" | "max">, store?: TileStore): Float32Array {
    const { nx, nz, cell, origin } = grid
    const out = new Float32Array(nx * nz)
    if (g.preset === "image") {
        if (g.tiles && store)
            for (const [key, h] of Object.entries(g.tiles)) {
                const [tx, tz] = parseKey(key)
                const t = store.get(h) as Float32Array
                for (let b = 0; b < TILE; b++)
                    for (let a = 0; a < TILE; a++) {
                        const i = tx * TILE + a - grid.gi,
                            j = tz * TILE + b - grid.gj
                        if (i >= 0 && j >= 0 && i < nx && j < nz) out[j * nx + i] = t[b * TILE + a]
                    }
            }
        if (g.base) for (let k = 0; k < out.length; k++) out[k] += g.base
        return out
    }
    const n = fractal(g.seed, { octaves: g.octaves, persistence: g.persistence, lacunarity: g.lacunarity, ridged: g.ridged, warp: g.warp, scale: g.scale })
    const cx = origin[0] + ((nx - 1) * cell) / 2,
        cz = origin[1] + ((nz - 1) * cell) / 2
    const hx = Math.max(1, ((nx - 1) * cell) / 2),
        hz = Math.max(1, ((nz - 1) * cell) / 2)
    const steps = g.terraces.steps
    for (let j = 0; j < nz; j++) {
        const z = origin[1] + j * cell
        for (let i = 0; i < nx; i++) {
            const x = origin[0] + i * cell
            let v = g.relief > 0 ? n(x, z) : 0
            v = Math.pow(Math.min(1, Math.max(0, v)), g.curve)
            let h = g.base + v * g.relief
            if (g.valley > 0) {
                // A valley along x through the centre, meandering with low-frequency noise.
                const meander = (n(x * 0.15, 913) - 0.5) * hz * 0.5
                const d = Math.abs(z - cz - meander) / hz
                h = lerp(g.base + v * g.relief * 0.12, h, lerp(1 - g.valley, 1, smoothstep(0.04, 0.6, d)))
            }
            if (g.island > 0) {
                const dx = (x - cx) / hx,
                    dz = (z - cz) / hz
                const d = Math.sqrt(dx * dx + dz * dz) + (n(x * 0.5 + 77, z * 0.5) - 0.5) * 0.35
                const m = 1 - smoothstep(0.42, 0.95, d)
                h = lerp(lerp(h, -Math.max(8, g.relief * 0.25), g.island), h, m)
            }
            if (g.coast !== "none") {
                // Distance from the coast side, 0 at that border, 1 at the opposite one; shoreline wobbles.
                const t =
                    g.coast === "s" ? 1 - (z - origin[1]) / (2 * hz) : g.coast === "n" ? (z - origin[1]) / (2 * hz) : g.coast === "e" ? 1 - (x - origin[0]) / (2 * hx) : (x - origin[0]) / (2 * hx)
                const wob = (n(x * 0.35 + 311, z * 0.35 - 97) - 0.5) * 0.18
                const land = smoothstep(0.12, 0.38, t + wob)
                h = lerp(-Math.max(6, g.relief * 0.2), h, land)
            }
            if (steps > 0 && g.relief > 0) {
                const sh = g.relief / steps
                const q = (h - g.base) / sh
                const f = q - Math.floor(q)
                h = g.base + (Math.floor(q) + smoothstep(g.terraces.sharpness * 0.97, 1, f)) * sh
            }
            out[j * nx + i] = h
        }
    }
    if (g.erosion.thermal > 0) thermalErosion(out, nx, nz, cell, g.erosion.thermal, g.erosion.talus, g.erosion.strength)
    if (g.erosion.hydraulic > 0) hydraulicErosion(out, nx, nz, cell, g.erosion.hydraulic, g.erosion.strength, g.seed)
    return out
}

/**
 * Thermal erosion: material slides down where the slope exceeds the talus angle. In place.
 * Optional window (i0, j0, i1, j1) limits the work to a region (brush).
 */
export function thermalErosion(
    h: Float32Array,
    nx: number,
    nz: number,
    cell: number,
    iterations: number,
    talusDeg: number,
    strength = 0.5,
    win?: [number, number, number, number],
    weight?: (k: number) => number
) {
    const thr = Math.tan((talusDeg * Math.PI) / 180) * cell
    const [i0, j0, i1, j1] = win ?? [0, 0, nx - 1, nz - 1]
    const d = [1, 0, -1, 0, 0, 1, 0, -1]
    for (let it = 0; it < iterations; it++)
        for (let j = Math.max(1, j0); j < Math.min(nz - 1, j1 + 1); j++)
            for (let i = Math.max(1, i0); i < Math.min(nx - 1, i1 + 1); i++) {
                const k = j * nx + i
                let maxD = 0,
                    best = -1
                for (let q = 0; q < 8; q += 2) {
                    const kk = (j + d[q + 1]) * nx + i + d[q]
                    const diff = h[k] - h[kk]
                    if (diff > maxD) ((maxD = diff), (best = kk))
                }
                if (best >= 0 && maxD > thr) {
                    const m = (maxD - thr) * 0.5 * strength * (weight ? weight(k) : 1)
                    h[k] -= m
                    h[best] += m
                }
            }
}

/** Droplet-based hydraulic erosion (carves gullies, deposits in valleys). In place, deterministic for a seed. */
export function hydraulicErosion(
    h: Float32Array,
    nx: number,
    nz: number,
    cell: number,
    droplets: number,
    strength = 0.5,
    seed = 1,
    win?: [number, number, number, number],
    weight?: (k: number) => number
) {
    const rnd = prng(seed * 31 + 7)
    const [i0, j0, i1, j1] = win ?? [0, 0, nx - 1, nz - 1]
    const inertia = 0.05,
        capacityK = 4,
        minSlope = 0.01,
        erodeK = 0.3 * strength,
        depositK = 0.3,
        evaporate = 0.02,
        gravity = 4,
        maxSteps = 48
    // Erosion brush: offsets and normalised weights within radius BR cells.
    const BR = 2
    const brushList: number[] = []
    let brushSum = 0
    for (let b = -BR; b <= BR; b++)
        for (let a = -BR; a <= BR; a++) {
            const d = Math.hypot(a, b)
            if (d <= BR + 0.5) {
                const wv = Math.max(0, 1 - d / (BR + 0.5))
                brushList.push(a, b, wv)
                brushSum += wv
            }
        }
    for (let b = 2; b < brushList.length; b += 3) brushList[b] /= brushSum
    const brush = Float32Array.from(brushList)
    const sample = (x: number, z: number) => {
        const i = Math.floor(x),
            j = Math.floor(z)
        const fx = x - i,
            fz = z - j
        const k = j * nx + i
        const a = h[k],
            b = h[k + 1],
            c = h[k + nx],
            dd = h[k + nx + 1]
        return { h: a * (1 - fx) * (1 - fz) + b * fx * (1 - fz) + c * (1 - fx) * fz + dd * fx * fz, gx: ((b - a) * (1 - fz) + (dd - c) * fz) / cell, gz: ((c - a) * (1 - fx) + (dd - b) * fx) / cell }
    }
    for (let n = 0; n < droplets; n++) {
        let x = i0 + rnd() * (i1 - i0),
            z = j0 + rnd() * (j1 - j0)
        let dx = 0,
            dz = 0,
            speed = 1,
            waterV = 1,
            sediment = 0
        for (let s = 0; s < maxSteps; s++) {
            const i = Math.floor(x),
                j = Math.floor(z)
            if (i < 1 || j < 1 || i >= nx - 2 || j >= nz - 2) break
            const fx = x - i,
                fz = z - j
            const p = sample(x, z)
            dx = dx * inertia - p.gx * (1 - inertia)
            dz = dz * inertia - p.gz * (1 - inertia)
            const len = Math.hypot(dx, dz)
            if (len < 1e-9) break
            dx /= len
            dz /= len
            const nxp = x + dx,
                nzp = z + dz
            if (nxp < 1 || nzp < 1 || nxp >= nx - 2 || nzp >= nz - 2) break
            const dh = sample(nxp, nzp).h - p.h
            const cap = Math.max(-dh, minSlope) * speed * waterV * capacityK
            const k = j * nx + i
            const wgt = weight ? weight(k) : 1
            if (sediment > cap || dh > 0) {
                const amt = dh > 0 ? Math.min(dh, sediment) : (sediment - cap) * depositK
                sediment -= amt
                h[k] += amt * (1 - fx) * (1 - fz) * wgt
                h[k + 1] += amt * fx * (1 - fz) * wgt
                h[k + nx] += amt * (1 - fx) * fz * wgt
                h[k + nx + 1] += amt * fx * fz * wgt
            } else {
                // Erode over a soft brush around the droplet (a single cell would dig 1-cell grooves).
                const amt = Math.min((cap - sediment) * erodeK, -dh) * wgt
                if (i < BR + 1 || j < BR + 1 || i >= nx - BR - 2 || j >= nz - BR - 2) {
                    h[k] -= amt * (1 - fx) * (1 - fz)
                    h[k + 1] -= amt * fx * (1 - fz)
                    h[k + nx] -= amt * (1 - fx) * fz
                    h[k + nx + 1] -= amt * fx * fz
                } else for (let b = 0; b < brush.length; b += 3) h[(j + brush[b + 1]) * nx + i + brush[b]] -= amt * brush[b + 2]
                sediment += amt
            }
            speed = Math.sqrt(Math.max(0, speed * speed - dh * gravity))
            waterV *= 1 - evaporate
            x = nxp
            z = nzp
        }
    }
}
