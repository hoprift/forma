/**
 * Management metadata, kept apart from immutable model revisions.
 * Format: library/meta/<assetId>.json (one file per asset) and library/meta/collections.json.
 * Every field is optional. Missing files mean: status Draft, no tags, no collections.
 */
import { z } from "zod"
import { ASSET_TYPES, budgetOverride } from "./budgets"
import { aliasSchema } from "./alias"

export const STATUSES = ["Draft", "In Review", "Approved", "Archived"] as const
export type Status = (typeof STATUSES)[number]
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
export const assetMeta = z.strictObject({
    format: z.literal("forma.meta").default("forma.meta"),
    version: z.literal(1).default(1),
    id: z.string().uuid(),
    /** Incremented on every metadata write. Used for optimistic concurrency. */
    etag: z.number().int().nonnegative().default(0),
    tags: z.array(z.string().trim().min(1).max(32)).max(32).default([]),
    collections: z.array(id).max(64).default([]),
    source: z.string().max(160).optional(),
    track: z.string().max(48).optional(),
    assetType: z.enum(ASSET_TYPES).optional(),
    style: z.string().max(48).optional(),
    favorite: z.boolean().default(false),
    status: z.enum(STATUSES).default("Draft"),
    /** Status before archiving, restored by unarchive. */
    previousStatus: z.enum(STATUSES).optional(),
    description: z.string().max(2000).optional(),
    /** Unique human-readable name, usable wherever an asset UUID is accepted. See src/core/alias.ts. */
    alias: aliasSchema.optional(),
    approvedRevision: z.number().int().positive().optional(),
    /** A course can opt into a revision without moving the default used by shared assets. */
    courseApprovals: z.record(z.string().regex(/^[a-z0-9-]{1,48}$/), z.number().int().positive()).optional(),
    approvedAt: z.string().optional(),
    approvedBy: z.string().max(80).optional(),
    /** Manual visual review, kept separate from measurable quality. */
    visualReview: z
        .strictObject({ revision: z.number().int().positive(), verdict: z.enum(["pass", "fail"]), note: z.string().max(500).optional(), at: z.string() })
        .optional(),
    budget: budgetOverride.optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
})
export type AssetMeta = z.infer<typeof assetMeta>
/**
 * Patch without defaults: absent keys stay unchanged, null clears an optional field.
 * (Zod's partial() would re-apply defaults such as tags: [] and silently wipe data.)
 */
const editable = assetMeta.omit({ format: true, version: true, id: true, etag: true }).shape
type Unwrappable = { unwrap?: () => z.ZodType }
export type MetaPatch = { [K in keyof Omit<AssetMeta, "format" | "version" | "id" | "etag">]?: AssetMeta[K] | null }
export const metaPatch = z.strictObject(
    Object.fromEntries(
        Object.entries(editable).map(([k, v]) => {
            const inner = (v as Unwrappable).unwrap ? (v as Unwrappable).unwrap!() : (v as z.ZodType)
            return [k, inner.nullable().optional()]
        })
    )
) as unknown as z.ZodType<MetaPatch>
/** Apply a patch: undefined keeps, null removes. */
export function applyMetaPatch(prev: AssetMeta, patch: MetaPatch): AssetMeta {
    const next: Record<string, unknown> = { ...prev }
    for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) continue
        if (v === null) delete next[k]
        else next[k] = v
    }
    return assetMeta.parse(next)
}

/** Automatic collection rule. Every listed condition must hold. */
export const collectionRule = z.strictObject({
    track: z.string().max(48).optional(),
    assetType: z.enum(ASSET_TYPES).optional(),
    tag: z.string().max(32).optional(),
    status: z.enum(STATUSES).optional(),
    query: z.string().max(80).optional(),
})
export const collection = z.strictObject({
    id,
    name: z.string().trim().min(1).max(48),
    parent: id.optional(),
    rule: collectionRule.optional(),
    createdAt: z.string().optional(),
})
export type Collection = z.infer<typeof collection>
export const collectionsFile = z.strictObject({
    format: z.literal("forma.collections").default("forma.collections"),
    version: z.literal(1).default(1),
    etag: z.number().int().nonnegative().default(0),
    collections: z.array(collection).max(512).default([]),
})
export type CollectionsFile = z.infer<typeof collectionsFile>

