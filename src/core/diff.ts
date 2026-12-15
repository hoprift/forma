/** Structural diff of two recipes. Parts are matched by stable ID (positional fallback for older recipes). */
import type { Asset } from "../../catalog"
import { partId } from "../../model"

export type RecipeDiff = {
    fields: { field: string; from: unknown; to: unknown }[]
    parts: { added: string[]; removed: string[]; changed: { id: string; fields: string[] }[]; reordered: boolean }
    groups: { added: string[]; removed: string[] }
    edits: { from: number; to: number }
    identical: boolean
}
const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y)
export function recipeDiff(a: Asset, b: Asset): RecipeDiff {
    const fields: RecipeDiff["fields"] = []
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    for (const k of [...keys].sort()) {
        if (k === "parts" || k === "groups" || k === "edits") continue
        const x = (a as Record<string, unknown>)[k],
            y = (b as Record<string, unknown>)[k]
        if (!same(x, y)) fields.push({ field: k, from: x, to: y })
    }
    const pa = new Map((a.parts ?? []).map((p, i) => [partId(p, i), p]))
    const pb = new Map((b.parts ?? []).map((p, i) => [partId(p, i), p]))
    const added = [...pb.keys()].filter((k) => !pa.has(k))
    const removed = [...pa.keys()].filter((k) => !pb.has(k))
    const changed: RecipeDiff["parts"]["changed"] = []
    for (const [id, p] of pa) {
        const q = pb.get(id)
        if (!q) continue
        const f = [...new Set([...Object.keys(p), ...Object.keys(q)])]
            .filter((k) => !same((p as Record<string, unknown>)[k], (q as Record<string, unknown>)[k]))
            .sort()
        if (f.length) changed.push({ id, fields: f })
    }
    const common = [...pa.keys()].filter((k) => pb.has(k))
    const order = [...pb.keys()].filter((k) => pa.has(k))
    const ga = new Set((a.groups ?? []).map((g) => g.id)),
        gb = new Set((b.groups ?? []).map((g) => g.id))
    const diff: RecipeDiff = {
        fields,
        parts: { added, removed, changed, reordered: !same(common, order) },
        groups: { added: [...gb].filter((g) => !ga.has(g)), removed: [...ga].filter((g) => !gb.has(g)) },
        edits: { from: a.edits?.length ?? 0, to: b.edits?.length ?? 0 },
        identical: false,
    }
    diff.identical = !fields.length && !added.length && !removed.length && !changed.length && !diff.parts.reordered && same(a.groups, b.groups) && same(a.edits, b.edits)
    return diff
}
