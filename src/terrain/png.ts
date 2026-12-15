/**
 * Minimal PNG and RAW codecs for heightmaps and splatmaps (no dependency beyond fflate):
 *   encodePng(width, height, data, {bits: 8 | 16, channels: 1 | 4})   grey 8/16 bit, RGBA 8 bit
 *   decodePng(bytes)                                                  grey/grey-alpha/RGB/RGBA, 8/16 bit, all filters
 *   RAW: 16-bit little-endian unsigned, row-major (Unity/Unreal convention, no header)
 */
import { zlibSync, unzlibSync } from "three/addons/libs/fflate.module.js"
import { FormaError } from "../core/errors"

const CRC = (() => {
    const t = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
        let c = n
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        t[n] = c >>> 0
    }
    return t
})()
function crc32(b: Uint8Array, start: number, end: number) {
    let c = 0xffffffff
    for (let i = start; i < end; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
}
function chunk(type: string, data: Uint8Array) {
    const out = new Uint8Array(12 + data.length)
    const dv = new DataView(out.buffer)
    dv.setUint32(0, data.length)
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
    out.set(data, 8)
    dv.setUint32(8 + data.length, crc32(out, 4, 8 + data.length))
    return out
}
export function encodePng(width: number, height: number, data: Uint8Array | Uint16Array, opts: { bits: 8 | 16; channels: 1 | 4 }): Uint8Array {
    const bpp = (opts.bits / 8) * opts.channels
    const stride = width * bpp
    const raw = new Uint8Array((stride + 1) * height)
    for (let y = 0; y < height; y++) {
        raw[y * (stride + 1)] = 0
        for (let x = 0; x < width * opts.channels; x++) {
            const v = data[y * width * opts.channels + x]
            const o = y * (stride + 1) + 1 + x * (opts.bits / 8)
            if (opts.bits === 16) {
                raw[o] = v >> 8
                raw[o + 1] = v & 255
            } else raw[o] = v
        }
    }
    const ihdr = new Uint8Array(13)
    const dv = new DataView(ihdr.buffer)
    dv.setUint32(0, width)
    dv.setUint32(4, height)
    ihdr[8] = opts.bits
    ihdr[9] = opts.channels === 1 ? 0 : 6
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlibSync(raw, { level: 6 })), chunk("IEND", new Uint8Array(0))]
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let o = 0
    for (const p of parts) (out.set(p, o), (o += p.length))
    return out
}
/** Decoded image: samples per pixel = channels, values 0..255 (8 bit) or 0..65535 (16 bit). */
export type Image = { width: number; height: number; bits: number; channels: number; data: Uint16Array }
export function decodePng(b: Uint8Array): Image {
    if (b[0] !== 137 || b[1] !== 80 || b[2] !== 78 || b[3] !== 71) throw new FormaError("INVALID", "Not a PNG file")
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    let o = 8,
        width = 0,
        height = 0,
        bits = 8,
        color = 0,
        interlace = 0
    const idat: Uint8Array[] = []
    while (o < b.length) {
        const len = dv.getUint32(o)
        const type = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7])
        const data = b.subarray(o + 8, o + 8 + len)
        if (type === "IHDR") {
            width = dv.getUint32(o + 8)
            height = dv.getUint32(o + 12)
            bits = data[8]
            color = data[9]
            interlace = data[12]
        } else if (type === "IDAT") idat.push(data)
        else if (type === "IEND") break
        o += 12 + len
    }
    if (interlace) throw new FormaError("UNSUPPORTED", "Interlaced PNGs are not supported")
    if (bits !== 8 && bits !== 16) throw new FormaError("UNSUPPORTED", "PNG bit depth " + bits + " is not supported (8 or 16)")
    const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[color as 0]
    if (!channels) throw new FormaError("UNSUPPORTED", "Palette PNGs are not supported")
    const joined = new Uint8Array(idat.reduce((n, p) => n + p.length, 0))
    let p = 0
    for (const d of idat) (joined.set(d, p), (p += d.length))
    const raw = unzlibSync(joined)
    const bpp = (bits / 8) * channels
    const stride = width * bpp
    const img = new Uint8Array(stride * height)
    for (let y = 0; y < height; y++) {
        const f = raw[y * (stride + 1)]
        const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
        const row = img.subarray(y * stride, (y + 1) * stride)
        const up = y ? img.subarray((y - 1) * stride, y * stride) : undefined
        for (let x = 0; x < stride; x++) {
            const a = x >= bpp ? row[x - bpp] : 0,
                u = up ? up[x] : 0,
                c = up && x >= bpp ? up[x - bpp] : 0
            let v = src[x]
            if (f === 1) v += a
            else if (f === 2) v += u
            else if (f === 3) v += (a + u) >> 1
            else if (f === 4) {
                const pp = a + u - c,
                    pa = Math.abs(pp - a),
                    pb = Math.abs(pp - u),
                    pc = Math.abs(pp - c)
                v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c
            }
            row[x] = v & 255
        }
    }
    const data = new Uint16Array(width * height * channels)
    for (let i = 0; i < data.length; i++) data[i] = bits === 16 ? (img[i * 2] << 8) | img[i * 2 + 1] : img[i]
    return { width, height, bits, channels, data }
}
export function encodeRaw16(values: Uint16Array): Uint8Array {
    const out = new Uint8Array(values.length * 2)
    for (let i = 0; i < values.length; i++) {
        out[i * 2] = values[i] & 255
        out[i * 2 + 1] = values[i] >> 8
    }
    return out
}
export function decodeRaw16(b: Uint8Array): Uint16Array {
    const out = new Uint16Array(b.length >> 1)
    for (let i = 0; i < out.length; i++) out[i] = b[i * 2] | (b[i * 2 + 1] << 8)
    return out
}
