/**
 * Procedural variant generator. Pure and deterministic (Node and browser): the same base recipe and options
 * always produce identical variants. Every candidate is validated with schema.parse + build + stats and
 * rejected (with a bounded, deterministic retry) if it is invalid, exceeds the workload limit or duplicates
 * the base or an earlier variant.
 *
 * What may change, per toggle:
 *   color       unlocked colour slots (HSL jitter, preset palettes, style palettes)
 *   material    surface, style tag, named material for slot 3
 *   size        uniform scale of the unlocked axes
 *   proportion  per-axis change, the axis ratio relative to the base never exceeds 1.6
 *   partCount   `count` for kinds that use it (catalog.adjustable), repeat/count of assembly parts
 *   parameters  generator seed (where it matters), small size/position jitter of assembly parts
 */
import { schema, workload, adjustable, labels, families, type Asset, type Kind } from "../../catalog"
import { build, stats } from "../../model"
import { styles, materials } from "../../tools3d"
import { findPreset, variantPresetSchema, type VariantPreset } from "./presets"

export const VARIANT_COUNTS = [4, 8, 12, 16] as const
export type VariantCount = (typeof VARIANT_COUNTS)[number]
export const LOCK_KEYS = ["width", "height", "depth", "count", "colors.0", "colors.1", "colors.2", "surface", "style", "seed", "parts"] as const
export type LockKey = (typeof LOCK_KEYS)[number]
export type VariantToggles = { color: boolean; material: boolean; size: boolean; proportion: boolean; partCount: boolean; parameters: boolean }
export const DEFAULT_TOGGLES: VariantToggles = { color: true, material: true, size: true, proportion: true, partCount: true, parameters: true }
export type VariantOptions = {
    count: VariantCount
    seed: number
    /** 0..1, default 0.5 (or the preset's strength). */
    strength?: number
    toggles?: Partial<VariantToggles>
    locks?: readonly string[]
    /** Preset name (built-in or custom) or a preset object. */
    preset?: string | VariantPreset
}
export type VariantResult = {
    /** 0-based position in the result set. */
    index: number
    asset: Asset
    /** Seed of the accepted candidate (derived from options.seed, index and attempt). */
    seed: number
    triangles: number
    size: number[]
    changes: string[]
}

/** Maximum axis ratio (relative to the base) that proportion/size changes may introduce. */
export const MAX_AXIS_RATIO = 1.6
const ATTEMPTS = 10
const AXES = ["width", "height", "depth"] as const
const PRIMITIVES = new Set(["box", "cylinder", "sphere", "cone", "bevel", "pipe", "link", "extrude", "lathe"])
const SURFACES = ["Matte", "Polished", "Metal", "Grain"] as const
const STYLE_NAMES = Object.keys(styles) as (keyof typeof styles)[]
const MATERIAL_NAMES = Object.keys(materials) as (keyof typeof materials)[]

// ---------- Seeded randomness ----------