export function defaultMeta(assetId: string): AssetMeta {
    return assetMeta.parse({ id: assetId })
}

/** Racing districts as they appear in asset names. Used to derive the track when it is not set. */
const TRACKS: [RegExp, string][] = [
    [/^sole\b|monte sole/i, "Monte Sole"],
    [/^rio\b/i, "Rio"],
    [/^hawaii\b/i, "Hawaii"],
    [/^leipzig\b/i, "Leipzig"],
    [/^(alpine|glacier)\b/i, "Alpine"],
    [/^atlantis\b/i, "Atlantis"],
    [/^coast\b|^neon coast/i, "Coast"],
    [/^dubai\b/i, "Dubai"],
    [/^factory\b/i, "Factory"],
    [/^jungle\b/i, "Jungle"],
    [/^(lava|volcanic)\b/i, "Lava"],
    [/^(medieval|keep|guildhall|jousting)\b/i, "Medieval"],
    [/^mesa\b/i, "Mesa"],
    [/^moon\b/i, "Moon"],
    [/^(pirate|grotto|cove)\b/i, "Pirate"],
    [/^(port|dockside|quay|harbour)\b/i, "Port"],
    [/^safari\b/i, "Safari"],
    [/^sakura\b/i, "Sakura"],
    [/^(santorini|aegean|oia|cyclades|caldera|assyrtiko)\b/i, "Santorini"],
    [/^vegas\b/i, "Vegas"],
    [/^(circuit|race|track)\b/i, "Circuit"],
]
export function deriveTrack(name: string): string | undefined {
    return TRACKS.find(([re]) => re.test(name.trim()))?.[1]
}

/** Fields an auto collection can test. Built by the caller from meta, asset and derived values. */
export type Facts = { id: string; name: string; track?: string; assetType: string; tags: string[]; status: Status; text: string }
export function matchesRule(rule: z.infer<typeof collectionRule>, f: Facts) {
    if (rule.track && rule.track !== f.track && !(rule.track === "Monte Sole" && f.track === "Sole")) return false
    if (rule.assetType && rule.assetType !== f.assetType) return false
    if (rule.tag && !f.tags.includes(rule.tag)) return false
    if (rule.status && rule.status !== f.status) return false
    // query: any of the whitespace separated words must occur in name, tags or description.
    if (rule.query && !rule.query.toLowerCase().split(/\s+/).filter(Boolean).some((w) => f.text.toLowerCase().includes(w))) return false
    return true
}
/** True when assigning `parent` to collection `cid` would create a cycle. */
export function collectionCycle(list: Collection[], cid: string, parent: string | undefined) {
    const byId = new Map(list.map((c) => [c.id, c]))
    for (let at = parent; at; at = byId.get(at)?.parent) if (at === cid) return true
    return false
}
/** Collection IDs of a collection and all nested children. */
export function descendants(list: Collection[], cid: string) {
    const out = new Set([cid])
    let grew = true
    while (grew) {
        grew = false
        for (const c of list)
            if (c.parent && out.has(c.parent) && !out.has(c.id)) {
                out.add(c.id)
                grew = true
            }
    }
    return out
}
/** Automatic groups for libraries without a saved collection tree. */
export const STARTER_COLLECTIONS: Omit<Collection, "createdAt">[] = [
    ...ASSET_TYPES.map((assetType) => ({
        id: assetType.toLowerCase().replaceAll(" ", "-"),
        name: assetType,
        rule: { assetType },
    })),
    { id: "street-furniture", name: "Street Furniture", rule: { query: "bench lamp chair table stop chevron barricade reflector" } },
    { id: "lighting", name: "Lighting", rule: { query: "lamp lantern floodlight streetlight spotlight" } },
    { id: "markets", name: "Markets & Shops", rule: { query: "market stall kiosk shop vendor" } },
    { id: "signs", name: "Signs & Banners", rule: { query: "sign banner billboard poster" } },
    { id: "barriers", name: "Fences & Barriers", rule: { query: "fence barrier barricade guardrail railing" } },
    { id: "tracks", name: "Tracks" },
    ...[...TRACKS.map(([, name]) => name), "Garage", "Savanna"].map((track) => ({
        id: track.toLowerCase().replaceAll(" ", "-"),
        name: track,
        parent: "tracks",
        rule: { track },
    })),
]
