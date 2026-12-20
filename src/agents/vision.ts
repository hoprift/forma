import type { Image } from "../terrain/png"

export const views = ["iso_se", "top", "eye", "iso_nw"]
// Ignore the caption strip. Each camera gets its own exposure and contrast model.
export function features({ width, height, channels, data, bits }: Image, cameras = views, columns = 2) {
    const W = width / columns,
        H = height / Math.ceil(cameras.length / columns)
    return cameras.map((view, i) => {
        let sum = 0,
            squares = 0,
            edges = 0,
            count = 0
        for (let y = 36; y < H; y++) {
            let last = 0
            for (let x = 0; x < W; x++) {
                const k = channels * ((y + Math.floor(i / columns) * H) * width + x + (i % columns) * W)
                const l = (0.2126 * data[k] + 0.7152 * data[k + 1] + 0.0722 * data[k + 2]) / (2 ** bits - 1)
                sum += l
                squares += l * l
                if (x) edges += Math.abs(l - last)
                last = l
                count++
            }
        }
        const mean = sum / count
        return { view, mean, contrast: Math.sqrt(Math.max(0, squares / count - mean ** 2)), edges: edges / count }
    })
}
type Sample = ReturnType<typeof features>[number]
// One-shot nearest-prototype classifier. Exposure and contrast changes transform
// all three statistics linearly, so no additional browser renders are required.
export function classify(sample: Sample, ref: Sample) {
    const variants: [string, number, number][] = [
        ["reference", 1, 0],
        ["dark", 0.4, 0],
        ["washed", 0.4, 0.6],
        ["flat", 0.25, 0.75 * ref.mean],
    ]
    const distance = (scale: number, bias: number) =>
        Math.hypot(sample.mean - ref.mean * scale - bias, 2 * (sample.contrast - ref.contrast * scale), 4 * (sample.edges - ref.edges * scale))
    const [label] = variants.sort((a, b) => distance(a[1], a[2]) - distance(b[1], b[2]))[0]
    return { ...sample, label: sample.contrast < 0.008 ? "blank" : label }
}
