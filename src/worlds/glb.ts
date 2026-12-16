/**
 * GLB post-processing (Forma 1.3): embed PNG textures into an exported GLB without a canvas. GLTFExporter needs a
 * DOM canvas to write images, which Node lacks; world.glb is exported without maps and the textures are added here:
 * the PNG bytes are appended to the BIN chunk, with image, sampler and texture entries, and every material named
 * like a textured slot gets baseColorTexture. Deterministic: same inputs, same bytes.
 */
type Json = {
    asset: unknown
    buffers?: { byteLength: number }[]
    bufferViews?: { buffer: number; byteOffset?: number; byteLength: number }[]
    images?: { bufferView: number; mimeType: string; name?: string }[]
    samplers?: { magFilter: number; minFilter: number; wrapS: number; wrapT: number }[]
    textures?: { sampler: number; source: number }[]
    materials?: { name?: string; pbrMetallicRoughness?: Record<string, unknown> }[]
    extensionsUsed?: string[]
}
const WRAP = { repeat: 10497, mirror: 33648, clamp: 33071 } as const
export type EmbeddedTexture = { material: string; id: string; png: Uint8Array; wrap: keyof typeof WRAP }

export function parseGlb(glb: Uint8Array): { json: Json; bin: Uint8Array } {
    const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength)
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("Not a GLB")
    const jsonLen = dv.getUint32(12, true)
    const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLen))) as Json
    const binStart = 20 + jsonLen
    const bin = binStart + 8 <= glb.length ? glb.subarray(binStart + 8, binStart + 8 + dv.getUint32(binStart, true)) : new Uint8Array(0)
    return { json, bin }
}
export function writeGlb(json: Json, bin: Uint8Array): Uint8Array {
    const enc = new TextEncoder().encode(JSON.stringify(json))
    const jsonPad = (4 - (enc.length % 4)) % 4
    const binPad = (4 - (bin.length % 4)) % 4
    const total = 12 + 8 + enc.length + jsonPad + (bin.length ? 8 + bin.length + binPad : 0)
    const out = new Uint8Array(total)
    const dv = new DataView(out.buffer)
    dv.setUint32(0, 0x46546c67, true)
    dv.setUint32(4, 2, true)
    dv.setUint32(8, total, true)
    dv.setUint32(12, enc.length + jsonPad, true)
    dv.setUint32(16, 0x4e4f534a, true)
    out.set(enc, 20)
    out.fill(0x20, 20 + enc.length, 20 + enc.length + jsonPad)
    if (bin.length) {
        const o = 20 + enc.length + jsonPad
        dv.setUint32(o, bin.length + binPad, true)
        dv.setUint32(o + 4, 0x004e4942, true)
        out.set(bin, o + 8)
    }
    return out
}
/** Embed textures; materials without a matching name are left alone. Returns the GLB unchanged when nothing matches. */
export function embedTextures(glb: Uint8Array, textures: EmbeddedTexture[]): Uint8Array {
    const { json, bin } = parseGlb(glb)
    const used = textures.filter((t) => json.materials?.some((m) => m.name === t.material)).sort((a, b) => a.material.localeCompare(b.material))
    if (!used.length) return glb
    const parts: Uint8Array[] = [bin]
    let length = bin.length
    const pad = (n: number) => (4 - (n % 4)) % 4
    json.buffers ??= [{ byteLength: 0 }]
    json.bufferViews ??= []
    json.images ??= []
    json.samplers ??= []
    json.textures ??= []
    const byId = new Map<string, number>()
    for (const t of used) {
        let image = byId.get(t.id)
        if (image === undefined) {
            const p = pad(length)
            if (p) {
                parts.push(new Uint8Array(p))
                length += p
            }
            json.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: t.png.length })
            parts.push(t.png)
            length += t.png.length
            image = json.images.push({ bufferView: json.bufferViews.length - 1, mimeType: "image/png", name: t.id.slice(0, 12) }) - 1
            byId.set(t.id, image)
        }
        json.samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: WRAP[t.wrap], wrapT: WRAP[t.wrap] })
        const tex = json.textures.push({ sampler: json.samplers.length - 1, source: image }) - 1
        for (const m of json.materials!) if (m.name === t.material) m.pbrMetallicRoughness = { ...(m.pbrMetallicRoughness ?? {}), baseColorTexture: { index: tex } }
    }
    const merged = new Uint8Array(length)
    let o = 0
    for (const p of parts) {
        merged.set(p, o)
        o += p.length
    }
    json.buffers[0].byteLength = merged.length
    return writeGlb(json, merged)
}
