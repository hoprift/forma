/**
 * Persistent UI settings and layout (localStorage "forma.settings"). Versioned, unknown keys fall back to defaults.
 */
import { useSyncExternalStore } from "react"
import { defaultSnap, type SnapSettings } from "../core/snap"
import type { WorkspaceId } from "./workspace"

export type ViewMode = "material" | "solid" | "wireframe" | "flat" | "normals" | "matcap" | "xray" | "orientation"
export type Settings = {
    version: 1
    workspace: WorkspaceId
    sidebarGallery: boolean
    left: { width: number; collapsed: boolean; tab: "library" | "collections" | "outliner" | "favorites" }
    right: { width: number; collapsed: boolean }
    zen: boolean
    viewMode: ViewMode
    wireOverlay: boolean
    boxes: boolean
    grid: boolean
    snap: SnapSettings
    space: "world" | "local"
    pivot: "shared" | "individual"
    uniformScale: boolean
    library: { view: "grid" | "list"; thumb: number; sort: "name" | "updated" | "status" | "triangles"; showArchived: boolean }
    recent: string[]
    confirmClose: boolean
    perfOverlay: boolean
    /** Viewport layout: perspective, technical ortho views or quad view. */
    viewLayout: "persp" | "front" | "right" | "top" | "quad"
}
const KEY = "forma.settings"
const defaults: Settings = {
    version: 1,
    workspace: "model",
    sidebarGallery: true,
    left: { width: 280, collapsed: false, tab: "library" },
    right: { width: 300, collapsed: false },
    zen: false,
    viewMode: "material",
    wireOverlay: false,
    boxes: false,
    grid: true,
    snap: defaultSnap,
    space: "world",
    pivot: "shared",
    uniformScale: false,
    library: { view: "grid", thumb: 120, sort: "name", showArchived: false },
    recent: [],
    confirmClose: true,
    perfOverlay: false,
    viewLayout: "persp",
}
function load(): Settings {
    try {
        const raw = JSON.parse(localStorage.getItem(KEY) ?? "null")
        if (raw?.version !== 1) return defaults
        return {
            ...defaults,
            ...raw,
            left: { ...defaults.left, ...raw.left },
            right: { ...defaults.right, ...raw.right },
            snap: { ...defaults.snap, ...raw.snap },
            library: { ...defaults.library, ...raw.library },
        }
    } catch {
        return defaults
    }
}
let state: Settings = typeof localStorage === "undefined" ? defaults : load()
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined
export const settings = {
    get: () => state,
    set(patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)) {
        state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) }
        for (const fn of listeners) fn()
        clearTimeout(timer)
        timer = setTimeout(() => {
            try {
                localStorage.setItem(KEY, JSON.stringify(state))
            } catch {
                /* storage unavailable */
            }
        }, 200)
    },
    subscribe(fn: () => void) {
        listeners.add(fn)
        return () => void listeners.delete(fn)
    },
    reset() {
        state = defaults
        for (const fn of listeners) fn()
        localStorage.removeItem(KEY)
    },
}
export function useSettings() {
    return useSyncExternalStore(settings.subscribe, settings.get)
}
export function pushRecent(key: string) {
    settings.set((s) => ({ recent: [key, ...s.recent.filter((k) => k !== key)].slice(0, 24) }))
}
