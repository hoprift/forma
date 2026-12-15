/**
 * Delta updates for recipes: send only what changes.
 *
 *   top-level keys      replace the value; null removes an optional key ("seed": null)
 *   colors              array replaces; an object {"1": "#ff0000"} changes single slots
 *   parts               merged by part ID (stable IDs, "p<index>" when a part has none):
 *                         {"id": "p3", "at": [0, 1, 0]}   changes fields of part p3
 *                         {"id": "p3", "remove": true}    removes p3
 *                         an entry with an unknown or no ID is appended as a new part
 *
 * The result is a plain recipe; callers validate it with the catalog schema.
 */
import { partId } from "../../model"

type Rec = Record<string, unknown>
export type Delta = Rec

export function applyDelta<A extends Rec>(base: A, delta: Delta): A {
    const out: Rec = { ...base }
    for (const [k, v] of Object.entries(delta)) {
        if (v === undefined) continue
        if (v === null) delete out[k]
        else if (k === "parts" && Array.isArray(v)) out.parts = mergeParts((base.parts as Rec[] | undefined) ?? [], v as Rec[])
        else if (k === "colors" && v && typeof v === "object" && !Array.isArray(v)) {
            const colors = [...((base.colors as unknown[]) ?? [])]
            for (const [i, c] of Object.entries(v)) colors[Number(i)] = c
            out.colors = colors
        } else out[k] = v
    }
    return out as A
}

function mergeParts(base: Rec[], delta: Rec[]): Rec[] {
    // Pin current IDs so the indices of later parts do not shift their implicit IDs when one is removed.
    const parts = base.map((p, i) => ({ ...p, id: partId(p as { id?: string }, i) }))
    for (const d of delta) {
        const id = typeof d.id === "string" ? d.id : undefined
        const at = id ? parts.findIndex((p) => p.id === id) : -1
        if (at < 0) {
            if (d.remove) continue
            const { remove: _r, ...rest } = d
            parts.push(rest as Rec & { id: string })
        } else if (d.remove) parts.splice(at, 1)
        else {
            const merged: Rec = { ...parts[at] }
            for (const [k, v] of Object.entries(d)) {
                if (k === "remove") continue
                if (v === null) delete merged[k]
                else merged[k] = v
            }
            parts[at] = merged as Rec & { id: string }
        }
    }
    return parts
}
