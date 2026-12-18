import { z } from "zod"
import { schema, type Entry } from "../../catalog"
import { list } from "../../library"
import { readMeta } from "../library/store"
import type { Op } from "./ops"

const spec = z.object({
    ids: z.array(z.string().uuid()).min(1).max(64).optional(),
    query: z.string().trim().min(1).max(80).optional(),
    asset: schema.optional(),
})
const rgb = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
// Pick an actual palette near the family centre to preserve contrast between slots.
export function learnStyle(entries: Entry[], input: z.infer<typeof spec>) {
    const same = entries.filter((e) => e.asset.kind === input.asset?.kind)
    const group = same.length ? same : entries
    if (!group.length) throw Error("No matching approved assets")
    const samples = group.map((e) => ({ e, v: e.asset.colors.flatMap(rgb) }))
    const mean = samples[0].v.map((_, i) => samples.reduce((s, p) => s + p.v[i], 0) / samples.length)
    const loss = (v: number[]) => v.reduce((s, n, i) => s + (n - mean[i]) ** 2, 0)
    const { e } = samples.sort((a, b) => loss(a.v) - loss(b.v) || a.e.id.localeCompare(b.e.id))[0]
    const colors = e.asset.colors
    return { source: e.id, revision: e.revision, samples: group.length, colors, asset: input.asset ? { ...input.asset, colors } : undefined }
}
export const styleMemory: Op = {
    input: spec,
    browser: true,
    mcp: true,
    description: "Learn three color slots from approved revisions matching ids or query. Optional asset returns a recolored draft, preferring its family.",
    run: (i: z.infer<typeof spec>) => {
        const approvals = new Map<string, number | null>()
        const entries = list().filter((e) => {
            if (i.ids && !i.ids.includes(e.id)) return false
            if (!approvals.has(e.id)) {
                const m = readMeta(e.id)
                approvals.set(e.id, m.status === "Archived" ? null : (m.approvedRevision ?? null))
            }
            return approvals.get(e.id) === e.revision && (!i.query || (e.asset.name + " " + e.asset.kind).toLowerCase().includes(i.query.toLowerCase()))
        })
        if (i.ids?.some((id) => !entries.some((e) => e.id === id))) throw Error("Missing or unapproved reference")
        return learnStyle(entries, i)
    },
}
