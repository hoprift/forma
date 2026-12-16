/**
 * Reimport of a source that was imported before. The previous import report holds the import key of every element
 * it created; every element in the world carries import.hash, the hash of its state at import time.
 *
 *   source state       Forma state                   result
 *   unchanged          unchanged / edited / deleted  kept as it is in Forma
 *   changed            unchanged                     updated from the source            (updated)
 *   changed            edited                        kept, reported                     (conflict)
 *   changed            deleted                       stays deleted, reported            (conflict)
 *   deleted            unchanged                     removed                            (removed)
 *   deleted            edited                        kept, reported                     (conflict)
 *   new                -                             added                              (added)
 *
 * A moved object gets a new position key; unmatched removed/added pairs of the same asset or shape within 2 m are
 * treated as one changed element that keeps its Forma ID. policy "source" resolves conflicts in favour of the source.
 * Elements created in Forma (no import info of this source) are never touched.
 */
import * as T from "three"
import type { World, ImportInfo } from "../worlds/schema"
import { transformHash, localMatrix } from "../worlds/transform"
import type { ImportReport } from "./convert"

type Coll = "props" | "blocks" | "meshes" | "groups" | "lights" | "colliders" | "markers"
const COLLS: Coll[] = ["groups", "props", "blocks", "meshes", "lights", "colliders", "markers"]
type El = { id: string; import?: ImportInfo; position?: [number, number, number]; [k: string]: unknown }
export type ReimportResult = {
    world: World
    summary: { unchanged: number; updated: number; added: number; removed: number; conflicts: number; protected: number; keptForma: number }
    changes: { kind: "updated" | "added" | "removed"; coll: Coll; id: string }[]
    conflicts: { coll: Coll; id: string; reason: string }[]
}

/** Hash of an element's current state in the same terms as import.hash. */
export function currentHash(coll: Coll, el: El): string {
    if (coll === "colliders") return transformHash([...(el.position as number[]), ...(el.size as number[])])
    if (coll === "lights") return transformHash(new T.Matrix4().makeTranslation(...(el.position as [number, number, number])))
    // Props, blocks, meshes and groups: local matrix (relative to their parent group).
    const m = localMatrix(el as never)
    if (coll === "blocks") {
        // Import hash of blocks is taken from the source matrix of the primitive; compare the stored fields instead.
        return transformHash([...m.elements, ...((el.size as number[]) ?? [])])
    }
    return transformHash(m)
}
/** Normalise hashes after an import: blocks store a field-based hash so later edits are detectable. */
export function stampHashes(w: World): World {
    for (const c of COLLS) for (const el of w[c] as El[]) if (el.import) el.import = { ...el.import, hash: currentHash(c, el) }
    return w
}

export function reimport(current: World, fresh: World, previous: Pick<ImportReport, "keys" | "source">, policy: "protect" | "source" = "protect"): ReimportResult {
    const source = previous.source
    const next = structuredClone(current)
    const summary = { unchanged: 0, updated: 0, added: 0, removed: 0, conflicts: 0, protected: 0, keptForma: 0 }
    const changes: ReimportResult["changes"] = []
    const conflicts: ReimportResult["conflicts"] = []
    const prevKeys = new Set(Object.values(previous.keys))
    for (const c of COLLS) {
        const cur = next[c] as El[]
        const neu = (fresh[c] as El[]).filter((e) => e.import?.source === source)
        const curByKey = new Map(cur.filter((e) => e.import?.source === source).map((e) => [e.import!.key, e]))
        const newByKey = new Map(neu.map((e) => [e.import!.key, e]))
        // Pair moved elements: removed (old key gone) and added (new key) of the same asset/shape within 2 m.
        const goneKeys = [...curByKey.keys()].filter((k) => !newByKey.has(k))
        const newKeys = [...newByKey.keys()].filter((k) => !curByKey.has(k) && !prevKeys.has(k))
        const kind = (e: El) => (e.ref as { asset?: string } | undefined)?.asset ?? (e.shape as string | undefined) ?? (e.kind as string | undefined) ?? c
        const dist = (a: El, b: El) => (a.position && b.position ? Math.hypot(a.position[0] - b.position[0], a.position[1] - b.position[1], a.position[2] - b.position[2]) : Infinity)
        const moved = new Map<string, string>()
        for (const nk of newKeys) {
            const n = newByKey.get(nk)!
            let best: string | undefined,
                bd = 2
            for (const gk of goneKeys) {
                if ([...moved.values()].includes(gk)) continue
                const g = curByKey.get(gk)!
                if (kind(g) !== kind(n)) continue
                const d = dist(g, n)
                if (d < bd) (bd = d), (best = gk)
            }
            if (best) moved.set(nk, best)
        }
        const handled = new Set<string>()
        for (const [key, n] of newByKey) {
            const oldKey = curByKey.has(key) ? key : moved.get(key)
            const old = oldKey ? curByKey.get(oldKey) : undefined
            if (!old) {
                if (prevKeys.has(key)) {
                    // Imported before and deleted in Forma since: the deletion is protected unless the source wins.
                    if (policy === "source") {
                        cur.push(structuredClone(n))
                        summary.added++
                        changes.push({ kind: "added", coll: c, id: n.id })
                    } else summary.protected++
                    continue
                }
                if (cur.some((e) => e.id === n.id)) n.id = n.id.slice(0, 58) + "-" + Math.random().toString(36).slice(2, 7)
                cur.push(structuredClone(n))
                summary.added++
                changes.push({ kind: "added", coll: c, id: n.id })
                continue
            }
            handled.add(oldKey!)
            const editedInForma = currentHash(c, old) !== old.import!.hash
            const srcChanged = currentHash(c, n) !== old.import!.hash || oldKey !== key
            if (!srcChanged) {
                summary.unchanged++
                if (editedInForma) summary.keptForma++
                continue
            }
            if (editedInForma && policy === "protect") {
                summary.conflicts++
                conflicts.push({ coll: c, id: old.id, reason: "changed in Forma and in the source; Forma version kept" })
                continue
            }
            const i = cur.indexOf(old)
            cur[i] = { ...structuredClone(n), id: old.id }
            summary.updated++
            changes.push({ kind: "updated", coll: c, id: old.id })
        }
        for (const [key, old] of curByKey) {
            if (handled.has(key) || newByKey.has(key)) continue
            const editedInForma = currentHash(c, old) !== old.import!.hash
            if (editedInForma && policy === "protect") {
                summary.conflicts++
                conflicts.push({ coll: c, id: old.id, reason: "deleted in the source but changed in Forma; kept" })
                continue
            }
            cur.splice(cur.indexOf(old), 1)
            summary.removed++
            changes.push({ kind: "removed", coll: c, id: old.id })
        }
    }
    // Environment and materials follow the source only when they were not edited (no per-field history): keep Forma's.
    return { world: next, summary, changes, conflicts }
}
