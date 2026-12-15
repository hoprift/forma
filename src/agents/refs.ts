/**
 * Asset references shared by agents, scenes and the UI.
 *   "bench"              preset generator
 *   "<uuid>"             latest revision
 *   "<uuid>@3"           pinned revision 3
 *   "<uuid>@approved"    approved revision (error if none)
 *   "sole-scooter", "sole-scooter@2", "sole-scooter@approved"   the same through an asset alias
 */
import { kinds, preset, type Asset, type Entry, type Kind } from "../../catalog"
import { FormaError } from "../core/errors"
import { expandRef, type AliasLookup } from "../core/alias"

export type Resolved = { ref: string; id: string; revision?: number; asset: Asset; preset: boolean }
export function parseRef(ref: string) {
    const [id, rev] = ref.trim().split("@")
    return { id, rev }
}
/** Resolve against a list of entries and an approvals map. Pure, so it works in browser and Node. */
export function resolveRef(
    ref: string,
    entries: Entry[],
    approved: (id: string) => number | undefined = () => undefined,
    alias?: AliasLookup
): Resolved {
    const { id, rev } = parseRef(ref)
    if ((kinds as string[]).includes(id)) return { ref, id, asset: preset(id as Kind), preset: true }
    if (alias) {
        const expanded = expandRef(ref, alias)
        if (expanded !== ref) return { ...resolveRef(expanded, entries, approved), ref }
    }
    const revs = entries.filter((e) => e.id === id)
    if (!revs.length) throw new FormaError("NOT_FOUND", "Unknown asset ID or alias " + id + ". Use assets_search.")
    let target: Entry | undefined
    if (!rev || rev === "latest") target = revs.reduce((a, b) => (b.revision > a.revision ? b : a))
    else if (rev === "approved") {
        const n = approved(id)
        if (!n) throw new FormaError("NOT_FOUND", "Asset " + id + " has no approved revision")
        target = revs.find((e) => e.revision === n)
    } else target = revs.find((e) => e.revision === Number(rev))
    if (!target) throw new FormaError("NOT_FOUND", "Asset " + id + " has no revision " + rev)
    return { ref, id, revision: target.revision, asset: target.asset, preset: false }
}
