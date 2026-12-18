// Forma Racing 1. Header, UTF-8 metadata and aligned numeric buffers.
// Float32 matches the Three.js upload. Index width is selected per LOD.
const magic = 0x31415246
function levels(data, visit) {
    for (const asset of Object.values(data)) {
        if (!Array.isArray(asset?.lods)) throw Error("Invalid racing asset")
        for (const level of asset.lods) visit(level)
        if (asset.joints) levels(asset.joints, visit)
    }
}
export function encodeRacing(data) {
    // Independent descriptors even when multiple LODs share a source object.
    const copy = (items) =>
        Object.fromEntries(
            Object.entries(items).map(([name, asset]) => [
                name,
                {
                    ...asset,
                    lods: asset.lods.map((level) => ({ ...level })),
                    ...(asset.joints ? { joints: copy(asset.joints) } : {}),
                },
            ])
        )
    const assets = copy(data),
        chunks = []
    let length = 0
    levels(assets, (level) => {
        for (const key of ["position", "color", "index"]) {
            const values = level[key]
            if (!Array.isArray(values) || !values.every(Number.isFinite)) throw Error("Invalid racing attribute " + key)
            if (key === "index" && values.some((i) => !Number.isInteger(i) || i < 0 || i > 0xffffffff)) throw Error("Invalid racing index")
            const Type = key !== "index" ? Float32Array : values.some((i) => i > 65535) ? Uint32Array : Uint16Array
            const array = new Type(values)
            level[key] = [array.length, array.BYTES_PER_ELEMENT]
            chunks.push(new Uint8Array(array.buffer))
            length += Math.ceil(array.byteLength / 4) * 4
        }
    })
    const json = new TextEncoder().encode(JSON.stringify(assets))
    const start = 8 + Math.ceil(json.length / 4) * 4
    const bytes = new Uint8Array(start + length)
    new Uint32Array(bytes.buffer, 0, 2).set([magic, json.length])
    bytes.set(json, 8)
    let offset = start
    for (const chunk of chunks) {
        bytes.set(chunk, offset)
        offset += Math.ceil(chunk.length / 4) * 4
    }
    return bytes
}
export function decodeRacing(buffer) {
    const [tag, size] = new Uint32Array(buffer, 0, 2)
    if (tag !== magic || size > buffer.byteLength - 8) throw Error("Invalid Forma Racing header")
    const assets = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, size)))
    let offset = 8 + Math.ceil(size / 4) * 4
    levels(assets, (level) => {
        for (const key of ["position", "color", "index"]) {
            const [length, width] = level[key]
            const Type = key !== "index" ? Float32Array : width === 2 ? Uint16Array : Uint32Array
            if (!Number.isSafeInteger(length) || length < 0 || width !== Type.BYTES_PER_ELEMENT || length * width > buffer.byteLength - offset)
                throw Error("Invalid Forma buffer")
            level[key] = new Type(buffer, offset, length)
            offset += Math.ceil((length * width) / 4) * 4
        }
    })
    if (offset !== buffer.byteLength) throw Error("Invalid Forma package size")
    return assets
}
