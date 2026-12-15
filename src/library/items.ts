/**
 * Library item model and filtering. Pure functions over the library state, shared by the Library workspace,
 * the sidebar and the command palette.
 */
import { kinds, preset, families, type Asset, type Entry } from "../../catalog"
import { match } from "../../tools3d"
import { build, stats } from "../../model"
import { classify } from "../core/budgets"
import { deriveTrack, STATUSES, type AssetMeta, type Status } from "../core/meta"
import type { LibraryState } from "./client"

export type Item = {
    /** Asset UUID or preset kind. */
    key: string
    asset: Asset
    entry?: Entry
    meta?: AssetMeta
    preset: boolean
    status: Status | "Preset"
    track?: string
    assetType: string
    triangles?: number
    size?: number[]
    updatedAt?: string
    revisions: number
}
export function buildItems(lib: LibraryState): Item[] {
    const latest = new Map<string, Entry>()
    const count = new Map<string, number>()
    for (const e of lib.entries) {
        count.set(e.id, (count.get(e.id) ?? 0) + 1)
        const cur = latest.get(e.id)
        if (!cur || e.revision > cur.revision) latest.set(e.id, e)
    }
    const items: Item[] = [...latest.values()].map((e) => {
        const meta = lib.meta[e.id]
        const sum = lib.summary?.[e.id]
        return {
            key: e.id,
            asset: e.asset,
            entry: e,
            meta,
            preset: false,
            status: meta?.status ?? "Draft",
            track: meta?.track ?? sum?.track ?? deriveTrack(e.asset.name),
            assetType: meta?.assetType ?? sum?.assetType ?? classify({ kind: e.asset.kind, name: e.asset.name }),
            triangles: sum?.triangles,
            size: sum?.size,
            updatedAt: meta?.updatedAt ?? sum?.updatedAt,
            revisions: count.get(e.id) ?? 1,
        }
    })
    for (const k of kinds) {
        if (k === "assembly") continue
        const asset = preset(k)
        const st = presetStats(k)
        items.push({ key: k, asset, preset: true, status: "Preset", assetType: classify({ kind: k, name: asset.name, size: st.size }), revisions: 0, ...st })
    }
    return items
}
const presetCache = new Map<string, { triangles: number; size: number[] }>()
function presetStats(k: (typeof kinds)[number]) {
    let s = presetCache.get(k)
    if (!s) {
        const m = build(preset(k))
        const st = stats(m)
        m.geometry.dispose()
        m.material.dispose()
        presetCache.set(k, (s = { triangles: st.triangles, size: st.size }))
    }
    return s
}

export type Filter = {
    query: string
    view: "all" | "recent" | "favorites" | "archived" | "presets" | "saved" | `collection:${string}`
    status?: Status
    assetType?: string
    track?: string
    tag?: string
    category?: string
    showArchived: boolean
}
/**
 * Advanced search: free words plus field filters tag:wood status:approved track:rio type:vehicles id:97b4 kind:bench
 * Quoted values allowed: tag:"street light".
 */
export function parseQuery(q: string) {
    const fields: Record<string, string> = {}
    const words: string[] = []
    for (const m of q.matchAll(/(\w+):"([^"]*)"|(\w+):(\S+)|"([^"]*)"|(\S+)/g)) {
        if (m[1]) fields[m[1].toLowerCase()] = m[2]
        else if (m[3]) fields[m[3].toLowerCase()] = m[4]
        else words.push(m[5] ?? m[6])
    }
    return { fields, text: words.join(" ") }
}
const lower = (s?: string) => (s ?? "").toLowerCase()
export function filterItems(items: Item[], f: Filter, ctx: { recent: string[]; members?: Set<string> }) {
    const { fields, text } = parseQuery(f.query)
    const out = items.filter((it) => {
        const archived = it.status === "Archived"
        if (f.view === "archived") {
            if (!archived) return false
        } else if (archived && !f.showArchived && f.status !== "Archived" && fields.status?.toLowerCase() !== "archived") return false
        if (f.view === "favorites" && !it.meta?.favorite) return false
        if (f.view === "presets" && !it.preset) return false
        if (f.view === "saved" && it.preset) return false
        if (f.view === "recent" && !ctx.recent.includes(it.key)) return false
        if (f.view.startsWith("collection:") && !ctx.members?.has(it.key)) return false
        if (f.status && it.status !== f.status) return false
        if (f.assetType && it.assetType !== f.assetType) return false
        if (f.track && it.track !== f.track) return false
        if (f.tag && !it.meta?.tags.includes(f.tag)) return false
        if (f.category && families[it.asset.kind][1] !== f.category) return false
        if (fields.tag && !it.meta?.tags.some((t) => lower(t).includes(lower(fields.tag)))) return false
        if (fields.status && !lower(it.status).startsWith(lower(fields.status))) return false
        if (fields.track && !lower(it.track).includes(lower(fields.track))) return false
        if (fields.type && !lower(it.assetType).includes(lower(fields.type))) return false
        if (fields.id && !it.key.startsWith(fields.id) && it.meta?.alias !== fields.id) return false
        if (fields.alias && !lower(it.meta?.alias ?? "").startsWith(lower(fields.alias))) return false
        if (fields.kind && it.asset.kind !== fields.kind) return false
        if (fields.tris) {
            const m = fields.tris.match(/^([<>]=?)?(\d+)$/)
            if (m && it.triangles !== undefined) {
                const n = +m[2],
                    t = it.triangles
                const ok = m[1] === "<" ? t < n : m[1] === "<=" ? t <= n : m[1] === ">" ? t > n : m[1] === ">=" ? t >= n : t === n
                if (!ok) return false
            }
        }
        if (text && it.meta?.alias !== text.trim() && !match(it.asset, text, [families[it.asset.kind][1], it.key, it.meta?.alias, it.track, it.assetType, ...(it.meta?.tags ?? []), it.meta?.description].join(" "))) return false
        return true
    })
    return out
}
export type Sort = "name" | "updated" | "status" | "triangles"
const order: (Status | "Preset")[] = [...STATUSES, "Preset"]
export function sortItems(items: Item[], sort: Sort, recent: string[], view: Filter["view"]) {
    const list = [...items]
    if (view === "recent") return list.sort((a, b) => recent.indexOf(a.key) - recent.indexOf(b.key))
    return list.sort((a, b) => {
        if (sort === "updated") return String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")) || a.asset.name.localeCompare(b.asset.name)
        if (sort === "status") return order.indexOf(a.status) - order.indexOf(b.status) || a.asset.name.localeCompare(b.asset.name)
        if (sort === "triangles") return (a.triangles ?? Infinity) - (b.triangles ?? Infinity) || a.asset.name.localeCompare(b.asset.name)
        return a.asset.name.localeCompare(b.asset.name) || a.key.localeCompare(b.key)
    })
}
