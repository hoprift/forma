import type { Asset } from "../../catalog"

// Scale-independent silhouette occupancy and foreground colour histogram.
export function describePixels(p: Uint8ClampedArray, n: number) {
    const mask = new Uint8Array(n * n),
        hist = Array<number>(64).fill(0)
    let left = n,
        right = 0,
        top = n,
        bottom = 0,
        count = 0
    for (let i = 0; i < mask.length; i++) {
        const k = i * 4,
            x = i % n,
            y = Math.floor(i / n)
        if (p[k + 3] < 96 || (p[3] > 200 && Math.hypot(p[k] - p[0], p[k + 1] - p[1], p[k + 2] - p[2]) < 32)) continue
        mask[i] = 1
        hist[(p[k] >> 6) * 16 + (p[k + 1] >> 6) * 4 + (p[k + 2] >> 6)]++
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
        count++
    }
    if (!count) throw Error("No foreground. Try a transparent PNG.")
    const cells = Array<number>(64).fill(0)
    const w = right - left + 1,
        h = bottom - top + 1
    for (let y = 0; y < 64; y++)
        for (let x = 0; x < 64; x++) cells[(y >> 3) * 8 + (x >> 3)] += mask[(top + Math.floor((y * h) / 64)) * n + left + Math.floor((x * w) / 64)] / 64
    return { aspect: w / (w + h), cells, hist: hist.map((v) => v / count) }
}
export type Descriptor = ReturnType<typeof describePixels>
export async function describeImage(src: Blob) {
    const bitmap = await createImageBitmap(src)
    try {
        const canvas = document.createElement("canvas")
        canvas.width = canvas.height = 128
        const ctx = canvas.getContext("2d")!
        const s = 128 / Math.max(bitmap.width, bitmap.height)
        ctx.drawImage(bitmap, 0, 0, bitmap.width * s, bitmap.height * s)
        return describePixels(ctx.getImageData(0, 0, 128, 128).data, 128)
    } finally {
        bitmap.close()
    }
}
export function match(a: Descriptor, b: Descriptor) {
    const distance = (v: number[], other: number[]) => v.reduce((sum, n, i) => sum + Math.abs(n - other[i]), 0)
    const shape = 1 - (0.65 * distance(a.cells, b.cells)) / 64 - 0.35 * Math.abs(a.aspect - b.aspect)
    const color = 1 - distance(a.hist, b.hist) / 2
    return { shape, color, score: 0.6 * shape + 0.4 * color }
}
export function vector(a: Asset) {
    return [a.width, a.height, a.depth, a.count / 20, ...a.colors.flatMap((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255))]
}
export type Vote = { features: number[]; like: boolean }
export function predict(v: number[], votes: Vote[]) {
    // Signed radial basis regression with a neutral prior for unfamiliar recipes.
    let sum = 0,
        total = 0.2
    for (const { features, like } of votes) {
        const weight = Math.exp(-4 * features.reduce((s, n, i) => s + (n - v[i]) ** 2, 0))
        sum += like ? weight : -weight
        total += weight
    }
    return 0.5 + (0.5 * sum) / total
}