export function mulberry32(a: number) {
    return () => {
        a = (a + 0x6d2b79f5) | 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}
function mix32(...values: number[]) {
    let h = 2166136261
    for (const v of values) {
        h = Math.imul(h ^ (v | 0), 16777619)
        h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
        h ^= h >>> 12
    }
    return h >>> 0
}
function hashString(s: string) {
    let h = 2166136261
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
    return h >>> 0
}
type Rng = () => number
const pick = <T>(rng: Rng, list: readonly T[]) => list[Math.floor(rng() * list.length) % list.length]
const signed = (rng: Rng) => rng() * 2 - 1
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const r3 = (v: number) => Math.round(v * 1000) / 1000

// ---------- Colour helpers ----------

function hexToHsl(hex: string): [number, number, number] {
    const n = parseInt(hex.slice(1), 16)
    const r = ((n >> 16) & 255) / 255,
        g = ((n >> 8) & 255) / 255,
        b = (n & 255) / 255
    const max = Math.max(r, g, b),
        min = Math.min(r, g, b),
        l = (max + min) / 2
    if (max === min) return [0, 0, l]
    const d = max - min,
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
    return [h * 60, s, l]
}
function hslToHex(h: number, s: number, l: number) {
    h = ((h % 360) + 360) % 360
    const c = (1 - Math.abs(2 * l - 1)) * s,
        x = c * (1 - Math.abs(((h / 60) % 2) - 1)),
        m = l - c / 2
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
    return "#" + [r, g, b].map((v) => Math.round(clamp(v + m, 0, 1) * 255).toString(16).padStart(2, "0")).join("")
}
function mixHex(a: string, b: string, t: number) {
    const pa = parseInt(a.slice(1), 16),
        pb = parseInt(b.slice(1), 16)
    return (
        "#" +
        [16, 8, 0]
            .map((sh) => {
                const va = (pa >> sh) & 255,
                    vb = (pb >> sh) & 255
                return Math.round(va + (vb - va) * t)
                    .toString(16)
                    .padStart(2, "0")
            })
            .join("")
    )
}

// ---------- Labels ----------

/** Human readable label of a lock key for a kind ("colors.0" → "Awning" for stalls). */
export function lockLabel(kind: Kind, key: string) {
    if (key.startsWith("colors.")) {
        const i = Number(key.slice(7))
        return labels[kind]?.[i] ?? "Color " + (i + 1)
    }
    if (key === "count") return adjustable[kind] ?? "Count"
    return key[0].toUpperCase() + key.slice(1)
}
function resolvePreset(p: VariantOptions["preset"]): VariantPreset | undefined {
    if (!p) return undefined
    if (typeof p === "string") {
        const found = findPreset(p)
        if (!found) throw new Error("Unknown variant preset " + p)
        return found
    }
    return variantPresetSchema.parse(p)
}
/** Recipe identity without the name, used to reject duplicates. */
function identity(a: Asset) {
    const { name: _name, ...rest } = a
    return JSON.stringify(rest)
}

// ---------- Mutation ----------

type Ctx = { rng: Rng; strength: number; toggles: VariantToggles; locked: Set<string>; preset?: VariantPreset; variantSeed: number }

function mutate(base: Asset, ctx: Ctx): { asset: Asset; changes: string[] } {
    const { rng, strength: k, toggles, locked, preset } = ctx
    const a: Asset = JSON.parse(JSON.stringify(base))
    const changes: string[] = []
    const kind = a.kind
    const slotName = (i: number) => labels[kind]?.[i] ?? "Color " + (i + 1)

    // --- Material: surface, style, named material in slot 3 ---
    const fixedSlots = new Set<number>()
    if (toggles.material) {
        if (!locked.has("surface") && rng() < 0.3 + 0.5 * k) {
            const next = pick(rng, preset?.surfaces ?? SURFACES)
            const prev = a.surface ?? "Matte"
            if (next !== prev) {
                a.surface = next
                changes.push("Surface " + prev + " → " + next)
            }
        }
        if (!locked.has("style") && rng() < (preset?.styles?.length ? 0.5 : 0.25) * k) {
            const next = pick(rng, preset?.styles?.length ? preset.styles : STYLE_NAMES)
            if (next !== a.style) {
                changes.push("Style " + (a.style ?? "none") + " → " + next)
                a.style = next
            }
        }
        if (!locked.has("colors.2") && rng() < (preset?.materials?.length ? 0.5 : 0.35) * k) {
            const name = pick(rng, preset?.materials?.length ? preset.materials : MATERIAL_NAMES)
            const hex = materials[name]
            if (hex.toLowerCase() !== a.colors[2].toLowerCase()) {
                a.colors[2] = hex
                fixedSlots.add(2)
                changes.push(slotName(2) + " → " + name + " " + hex)
            }
        }
    }

    // --- Colour slots ---
    if (toggles.color) {
        const palette = preset ? pick(rng, preset.palettes) : undefined
        const stylePalette = !preset && rng() < 0.2 * k ? styles[pick(rng, STYLE_NAMES)] : undefined
        const hueRange = (preset ? 14 : 36) * k
        const satBias = (preset?.saturation ?? 0) * (0.5 + 0.5 * k)
        const lightBias = (preset?.lightness ?? 0) * (0.5 + 0.5 * k)
        for (let i = 0; i < 3; i++) {
            // Draw every slot's numbers even when locked so a lock never shifts the others' randomness.
            const draws = [rng(), rng(), rng(), rng()]
            if (locked.has("colors." + i) || fixedSlots.has(i)) continue
            const prev = a.colors[i]
            let c = prev
            if (palette) c = mixHex(c, palette[i], 0.45 + 0.55 * k)
            else if (stylePalette) c = mixHex(c, stylePalette[i], 0.6)
            const [h, s, l] = hexToHsl(c)
            const jitter = draws[0] < 0.25 ? 0.3 : 1 // some slots stay close to their source
            c = hslToHex(
                h + (draws[1] * 2 - 1) * hueRange * jitter,
                clamp(s + (draws[2] * 2 - 1) * 0.14 * k * jitter + satBias, 0.03, 0.97),
                clamp(l + (draws[3] * 2 - 1) * 0.1 * k * jitter + lightBias, 0.08, 0.93)
            )
            if (c !== prev.toLowerCase()) {
                a.colors[i] = c
                changes.push(slotName(i) + " " + prev.toLowerCase() + " → " + c)
            }
        }
    }

    // --- Size and proportion ---
    const free = AXES.filter((ax) => !locked.has(ax))
    if ((toggles.size || toggles.proportion) && free.length) {
        const logs = { width: 0, height: 0, depth: 0 }
        const L = Math.log(MAX_AXIS_RATIO)
        if (toggles.size) {
            const tendency = preset?.scale ? Math.log(preset.scale) * (0.5 + 0.5 * k) : 0
            const u = signed(rng) * Math.log(1.28) * k + tendency
            for (const ax of free) logs[ax] += u
        }
        if (toggles.proportion) {
            AXES.forEach((ax, i) => {
                const v = signed(rng) * (L / 2) * 0.9 * k + (preset?.proportion ? Math.log(preset.proportion[i]) * (0.5 + 0.5 * k) : 0)
                if (!locked.has(ax)) logs[ax] += v
            })
        }
        // Keep all axis ratios (relative to the base) inside MAX_AXIS_RATIO. Locked axes stay at log 0.
        const window = L * 0.98
        const values = AXES.map((ax) => logs[ax])
        let center = (Math.max(...values) + Math.min(...values)) / 2
        if (free.length < 3) center = clamp(center, -window / 2, window / 2)
        for (const ax of free) logs[ax] = clamp(logs[ax], center - window / 2, center + window / 2)
        for (const ax of free) {
            const next = r3(clamp(base[ax] * Math.exp(logs[ax]), 0.5, 1.8))
            if (Math.abs(next - base[ax]) >= 0.005) {
                a[ax] = next
                changes.push(ax[0].toUpperCase() + ax.slice(1) + " " + base[ax].toFixed(2) + " → " + next.toFixed(2))
            }
        }
    }

    // --- Part count ---
    if (toggles.partCount) {
        if (adjustable[kind] && !locked.has("count")) {
            const span = Math.max(1, Math.round(a.count * 0.45 * k))
            const delta = Math.round(signed(rng) * span) || (rng() < 0.5 ? -1 : 1)
            const next = clamp(a.count + delta, 3, 16)
            if (k > 0 && next !== a.count) {
                changes.push(adjustable[kind] + " " + a.count + " → " + next)
                a.count = next
            }
        }
        if (a.parts && !locked.has("parts")) {
            a.parts.forEach((p, idx) => {
                const r = rng(),
                    r2 = rng()
                if (p.locked || p.hidden || k === 0) return
                const label = p.name ?? p.id ?? p.type + " " + (idx + 1)
                if ((p.repeat ?? 1) > 1 && r < 0.6) {
                    const rep = p.repeat!
                    const span = Math.max(1, Math.round(rep * 0.4 * k))
                    const next = clamp(rep + (Math.round((r2 * 2 - 1) * span) || (r2 < 0.5 ? -1 : 1)), 2, 24)
                    if (next !== rep) {
                        const before = workload(a)
                        p.repeat = next
                        if (workload(a) > 256 && workload(a) > before) p.repeat = rep
                        else changes.push("Repeat " + label + " " + rep + " → " + next)
                    }
                } else if (!p.snapshot && !PRIMITIVES.has(p.type) && adjustable[p.type as Kind] && r < 0.5) {
                    const cur = p.count ?? families[p.type as Kind][5]
                    const span = Math.max(1, Math.round(cur * 0.35 * k))
                    const next = clamp(cur + (Math.round((r2 * 2 - 1) * span) || 1), 3, 16)
                    if (next !== cur) {
                        p.count = next
                        changes.push(adjustable[p.type as Kind] + " of " + label + " " + cur + " → " + next)
                    }
                }
            })
        }
    }

    // --- Parameters: seed and small part jitter ---
    if (toggles.parameters) {
        const seedMatters = kind !== "assembly" || (a.parts ?? []).some((p) => !p.snapshot && !PRIMITIVES.has(p.type))
        const nextSeed = Math.floor(rng() * 100000)
        if (seedMatters && !locked.has("seed") && rng() < 0.4 + 0.6 * k && nextSeed !== a.seed) {
            changes.push("Seed " + a.seed + " → " + nextSeed)
            a.seed = nextSeed
        }
        if (a.parts && !locked.has("parts") && k > 0) {
            let jittered = 0
            for (const p of a.parts) {
                if (p.locked || p.hidden || p.type === "pipe" || p.type === "link" || !p.size) continue
                // Identical / mirrored parts (same type, size, |x|, y, |z|) get identical jitter so symmetry holds.
                const sig = [p.type, ...p.size, Math.abs(p.at[0]), p.at[1], Math.abs(p.at[2])].map((v) => (typeof v === "number" ? v.toFixed(3) : v)).join("|")
                const pr = mulberry32(mix32(ctx.variantSeed, hashString(sig)))
                // Growth-biased size jitter (-2 % .. +6 % x strength) keeps parts in contact; positions move at most 1 % of size.
                const size = p.size.map((v) => r3(clamp(v * (1 + (pr() * 0.08 - 0.02) * k), 0.001, 100))) as [number, number, number]
                const at = p.at.map((v, i) => {
                    const d = (pr() * 2 - 1) * 0.01 * k * size[i]
                    if (i !== 1 && Math.abs(v) < 1e-6) return v // centred parts stay centred
                    return r3(clamp(v + (i === 1 ? d : Math.sign(v) * d), -500, 500))
                }) as [number, number, number]
                if (size.some((v, i) => v !== p.size![i]) || at.some((v, i) => v !== p.at[i])) {
                    p.size = size
                    p.at = at
                    jittered++
                }
            }
            if (jittered) changes.push("Part shapes ±" + Math.round(6 * k) + " % (" + jittered + " parts)")
        }
    }
    return { asset: a, changes }
}

function measure(a: Asset) {
    const m = build(a)
    try {
        const s = stats(m)
        return { triangles: s.triangles, size: s.size }
    } finally {
        m.geometry.dispose()
        ;(m.material as { dispose(): void }).dispose()
    }
}
function ratioOk(base: Asset, a: Asset) {
    const r = AXES.map((ax) => a[ax] / base[ax])
    return Math.max(...r) / Math.min(...r) <= MAX_AXIS_RATIO + 1e-6
}
function variantName(stem: string, suffix: string) {
    return (stem.slice(0, 48 - suffix.length).trimEnd() + suffix).trim()
}

/**
 * Lazy, deterministic variant stream. The sync and async APIs both iterate this, so they agree exactly.
 * Indices whose attempts all fail are skipped, so fewer than opts.count results are possible
 * (e.g. when every property is locked).
 */
export function* variantStream(input: Asset, opts: VariantOptions, naming?: (index: number) => string): Generator<VariantResult> {
    const base = schema.parse(input)
    const preset = resolvePreset(opts.preset)
    const strength = clamp(opts.strength ?? preset?.strength ?? 0.5, 0, 1)
    const toggles = { ...DEFAULT_TOGGLES, ...opts.toggles }
    const locked = new Set(opts.locks ?? [])
    const count = (VARIANT_COUNTS as readonly number[]).includes(opts.count) ? opts.count : 8
    const seed = Math.trunc(opts.seed) | 0
    const seen = new Set([identity(base)])
    const stem = base.name
    for (let index = 0; index < count; index++) {
        for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
            const variantSeed = mix32(seed, index, attempt)
            const { asset: raw, changes } = mutate(base, { rng: mulberry32(variantSeed), strength, toggles, locked, preset, variantSeed })
            if (!changes.length) continue
            raw.name = naming ? naming(index) : variantName(stem, " V" + (index + 1))
            let asset: Asset
            try {
                asset = schema.parse(raw)
                if (workload(asset) > 256 || !ratioOk(base, asset)) continue
                const key = identity(asset)
                if (seen.has(key)) continue
                const m = measure(asset)
                seen.add(key)
                yield { index, asset, seed: variantSeed, triangles: m.triangles, size: m.size, changes }
                break
            } catch {
                continue
            }
        }
    }
}

