import { createHash } from "node:crypto"
import { crc32, inflateSync } from "node:zlib"
import { z } from "zod"
import { TerrainState } from "../terrain/compose"
import { terrainSchema, TILE, type Terrain, type Tiles } from "../terrain/schema"
import { blobHash, TileStore } from "../terrain/tiles"
import { readTexture } from "../terrain/textures"
import { pngSize } from "../textures/store"
import { sid, type World } from "../worlds/schema"

export const textureRecord = z.strictObject({
    id: z.string().regex(/^[0-9a-f]{64}$/),
    hash: z.string(),
    name: z.string().max(64),
    width: z.number(),
    height: z.number(),
    bytes: z.number(),
    created: z.iso.datetime(),
})
export const terrainRecord = z.strictObject({
    worldId: sid,
    revision: z.number().int().positive(),
    terrain: terrainSchema,
    subject: z.string().min(1),
    at: z.iso.datetime(),
})
export type ProjectTexture = z.infer<typeof textureRecord>
export type TerrainRevision = z.infer<typeof terrainRecord>
export type MediaReader = {
    blob(hash: string): Uint8Array | undefined
    texture(id: string): ProjectTexture | undefined
    textures(): ProjectTexture[]
    terrain(worldId: string, revision?: number): TerrainRevision | undefined
}
export type MediaWriter = MediaReader & {
    addBlob(hash: string, bytes: Uint8Array): void
    addTexture(meta: ProjectTexture): void
    addTerrain(record: TerrainRevision): void
}
export type TerrainBlobs = ReadonlyMap<string, Uint8Array>

function textureInfo(bytes: Uint8Array) {
    const [width, height] = pngSize(bytes)
    if (!width || !height || width > 8192 || height > 8192 || bytes.length < 45 || Buffer.from(bytes.subarray(-8, -4)).toString() !== "IEND")
        throw Error("Invalid PNG texture")
    const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (buf.readUInt32BE(4) !== 0x0d0a1a0a || buf.readUInt32BE(8) !== 13) throw Error("Invalid PNG header")
    let data = false,
        end = false
    for (let i = 8; i < buf.length;) {
        if (i + 12 > buf.length) throw Error("Incomplete PNG")
        const n = buf.readUInt32BE(i),
            type = buf.toString("ascii", i + 4, i + 8)
        const next = i + 12 + n
        if (next > buf.length || crc32(buf.subarray(i + 4, next - 4)) !== buf.readUInt32BE(next - 4)) throw Error("Invalid PNG chunk")
        if (type === "IHDR" && i !== 8) throw Error("Duplicate PNG header")
        if (type === "IDAT" && n) data = true
        if (type === "IEND") {
            if (n || next !== buf.length) throw Error("Invalid PNG end")
            end = true
        }
        i = next
    }
    if (!data || !end) throw Error("Incomplete PNG")
    return { width, height, id: createHash("sha256").update(bytes).digest("hex"), hash: blobHash(bytes), bytes: bytes.length }
}

function storeBlob(media: MediaWriter, hash: string, bytes: Uint8Array) {
    const existing = media.blob(hash)
    if (!existing) media.addBlob(hash, bytes)
    else if (!Buffer.from(existing).equals(bytes)) throw Error("Conflicting terrain blob")
}

export function putProjectTexture(media: MediaWriter, bytes: Uint8Array, name?: string) {
    const info = textureInfo(bytes)
    const previous = media.texture(info.id)
    const texture = previous ?? textureRecord.parse({ ...info, name: name ?? "texture-" + info.id.slice(0, 8), created: new Date().toISOString() })
    storeBlob(media, info.hash, bytes)
    if (!previous) media.addTexture(texture)
    return { texture, created: !previous }
}

