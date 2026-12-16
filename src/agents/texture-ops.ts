/**
 * Texture assets (Forma 1.3): list, import and rename PNG textures stored by content hash (src/textures/store.ts).
 * A material uses one through world_edit {op:"set_material", name, material:{..., texture:{id, tile, offset}}}.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import type { Op } from "./ops"
import { FormaError } from "../core/errors"
import { listTextures, putTexture, renameTexture, isTextureId } from "../textures/store"

const id = z.string().regex(/^[0-9a-f]{64}$/)
export const textureOps: Record<string, Op> = {
    texture_list: {
        description: "Texture assets (PNG, ID = SHA-256 of the file): [id12, name, width, height, kB, sources]. query filters by name or ID prefix.",
        input: z.object({ query: z.string().max(80).optional(), max: z.number().int().min(1).max(500).optional() }),
        mcp: true,
        browser: true,
        run: async (i: { query?: string; max?: number }) => {
            const q = i.query?.toLowerCase()
            const all = listTextures().filter((t) => !q || t.name.toLowerCase().includes(q) || t.id.startsWith(q))
            const max = i.max ?? 50
            return { count: all.length, textures: all.slice(0, max).map((t) => [t.id.slice(0, 12), t.name, t.width, t.height, Math.round(t.bytes / 1024), t.sources.length]), ...(all.length > max ? { more: all.length - max } : {}) }
        },
    },
    texture_import: {
        description: "Store a PNG as texture asset (file path or data URL). Identical pixels files give the same ID (stored once). Returns the full ID for materials.",
        input: z.object({ file: z.string().max(400).optional(), dataUrl: z.string().max(48_000_000).optional(), name: z.string().trim().max(64).optional() }),
        mcp: true,
        run: async (i: { file?: string; dataUrl?: string; name?: string }) => {
            let png: Buffer
            if (i.file) png = fs.readFileSync(path.resolve(i.file))
            else if (i.dataUrl?.startsWith("data:image/png;base64,")) png = Buffer.from(i.dataUrl.slice(22), "base64")
            else throw new FormaError("INVALID", "Pass file or a PNG dataUrl")
            const r = putTexture(png, { name: i.name ?? (i.file ? path.basename(i.file, ".png") : undefined), source: i.file ? "file:" + path.basename(i.file) : "upload" })
            return { id: r.texture.id, name: r.texture.name, size: [r.texture.width, r.texture.height], created: r.created }
        },
    },
    texture_rename: {
        description: "Rename a texture asset (the ID stays: it is the content hash).",
        input: z.object({ id, name: z.string().trim().min(1).max(64) }),
        mcp: true,
        browser: true,
        run: async (i: { id: string; name: string }) => {
            if (!isTextureId(i.id)) throw new FormaError("INVALID", "Texture IDs are 64 hex characters")
            const t = renameTexture(i.id, i.name)
            return { id: t.id, name: t.name }
        },
    },
}
