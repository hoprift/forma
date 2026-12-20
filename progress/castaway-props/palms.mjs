import { preset, schema } from "../../catalog.ts"
import { build } from "../../model.ts"
import { Vector3 } from "three"

// Make the pleated and split silhouettes directly in the editable blades.
// Keep sections spaced along each leaf so the simplified canopy stays full.
const tau = Math.PI * 2
const sin = Math.sin,
    cos = Math.cos
const list = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
const styles = {
    2: {
        h: 6.78,
        lean: 0.89,
        bow: 0.33,
        r: 0.42,
        colors: ["#a95930", "#098e54", "#99d33e"],
        layers: [8, 6, 3],
        lower: "#308745",
        mid: "#68b92c",
    },
    4: {
        h: 6.23,
        lean: 0.08,
        bow: 0.11,
        r: 0.52,
        colors: ["#8b4e29", "#208556", "#80bd28"],
        layers: [7, 5, 3],
        lower: "#0b6952",
        mid: "#44942d",
    },
    10: {
        h: 7.15,
        lean: -0.13,
        bow: 0.04,
        r: 0.39,
        colors: ["#9e5636", "#07865b", "#39c686"],
        layers: [9, 6, 3],
        lower: "#0a7664",
        mid: "#199f66",
    },
    12: {
        h: 5.7,
        lean: 1.04,
        bow: -0.31,
        r: 0.35,
        colors: ["#b56b38", "#449841", "#b6d84a"],
        layers: [7, 5, 2],
        lower: "#296f41",
        mid: "#6db330",
    },
}

function strips(rows, closed = false, cap = false) {
    const v = rows.flat(),
        f = [],
        n = rows[0].length
    for (let i = 1; i < rows.length; i++)
        for (let j = 0; j < (closed ? n : n - 1); j++) {
            const a = (i - 1) * n + j,
                b = (i - 1) * n + ((j + 1) % n)
            f.push([a, b, b + n], [a, b + n, a + n])
        }
    if (cap)
        f.push(
            list(n, (j) => n - 1 - j),
            list(n, (j) => v.length - n + j)
        )
    return { v, f }
}

