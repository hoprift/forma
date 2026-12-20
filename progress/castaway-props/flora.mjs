import { schema } from "../../catalog.ts"

const { sin, cos, PI } = Math,
    golden = 2.39996
const pivot = [0, 0, 0],
    seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
const polar = (a, r, y, [x, h, z] = pivot) => [x + r * sin(a), h + y, z + r * cos(a)]
// Closed polygon loft. Single vertices at the ends avoid thin cap triangles.
function loft(rows) {
    const v = rows.flat(),
        f = []
    let start = 0
    for (let row = 1; row < rows.length; row++) {
        const m = rows[row - 1].length,
            n = rows[row].length
        for (let i = 0; i < Math.max(m, n); i++) {
            const a = start + (i % m),
                b = start + ((i + 1) % m),
                c = start + m + (i % n),
                d = start + m + ((i + 1) % n)
            if (m > 1) f.push([a, b, d])
            if (n > 1) f.push([a, d, c])
        }
        start += m
    }
    return { v, f }
}
export function design(index, original, latest) {
    const parts = []
    const add = (name, color, rows, detail = false) => parts.push({ name, color, mesh: loft(rows), detail })
    function leaf(name, color, base, a, r, h, width, bend = 0, detail = false) {
        const len = Math.hypot(r, h),
            tip = polar(a, r, h, base)
        function section(t, w, d) {
            const centre = polar(a, t * r - 0.35 * bend, t * h + bend, base)
            const top = (dy) => polar(a, (-h * dy) / len, (r * dy) / len, centre)
            return [polar(a - PI / 2, w, 0, centre), top(-d * 0.7), polar(a + PI / 2, w, 0, centre), top(d)]
        }
        add(
            name,
            color,
            [[base], section(0.28, width * 0.74, width * 0.42), section(0.68, width, width * 0.22), [tip]],
            detail
        )
    }
    function lump(name, col, pos, w, h, d, a, detail = false, n = 5) {
        const ring = (y, rx, twist) =>
            seq(n, (i) => {
                const t = a + (2 * PI * i) / n + twist
                return [pos[0] + sin(t) * w * rx, pos[1] + h * (y + 0.038 * sin(3 * t + a)), pos[2] + cos(t) * d * rx]
            })
        add(
            name,
            col,
            [[polar(0, 0, -h, pos)], ring(-0.31, 0.92, 0), ring(0.53, 0.81, 0.375), [polar(a, w * 0.2, h, pos)]],
            detail
        )
    }
    if (index === 0) {
        for (let i = 0; i < 8; i++)
            leaf(
                "Fluted rosette",
                [1, 0, "#1d9a77", 1][i % 4],
                pivot,
                i * 0.7854,
                2.01 + 0.12 * cos(5 * i),
                1.25 + 0.29 * sin(i * 3.4),
                0.46,
                0.24
            )
        for (let i = 0; i < 5; i++)
            leaf(
                "Inner sword",
                i % 2 ? 0 : "#62c775",
                pivot,
                i * 1.257 + 0.38,
                1.08 + 0.22 * sin(i),
                2.13 + 0.2 * cos(i * 4),
                0.37,
                0.15
            )
        for (let i = 0; i < 3; i++)
            leaf("New growth", i === 0 ? 2 : "#aacf51", pivot, i * 2.094, 0.31, 2.53 - 0.19 * i, 0.23, 0.04, true)
    }
    if (index === 1) {
        for (const [i, p] of latest.parts.slice(0, 12).entries()) {
            if (i % 3) continue
            const x = p.at[0],
                z = p.at[2],
                s = p.size[0] / 6,
                a = i * 0.79
            const tier = (y, w, delta) =>
                seq(7, (k) => {
                    const t = a + (k * 2 * PI) / 7,
                        radius = w * s * (1 + 0.09 * sin(3 * t + i))
                    return [
                        x + radius * sin(t) - y * s * 0.052,
                        (y + delta * cos(t + 1) + 0.14 * sin(3 * t)) * s,
                        z + radius * 1.23 * cos(t),
                    ]
                })
            const base = [x, 0.05, z],
                peak = [x - 0.3 * s, 7.23 * s, z]
            add("Jointed basalt", 0, [[base], tier(0.28, 2.62, 0.06), tier(3.55, 3, 0.54), tier(6.11, 2.2, 0.46), [peak]])
            add("Overhanging turf", 1, [
                [[x, 4 * s, z]],
                tier(5.83, 2.43, 0.57),
                tier(7, 1.79, 0.21),
                [[x - 0.3 * s, 7.61 * s, z]],
            ])
            add("Sunlit moss", 2, [
                [[x, 6.32 * s, z]],
                tier(7.11, 1.69, 0.2),
                tier(7.6, 1.29, 0.21),
                [[x - 0.28 * s, 7.97 * s, z]],
            ])
            for (let j = 0; j < 3; j++) {
                const t = 2.12 * j + a
                lump(
                    "Lichen pocket",
                    j % 2 ? 1 : "#789940",
                    [x + 1.86 * s * sin(t) - 0.3 * s, 6.32 * s, z + 2.32 * s * cos(t)],
                    0.61 * s,
                    0.74 * s,
                    0.69 * s,
                    t,
                    true
                )
            }
        }
        for (const j of [1, 2, 3]) lump("Scree", "#68756a", polar(0.43 * j - 0.9, 3.43, 0.54), 0.85, 0.89, 0.73, j, true)
    }
    if (index === 3) {
        for (let j = 0; j < 9; j++)
            leaf(
                "Paddle leaf",
                j % 3 === 0 ? 1 : 0,
                pivot,
                0.698 * j,
                2.23 + 0.16 * cos(j * 2.1),
                1.48 + 0.38 * sin(4 * j),
                0.57,
                0.32
            )
        for (let j = 0; j < 3; j++) {
            const a = j * 2.094 + 0.3,
                h = 3.23 - 0.45 * j
            leaf("Flower stalk", "#497b2b", pivot, a, 0.77, h + 0.07, 0.11)
            for (let k = 0; k < 4; k++) {
                const u = 0.55 + 0.134 * k,
                    b = polar(a, 0.77 * u, h * u),
                    dir = a + (k % 2 ? 1.54 : -1.54)
                leaf("Heliconia bract", k % 2 ? 2 : "#e83e17", b, dir, 0.79 - 0.09 * k, 0.43 + 0.056 * k, 0.22, -0.064)
                leaf(
                    "Golden beak",
                    "#ffd343",
                    polar(dir, 0.32 - 0.037 * k, 0.155 + 0.021 * k, b),
                    dir,
                    0.35,
                    0.48,
                    0.088,
                    0,
                    true
                )
            }
        }
    }
    if (index === 6) {
        lump("Underleaf", 0, [0, 1.09, 0], 1.85, 1.09, 2.07, 0.2, false, 7)
        for (let j = 0; j < 5; j++) {
            const a = j * 1.257,
                r = 1.42 - 0.15 * (j % 3),
                h = 2.49 + 0.58 * cos(2.8 * j)
            const crown = polar(a, r, h)
            leaf("Peduncle", "#518639", pivot, a, r, h + 0.16, 0.135)
            lump("Leaf cluster", j % 2 ? "#579939" : "#73b138", polar(a, 1, 1.54), 0.87, 0.86, 0.92, a)
            for (let k = 0; k < 4; k++)
                leaf("Coral petal", k % 2 ? 1 : "#f43a21", crown, a + (PI * k) / 2, 0.44, 0.33, 0.2, -0.035, k > 1)
            lump("Pollen", 2, polar(0, 0, 0.37, crown), 0.195, 0.35, 0.195, a, true, 4)
        }
    }
    if (index === 9) {
        lump("Shaded core", "#005645", [0, 0.83, 0], 1.94, 0.83, 1.91, 0.37, false, 7)
        for (let i = 0; i < 6; i++) {
            const a = (i * PI) / 3 + 0.21,
                p = polar(a, 1.19, 1.21 + 0.18 * sin(4 * i))
            lump("Outer bough", i % 2 === 0 ? 1 : "#24935a", p, 1.24, 1.02, 1.25, a)
            lump("New shoots", i % 3 === 0 ? 2 : "#5bb946", polar(a, 0.12, 0.49, p), 0.86, 0.74, 0.85, a + 0.4)
            for (let k = 0; k < 2; k++)
                leaf(
                    "Budding pair",
                    k ? "#96cf48" : "#409b37",
                    polar(a, 0.52, 0.65, p),
                    a + (k ? -0.54 : 0.56),
                    0.59,
                    0.48,
                    0.22,
                    0.07,
                    true
                )
        }
        lump("Crown", "#4cb239", [0, 1.95, 0], 1.28, 0.82, 1.41, 0.4, false, 6)
    }
    if (index === 16) {
        for (let j = 0; j < 13; j++) {
            const a = golden * j,
                base = polar(a, 0.45, 0),
                h = 1.32 + (j % 4) * 0.43,
                r = 0.57 + 0.18 * sin(2 * j)
            leaf("Spear blade", j % 2 ? 0 : 1, base, a, r, h, 0.19, 0.16)
            if (j % 3 === 0) {
                const y = h + 0.41
                leaf("Seed stalk", 1, base, a, r * 0.86, y, 0.068)
                lump("Ochre panicle", 2, polar(a, r * 0.86, y, base), 0.115, 0.55, 0.125, a, false, 4)
            }
            leaf(
                "Bent basal blade",
                j % 3 ? "#acbf50" : "#c3a84f",
                base,
                a + 0.53,
                0.84,
                0.64 + 0.26 * sin(j),
                0.13,
                0.37,
                true
            )
        }
    }
    function recipe(low) {
        const lowBlooms = []
        if (low && index === 6)
            for (let j = 0; j < 5; j++) {
                const a = j * 1.257,
                    r = 1.42 - 0.15 * (j % 3)
                lump("Flower head", 1, polar(a, r, 2.77 + 0.58 * cos(2.8 * j)), 0.4, 0.42, 0.43, a, false, 4)
                lowBlooms.push(parts.pop())
            }
        return {
            ...original,
            lodError: index === 0 ? 0.036 : index === 1 ? 0.08 : index === 16 ? 0.014 : 0.1,
            bakedLight: low ? undefined : 0.74,
            sunlight: 0.96,
            parts: parts
                .concat(lowBlooms)
                .filter(
                    (p) =>
                        !low ||
                        (!p.detail &&
                            !(index === 6 && p.name === "Coral petal") &&
                            !(index === 9 && p.name === "New shoots") &&
                            !(index === 1 && p.name === "Sunlit moss"))
                )
                .map(({ detail, ...p }, i) => ({ id: "cut" + i, type: "mesh", at: pivot, size: [1, 1, 1], ...p })),
        }
    }
    return schema.parse({ ...recipe(false), distanceModel: recipe(true) })
}

