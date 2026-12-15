/**
 * Response shaping for agents: field selection, pagination and summary/detail modes.
 * Keeps answers compact and deterministic (stable ordering, no base64 payloads).
 */
import { z } from "zod"

export const paging = z.object({
    page: z.number().int().min(1).max(10000).optional().describe("1-based page"),
    limit: z.number().int().min(1).max(200).optional().describe("Items per page, default 20"),
})
export const shaping = z.object({
    fields: z.array(z.string().max(40)).max(24).optional().describe("Return only these top-level fields per item"),
    mode: z.enum(["summary", "detail"]).optional().describe("summary (default) keeps answers small"),
})
export function paginate<T>(items: T[], page = 1, limit = 20) {
    const total = items.length
    const pages = Math.max(1, Math.ceil(total / limit))
    const start = (page - 1) * limit
    return { items: items.slice(start, start + limit), page, pages, total, ...(page < pages ? { next: page + 1 } : {}) }
}
export function pick<T extends object>(item: T, fields?: string[]): Partial<T> {
    if (!fields?.length) return item
    const out: Record<string, unknown> = {}
    for (const f of fields) if (f in item) out[f] = (item as Record<string, unknown>)[f]
    return out as Partial<T>
}
/** Round floats to keep JSON small and stable across platforms. */
export function round<T>(value: T, digits = 4): T {
    if (typeof value === "number") return (Number.isInteger(value) ? value : +value.toFixed(digits)) as T
    if (Array.isArray(value)) return value.map((v) => round(v, digits)) as T
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, round(v, digits)])) as T
    return value
}