/** Generate `opts.count` validated variants of `base`. Deterministic: same input ⇒ identical output. */
export function generateVariants(base: Asset, opts: VariantOptions): VariantResult[] {
    return [...variantStream(base, opts)]
}

/** Strength used by "Generate similar": a fraction of the requested strength. */
export const similarStrength = (s = 0.5) => clamp(s * 0.35, 0.05, 0.35)
function similarNaming(variant: VariantResult | Asset) {
    const name = "asset" in variant ? variant.asset.name : variant.name
    const stem = name.replace(/\.\d+$/, "")
    return (i: number) => variantName(stem, "." + (i + 1))
}
/** Variants around a chosen variant with a lower strength. Names continue as "<variant name>.1", ".2", ... */
export function generateSimilar(variant: VariantResult | Asset, opts: VariantOptions): VariantResult[] {
    const base = "asset" in variant ? variant.asset : variant
    return [...variantStream(base, { ...opts, strength: similarStrength(opts.strength) }, similarNaming(variant))]
}

/**
 * Async variant of generateVariants / generateSimilar for the UI: yields to the event loop after every
 * variant so 16 variants never block the main thread for long. Results are identical to the sync API.
 */
export async function generateVariantsAsync(
    base: Asset | VariantResult,
    opts: VariantOptions,
    hooks: { similar?: boolean; signal?: AbortSignal; onResult?: (r: VariantResult) => void } = {}
): Promise<VariantResult[]> {
    const asset = "asset" in base ? base.asset : base
    const stream = hooks.similar
        ? variantStream(asset, { ...opts, strength: similarStrength(opts.strength) }, similarNaming(base))
        : variantStream(asset, opts)
    const out: VariantResult[] = []
    for (;;) {
        await new Promise((r) => setTimeout(r, 0))
        if (hooks.signal?.aborted) break
        const next = stream.next()
        if (next.done) break
        out.push(next.value)
        hooks.onResult?.(next.value)
    }
    return out
}
