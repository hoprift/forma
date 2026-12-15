/**
 * Thumbnail cache. All thumbnails are rendered by the single shared preview renderer in render.ts
 * (no WebGL context per thumbnail). Rendering is queued and spread over idle frames so scrolling stays smooth.
 * Results are cached in memory (LRU) and in IndexedDB keyed by recipe hash, so reloads do not re-render.
 */
import type { Asset } from "../../catalog"
import { preview } from "../../render"

const MAX = 1500
const memory = new Map<string, string>()
const waiting = new Map<string, { asset: Asset; size: number; view: string; lod: number; resolve: ((url: string) => void)[] }>()
let scheduled = false

/** Cheap stable hash of a recipe (FNV-1a over JSON). */
export function recipeKey(a: Asset, size: number, view = "angle", lod = 0) {
    const s = JSON.stringify(a)
    let h = 2166136261
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
    return (h >>> 0).toString(36) + ":" + s.length + ":" + size + ":" + view + ":" + lod
}
function remember(key: string, url: string) {
    memory.delete(key)
    memory.set(key, url)
    if (memory.size > MAX) memory.delete(memory.keys().next().value!)
}

let db: Promise<IDBDatabase | undefined> | undefined
function open() {
    db ??= new Promise((resolve) => {
        if (typeof indexedDB === "undefined") return resolve(undefined)
        const req = indexedDB.open("forma-thumbs", 1)
        req.onupgradeneeded = () => req.result.createObjectStore("t")
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => resolve(undefined)
    })
    return db
}
async function stored(key: string) {
    const d = await open()
    if (!d) return undefined
    return new Promise<string | undefined>((resolve) => {
        const r = d.transaction("t").objectStore("t").get(key)
        r.onsuccess = () => resolve(r.result as string | undefined)
        r.onerror = () => resolve(undefined)
    })
}
async function store(key: string, url: string) {
    const d = await open()
    d?.transaction("t", "readwrite").objectStore("t").put(url, key)
}

function pump() {
    scheduled = false
    const start = performance.now()
    // Render for at most ~12 ms per frame, then yield.
    for (const [key, job] of waiting) {
        waiting.delete(key)
        let url = ""
        try {
            url = preview(job.asset, job.view, job.size, job.lod)
        } catch {
            url = ""
        }
        if (url) {
            remember(key, url)
            void store(key, url)
        }
        for (const r of job.resolve) r(url)
        if (performance.now() - start > 12) break
    }
    if (waiting.size) schedule()
}
function schedule() {
    if (scheduled) return
    scheduled = true
    const idle = (globalThis as { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => void }).requestIdleCallback
    if (idle) idle(pump, { timeout: 120 })
    else setTimeout(pump, 16)
}
export function cachedThumbnail(a: Asset, size = 160, view = "angle", lod = 0) {
    return memory.get(recipeKey(a, size, view, lod))
}
/** Resolve a thumbnail data URL. Same recipe → same cached image. */
export async function thumbnail(a: Asset, size = 160, view = "angle", lod = 0): Promise<string> {
    const key = recipeKey(a, size, view, lod)
    const hit = memory.get(key)
    if (hit) return hit
    const disk = await stored(key)
    if (disk) {
        remember(key, disk)
        return disk
    }
    return new Promise((resolve) => {
        const job = waiting.get(key)
        if (job) job.resolve.push(resolve)
        else waiting.set(key, { asset: a, size, view, lod, resolve: [resolve] })
        schedule()
    })
}
/** Drop queued work for thumbnails that scrolled out of view. */
export function cancelThumbnail(a: Asset, size = 160, view = "angle", lod = 0) {
    const key = recipeKey(a, size, view, lod)
    const job = waiting.get(key)
    if (job) {
        waiting.delete(key)
        for (const r of job.resolve) r("")
    }
}
