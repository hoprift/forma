import { z } from "zod"
import { parseWorld, smartAsset, type Prop, type World } from "./schema"

const profiles = {
    orchard: {
        action: "harvest",
        prompt: "Pick apple",
        material: "wood",
        animation: "reach",
        item: "apple",
        count: 3,
        nutrition: 15,
        ticks: 3600,
    },
    spring: {
        action: "draw",
        prompt: "Collect water",
        material: "water",
        animation: "scoop",
        item: "water",
        count: 5,
        ticks: 300,
    },
    timber: { action: "gather", prompt: "Gather wood", material: "wood", animation: "chop", item: "wood", count: 4, ticks: 7200 },
    quarry: { action: "mine", prompt: "Mine stone", material: "stone", animation: "strike", item: "stone", count: 3 },
    chest: { action: "open", prompt: "Open chest", material: "wood", animation: "open", item: "coin", count: 5 },
    forge: { action: "forge", prompt: "Use forge", material: "metal", animation: "strike" },
} as const

export const wiringRule = z
    .strictObject({
        profile: z.enum(["orchard", "spring", "timber", "quarry", "chest", "forge"]),
        asset: z.uuid().optional(),
        revision: z.number().int().positive().optional(),
        range: z.number().min(0.2).max(20).default(2.5),
        amount: z.number().int().min(1).max(1000).optional(),
        respawn: z.number().int().min(0).max(8640000).optional(),
    })
    .refine((r) => Boolean(r.asset) === Boolean(r.revision), "Specify both asset and revision")
    .refine((r) => r.profile !== "forge" || (r.amount === undefined && r.respawn === undefined), "Stations do not have stock")

type Bounds = { min: number[]; max: number[] }
export function wireGame(world: World, rules: z.input<typeof wiringRule>[], bounds: (p: Prop) => Bounds | undefined) {
    const specs = rules.map((rule) => wiringRule.parse(rule))
    const wired: string[] = []
    const next = structuredClone(world)
    for (const p of next.props) {
        if (p.smart) continue
        const hits = specs.filter((r) =>
            r.asset ? r.asset === p.ref?.asset && r.revision === p.ref.revision : p.tags?.includes("game:" + r.profile)
        )
        if (!hits.length) continue
        if (hits.length !== 1) throw Error("Ambiguous gameplay binding for " + p.id)
        if (p.ref?.mode !== "pinned" || !p.ref.revision) throw Error("Pin the gameplay asset first: " + p.id)
        const box = bounds(p)
        if (!box) throw Error("Unresolved asset: " + p.id)
        const rule = hits[0],
            spec = profiles[rule.profile]
        const { action, prompt, material, animation } = spec
        const ticks = rule.respawn ?? ("ticks" in spec ? spec.ticks : 0)
        // The socket lives in model space. The exporter applies the complete parent hierarchy.
        const center = box.min.map((lo, i) => (lo + box.max[i]) / 2)
        center[1] = Math.min(center[1], box.min[1] + 1)
        p.smart = smartAsset.parse({
            sockets: [{ id: "use", at: center }],
            anchor: "use",
            interaction: { action, range: rule.range },
            binding: {
                prompt,
                material,
                animation,
                ...("item" in spec && { item: spec.item }),
                ...("nutrition" in spec && { nutrition: spec.nutrition }),
            },
            ...("item" in spec && { slots: 1, inventory: { [spec.item]: rule.amount ?? spec.count } }),
            ...(ticks && { regrow: { ticks } }),
        })
        wired.push(p.id)
    }
    return { world: parseWorld(next), wired }
}
