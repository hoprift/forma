import * as T from "three"
import type { Asset } from "../../catalog"

type Part = NonNullable<Asset["parts"]>[number]

// A single flat bevel around each edge. Long edges share corners with the face
// rings, so even very thin shutters and repeated planks remain closed solids.
function cabinet(w: number, h: number, d: number, finish: Part["finish"], sunlight: number) {
    const half = [w / 2, h / 2, d / 2]
    const axis = half.indexOf(Math.min(...half))
    const r = Math.min(half[axis] * (0.38 + 0.15 * sunlight), Math.max(...half) * (0.065 + 0.054 * sunlight))
    const positions: number[] = [], light: number[] = []
    const corner = (mask: number, normal: number) =>
        new T.Vector3(...half.map((v, i) => ((mask >> i) & 1 ? 1 : -1) * (v - (normal === i ? 0 : r))))
    function face(points: T.Vector3[], brightness = 1, flatAxis?: number) {
        const [a, b, c] = points
        const normal = b.clone().sub(a).cross(c.clone().sub(a))
        const reverse = (flatAxis === undefined ? normal.dot(a) : normal.getComponent(flatAxis) * a.getComponent(flatAxis)) < 0
        for (let i = 2; i < points.length; i++) {
            const u = points[i - 1], v = points[i]
            positions.push(...a.toArray(), ...(reverse ? v : u).toArray(), ...(reverse ? u : v).toArray())
            light.push(brightness, brightness, brightness)
        }
    }
    for (let i = 0; i < 3; i++) {
        const u = (i + 1) % 3, v = (i + 2) % 3
        for (const sign of [0, 1]) {
            const mask = sign << i
            let outer = [0, 1 << u, (1 << u) | (1 << v), 1 << v].map((k) => corner(k | mask, i))
            if (i === axis && finish !== "chamfer") {
                const width = Math.min(half[u], half[v]) * (finish === "glass" ? 0.12 : 0.085)
                const inner = outer.map((p) => {
                    const q = p.clone()
                    for (const k of [u, v]) q.setComponent(k, p.getComponent(k) - Math.sign(p.getComponent(k)) * width)
                    q.setComponent(i, (sign ? 1 : -1) * (half[i] - Math.min(r * 0.65, width * 0.35)))
                    return q
                })
                for (let k = 0; k < 4; k++) {
                    const next = (k + 1) % 4
                    face([outer[k], outer[next], inner[next], inner[k]], finish === "glass" ? 0.48 : 1.24, i)
                }
                outer = inner
            }
            face(outer, i === axis && finish === "panel" ? 0.87 : 1)
        }
        for (let mask = 0; mask < 8; mask++) {
            const end = mask | (1 << i)
            if (end !== mask) face([corner(mask, u), corner(end, u), corner(end, v), corner(mask, v)], 1.16)
        }
    }
    for (let mask = 0; mask < 8; mask++) face([0, 1, 2].map((i) => corner(mask, i)), 1.12)
    const geo = new T.BufferGeometry()
    geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3))
    geo.setAttribute("tone", new T.Float32BufferAttribute(light, 1))
    geo.computeVertexNormals()
    return geo
}

export function profileGeometry(part: Part, sunlight = 0) {
    const [w, h, d] = part.size ?? [1, 1, 1]
    const f = part.finish
    if (!f) return
    if (part.type === "box" && (f === "chamfer" || f === "panel" || f === "glass")) return cabinet(w, h, d, f, sunlight)
    if (part.type === "cylinder" && (f === "rim" || f === "collar")) {
        const b = Math.min(0.13, (0.08 * Math.min(w, d)) / h)
        const profile = [[0, -0.5], [0.42, -0.5], [0.5, b - 0.5]]
        if (f === "collar") profile.push([0.5, 2 * b - 0.5], [0.425, 2.4 * b - 0.5], [0.425, 0.5 - 2.4 * b], [0.5, 0.5 - 2 * b])
        profile.push([0.5, 0.5 - b], [0.42, 0.5], [0, 0.5])
        return new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)), 10).scale(w, h, d)
    }
    if (part.type !== "sphere") return
    // Original icosahedra span 0.85065 of their nominal diameter.
    const geo = new T.IcosahedronGeometry(0.4253254, 1)
    const p = geo.attributes.position
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
        const theta = Math.atan2(z, x)
        const radius = f === "crown" ? 1 + 0.105 * Math.sin(5 * theta + y * 8) : f === "rock" ? 1 + 0.095 * Math.cos(3 * theta + 4 * y) : 1
        const taper = f === "leaf" ? 1 - 0.65 * z : 1
        const rise = f === "leaf" ? 0.14 - z * z * 1.3 : 0
        p.setXYZ(i, w * x * radius * taper, h * (y + rise), d * z * radius)
    }
    geo.computeVertexNormals()
    return geo
}

