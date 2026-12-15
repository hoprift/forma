/**
 * MCP / browser op for the procedural variant generator. Merged into the central registry by the coordinator.
 * Returns compact JSON only (no images, no base64). save=true writes every variant as a NEW library entry;
 * dryRun reports what would be saved without touching the library.
 */
import { z } from "zod"
import type { Op } from "./ops"
import { list, save } from "../../library"
import { readMeta, aliasOf } from "../library/store"
import { resolveRef } from "./refs"
import { pick, round, shaping } from "./shape"
import { FormaError } from "../core/errors"
import { generateVariants, generateSimilar, LOCK_KEYS, type VariantResult, type VariantToggles } from "../variants/generate"
import { findPreset, BUILTIN_PRESETS } from "../variants/presets"

const toggles = z
    .object({
        color: z.boolean().optional(),
        material: z.boolean().optional(),
        size: z.boolean().optional(),
        proportion: z.boolean().optional(),
        partCount: z.boolean().optional(),
        parameters: z.boolean().optional(),
    })
    .describe("Which aspects may vary. Omitted toggles default to true.")

type Input = {
    id: string
    count?: 4 | 8 | 12 | 16
    seed?: number
    strength?: number
    toggles?: Partial<VariantToggles>
    locks?: string[]
    preset?: string
    similar?: boolean
    save?: boolean
    dryRun?: boolean
    fields?: string[]
    mode?: "summary" | "detail"
}

export const variantOps: Record<string, Op> = {
    assets_variations: {
        description:
            "Generate deterministic procedural variants of a preset kind or library asset (colour, material, size, proportion, part count, parameters). " +
            "Same seed gives the same variants. save=true stores each variant as a new library asset (dryRun previews). mode=detail includes full recipes.",
        input: z.object({
            id: z.string().min(1).max(80).describe("Preset kind, asset UUID, UUID@revision or UUID@approved"),
            count: z
                .union([z.literal(4), z.literal(8), z.literal(12), z.literal(16)])
                .optional()
                .describe("4, 8, 12 or 16 (default 8)"),
            seed: z.number().int().min(0).max(2147483647).optional().describe("Default 1"),
            strength: z.number().min(0).max(1).optional().describe("0..1, default 0.5 or the preset's strength"),
            toggles: toggles.optional(),
            locks: z.array(z.enum(LOCK_KEYS)).max(LOCK_KEYS.length).optional().describe("Properties that must not change"),
            preset: z
                .string()
                .max(32)
                .optional()
                .describe("Style preset: " + BUILTIN_PRESETS.map((p) => p.name).join(", ")),
            similar: z.boolean().optional().describe("Lower strength around the referenced asset (Generate similar)"),
            save: z.boolean().optional().describe("Save every variant as a new library asset"),
            dryRun: z.boolean().optional(),
            fields: shaping.shape.fields,
            mode: shaping.shape.mode,
        }),
        mcp: true,
        browser: true,
        run: (i: Input) => {
            const base = resolveRef(i.id, list(), (id) => readMeta(id).approvedRevision, aliasOf)
            if (i.preset && !findPreset(i.preset)) throw new FormaError("INVALID", "Unknown preset " + i.preset + ". Known: " + BUILTIN_PRESETS.map((p) => p.name).join(", "))
            const opts = { count: i.count ?? 8, seed: i.seed ?? 1, strength: i.strength, toggles: i.toggles, locks: i.locks, preset: i.preset }
            let variants: VariantResult[]
            try {
                variants = i.similar ? generateSimilar(base.asset, opts) : generateVariants(base.asset, opts)
            } catch (e) {
                throw new FormaError("INVALID", "Cannot generate variants: " + (e as Error).message)
            }
            const rows = variants.map((v) => {
                const row = { index: v.index, seed: v.seed, name: v.asset.name, triangles: v.triangles, size: v.size, changes: v.changes }
                return i.mode === "detail" ? { ...row, asset: v.asset } : row
            })
            const out: Record<string, unknown> = {
                base: { ref: i.id, id: base.id, ...(base.revision ? { revision: base.revision } : {}), name: base.asset.name, preset: base.preset },
                count: variants.length,
                requested: opts.count,
                seed: opts.seed,
                ...(i.preset ? { preset: findPreset(i.preset)!.name } : {}),
                variants: rows.map((r) => round(pick(r, i.fields))),
            }
            if (i.save) {
                if (i.dryRun) out.wouldSave = variants.map((v) => ({ index: v.index, name: v.asset.name }))
                else out.saved = variants.map((v) => ({ index: v.index, ...(({ id, revision }) => ({ id, revision }))(save(v.asset)), name: v.asset.name }))
            }
            if (i.dryRun) out.dryRun = true
            return out
        },
    },
}
