/**
 * Shared types and model sources of the Quality workspace tabs.
 */
import type * as T from "three"
import { type Asset, type Entry, type Kind, kinds, preset, families } from "../../catalog"
import { build } from "../../model"
import { level, dispose } from "../../quality"
import { sources } from "../../tools3d"
import type { WorkspaceProps } from "../editor/workspace"
import type { AssetAudit } from "./audit"
import type { AuditMode } from "./auditClient"
import type { Stage } from "./stage"
import type { Thresholds } from "./lodMath"

export type AuditState = {
    audit?: AssetAudit
    /** Recipe + options key the audit belongs to. */
    key?: string
    at?: string
    running: boolean
    error?: string
    mode: AuditMode
}
export type BudgetDraft = { assetType: string; custom: [number, number, number] | null }
export type TabContext = {
    stage: Stage
    ws: WorkspaceProps
    thresholds: Thresholds
}

/** Quality references from AGENTS.md. Originals come from the racing source geometry. */
export const REFERENCE_MODELS = [
    { key: "stall", label: "Original Market Stall", original: "stall" as Kind },
    { key: "bench", label: "Park Bench (original)", original: "bench" as Kind },
    { key: "lamp", label: "Street Lamp (original)", original: "lamp" as Kind },
    { key: "scooter", label: "Sole Scooter v2", id: "97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed", revision: 2 },
    { key: "crate", label: "Rio Fruit Crate v2", id: "e41b94f0-2ce3-4325-8015-3a781d64c895", revision: 2 },
    { key: "piazza", label: "Sole Piazza Lamp v2", id: "86a048e8-2173-46e8-b1f9-38fbe833a7dd", revision: 2 },
] as const

export type SlotSource =
    | { type: "current" }
    | { type: "base" }
    | { type: "reference"; key: string }
    | { type: "kind"; kind: Kind }
    | { type: "revision"; id: string; revision: number }
export type Slot = { source: SlotSource; lod: number }

export type Resolved = { asset: Asset; original: boolean; label: string; detail: string } | { error: string; label: string }

export function findEntry(entries: Entry[], id: string, revision: number) {
    return entries.find((e) => e.id === id && e.revision === revision)
}
export function latestEntries(entries: Entry[]) {
    const out = new Map<string, Entry>()
    for (const e of entries) if ((out.get(e.id)?.revision ?? 0) < e.revision) out.set(e.id, e)
    return [...out.values()].sort((a, b) => a.asset.name.localeCompare(b.asset.name))
}
export const hasOriginal = (k: Kind) => !!sources[k]
export const kindLabel = (k: Kind) => families[k][0] as string

/** What a compare slot shows. "base" = racing original for kinds with a source, else the saved base or preset. */
export function resolveSource(src: SlotSource, asset: Asset, entry: Entry | undefined, entries: Entry[]): Resolved {
    switch (src.type) {
        case "current":
            return { asset, original: false, label: "Current edit", detail: asset.name + (entry ? " · r" + entry.revision + " + edits" : "") }
        case "base":
            if (hasOriginal(asset.kind)) return { asset: preset(asset.kind), original: true, label: "Racing original", detail: sources[asset.kind]! }
            if (entry) return { asset: entry.asset, original: false, label: "Saved base", detail: entry.asset.name + " · r" + entry.revision }
            return { asset: preset(asset.kind), original: false, label: "Preset", detail: kindLabel(asset.kind) }
        case "kind":
            return hasOriginal(src.kind)
                ? { asset: preset(src.kind), original: true, label: "Original · " + kindLabel(src.kind), detail: sources[src.kind]! }
                : { asset: preset(src.kind), original: false, label: "Preset · " + kindLabel(src.kind), detail: "Forma generator" }
        case "reference": {
            const ref = REFERENCE_MODELS.find((r) => r.key === src.key)
            if (!ref) return { error: "Unknown reference", label: src.key }
            if ("original" in ref) return { asset: preset(ref.original), original: true, label: ref.label, detail: sources[ref.original]! }
            const e = findEntry(entries, ref.id, ref.revision)
            return e
                ? { asset: e.asset, original: false, label: ref.label, detail: "r" + e.revision }
                : { error: "Revision " + ref.revision + " of " + ref.id + " not in the library", label: ref.label }
        }
        case "revision": {
            const e = findEntry(entries, src.id, src.revision)
            return e ? { asset: e.asset, original: false, label: e.asset.name, detail: "r" + e.revision } : { error: "Revision not found", label: src.id }
        }
    }
}

/** Build a slot mesh. Caller disposes with quality.dispose. */
export function buildResolved(r: { asset: Asset; original: boolean }, lod: number): T.Mesh {
    const base = r.original ? build(r.asset, false, true) : build(r.asset)
    if (!lod) return base
    const m = level(base, lod)
    dispose(base)
    m.geometry.computeBoundingBox()
    return m as T.Mesh
}

export const PRESET_KINDS = kinds

export const fmt = (n: number | undefined, digits = 0) => (n === undefined || !Number.isFinite(n) ? "–" : n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits }))
export const pct = (r: number | undefined, digits = 0) => (r === undefined || !Number.isFinite(r) ? "–" : (r * 100).toFixed(digits) + " %")
export const sameRecipe = (a: Asset, b: Asset | undefined) => !!b && JSON.stringify(a) === JSON.stringify(b)
