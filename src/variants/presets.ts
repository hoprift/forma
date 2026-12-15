/**
 * Variant presets. A preset only biases the generator: palette choices (style palettes, named materials and
 * hand-picked hex lists), surface choices, size/proportion tendencies and a default strength. The generator still
 * writes plain recipe fields, so every result stays an ordinary editable recipe.
 *
 * Custom presets live in localStorage under "forma.variantPresets" (browser only, guarded for Node).
 */
import { z } from "zod"
import { styles, materials } from "../../tools3d"

const hex = z.string().regex(/^#[0-9a-f]{6}$/i)
const SURFACES = ["Matte", "Polished", "Metal", "Grain"] as const
const STYLES = ["Riviera", "Alpine", "Safari", "Neon"] as const
const MATERIAL_NAMES = Object.keys(materials) as [keyof typeof materials, ...(keyof typeof materials)[]]

export const variantPresetSchema = z.strictObject({
    name: z.string().trim().min(1).max(32),
    description: z.string().max(120).optional(),
    /** Complete 3-slot palettes. A variant picks one and blends it into the unlocked slots. */
    palettes: z.array(z.tuple([hex, hex, hex])).min(1).max(12),
    /** Named materials from tools3d.materials offered for the material slot (slot 3, usually timber/frame/trim). */
    materials: z.array(z.enum(MATERIAL_NAMES)).max(8).optional(),
    /** Surfaces to pick from (repeats act as weights). */
    surfaces: z.array(z.enum(SURFACES)).min(1).max(8),
    /** Optional style tags to pick from. */
    styles: z.array(z.enum(STYLES)).max(4).optional(),
    /** Uniform scale tendency, e.g. 1.08 = slightly larger on average. 0.8 - 1.25. */
    scale: z.number().min(0.8).max(1.25).optional(),
    /** Per-axis proportion tendency (width, height, depth). 0.85 - 1.18 each. */
    proportion: z.tuple([z.number().min(0.85).max(1.18), z.number().min(0.85).max(1.18), z.number().min(0.85).max(1.18)]).optional(),
    /** Saturation / lightness bias applied to colour jitter, -0.3 - 0.3. */
    saturation: z.number().min(-0.3).max(0.3).optional(),
    lightness: z.number().min(-0.3).max(0.3).optional(),
    /** Suggested strength 0 - 1. */
    strength: z.number().min(0).max(1),
    custom: z.boolean().optional(),
})
export type VariantPreset = z.infer<typeof variantPresetSchema>

const s = styles
export const BUILTIN_PRESETS: VariantPreset[] = [
    {
        name: "Mediterranean",
        description: "Terracotta, limestone and sea blue. Matte and grain surfaces.",
        palettes: [
            [s.Riviera[0], s.Riviera[1], s.Riviera[2]],
            ["#c9563a", "#f3e2bd", "#2f7f8f"],
            ["#d8743f", "#fff1d0", "#3b6f9e"],
            ["#b84b34", "#ead5ab", "#58744a"],
        ],
        materials: ["Terracotta", "Limestone", "Sea", "Oak"],
        surfaces: ["Matte", "Matte", "Grain"],
        styles: ["Riviera"],
        scale: 1,
        strength: 0.45,
    },
    {
        name: "Tropical",
        description: "Saturated greens, coral and turquoise. Slightly taller.",
        palettes: [
            ["#ff6f59", "#ffe08a", "#1f9e89"],
            ["#2bb673", "#b8e05a", "#a86537"],
            ["#ff4f7b", "#fff2ca", "#18a5a5"],
            ["#f99821", "#76ad44", "#bd723c"],
        ],
        materials: ["Oak", "Cedar", "Sea", "Pine"],
        surfaces: ["Polished", "Matte"],
        styles: ["Safari", "Riviera"],
        scale: 1.04,
        proportion: [1, 1.06, 1],
        saturation: 0.12,
        strength: 0.6,
    },
    {
        name: "Industrial",
        description: "Iron, steel grey and safety accents. Metal surfaces, sturdier proportions.",
        palettes: [
            ["#3a4652", "#c9ced4", "#e8a13a"],
            ["#2d3640", "#8b96a1", "#d2502f"],
            ["#4d5359", "#d8d2c4", "#344453"],
        ],
        materials: ["Iron", "Brass"],
        surfaces: ["Metal", "Metal", "Matte"],
        styles: ["Alpine"],
        scale: 1.06,
        proportion: [1.06, 0.96, 1.06],
        saturation: -0.12,
        strength: 0.4,
    },
    {
        name: "Urban",
        description: "Muted city tones, dark frames, polished accents.",
        palettes: [
            ["#324457", "#e9e4d8", "#bc8851"],
            ["#22313f", "#f0c75e", "#6f7a84"],
            ["#5b6770", "#f4ede0", "#2a2f35"],
        ],
        materials: ["Iron", "Brass", "Limestone"],
        surfaces: ["Polished", "Matte", "Metal"],
        styles: ["Alpine", "Riviera"],
        proportion: [0.97, 1.05, 0.97],
        saturation: -0.06,
        strength: 0.4,
    },
    {
        name: "Minimal",
        description: "Few, calm colours and clean surfaces. Slightly smaller.",
        palettes: [
            ["#e9e7e2", "#c8c5bf", "#2b2d30"],
            ["#f4f1ea", "#d9d4ca", "#55585c"],
            ["#1f2124", "#e6e3dc", "#9a958c"],
        ],
        materials: ["Limestone", "Iron"],
        surfaces: ["Matte", "Polished"],
        scale: 0.96,
        saturation: -0.25,
        strength: 0.3,
    },
    {
        name: "Colorful",
        description: "Bold, high-contrast slots. Strongest variation.",
        palettes: [
            [s.Neon[0], s.Neon[1], s.Neon[2]],
            ["#ff5a36", "#ffd23f", "#3a86ff"],
            ["#8338ec", "#ffbe0b", "#06d6a0"],
            ["#ef476f", "#fff2ca", "#118ab2"],
        ],
        materials: ["Brass", "Sea", "Terracotta"],
        surfaces: ["Polished", "Matte"],
        styles: ["Neon", "Riviera"],
        saturation: 0.18,
        strength: 0.75,
    },
    {
        name: "Weathered",
        description: "Faded paint, grey timber and grain surfaces.",
        palettes: [
            ["#9c6b4e", "#d8ccb4", "#5e5a52"],
            ["#7d8a7a", "#cfc6b0", "#6b4f3a"],
            ["#a5563f", "#e0d3b8", "#4f5d63"],
        ],
        materials: ["Cedar", "Oak", "Iron"],
        surfaces: ["Grain", "Grain", "Matte"],
        styles: ["Safari", "Alpine"],
        scale: 0.98,
        saturation: -0.2,
        lightness: -0.04,
        strength: 0.45,
    },
]

const KEY = "forma.variantPresets"
function storage(): Storage | undefined {
    try {
        // Check window first: Node 22+ exposes a warning-emitting localStorage global.
        return typeof window === "undefined" || typeof window.localStorage === "undefined" ? undefined : window.localStorage
    } catch {
        return undefined
    }
}
/** Custom presets from localStorage. Invalid entries are skipped. Always [] in Node. */
export function loadCustomPresets(): VariantPreset[] {
    const st = storage()
    if (!st) return []
    try {
        const raw = JSON.parse(st.getItem(KEY) ?? "[]")
        if (!Array.isArray(raw)) return []
        return raw.flatMap((p) => {
            const r = variantPresetSchema.safeParse(p)
            return r.success ? [{ ...r.data, custom: true }] : []
        })
    } catch {
        return []
    }
}
function writeCustom(list: VariantPreset[]) {
    const st = storage()
    if (!st) throw new Error("Custom presets need browser storage")
    st.setItem(KEY, JSON.stringify(list))
}
/** Save (or replace by name) a custom preset. Built-in names are reserved. Returns the new custom list. */
export function saveCustomPreset(p: VariantPreset): VariantPreset[] {
    const parsed = { ...variantPresetSchema.parse(p), custom: true }
    if (BUILTIN_PRESETS.some((b) => b.name.toLowerCase() === parsed.name.toLowerCase())) throw new Error("Preset name " + parsed.name + " is built in")
    const list = [...loadCustomPresets().filter((c) => c.name.toLowerCase() !== parsed.name.toLowerCase()), parsed]
    writeCustom(list)
    return list
}
export function deleteCustomPreset(name: string): VariantPreset[] {
    const list = loadCustomPresets().filter((c) => c.name !== name)
    writeCustom(list)
    return list
}
export function allPresets(): VariantPreset[] {
    return [...BUILTIN_PRESETS, ...loadCustomPresets()]
}
/** Case-insensitive lookup in built-in and custom presets. */
export function findPreset(name?: string): VariantPreset | undefined {
    if (!name) return undefined
    const n = name.trim().toLowerCase()
    return allPresets().find((p) => p.name.toLowerCase() === n)
}
