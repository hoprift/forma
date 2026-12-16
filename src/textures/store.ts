/**
 * Texture assets (Forma 1.3): PNG images stored by content (SHA-256), so the same pixels are stored once however
 * often they are imported. Folder: <library>/textures (FORMA_LIBRARY), index.json holds names and sizes.
 * World materials reference a texture by its ID (the hash); exports embed the PNG, games need no canvas.
 */
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { libraryDir } from "../../library"
import { FormaError } from "../core/errors"

export type TextureMeta = { id: string; name: string; width: number; height: number; bytes: number; sources: string[]; created: string }
type Index = { format: "forma.textures"; version: 1; textures: Record<string, TextureMeta> }

/** FORMA_TEXTURES redirects the folder (tests, dry runs); default <library>/textures. */
export const texturesDir = () => process.env.FORMA_TEXTURES ?? path.join(libraryDir(), "textures")
const indexFile = () => path.join(texturesDir(), "index.json")
export const isTextureId = (id: string) => /^[0-9a-f]{64}$/.test(id)

function readIndex(): Index {
    try {
        return JSON.parse(fs.readFileSync(indexFile(), "utf8")) as Index
    } catch {
        return { format: "forma.textures", version: 1, textures: {} }
    }
}
/** Width and height from a PNG header; throws for anything that is not a PNG. */
export function pngSize(png: Uint8Array): [number, number] {
    const b = Buffer.from(png)
    if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47 || b.toString("ascii", 12, 16) !== "IHDR") throw new FormaError("INVALID", "Not a PNG image")
    return [b.readUInt32BE(16), b.readUInt32BE(20)]
}
/** Store a PNG; returns its metadata. Same pixels, same ID: a second import only adds the source. */
export function putTexture(png: Uint8Array, info: { name?: string; source?: string } = {}): { texture: TextureMeta; created: boolean } {
    const [width, height] = pngSize(png)
    if (width > 8192 || height > 8192) throw new FormaError("INVALID", "Textures are limited to 8192 px")
    const id = crypto.createHash("sha256").update(png).digest("hex")
    fs.mkdirSync(texturesDir(), { recursive: true })
    const file = path.join(texturesDir(), id + ".png")
    const created = !fs.existsSync(file)
    if (created) fs.writeFileSync(file, png)
    const idx = readIndex()
    const prev = idx.textures[id]
    const sources = [...new Set([...(prev?.sources ?? []), ...(info.source ? [info.source] : [])])]
    const meta: TextureMeta = { id, name: prev?.name ?? (info.name ?? "texture-" + id.slice(0, 8)).slice(0, 64), width, height, bytes: png.length, sources, created: prev?.created ?? new Date().toISOString() }
    idx.textures[id] = meta
    fs.writeFileSync(indexFile(), JSON.stringify(idx, null, 1))
    return { texture: meta, created }
}
export function getTexture(id: string): Uint8Array | undefined {
    if (!isTextureId(id)) return undefined
    const file = path.join(texturesDir(), id + ".png")
    return fs.existsSync(file) ? new Uint8Array(fs.readFileSync(file)) : undefined
}
export function listTextures(): TextureMeta[] {
    return Object.values(readIndex().textures).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}
export function renameTexture(id: string, name: string): TextureMeta {
    const idx = readIndex()
    const t = idx.textures[id]
    if (!t) throw new FormaError("NOT_FOUND", "No texture " + id)
    t.name = name.slice(0, 64)
    fs.writeFileSync(indexFile(), JSON.stringify(idx, null, 1))
    return t
}
