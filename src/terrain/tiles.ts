/**
 * Raster tiles of a terrain (sculpt deltas, painted materials, masks, holes, imported heights) as compressed,
 * content-addressed blobs. A tile covers TILE x TILE vertices of the global grid. The document stores
 * "tx_tz" -> hash; identical tiles share one blob, unchanged tiles keep their hash across revisions.
 *
 * Blob layout: "FT" 1 (version) kind (1 = float32, 2 = uint8) channels, then the zlib-compressed little-endian values.
 * Works in Node and the browser. Persistence is pluggable (Node: tiles-node.ts, browser: the editor loads blobs
 * through the terrain_blobs op).
 */
import { zlibSync, unzlibSync } from "three/addons/libs/fflate.module.js"
import { FormaError } from "../core/errors"
import { gridOf, TILE, type Terrain, type Tiles } from "./schema"

export type TileArray = Float32Array | Uint8Array
export type Backend = { read(hash: string): Uint8Array | undefined; write(hash: string, bytes: Uint8Array): void }

export function encodeTile(a: TileArray, channels = 1): Uint8Array {
    const kind = a instanceof Float32Array ? 1 : 2
    const raw = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
    const body = zlibSync(raw, { level: 6 })
    const out = new Uint8Array(5 + body.length)
    out.set([70, 84, 1, kind, channels], 0)
    out.set(body, 5)
    return out
}
export function decodeTile(b: Uint8Array): TileArray {
    if (b[0] !== 70 || b[1] !== 84 || b[2] !== 1) throw new FormaError("INVALID", "Not a Forma terrain tile")
    const raw = unzlibSync(b.subarray(5))
    if (b[3] === 1) {
        const copy = new Uint8Array(raw.length)
        copy.set(raw)
        return new Float32Array(copy.buffer)
    }
    return raw
}
/** 64-bit content hash (two 32-bit lanes) plus length, base 36. Deterministic in Node and browsers. */
export function blobHash(b: Uint8Array): string {
    let h1 = 0xdeadbeef ^ b.length,
        h2 = 0x41c6ce57 ^ b.length
    for (let i = 0; i < b.length; i++) {
        const c = b[i]
        h1 = Math.imul(h1 ^ c, 2654435761)
        h2 = Math.imul(h2 ^ c, 1597334677)
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
    return (h2 >>> 0).toString(36).padStart(7, "0") + (h1 >>> 0).toString(36).padStart(7, "0") + b.length.toString(36)
}

/** Blob cache with decoded tiles. put() returns the hash; get() decodes lazily. */
export class TileStore {
    private blobs = new Map<string, Uint8Array>()
    private decoded = new Map<string, TileArray>()
    /** Hashes created since the last takeNew() (the editor uploads them on save). */
    private fresh = new Set<string>()
    constructor(public backend?: Backend) {}
    put(a: TileArray, channels = 1): string {
        const bytes = encodeTile(a, channels)
        const h = blobHash(bytes)
        if (!this.blobs.has(h)) {
            this.blobs.set(h, bytes)
            this.fresh.add(h)
            this.backend?.write(h, bytes)
        }
        this.decoded.set(h, a)
        return h
    }
    putBytes(h: string, bytes: Uint8Array) {
        this.blobs.set(h, bytes)
    }
    has(h: string) {
        if (this.blobs.has(h)) return true
        const b = this.backend?.read(h)
        if (b) this.blobs.set(h, b)
        return !!b
    }
    bytes(h: string) {
        if (!this.has(h)) throw new FormaError("NOT_FOUND", "Terrain tile blob " + h + " is missing")
        return this.blobs.get(h)!
    }
    get(h: string): TileArray {
        let d = this.decoded.get(h)
        if (!d) {
            d = decodeTile(this.bytes(h))
            this.decoded.set(h, d)
        }
        return d
    }
    missing(hashes: Iterable<string>) {
        return [...new Set(hashes)].filter((h) => !this.has(h))
    }
    takeNew() {
        const out = [...this.fresh]
        this.fresh.clear()
        return out
    }
    /** Drop decoded copies not in keep (memory release; encoded blobs stay for undo). */
    trim(keep: Set<string>) {
        for (const h of this.decoded.keys()) if (!keep.has(h)) this.decoded.delete(h)
    }
    get size() {
        let bytes = 0
        for (const b of this.blobs.values()) bytes += b.length
        return { blobs: this.blobs.size, bytes }
    }
}

export const tileKey = (tx: number, tz: number) => tx + "_" + tz
export const parseKey = (k: string) => k.split("_").map(Number) as [number, number]
/** Tile covering global vertex (gi, gj) and the index inside it. */
export const tileOf = (gi: number, gj: number) => {
    const tx = Math.floor(gi / TILE),
        tz = Math.floor(gj / TILE)
    return { tx, tz, k: (gj - tz * TILE) * TILE + (gi - tx * TILE) }
}
/** Every hash a set of tile maps references. */
export function hashesOf(...maps: (Tiles | undefined)[]) {
    const out = new Set<string>()
    for (const m of maps) if (m) for (const h of Object.values(m)) out.add(h)
    return out
}

/**
 * Editable view on a tile map: get/set by global vertex index, then commit() writes changed tiles as new blobs and
 * returns the new map (tiles that became all-default are dropped). Untouched tiles keep their hashes.
 */
export class TileEditor<A extends TileArray> {
    private work = new Map<string, A>()
    readonly changed = new Set<string>()
    constructor(
        private store: TileStore,
        private map: Tiles,
        private make: () => A,
        private channels = 1
    ) {}
    tile(tx: number, tz: number, create: boolean): A | undefined {
        const key = tileKey(tx, tz)
        let t = this.work.get(key)
        if (t) return t
        const h = this.map[key]
        if (h) t = this.store.get(h).slice() as A
        else if (create) t = this.make()
        else return undefined
        this.work.set(key, t)
        return t
    }
    get(gi: number, gj: number, ch = 0): number {
        const { tx, tz, k } = tileOf(gi, gj)
        const key = tileKey(tx, tz)
        const t = this.work.get(key) ?? (this.map[key] ? (this.store.get(this.map[key]) as A) : undefined)
        return t ? t[k * this.channels + ch] : 0
    }
    set(gi: number, gj: number, v: number, ch = 0) {
        const { tx, tz, k } = tileOf(gi, gj)
        const t = this.tile(tx, tz, true)!
        t[k * this.channels + ch] = v
        this.changed.add(tileKey(tx, tz))
    }
    commit(): Tiles {
        const out: Tiles = { ...this.map }
        for (const key of this.changed) {
            const t = this.work.get(key)!
            if (t.every((v) => v === 0)) delete out[key]
            else out[key] = this.store.put(t, this.channels)
        }
        return out
    }
}
export const newF32 = () => new Float32Array(TILE * TILE)
export const newU8 =
    (channels = 1) =>
    () =>
        new Uint8Array(TILE * TILE * channels)

export function terrainHashes(t: Terrain) {
    const hashes = hashesOf(t.protect, t.holes, ...t.layers.flatMap((l) => [l.tiles, l.gen?.tiles, l.mask?.tiles]))
    for (const m of t.materials) if (m.texture) hashes.add(m.texture)
    return hashes
}

// Height samples are continuous, paint IDs and masks are discrete. Never mutate
// the previous revision's maps, even when both grids happen to share an origin.
export function resampleTiles(t: Terrain, oldCell: number, store: TileStore) {
    const grid = gridOf(t)
    const factor = t.cell / oldCell
    function resample(map: Tiles, mode: "float" | "paint" | "hole" | "mask") {
        if (!Object.keys(map).length) return map
        const n = mode === "paint" ? 2 : 1
        const create = mode === "float" ? newF32 : newU8(n)
        const src = new TileEditor<TileArray>(store, map, create, n)
        const dst = new TileEditor<TileArray>(store, {}, create, n)
        const hole = mode === "hole"
        for (let z = grid.gj; z < grid.gj + grid.nz - Number(hole); z++) {
            for (let x = grid.gi; x < grid.gi + grid.nx - Number(hole); x++) {
                const u = x * factor,
                    v = z * factor
                const a = Math.floor(u),
                    b = Math.floor(v)
                if (mode === "float") {
                    const dx = u - a,
                        dz = v - b
                    const value = (1 - dz) * ((1 - dx) * src.get(a, b) + dx * src.get(a + 1, b)) + dz * ((1 - dx) * src.get(a, b + 1) + dx * src.get(a + 1, b + 1))
                    if (value) dst.set(x, z, value)
                } else {
                    const i = hole ? Math.floor(u + factor / 2) : Math.round(u)
                    const j = hole ? Math.floor(v + factor / 2) : Math.round(v)
                    for (let ch = 0; ch < n; ch++) {
                        const value = src.get(i, j, ch)
                        if (value) dst.set(x, z, value, ch)
                    }
                }
            }
        }
        return dst.commit()
    }
    t.protect = resample(t.protect, "mask")
    t.holes = resample(t.holes, "hole")
    for (const l of t.layers) {
        if (l.tiles) l.tiles = resample(l.tiles, l.kind === "paint" ? "paint" : "float")
        if (l.gen?.tiles) l.gen.tiles = resample(l.gen.tiles, "float")
        if (l.mask?.tiles) l.mask.tiles = resample(l.mask.tiles, "mask")
    }
}