function tree(index, name, simple) {
    const style = styles[index]
    const { colors, h, lean, bow, r, layers, lower, mid } = style
    const fan = index === 10,
        cove = index === 4,
        dry = index === 12
    const parts = []
    function add(label, color, at, mesh, yaw = 0) {
        parts.push({ type: "mesh", name: label, id: "p" + parts.length, color, at, yaw, mesh })
    }
    const trunk = (t) => lean * t + bow * sin(Math.PI * t)
    const ring = (x, y, r, sides, rz = r) =>
        list(sides, (i) => [x + r * sin((tau * i) / sides), y, rz * cos((tau * i) / sides)])
    const origin = [0, 0, 0]
    const collars = simple ? 3 : fan ? 11 : dry ? 10 : 12
    for (let i = 0; i < collars; i++) {
        const profile = simple
            ? [
                  [0, 1],
                  [1, 1],
              ]
            : [
                  [0, 0.96],
                  [0.18, 1.08],
                  [1, 0.96],
              ]
        const rows = profile.map(([u, expand]) => {
            const t = (i + u) / collars
            const width = r * (0.94 - 0.39 * t + 0.32 * Math.pow(1 - t, 14) + 0.18 * Math.pow(t, 14))
            return ring(trunk(t), h * t, width * expand, simple ? 5 : 8)
        })
        add("Leaf scar " + (i + 1), simple ? 0 : [0, "#c37943", 0, "#934324"][i % 4], origin, strips(rows, true))
    }
    const kernel = [lean, h, 0]
    const heart = (x, y, z, rad, col, label) => {
        const rows = [
            [-0.95, 0.36],
            [-0.13, 1],
            [0.62, 0.75],
            [0.98, 0.32],
        ].map(([dy, k]) => ring(0, dy * rad, rad * k * 0.86, 6))
        add(label, col, [x, y, z], strips(rows, true, true))
    }
    if (!simple) {
        heart(lean, h - 0.04, 0, 0.42, 1, "Crownshaft")
        if (index === 2 || dry)
            for (let i = 0; i < 4; i++) {
                const angle = (tau * i) / 4 + 0.37
                heart(
                    lean + 0.36 * sin(angle),
                    h - 0.42 - 0.11 * sin(i * 7),
                    0.36 * cos(angle),
                    dry ? 0.32 : 0.4,
                    ["#dd881f", "#efab21", "#b85f1c", "#c98213"][i],
                    "Coconut " + (i + 1)
                )
            }
    }
    function feather(layer, i, base, start, length, width, arch, fall, yaw, color) {
        const steps = simple ? 4 : base ? 6 : 11
        const rows = list(steps + 1, (j) => {
            const t = j / steps,
                curve = sin(Math.PI * t)
            const w = width * (0.024 + curve ** 0.72)
            const y = arch * curve - fall * t * t
            return [1, 0, -1].map((s) => {
                const nick = !simple && !base && j > 2 && j < steps - 1 && (j + (s < 0 ? 1 : 0)) % 3 === 0
                const edge = Math.abs(s) * w * (nick ? 0.45 : 1)
                return [
                    s * edge + 0.145 * t * t * sin(i),
                    y - edge * (0.42 + 0.2 * s * sin(i * 4.1)),
                    length * t + 0.49 * edge,
                ]
            })
        })
        add((base ? "Basal frond " : "Frond ") + (layer + 1) + "." + (i + 1), color, start, strips(rows), yaw)
        if (!simple && !base && layer === 0) {
            const rib = rows.slice(0, -2).map((row, j) => {
                const [x, y, z] = row[1],
                    w = 0.032 * (1 - j / steps)
                return [
                    [x + w, y - 0.02, z],
                    [x, y + w, z],
                    [x - w, y - 0.02, z],
                ]
            })
            add("Midrib " + (i + 1), dry ? "#e1c742" : "#98c836", start, strips(rib), yaw)
        }
    }
    if (cove)
        for (let i = 0; i < (simple ? 6 : 9); i++) {
            feather(
                0,
                i,
                true,
                [0, 0.77, 0],
                2.08,
                0.72,
                i % 2 ? 1.35 : 0.95,
                0.47,
                (tau * i) / (simple ? 6 : 9),
                [1, lower, mid][i % 3]
            )
        }
    for (let layer = 0; layer < layers.length; layer++) {
        const n = layers[layer]
        for (let i = 0; i < n; i++) {
            const yaw = (tau * i) / n + [0.12, 0.53, 0.78][layer]
            const color = [
                [1, lower, 1],
                [mid, 2, mid],
                [2, "#b6de56", 2],
            ][layer][i % 3]
            const length = [3.35, 2.7, 1.55][layer] * (1 + 0.045 * cos(i * 13))
            const rise = [0.82, 1.23, 1.53][layer]
            const fall = [dry ? 1.24 : 0.8, 0.13, -0.65][layer] + 0.24 * sin(i * 7.2)
            if (!fan) {
                feather(layer, i, false, kernel, length, (dry ? 0.63 : 0.81) * (1 - 0.13 * layer), rise, fall, yaw, color)
                continue
            }
            // Accordion folds spread from a narrow green petiole with a cut fan edge.
            const rows = list(simple ? 4 : 6, (j) => {
                const t = 0.025 + (0.975 * j) / (simple ? 3 : 5)
                return list(simple ? 5 : 11, (k) => {
                    const s = 1 - (2 * k) / (simple ? 4 : 10),
                        fold = k % 2
                    const z = t * length * (1 - 0.18 * s * s - (fold ? 0.1 : 0) * t * t)
                    return [
                        s * 1.14 * t ** 1.25,
                        rise * sin(t * Math.PI * 0.72) - fall * t * t + t * (fold ? 0.17 : 0) - s * s * t * 0.41,
                        z,
                    ]
                })
            })
            add("Pleated fan " + (layer + 1) + "." + (i + 1), color, kernel, strips(rows), yaw)
        }
    }
    return schema.parse({
        ...preset("assembly"),
        name,
        colors,
        parts,
        sunlight: 0.88,
        bakedLight: simple ? undefined : 0.81,
        lodError: simple ? 0.047 : 0.021,
    })
}

export function design(index, original, latest) {
    const size = (a) => build(a).geometry.boundingBox.getSize(new Vector3())
    const target = size(original)
    const scaled = (simple) => {
        const a = tree(index, latest.name, simple)
        if (index === 10)
            for (const p of a.parts) {
                p.at = p.at.map((n) => n * 0.5)
                p.mesh.v = p.mesh.v.map((v) => v.map((n) => n * 0.5))
            }
        const dims = target.clone().divide(size(a))
        return { ...a, width: dims.x, height: dims.y, depth: dims.z }
    }
    return schema.parse({ ...scaled(false), distanceModel: scaled(true) })
}
