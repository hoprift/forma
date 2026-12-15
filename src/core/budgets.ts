/**
 * Central performance budgets. Used by the editor footer, Quality Lab, CLI, MCP and export.
 *
 * Derivation (measured 2026-12-15 with build + quality.level, see docs/QUALITY.md):
 *   Reference LOD0 triangles: Market Stall 6796, Park Bench 228, Street Lamp 404,
 *   Sole Scooter v2 1276, Rio Fruit Crate v2 1048, Sole Piazza Lamp v2 768,
 *   vegetation generators palm 544, oak 330, fir 106, sakura 330.
 *   Default LOD0 budget = 1.5 x largest reference of the class, rounded up to 250.
 *   LOD1 = 60 % and LOD2 = 25 % of LOD0 (measured simplifier ratios are 54 % and 22 %).
 * Budgets only produce warnings. They never block saving existing assets. An explicit budget passed to
 * validate/export keeps its old meaning and wins over everything else.
 */
import { z } from "zod"

export const ASSET_TYPES = ["Small Props", "Medium Props", "Large Props", "Vehicles", "Architecture", "Vegetation", "Hero Assets"] as const
export type AssetType = (typeof ASSET_TYPES)[number]
export type Budget = { triangles: [number, number, number]; drawCalls: number; materials: number }

const up = (n: number, step: number) => Math.ceil(n / step) * step
function derive(reference: number): Budget {
    const lod0 = up(reference * 1.5, 250)
    return { triangles: [lod0, up(lod0 * 0.6, 50), up(lod0 * 0.25, 50)], drawCalls: 1, materials: 1 }
}
/** Largest reference model per class (LOD0 triangles) and its name. */
export const REFERENCES: Record<AssetType, { model: string; triangles: number }> = {
    "Small Props": { model: "Sole Scooter v2 / Rio Fruit Crate v2", triangles: 1276 },
    "Medium Props": { model: "Sole Piazza Lamp v2 / Street Lamp / Park Bench", triangles: 768 },
    "Large Props": { model: "Market Stall", triangles: 6796 },
    Vehicles: { model: "Sole Scooter v2", triangles: 1276 },
    Architecture: { model: "Market Stall", triangles: 6796 },
    Vegetation: { model: "Palm generator", triangles: 544 },
    "Hero Assets": { model: "2 x Market Stall", triangles: 13592 },
}
export const DEFAULT_BUDGETS: Record<AssetType, Budget> = Object.fromEntries(ASSET_TYPES.map((t) => [t, derive(REFERENCES[t].triangles)])) as Record<
    AssetType,
    Budget
>

export const budgetOverride = z.strictObject({
    triangles: z.tuple([z.number().int().positive(), z.number().int().positive(), z.number().int().positive()]).optional(),
    drawCalls: z.number().int().positive().optional(),
    materials: z.number().int().positive().optional(),
})
export type BudgetOverride = z.infer<typeof budgetOverride>

const words = (s: string) => s.toLowerCase()
const VEG = /\b(palm|oak|fir|pine|sakura|tree|olive|cactus|reeds?|grass|aloe|protea|heliconia|shrub|hedge|bush|flower|fern)\b/
const VEH = /\b(taxi|scooter|car|cart|wagon|sailer|boat|bike|bus|truck|cable car|skis?|kart)\b/
const ARCH = /\b(stall|house|villa|stand|grandstand|stop|awning|door|shutter|wall|tower|kiosk|gate|bridge|arch|promenade)\b/
/**
 * Asset type from explicit metadata, else from generator kind, name and measured size.
 * size = bounding box in metres.
 */
export function classify(input: { kind: string; name: string; size?: number[]; explicit?: string }): AssetType {
    if (input.explicit && (ASSET_TYPES as readonly string[]).includes(input.explicit)) return input.explicit as AssetType
    const n = words(input.kind + " " + input.name)
    if (["palm", "oak", "fir", "sakura"].includes(input.kind) || (VEG.test(n) && !/crate|box|bed|pot/.test(n))) return "Vegetation"
    if (VEH.test(n) && !/bus stop/.test(n)) return "Vehicles"
    if (["stall", "house", "stand", "promenade"].includes(input.kind) || ARCH.test(n)) return "Architecture"
    // Slim, tall props (lamps, poles) count by footprint and 60 % of their height.
    const [x = 1, y = 1, z = 1] = input.size ?? []
    const span = Math.max(x, z, y * 0.6)
    return span < 2 ? "Small Props" : span <= 5 ? "Medium Props" : "Large Props"
}
export function budgetFor(type: AssetType, override?: BudgetOverride): Budget {
    const base = DEFAULT_BUDGETS[type]
    return {
        triangles: override?.triangles ?? base.triangles,
        drawCalls: override?.drawCalls ?? base.drawCalls,
        materials: override?.materials ?? base.materials,
    }
}
export type BudgetUse = { lod: number; triangles: number; budget: number; ratio: number; within: boolean }
export function usage(triangles: number[], budget: Budget): BudgetUse[] {
    return triangles.map((t, lod) => {
        const b = budget.triangles[Math.min(lod, 2)]
        return { lod, triangles: t, budget: b, ratio: +(t / b).toFixed(3), within: t <= b }
    })
}