// Store the gradient in the existing vertex colours. No texture, extra material
// or runtime light is needed. The gradient is local to each construction part.
export function bakeTint(geo: T.BufferGeometry, color: T.Color, amount: number, output: number[]) {
    const p = geo.attributes.position, tone = geo.attributes.tone
    const box = geo.boundingBox!
    const height = Math.max(0.00001, box.max.y - box.min.y)
    for (let i = 0; i < p.count; i++) {
        const y = (p.getY(i) - box.min.y) / height
        const k = (tone?.getX(i) ?? 1) * (1 + amount * (0.49 * y - 0.28))
        output.push(Math.min(1, color.r * k * (1 + amount * (y - 0.5) * 0.09)), Math.min(1, color.g * k), Math.min(1, color.b * k + amount * (1 - y) * 0.014))
    }
}

// Bake a warm sky gradient, cool reflected light and a narrow highlight along
// upward-facing bevels. Object-space colours survive instancing and GLB export.
// The canopy map is intentionally coarse so tiny hardware casts no hard lines.
export function bakeSunlight(geo: T.BufferGeometry, amount: number) {
    const { position: p, normal: n, color: c } = geo.attributes
    const box = geo.boundingBox!
    const size = box.getSize(new T.Vector3())
    const height = Math.max(size.y, 0.00001)
    const span = Math.max(size.x, size.z, 0.00001)
    const cell = (i: number) =>
        1 + Math.floor(21 * (p.getX(i) - box.min.x) / span) +
        24 * (1 + Math.floor(21 * (p.getZ(i) - box.min.z) / span))
    const canopy = new Float32Array(24 * 24)
    for (let i = 0; i < p.count; i++) {
        const k = cell(i)
        canopy[k] = Math.max(canopy[k], p.getY(i) - box.min.y)
    }
    const clamp = (x: number) => Math.min(1, Math.max(0, x))
    const shading = Math.min(1, 4 * height / span)
    for (let i = 0; i < p.count; i++) {
        const x = n.getX(i), y = n.getY(i), z = n.getZ(i)
        const h = (p.getY(i) - box.min.y) / height
        const k = cell(i)
        const cover = Math.max(canopy[k], canopy[k-1], canopy[k+1], canopy[k-24], canopy[k+24])
        const shade = clamp((cover / height - h) * 4) * shading
        const sky = clamp(0.54 + y * 0.45 + x * 0.11 + z * 0.08)
        const light = 1 + amount * (0.50 * (h - 0.45) * shading + 0.46 * (sky - 0.48) - 0.21 * shade)
        const edge = Math.max(0, 1 - Math.abs(y - 0.71) * 3.35)
        const glint = amount * (0.24 * edge * edge + 0.044 * sky ** 5) * (1 - 0.55 * shade)
        const r = c.getX(i), g = c.getY(i), b = c.getZ(i)
        const mid = 0.26 * r + 0.60 * g + 0.14 * b
        const sat = 0.18 * amount
        const bounce = amount * (0.024 + 0.048 * (1 - sky)) * (1 - mid)
        c.setXYZ(i,
            clamp((r + sat * (r - mid)) * light + glint + 0.35 * bounce),
            clamp((g + sat * (g - mid)) * light + 0.88 * glint + 0.16 * bounce),
            clamp((b + sat * (b - mid)) * light + 0.68 * glint + bounce))
    }
}
