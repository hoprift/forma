import { Color, Vector3, type BufferGeometry } from "three"
import { mat, type World } from "./schema"
import type { Compiled } from "./kit"
// A coarse sky visibility field keeps the bake linear in scene size.
export function lightField(w: World, c: Compiled) {
    if (!w.atmosphere?.bake) return
    const heights = new Map<string, number>()
    let samples = 0
    const key = (x: number, z: number) => Math.floor(x) + "," + Math.floor(z)
    for (const {
        c: [x, y, z],
        s: [a, h, d],
        role,
    } of c.solids) {
        if (role === "ground" || role === "glass" || a * d > 16384) continue
        for (let u = Math.floor(x - a / 2); u <= x + a / 2; u++)
            for (let v = Math.floor(z - d / 2); v <= z + d / 2; v++) {
                if (++samples > 4_000_000) throw Error("Lighting bake exceeds four million samples. Reduce the region or disable Bake.")
                const k = key(u, v)
                heights.set(k, Math.max(heights.get(k) ?? -Infinity, y + h / 2))
            }
    }
    const sun = w.lights.find((l) => l.id === "studioSun")
    const direct = new Vector3(...(sun?.position ?? [0, 1, 0])).normalize()
    return (x: number, y: number, z: number, n: Vector3) => {
        let sky = 0
        for (const [u, v] of [
            [1, 0],
            [0, 1],
            [-1, 0],
            [0, -1],
        ])
            if ((heights.get(key(x + u, z + v)) ?? -Infinity) < y + 0.2) sky++
        let lit = !!sun
        for (let j = 1; lit && j <= 10; j++)
            if ((heights.get(key(x + j * direct.x, z + j * direct.z)) ?? -Infinity) > y + j * direct.y + 0.15) lit = false
        return 0.58 + 0.08 * sky + (lit ? 0.16 * Math.max(0, n.dot(direct)) : 0)
    }
}
export function finishGeometry(w: World, g: BufferGeometry, name: string, override?: string, field?: ReturnType<typeof lightField>) {
    const m = mat(w, name),
        f = m.finish
    if (!f && !field) return false
    const p = g.attributes.position,
        n = g.attributes.normal,
        colors = g.attributes.color
    const layer = new Color(f?.color ?? "#fff"),
        base = new Color(override ?? m.color),
        col = new Color(),
        normal = new Vector3()
    const data = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
            y = p.getY(i),
            z = p.getZ(i)
        if (colors) col.fromBufferAttribute(colors, i)
        else col.copy(base)
        if (n) normal.fromBufferAttribute(n, i)
        if (f) {
            const noise = Math.sin((x * 13.21 + y * 37.81 + z * 79.31) * f.scale + f.seed) * 43758.55
            const hash = noise - Math.floor(noise)
            const t =
                f.pattern === "grain"
                    ? 0.5 + 0.5 * Math.sin(y * f.scale * 20 + Math.sin(x * 3 + z) + hash)
                    : f.pattern === "wear"
                      ? Math.max(0, normal.y) * 0.55 + hash * 0.45
                      : f.pattern === "dirt"
                        ? hash / (1 + Math.abs(y))
                        : f.pattern === "rust"
                          ? hash ** 2
                          : hash
            col.lerp(layer, f.amount * t)
        }
        if (field) col.multiplyScalar(field(x, y, z, normal))
        col.toArray(data, i * 3)
    }
    g.setAttribute("color", new Float32BufferAttribute(data, 3))
    return true
}
import { Float32BufferAttribute } from "three"
