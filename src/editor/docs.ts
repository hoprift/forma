/**
 * Open documents (asset tabs). Each tab owns a History, so undo/redo and unsaved edits survive workspace switches.
 * React subscribes through useSyncExternalStore; only components that read the store re-render.
 */
import { useSyncExternalStore } from "react"
import { preset, type Asset, type Entry } from "../../catalog"
import { History } from "../core/history"

export type Doc = { key: string; history: History<Asset>; entry?: Entry; selection: string[]; createdAt: number }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const dirtyCache = new WeakMap<object, boolean>()
export function baseOf(d: Doc) {
    return d.entry?.asset ?? preset(d.history.current.kind)
}
export function isDirty(d: Doc) {
    const a = d.history.current
    let v = dirtyCache.get(a)
    if (v === undefined) {
        // A new, never saved model (no entry, not equal to its preset) counts as unsaved.
        v = !same(a, baseOf(d))
        dirtyCache.set(a, v)
    }
    return v
}

class DocStore {
    tabs: Doc[] = []
    active = ""
    private version = 0
    private listeners = new Set<() => void>()
    private unsubs = new Map<string, () => void>()
    subscribe = (fn: () => void) => {
        this.listeners.add(fn)
        return () => void this.listeners.delete(fn)
    }
    snapshot = () => this.version
    emit() {
        this.version++
        for (const fn of this.listeners) fn()
    }
    get current() {
        return this.tabs.find((t) => t.key === this.active)
    }
    /** Open an asset. Saved entries reuse their tab; presets reuse a clean tab of the same kind. */
    open(asset: Asset, entry?: Entry, newTab = false) {
        const existing = entry
            ? this.tabs.find((t) => t.entry?.id === entry.id)
            : !newTab
              ? this.tabs.find((t) => !t.entry && t.history.current.kind === asset.kind && !isDirty(t) && same(t.history.current, asset))
              : undefined
        if (existing) {
            if (entry && existing.entry && existing.entry.revision !== entry.revision && !isDirty(existing)) {
                existing.entry = entry
                existing.history.reset(asset)
            }
            this.active = existing.key
            this.emit()
            return existing
        }
        const key = (entry?.id ?? asset.kind) + ":" + Math.random().toString(36).slice(2, 8)
        const doc: Doc = { key, history: new History(structuredClone(asset)), entry, selection: [], createdAt: Date.now() }
        this.unsubs.set(key, doc.history.subscribe(() => this.emit()))
        this.tabs = [...this.tabs, doc]
        this.active = key
        this.emit()
        return doc
    }
    /** Replace a clean tab in place (used when clicking through the library), keeps the tab count small. */
    replaceActive(asset: Asset, entry?: Entry) {
        const d = this.current
        if (!d || isDirty(d)) return this.open(asset, entry)
        const dup = entry && this.tabs.find((t) => t !== d && t.entry?.id === entry.id)
        if (dup) {
            this.active = dup.key
            this.emit()
            return dup
        }
        d.entry = entry
        d.selection = []
        d.history.reset(structuredClone(asset))
        this.emit()
        return d
    }
    close(key: string) {
        const i = this.tabs.findIndex((t) => t.key === key)
        if (i < 0) return
        this.unsubs.get(key)?.()
        this.unsubs.delete(key)
        this.tabs = this.tabs.filter((t) => t.key !== key)
        if (this.active === key) this.active = this.tabs[Math.max(0, i - 1)]?.key ?? ""
        this.emit()
    }
    activate(key: string) {
        if (this.active === key) return
        this.active = key
        this.emit()
    }
    select(ids: string[]) {
        const d = this.current
        if (!d) return
        if (same(d.selection, ids)) return
        d.selection = ids
        this.emit()
    }
    /** After a successful save the tab points to the new revision. */
    saved(key: string, entry: Entry) {
        const d = this.tabs.find((t) => t.key === key)
        if (!d) return
        d.entry = entry
        // Undo history stays available after saving; only a name change from the save dialog is applied.
        if (!same(d.history.current, entry.asset)) d.history.set(entry.asset)
        this.emit()
    }
}
export const docs = new DocStore()
export function useDocs() {
    useSyncExternalStore(docs.subscribe, docs.snapshot)
    return docs
}
