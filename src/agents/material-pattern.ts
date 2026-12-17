import { z } from "zod"
import { encodePng } from "../terrain/png"
import { putTexture } from "../textures/store"
import { material } from "../worlds/schema"
import type { Op } from "./ops"
const spec = z.object({
    pattern: z.enum(["rust", "grain", "dirt", "wear", "concrete"]),
    seed: z.number().int().default(7),
    amount: z.number().min(0).max(1).default(0.7),
    tile: z.number().min(0.1).max(50).default(2),
    resolution: z.union([z.literal(128), z.literal(256), z.literal(512)]).default(256),
})
const palette = {
    grain: [222, 170, 103, 91, 46, 19],
    rust: [158, 165, 161, 144, 52, 15],
    wear: [92, 97, 104, 219, 218, 191],
    dirt: [157, 150, 129, 53, 36, 26],
    concrete: [197, 194, 182, 98, 96, 92],
}
// Periodic value noise keeps opposite tile edges continuous at each octave.
function noise(x: number, y: number, n: number, m: number, seed: number) {
    const a = Math.floor(x * n),
        b = Math.floor(y * m)
    const hash = (i: number, j: number) => {
        let h = Math.imul(i % n, 374761393) ^ Math.imul(j % m, 668265263) ^ Math.imul(seed, 1274126177)
        h = Math.imul(h ^ (h >>> 13), 1274126177)
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296
    }
    const smooth = (t: number) => t * t * (3 - 2 * t)
    const u = smooth(x * n - a),
        v = smooth(y * m - b)
    return (hash(a, b) * (1 - u) + hash(a + 1, b) * u) * (1 - v) + (hash(a, b + 1) * (1 - u) + hash(a + 1, b + 1) * u) * v
}
function generate({ pattern, seed, amount, tile, resolution: size }: z.infer<typeof spec>) {
    const pixels = new Uint8Array(size * size * 4),
        p = palette[pattern]
    for (let j = 0; j < size; j++)
        for (let i = 0; i < size; i++) {
            const x = i / size,
                y = j / size,
                k = (j * size + i) * 4
            const a = noise(x, y, 5, 5, seed),
                b = noise(x, y, 17, 17, seed + 1),
                c = noise(x, y, 83, 83, seed + 2)
            const f = 0.55 * a + 0.27 * b + 0.18 * c
            const mix =
                pattern === "grain"
                    ? 0.35 + 0.23 * Math.sin(y * Math.PI * 42 + 8 * a + 3 * b) + 0.3 * noise(x, y, 3, 80, seed)
                    : pattern === "rust"
                      ? Math.min(1, Math.max(0, (f - 0.43) * 8))
                      : pattern === "wear"
                        ? noise(x, y, 5, 120, seed) ** 5
                        : pattern === "dirt"
                          ? f ** 2
                          : 0.6 * c + 0.4 * f
            for (let n = 0; n < 3; n++) pixels[k + n] = Math.round(p[n] + (p[n + 3] - p[n]) * amount * mix)
            pixels[k + 3] = 255
        }
    const { texture, created } = putTexture(encodePng(size, size, pixels, { bits: 8, channels: 4 }), {
        name: pattern + " " + seed,
        source: "Forma procedural",
    })
    const item = material.parse({
        color: "#ffffff",
        roughness: pattern === "wear" ? 0.38 : 0.86,
        metalness: pattern === "rust" ? 0.5 : pattern === "wear" ? 0.7 : 0,
        texture: { id: texture.id, tile: [tile, tile] },
    })
    return { created, item }
}
export const materialPattern: Op = {
    mcp: true,
    browser: true,
    input: spec,
    description:
        "Bake a deterministic tileable PNG to the shared texture store. Use item in a material step. Patterns grain, rust, concrete, dirt, wear.",
    run: generate,
}
