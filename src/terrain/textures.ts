import * as T from "three"
import { decodePng } from "./png"
import type { TileStore } from "./tiles"

// Use the synchronous PNG reader so headless previews and editor frames are identical.
export function readTexture(bytes: Uint8Array) {
    if (bytes.length > 4_000_000) throw Error("Use a PNG under 4 MB")
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (header.getUint32(16) > 1024 || header.getUint32(20) > 1024) throw Error("Maximum texture dimensions: 1024 x 1024")
    const { width, height, bits, channels, data } = decodePng(bytes)
    const rgba = new Uint8Array(width * height * 4)
    for (let i = 0; i < width * height; i++) {
        for (let c = 0; c < 3; c++) rgba[4 * i + c] = data[channels * i + (channels < 3 ? 0 : c)] >> (bits - 8)
        rgba[4 * i + 3] = 255
    }
    const texture = new T.DataTexture(rgba, width, height)
    texture.generateMipmaps = true
    texture.magFilter = T.LinearFilter
    texture.minFilter = T.LinearMipmapLinearFilter
    return texture
}

export function textureLayers(materials: { texture?: string; scale: number }[], store: TileStore) {
    return materials.flatMap((m, index) => (m.texture ? [{ index, scale: m.scale, map: readTexture(store.bytes(m.texture)) }] : []))
}
