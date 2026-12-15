/**
 * Content-addressed cache for agent work: geometry metrics, checks, renders and visual diffs are keyed by a stable
 * hash of their inputs, so an unchanged recipe is never rebuilt, re-audited or re-rendered.
 *
 *   memory  LRU per namespace (always)
 *   disk    JSON files in $FORMA_CACHE (default <FORMA_OUTPUT|output>/.cache/<namespace>/<hash>.json), opt-in per call
 *
 * Revision files are immutable and recipes are plain JSON, so a hash of the recipe is a complete key. Hit and miss
 * counters are exposed for benchmarks and the session status.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

/** JSON with sorted object keys: equal values give equal strings regardless of key order. */
export function stableJson(v: unknown): string {
    if (Array.isArray(v)) return "[" + v.map(stableJson).join(",") + "]"
    if (v && typeof v === "object")
        return (
            "{" +
            Object.keys(v)
                .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
                .sort()
                .map((k) => JSON.stringify(k) + ":" + stableJson((v as Record<string, unknown>)[k]))
                .join(",") +
            "}"
        )
    return JSON.stringify(v) ?? "null"
}
export const hashOf = (...v: unknown[]) => crypto.createHash("sha1").update(stableJson(v)).digest("hex").slice(0, 20)

export const cacheDir = () => process.env.FORMA_CACHE ?? path.join(process.env.FORMA_OUTPUT ?? "output", ".cache")
const LIMIT = 400
const stores = new Map<string, Map<string, unknown>>()
export const cacheStats = { hits: 0, misses: 0, diskHits: 0 }

function store(ns: string) {
    let s = stores.get(ns)
    if (!s) stores.set(ns, (s = new Map()))
    return s
}
function remember(ns: string, key: string, value: unknown) {
    const s = store(ns)
    s.delete(key)
    s.set(key, value)
    if (s.size > LIMIT) s.delete(s.keys().next().value!)
}
function diskFile(ns: string, key: string) {
    return path.join(cacheDir(), ns, key + ".json")
}
function readDisk<T>(ns: string, key: string): T | undefined {
    try {
        return JSON.parse(fs.readFileSync(diskFile(ns, key), "utf8")) as T
    } catch {
        return undefined
    }
}
function writeDisk(ns: string, key: string, value: unknown) {
    try {
        fs.mkdirSync(path.join(cacheDir(), ns), { recursive: true })
        fs.writeFileSync(diskFile(ns, key), JSON.stringify(value))
    } catch {
        // A cache that cannot be written is only slower.
    }
}

/** Return the cached value for key or compute it once. disk=true also persists across processes. */
export function memo<T>(ns: string, key: string, fn: () => T, disk = false): T {
    const s = store(ns)
    if (s.has(key)) {
        cacheStats.hits++
        const v = s.get(key) as T
        remember(ns, key, v)
        return v
    }
    if (disk) {
        const hit = readDisk<T>(ns, key)
        if (hit !== undefined) {
            cacheStats.hits++
            cacheStats.diskHits++
            remember(ns, key, hit)
            return hit
        }
    }
    cacheStats.misses++
    const v = fn()
    remember(ns, key, v)
    if (disk && !(v instanceof Promise)) writeDisk(ns, key, v)
    return v
}
/** Async variant: concurrent calls with the same key share one computation. Failed computations are not cached. */
export async function memoAsync<T>(ns: string, key: string, fn: () => Promise<T>, disk = false): Promise<T> {
    const s = store(ns)
    if (s.has(key)) {
        cacheStats.hits++
        return (await s.get(key)) as T
    }
    if (disk) {
        const hit = readDisk<T>(ns, key)
        if (hit !== undefined) {
            cacheStats.hits++
            cacheStats.diskHits++
            remember(ns, key, Promise.resolve(hit))
            return hit
        }
    }
    cacheStats.misses++
    const p = fn()
    remember(ns, key, p)
    try {
        const v = await p
        if (disk) writeDisk(ns, key, v)
        return v
    } catch (e) {
        store(ns).delete(key)
        throw e
    }
}
/** Drop one namespace (or everything) from memory. Disk entries stay valid: their keys are content hashes. */
export function clearCache(ns?: string) {
    if (ns) stores.delete(ns)
    else stores.clear()
}