export function projectTexture(media: MediaReader, id: string) {
    const texture = media.texture(id)
    const bytes = texture && media.blob(texture.hash)
    if (!texture || !bytes) throw Error("Missing project texture")
    const info = textureInfo(bytes)
    if (
        info.id !== id ||
        info.hash !== texture.hash ||
        info.width !== texture.width ||
        info.height !== texture.height ||
        info.bytes !== texture.bytes
    )
        throw Error("Texture integrity error")
    return { texture, bytes }
}

// Check each reference against the expected layout before decoding or exporting it.
export function terrainData(media: MediaReader, t: Terrain, uploads: TerrainBlobs = new Map()) {
    const blobs = new Map<string, Uint8Array>()
    const layouts = new Map<string, string>()
    function check(hash: string, layout: "height" | "mask" | "paint" | "png") {
        if (layouts.has(hash)) {
            if (layouts.get(hash) !== layout) throw Error("Conflicting tile layouts")
            return
        }
        const bytes = uploads.get(hash) ?? media.blob(hash)
        if (!bytes) throw Error("Missing project terrain blob")
        if (blobHash(bytes) !== hash) throw Error("Terrain blob hash mismatch")
        if (layout === "png") {
            textureInfo(bytes)
            readTexture(bytes).dispose()
        } else {
            const float = layout === "height",
                channels = layout === "paint" ? 2 : 1
            if (bytes[0] !== 70 || bytes[1] !== 84 || bytes[2] !== 1 || bytes[3] !== (float ? 1 : 2) || bytes[4] !== channels)
                throw Error("Invalid tile layout")
            const n = TILE * TILE * channels * (float ? 4 : 1)
            const raw = inflateSync(bytes.subarray(5), { maxOutputLength: n })
            if (raw.length !== n) throw Error("Invalid tile length")
            if (float) for (let i = 0; i < n; i += 4) if (!Number.isFinite(raw.readFloatLE(i))) throw Error("Invalid terrain height")
        }
        layouts.set(hash, layout)
        blobs.set(hash, bytes)
    }
    const tiles = (map: Tiles | undefined, layout: "height" | "paint" | "mask") => {
        for (const hash of Object.values(map ?? {})) check(hash, layout)
    }
    tiles(t.protect, "mask")
    tiles(t.holes, "mask")
    for (const layer of t.layers) {
        tiles(layer.tiles, layer.kind === "paint" ? "paint" : "height")
        tiles(layer.gen?.tiles, "height")
        tiles(layer.mask?.tiles, "mask")
    }
    for (const m of t.materials) if (m.texture) check(m.texture, "png")
    for (const key of uploads.keys()) if (!blobs.has(key)) throw Error("Unreferenced terrain blob")
    return blobs
}

export function saveTerrainData(media: MediaWriter, subject: string, worldId: string, base: number, input: Terrain, uploads: TerrainBlobs) {
    sid.parse(worldId)
    z.number().int().nonnegative().parse(base)
    if ((media.terrain(worldId)?.revision ?? 0) !== base) throw Error("Terrain version conflict")
    const r = terrainRecord.parse({ worldId, revision: base + 1, terrain: input, subject, at: new Date().toISOString() })
    const blobs = terrainData(media, r.terrain, uploads)
    for (const [hash, bytes] of blobs) if (uploads.has(hash)) storeBlob(media, hash, bytes)
    media.addTerrain(r)
    return r
}

export function exportMedia(media: MediaReader, w: World) {
    const textures = new Map<string, Uint8Array>()
    for (const { texture } of Object.values(w.materials))
        if (texture && !textures.has(texture.id)) textures.set(texture.id, projectTexture(media, texture.id).bytes)
    let terrain: TerrainState | undefined
    if (w.terrain) {
        const tiles = new TileStore()
        for (const [hash, bytes] of terrainData(media, w.terrain)) tiles.putBytes(hash, bytes)
        terrain = new TerrainState(tiles)
        terrain.update(w)
    }
    return { textures: (id: string) => textures.get(id), terrain }
}
