/**
 * Alias backfill: stable human-readable aliases for assets that have none.
 *
 *   - Manually assigned aliases are kept and reserve their names.
 *   - The alias comes from the asset name (suggestAlias). Collisions are numbered deterministically: assets that
 *     want the same name are ordered by creation time (metadata createdAt, else the date of revision 1), then UUID;
 *     the oldest gets the plain name, the others -2, -3, ... (skipping
 *     names already taken by aliases, clusters, presets or reserved words).
 *   - The plan has a hash. Applying requires that hash, so exactly the reviewed plan is written.
 *   - Only metadata is written (library/meta/<uuid>.json). Asset revisions never change.
 */
import crypto from "node:crypto"
import { kinds } from "../../catalog"
import { list, revisionTime } from "../../library"
import { aliasProblem, suggestAlias, RESERVED } from "../core/alias"
import { FormaError } from "../core/errors"
import { clusterIds } from "./clusters"
import { latestEntries, listMeta, writeMeta } from "./store"

export type BackfillItem = { id: string; name: string; alias: string; numbered: boolean }
export function backfillPlan(only?: string[]) {
    const entries = list()
    const metas = listMeta(entries)
    const latest = latestEntries(entries)
    const taken = new Set<string>([...RESERVED, ...kinds, ...clusterIds()])
    for (const m of Object.values(metas)) if (m.alias) taken.add(m.alias)
    const scope = only ? new Set(only) : undefined
    const todo = latest
        .filter((e) => !metas[e.id]?.alias && (!scope || scope.has(e.id)))
        .map((e) => ({ id: e.id, name: e.asset.name, base: suggestAlias(e.asset.name), created: metas[e.id]?.createdAt ?? revisionTime(e.id, 1) ?? "" }))
        .sort((a, b) => a.base.localeCompare(b.base) || a.created.localeCompare(b.created) || a.id.localeCompare(b.id))
    const items: BackfillItem[] = []
    for (const t of todo) {
        let alias = t.base
        let n = 1
        while (taken.has(alias) || aliasProblem(alias, kinds)) {
            n++
            const suffix = "-" + n
            alias = t.base.slice(0, 48 - suffix.length).replace(/-+$/, "") + suffix
        }
        taken.add(alias)
        items.push({ id: t.id, name: t.name, alias, numbered: n > 1 })
    }
    const hash = crypto
        .createHash("sha256")
        .update(JSON.stringify(items.map((i) => [i.id, i.alias])))
        .digest("hex")
        .slice(0, 16)
    return { total: latest.length, existing: latest.filter((e) => metas[e.id]?.alias).length, items, planHash: hash }
}

/** Write the plan. planHash must equal the hash of the current plan (CONFLICT when the library changed meanwhile). */
export function applyBackfill(planHash: string, only?: string[]) {
    const plan = backfillPlan(only)
    if (plan.planHash !== planHash)
        throw new FormaError("CONFLICT", "The alias plan changed since the dry run (hash " + plan.planHash + "). Review it again.", { planHash: plan.planHash })
    const failed: { id: string; error: string }[] = []
    let applied = 0
    for (const it of plan.items) {
        try {
            writeMeta(it.id, { alias: it.alias })
            applied++
        } catch (e) {
            failed.push({ id: it.id, error: (e as Error).message })
        }
    }
    return { applied, failed, planHash }
}
