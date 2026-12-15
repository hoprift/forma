/**
 * Browser side of the terrain: the editor's tile store, blob transfer with the local server (terrain_blobs),
 * the TerrainEnv for the shared edits (library IDs, saved presets via terrain_presets) and generator runs in a
 * Web Worker (heights are primed into the TerrainState cache, so composing does not block the UI).
 */
import { api } from "../library/client"
import { terrainHashes, TileStore } from "./tiles"
import { setTerrainEnv, type PresetKind } from "./edits"
import type { TerrainState } from "./compose"
import { gridOf, type Terrain } from "./schema"
import type { Gen } from "./schema"

export const editorStore = new TileStore()
/** Hashes the server is known to have. */
const onServer = new Set<string>()

export { terrainHashes }

const toB64 = (b: Uint8Array) => {
    let s = ""
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
    return btoa(s)
}
const fromB64 = (s: string) => {
    const bin = atob(s)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
}

/** Load every tile blob the terrain references that the store does not have. Returns the hashes still missing. */
export async function fetchBlobs(t: Terrain): Promise<string[]> {
    const need = editorStore.missing(terrainHashes(t))
    const missing: string[] = []
    for (let i = 0; i < need.length; i += 256) {
        const r = await api<{ blobs: Record<string, string>; missing?: string[] }>("terrain_blobs", { get: need.slice(i, i + 256) })
        for (const [h, b64] of Object.entries(r.blobs)) {
            editorStore.putBytes(h, fromB64(b64))
            onServer.add(h)
        }
        missing.push(...(r.missing ?? []))
    }
    return missing
}
/** Upload the blobs of a terrain the server does not have yet (before world_save). */
export async function uploadBlobs(t: Terrain): Promise<number> {
    const todo = [...terrainHashes(t)].filter((h) => !onServer.has(h) && editorStore.has(h))
    let sent = 0
    let batch: Record<string, string> = {}
    let bytes = 0
    const flush = async () => {
        if (!Object.keys(batch).length) return
        await api("terrain_blobs", { put: batch })
        for (const h of Object.keys(batch)) onServer.add(h)
        sent += Object.keys(batch).length
        batch = {}
        bytes = 0
    }
    for (const h of todo) {
        const b = editorStore.bytes(h)
        batch[h] = toB64(b)
        bytes += b.length
        if (bytes > 6e6 || Object.keys(batch).length >= 400) await flush()
    }
    await flush()
    return sent
}

// ---------- Presets and library IDs for the shared edits ----------
const presets: Record<PresetKind, Record<string, unknown>> = { terrain: {}, biomes: {} }
let libIds: () => string[] = () => []
export function installBrowserEnv(ids: () => string[], onError: (m: string) => void) {
    libIds = ids
    setTerrainEnv({
        libIds: () => libIds(),
        readPreset: <T>(kind: PresetKind, id: string) => presets[kind][id] as T | undefined,
        writePreset(kind, id, data) {
            presets[kind][id] = data
            api("terrain_presets", { kind, save: { id, data } }).catch((e) => onError(String((e as Error).message)))
        },
        listPresets: (kind) => Object.keys(presets[kind]),
    })
}
export async function loadPresets() {
    for (const kind of ["terrain", "biomes"] as const) {
        const r = await api<{ presets: Record<string, unknown> }>("terrain_presets", { kind })
        presets[kind] = r.presets
    }
    return { terrain: Object.keys(presets.terrain), biomes: Object.keys(presets.biomes) }
}

// ---------- Generator worker ----------
let worker: Worker | undefined
let seq = 0
const waiting = new Map<number, { resolve(h: Float32Array): void; reject(e: Error): void }>()
/** Compute the heights of every generate layer off the main thread and prime the state's cache. */
export async function primeGenerators(t: Terrain, st: TerrainState): Promise<number> {
    if (typeof Worker === "undefined") return 0
    worker ??= Object.assign(new Worker(new URL("./gen.worker.ts", import.meta.url), { type: "module" }), {
        onerror: (e: ErrorEvent) => {
            worker?.terminate()
            worker = undefined
            for (const request of waiting.values()) request.reject(new Error(e.message || "Terrain worker failed"))
            waiting.clear()
        },
        onmessage: (e: MessageEvent<{ id: number; heights: Float32Array }>) => {
            waiting.get(e.data.id)?.resolve(e.data.heights)
            waiting.delete(e.data.id)
        },
    })
    const grid = gridOf(t)
    let n = 0
    await Promise.all(
        t.layers
            .filter((l) => l.kind === "generate" && l.gen && l.gen.preset !== "image" && !st.hasGen(t, l.id))
            .map(async (l) => {
                const id = ++seq
                const heights = await new Promise<Float32Array>((resolve, reject) => {
                    waiting.set(id, { resolve, reject })
                    worker!.postMessage({ id, gen: l.gen as Gen, grid, terrain: { size: t.size, min: t.min, max: t.max } })
                })
                st.primeGen(t, l.id, heights)
                n++
            })
    )
    return n
}
