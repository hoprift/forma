/**
 * Seeded 2D noise for terrain: simplex, fractal (fBm), ridged multifractal and domain warping.
 * Pure arithmetic (no Math.random), so the same seed gives the same terrain in Node, the browser and workers.
 */
import { prng } from "../scenes/placement"

const F2 = 0.5 * (Math.sqrt(3) - 1)
const G2 = (3 - Math.sqrt(3)) / 6
const GRAD = new Float32Array([1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 0, 1, 0, -1])

export type Noise2 = (x: number, y: number) => number
const cache = new Map<number, Noise2>()
/** Simplex noise in [-1, 1] for a seed. */
export function simplex(seed: number): Noise2 {
    const hit = cache.get(seed)
    if (hit) return hit
    const rnd = prng(seed)
    const p = new Uint8Array(256)
    for (let i = 0; i < 256; i++) p[i] = i
    for (let i = 255; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1))
        const t = p[i]
        p[i] = p[j]
        p[j] = t
    }
    const perm = new Uint8Array(512)
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255]
    const fn: Noise2 = (xin, yin) => {
        const s = (xin + yin) * F2
        const i = Math.floor(xin + s),
            j = Math.floor(yin + s)
        const t = (i + j) * G2
        const x0 = xin - (i - t),
            y0 = yin - (j - t)
        const i1 = x0 > y0 ? 1 : 0,
            j1 = x0 > y0 ? 0 : 1
        const x1 = x0 - i1 + G2,
            y1 = y0 - j1 + G2
        const x2 = x0 - 1 + 2 * G2,
            y2 = y0 - 1 + 2 * G2
        const ii = i & 255,
            jj = j & 255
        let n = 0
        let t0 = 0.5 - x0 * x0 - y0 * y0
        if (t0 > 0) {
            const g = (perm[ii + perm[jj]] & 7) * 2
            t0 *= t0
            n += t0 * t0 * (GRAD[g] * x0 + GRAD[g + 1] * y0)
        }
        let t1 = 0.5 - x1 * x1 - y1 * y1
        if (t1 > 0) {
            const g = (perm[ii + i1 + perm[jj + j1]] & 7) * 2
            t1 *= t1
            n += t1 * t1 * (GRAD[g] * x1 + GRAD[g + 1] * y1)
        }
        let t2 = 0.5 - x2 * x2 - y2 * y2
        if (t2 > 0) {
            const g = (perm[ii + 1 + perm[jj + 1]] & 7) * 2
            t2 *= t2
            n += t2 * t2 * (GRAD[g] * x2 + GRAD[g + 1] * y2)
        }
        return 70 * n
    }
    if (cache.size > 64) cache.clear()
    cache.set(seed, fn)
    return fn
}

export type Fractal = { octaves: number; persistence: number; lacunarity: number; ridged: number; warp: number; scale: number }
/**
 * Fractal noise in roughly [0, 1] at world position (x, z).
 * ridged blends fBm (0) with ridged multifractal (1); warp displaces the lookup by a second noise field.
 */
export function fractal(seed: number, f: Fractal): Noise2 {
    const base = simplex(seed),
        wx = simplex(seed + 7919),
        wz = simplex(seed + 104729)
    const inv = 1 / f.scale
    let norm = 0
    for (let o = 0, a = 1; o < f.octaves; o++, a *= f.persistence) norm += a
    return (x, z) => {
        let u = x * inv,
            v = z * inv
        if (f.warp > 0) {
            // Low-frequency displacement with a bounded stretch (amplitude x frequency stays small), so the warp bends
            // landforms instead of folding the domain into streaks.
            const w = f.warp * 0.35
            const du = wx(u * 0.5 + 3.1, v * 0.5 - 1.7) + 0.3 * wx(u * 1.1 + 9.2, v * 1.1 + 4.4)
            const dv = wz(u * 0.5 - 6.3, v * 0.5 + 2.9) + 0.3 * wz(u * 1.1 - 2.2, v * 1.1 - 7.1)
            u += du * w
            v += dv * w
        }
        let sum = 0,
            ridge = 0,
            amp = 1,
            freq = 1,
            weight = 1
        for (let o = 0; o < f.octaves; o++) {
            const n = base(u * freq + o * 17.3, v * freq - o * 11.9)
            sum += n * amp
            if (f.ridged > 0) {
                let r = 1 - Math.abs(n)
                r *= r
                r *= weight
                weight = Math.min(1, r * 2)
                ridge += r * amp
            }
            amp *= f.persistence
            freq *= f.lacunarity
        }
        const fbm = (sum / norm) * 0.5 + 0.5
        if (f.ridged <= 0) return fbm
        const rd = ridge / norm
        return fbm * (1 - f.ridged) + rd * f.ridged
    }
}
export const smoothstep = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a || 1e-9)))
    return t * t * (3 - 2 * t)
}
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
