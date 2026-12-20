import { preset, schema } from "../../catalog.ts"
import { build } from "../../model.ts"
import { Vector3 } from "three"
const pi = Math.PI,
    tau = 2 * pi,
    origin = [0, 0, 0]
let parts
const part = (type, name, color, at, size, other = {}) =>
    parts.push({ id: "piece" + parts.length, type, name, color, at, size, ...other })
const box = (n, c, p, s, o = {}) => part("box", n, c, p, s, { finish: "chamfer", ...o })
const orb = (n, c, p, s, o = {}) => part("sphere", n, c, p, s, { finish: "round", ...o })
const lathe = (n, c, profile, o = {}) => {
    if (n === "Dunkle Fugen" || n === "Eisenreif") return part("lathe", n, c, origin, undefined, { profile, ...o })
    const count = n === "Messingkante" ? 18 : Math.max(...profile.map((p) => p[0])) < 0.23 ? 8 : 12
    const mesh = strips(
        profile
            .filter(([r]) => r)
            .map(([r, y]) =>
                Array.from({ length: count }, (_, j) => [
                    Math.sin((j * tau) / count) * r,
                    y,
                    Math.cos((j * tau) / count) * r,
                ])
            ),
        true,
        false
    )
    if (!profile[0][0]) mesh.f.push(Array.from({ length: count }, (_, i) => count - i - 1))
    if (!profile.at(-1)[0]) mesh.f.push(Array.from({ length: count }, (_, i) => mesh.v.length - count + i))
    part("mesh", n, c, origin, undefined, { mesh, ...o })
}
const plate = (n, c, p, depth, profile, o = {}) => part("extrude", n, c, p, [1, 1, depth], { profile, ...o })
const pair = { mirror: true }
const radial = (repeat) => ({ radial: true, repeat })
const repeat = (repeat, x, y, z) => ({ repeat, step: [x, y, z] })
const front = { pitch: pi / 2 }
const ink = "#152038",
    bronze = "#964320",
    gold = "#ffac24",
    edge = "#ffe17a",
    jade = "#009590",
    mint = "#39fff1"
function strips(rows, closed = true, caps = true) {
    const v = rows.flat(),
        f = [],
        m = rows[0].length
    for (let r = 1; r < rows.length; r++)
        for (let j = 0; j < m - (closed ? 0 : 1); j++) {
            const a = (r - 1) * m + j,
                b = (r - 1) * m + ((j + 1) % m)
            f.push([a, b, b + m], [a, b + m, a + m])
        }
    if (caps)
        f.push(
            rows[0].map((_, i) => i).reverse(),
            rows[0].map((_, i) => v.length - m + i)
        )
    return { v, f }
}
function barrel() {
    const Y = [
        [0, 0.414],
        [0.046, 0.434],
        [0.19, 0.47],
        [0.46, 0.501],
        [0.67, 0.501],
        [0.94, 0.47],
        [1.08, 0.436],
        [1.13, 0.426],
    ]
    lathe("Dunkle Fugen", 2, [[0, 0], ...Y.map(([y, r]) => [r - 0.014, y]), [0.361, 1.13], [0.361, 1.078], [0, 1.078]])
    for (let k = 0; k < 3; k++) {
        const mesh = strips(
            Y.map(([y, r]) =>
                [
                    [-0.163, -0.026],
                    [-0.149, 0],
                    [0.149, 0],
                    [0.163, -0.026],
                ].map(([a, d]) => [(r + d) * Math.sin(a), y, (r + d) * Math.cos(a)])
            ).map((row) => row.reverse())
        )
        part("mesh", "Gebogene Dauben " + (k + 1), [0, "#bc5825", "#db7c32"][k], origin, undefined, {
            mesh,
            yaw: (k * tau) / 18,
            ...radial(6),
        })
    }
    for (const [y, r, h] of [
        [0.135, 0.49, 0.07],
        [0.56, 0.53, 0.056],
        [0.989, 0.494, 0.07],
    ]) {
        lathe(
            "Eisenreif",
            ink,
            [
                [r - 0.06, -h],
                [r - 0.018, -h],
                [r, -h + 0.018],
                [r, h - 0.018],
                [r - 0.018, h],
                [r - 0.06, h],
            ],
            { at: [0, y, 0] }
        )
        lathe(
            "Messingkante",
            1,
            [
                [r - 0.012, -0.011],
                [r + 0.004, -0.007],
                [r + 0.003, 0.009],
            ],
            { at: [0, y - h + 0.019, 0], ...repeat(2, 0, 2 * h - 0.038, 0) }
        )
        part("sphere", "Nieten", edge, [0, y, r], [0.061, 0.061, 0.038], { ...radial(9), radialCenter: origin })
    }
    for (let i = 0; i < 3; i++)
        box(
            "Deckelbrett",
            i === 1 ? "#e79b4d" : 0,
            [0, 1.089, 0.144 * i],
            [[0.734, 0.672, 0.471][i], 0.031, 0.141],
            i ? { mirror: true, mirrorAxis: "z" } : {}
        )
    part("cylinder", "Spundring", 2, [0.136, 1.11, 0], [0.162, 0.035, 0.162], { finish: "rim" })
    part("cylinder", "Korken", "#ffbe65", [0.136, 1.132, 0], [0.114, 0.035, 0.114])
    const bone = "#fff0c1"
    for (const s of [-1, 1]) {
        box("Knochen", bone, [0, 0.36, 0.511], [0.34, 0.039, 0.037], { roll: s * 0.4 })
        part("sphere", "Knochengelenk", bone, [0.154, 0.36 + s * 0.065, 0.512], [0.08, 0.08, 0.056], pair)
    }
    part("cylinder", "Siegelfassung", 1, [0, 0.585, 0.52], [0.399, 0.06, 0.399], { ...front, finish: "rim" })
    part("cylinder", "Siegelgrund", 2, [0, 0.585, 0.555], [0.337, 0.026, 0.337], front)
    plate("Piratensiegel", bone, [0, 0.585, 0.563], 0.023, [
        [-0.073, -0.115],
        [0.073, -0.115],
        [0.073, -0.061],
        [0.12, -0.029],
        [0.12, 0.059],
        [0.071, 0.112],
        [-0.071, 0.112],
        [-0.12, 0.059],
        [-0.12, -0.029],
        [-0.073, -0.061],
    ])
    part("cylinder", "Augen", ink, [0.052, 0.599, 0.587], [0.078, 0.014, 0.078], { ...front, ...pair })
    box("Zähne", ink, [0.024, 0.486, 0.587], [0.014, 0.036, 0.009], pair)
    plate("Nase", ink, [0, 0.532, 0.585], 0.01, [
        [-0.019, 0],
        [0.019, 0],
        [0, 0.034],
    ])
    return ["#a54520", "#ffb22b", "#542629"]
}
function chest() {
    box("Korpus", 0, [0, 0.288, 0], [1.275, 0.49, 0.76])
    box("Bodenbeschlag", 1, [0, 0.059, 0], [1.345, 0.118, 0.818])
    box("Schattenfuge", bronze, [0, 0.114, 0], [1.312, 0.041, 0.79])
    for (let i = 0; i < 3; i++)
        box("Zedernplanken", i === 1 ? "#cf6032" : 0, [0, 0.188 + i * 0.119, 0], [1.31, 0.117, 0.786])
    box("Schatzkante", 1, [0, 0.537, 0], [1.35, 0.105, 0.837])
    box("Samt innen", "#8b1238", [0, 0.586, 0], [1.219, 0.032, 0.747])
    box("Messingband", 1, [0.477, 0.299, 0], [0.123, 0.54, 0.821], pair)
    box("Emaille", jade, [0.477, 0.3, 0.412], [0.062, 0.31, 0.016], pair)
    part("sphere", "Nieten", edge, [0.477, 0.168, 0.42], [0.057, 0.057, 0.044], { ...pair, ...repeat(2, 0, 0.255, 0) })
    box("Eckwinkel", 1, [0.622, 0.303, 0], [0.064, 0.365, 0.807], pair)
    box("Griffplatte", bronze, [0.661, 0.32, 0], [0.04, 0.201, 0.25], pair)
    part("pipe", "Tragebügel", 1, [0.67, 0.36, 0], undefined, {
        radius: 0.023,
        path: [
            [0, 0, -0.094],
            [0.04, 0, -0.094],
            [0.055, -0.104, -0.072],
            [0.055, -0.124, 0.072],
            [0.04, 0, 0.094],
            [0, 0, 0.094],
        ],
        ...pair,
    })
    const arch = (w, h) => [
        [-w, 0],
        [w, 0],
        [w, h * 0.64],
        [w * 0.93, h * 0.83],
        [w * 0.72, h * 0.96],
        [w * 0.5, h],
        [-w * 0.5, h],
        [-w * 0.72, h * 0.96],
        [-w * 0.93, h * 0.83],
        [-w, h * 0.64],
    ]
    plate("Gewölbter Deckel", 0, [0, 0.548, -0.47], 0.17, arch(0.655, 0.611))
    plate("Goldrahmen", 1, [0, 0.571, -0.323], 0.056, arch(0.648, 0.584))
    plate("Inneneinfassung", bronze, [0, 0.599, -0.27], 0.021, arch(0.581, 0.502))
    plate("Samtfutter", "#982240", [0, 0.614, -0.252], 0.017, arch(0.552, 0.46))
    box("Deckelband", 1, [0.477, 0.84, -0.386], [0.113, 0.559, 0.205], pair)
    box("Scharnier", 1, [0.47, 0.578, -0.36], [0.23, 0.12, 0.233], pair)
    box("Intarsie", 1, [0, 0.933, -0.23], [0.184, 0.184, 0.033], { roll: pi / 4 })
    box("Smaragd", jade, [0, 0.933, -0.209], [0.128, 0.128, 0.034], { roll: pi / 4 })
    box("Goldlinie", 1, [0.327, 0.93, -0.233], [0.45, 0.026, 0.023], pair)
    for (const [z, d, c] of [
        [0.42, 0.293, bronze],
        [0.441, 0.262, 1],
        [0.462, 0.191, ink],
        [0.478, 0.139, mint],
    ])
        box("Rautenschloss", c, [0, 0.386, z], [d, d, 0.047], { roll: pi / 4, finish: c === mint ? "glass" : "chamfer" })
    for (let i = 0; i < 5; i++)
        for (let j = 0; j < 3; j++) {
            const count = [
                [3, 1, 3],
                [2, 4, 2],
                [4, 2, 1],
                [2, 3, 4],
                [1, 2, 2],
            ][i][j]
            const x = (i - 2) * 0.222,
                z = (j - 1) * 0.201 + 0.052
            const layers = Array.from({ length: count }, (_, k) => [
                [0.092, 0.044 * k],
                [0.103, 0.044 * k + 0.007],
                [0.103, 0.044 * k + 0.038],
            ]).flat()
            layers.push([0.092, count * 0.044])
            const mesh = strips(
                layers.map(([r, y]) =>
                    Array.from({ length: 9 }, (_, k) => [r * Math.sin((tau * k) / 9), y, r * Math.cos((tau * k) / 9)])
                )
            )
            part("mesh", "Dublonen", j === 1 ? 2 : gold, [x, 0.596, z], undefined, { mesh })
            if (j === 1 && i % 2 === 0)
                part("cylinder", "Prägung", edge, [x, 0.64 + (count - 1) * 0.044, z], [0.147, 0.01, 0.147])
        }
    return ["#a13920", "#ffa929", "#ffcf33"]
}
function lamp() {
    const dark = "#10263c",
        light = "#1e9896"
    lathe("Sockel", 0, [
        [0, 0],
        [0.32, 0],
        [0.368, 0.04],
        [0.368, 0.152],
        [0.337, 0.18],
        [0.302, 0.18],
        [0.286, 0.24],
        [0.222, 0.287],
        [0.206, 0.615],
        [0.163, 0.7],
        [0.163, 0.8],
        [0, 0.8],
    ])
    lathe("Messingfuß", 1, [
        [0.34, 0.06],
        [0.374, 0.079],
        [0.374, 0.116],
        [0.34, 0.128],
    ])
    lathe("Kehle", 1, [
        [0.24, 0.185],
        [0.307, 0.188],
        [0.319, 0.219],
        [0.299, 0.25],
        [0.273, 0.25],
    ])
    box("Rippen", light, [0, 0.446, 0.212], [0.06, 0.345, 0.034], { ...radial(9), pitch: -0.048 })
    lathe("Schaft", 0, [
        [0.145, 0.68],
        [0.134, 0.87],
        [0.094, 1.08],
        [0.095, 2.52],
        [0.132, 2.71],
        [0.251, 2.82],
        [0, 2.85],
    ])
    lathe("Fassung", 1, [
        [0.105, 0.671],
        [0.181, 0.689],
        [0.207, 0.715],
        [0.201, 0.773],
        [0.165, 0.795],
        [0.142, 0.907],
        [0.095, 0.91],
    ])
    lathe(
        "Kragen",
        1,
        [
            [0.083, 0.98],
            [0.136, 1.002],
            [0.136, 1.054],
            [0.096, 1.071],
        ],
        { ...repeat(2, 0, 1.54, 0) }
    )
    lathe("Schale", dark, [
        [0.107, 2.658],
        [0.151, 2.661],
        [0.19, 2.73],
        [0.339, 2.799],
        [0.411, 2.875],
        [0.391, 2.929],
        [0, 2.929],
    ])
    lathe("Beckenrelief", 1, [
        [0.136, 2.681],
        [0.168, 2.681],
        [0.222, 2.73],
        [0.339, 2.774],
        [0.349, 2.815],
        [0.295, 2.804],
    ])
    lathe(
        "Goldsaum",
        1,
        [
            [0.31, 2.867],
            [0.405, 2.867],
            [0.426, 2.893],
            [0.419, 2.926],
            [0.305, 2.936],
        ],
        { ...repeat(2, 0, 0.636, 0) }
    )
    lathe("Honigglas", 2, [
        [0.232, 2.895],
        [0.311, 2.951],
        [0.352, 3.126],
        [0.352, 3.33],
        [0.311, 3.508],
        [0.234, 3.545],
    ])
    lathe("Lichtkern", "#fffaaf", [
        [0.328, 3.079],
        [0.358, 3.146],
        [0.358, 3.31],
        [0.328, 3.383],
    ])
    box("Streben", 0, [0, 3.215, 0.361], [0.055, 0.61, 0.062], radial(6))
    for (let i = 0; i < 2; i++) {
        const y = 2.95 + i * 0.538
        box("Sternspitzen", 1, [0, y, 0.344], [0.128, 0.128, 0.045], { roll: pi / 4, ...radial(6) })
        box("Türkise", mint, [0, y, 0.37], [0.063, 0.063, 0.029], { roll: pi / 4, ...radial(6) })
    }
    lathe("Kuppel", 0, [
        [0.19, 3.548],
        [0.44, 3.548],
        [0.44, 3.601],
        [0.369, 3.625],
        [0.344, 3.719],
        [0.273, 3.793],
        [0.13, 3.864],
        [0.058, 3.944],
        [0, 3.97],
    ])
    lathe("Traufe", light, [
        [0.399, 3.579],
        [0.454, 3.577],
        [0.436, 3.624],
        [0.343, 3.638],
    ])
    lathe("Spitze", 1, [
        [0.121, 3.84],
        [0.166, 3.856],
        [0.139, 3.885],
        [0.075, 3.91],
        [0.079, 3.974],
        [0.015, 4.049],
        [0, 4.049],
    ])
    return ["#115163", "#ffad27", "#ffbd27"]
}
function palm() {
    const point = (t) => [1.16 * t + 0.34 * Math.sin(1.37 * pi * t), 6.64 * t, 0]
    for (let i = 0; i < 13; i++) {
        const t = i / 13,
            r = 0.451 - 0.203 * t
        const rows = [
            [0, 0.94],
            [0.087, 1.05],
            [0.2, 1.05],
            [0.3, 0.98],
            [1.045, 0.9],
        ].map(([h, k]) => {
            const [x, y] = point((i + h) / 13)
            return Array.from({ length: 10 }, (_, j) => [
                x + r * k * Math.sin((j * tau) / 10),
                y,
                r * k * Math.cos((j * tau) / 10),
            ])
        })
        part("mesh", "Blattscheide " + (i + 1), [0, "#c27539", "#ae5727"][i % 3], origin, undefined, { mesh: strips(rows) })
    }
    const [cx, cy] = point(1)
    for (let i = 0; i < 4; i++) {
        const a = (i * tau) / 4 + 0.38
        orb("Kokosnuss", "#ed9122", [cx + 0.375 * Math.sin(a), cy - 0.39, 0.375 * Math.cos(a)], [0.91, 1.08, 0.93], {
            yaw: a,
            pitch: -0.42,
        })
    }
    for (let i = 0; i < 17; i++) {
        const layer = i < 8 ? 0 : i < 14 ? 1 : 2
        const angle = (i * tau) / [8, 6, 3][layer] + [0.17, 0.55, 0.09][layer]
        const length = [3.35, 2.78, 1.7][layer] * (1 + 0.045 * Math.sin(i * 42))
        const height = [0.96, 1.36, 1.83][layer],
            fall = [0.65, 0.12, -0.75][layer] + 0.21 * Math.sin(i * 37)
        const rows = []
        for (let j = 0; j <= 16; j++) {
            const t = j / 16
            const y = height * Math.sin(Math.PI * t) - fall * t * t
            const w = (0.024 + 0.784 * Math.sin(Math.PI * t) ** 0.73) * (1 - 0.19 * layer)
            const z = t * length,
                x = 0.18 * t * t * Math.sin(i)
            const row = [-1, -0.82, 0, 0.82, 1].map((s) => {
                const cut = (s < 0 ? j % 4 === 2 : j % 4 === 3) && j > 3 && j < 15
                const width = s === 0 ? 0 : Math.abs(s) * (cut ? (Math.abs(s) === 1 ? 0.54 : 0.41) : 1)
                return [
                    x + Math.sign(s) * width * w,
                    y - w * (0.56 * width ** 1.8 + 0.16 * s * Math.sin(i)) + 0.06 * Math.sin(t * 7) * s,
                    z + 0.52 * w * width,
                ]
            })
            rows.push(row)
        }
        const mesh = strips(
            rows.map((row) => [...row].reverse()),
            false,
            false
        )
        if (layer === 0) {
            const spine = rows.slice(0, 14).map((row, j) => {
                const [x, y, z] = row[2],
                    r = 0.042 * (1 - j / 16)
                return [
                    [x + r, y - 0.014, z],
                    [x, y + r * 0.48, z],
                    [x - r, y - 0.014, z],
                ]
            })
            part("mesh", "Blattrippe " + (i + 1), "#a6d637", [cx, cy, 0], undefined, {
                yaw: angle,
                mesh: strips(spine, false, false),
            })
        }
        part(
            "mesh",
            "Wedel " + (i + 1),
            [
                [1, "#189e46", "#699c0b"],
                ["#6cc429", "#54ac22", 2],
                ["#bbe231", 2, "#90d311"],
            ][layer][i % 3],
            [cx, cy + 0.09 * layer, 0],
            undefined,
            { yaw: angle, mesh }
        )
    }
    orb("Herz", 1, [cx, cy + 0.08, 0], [1.01, 1.02, 1.04])
    return ["#a94e20", "#439417", "#aee719"]
}
const ids = [
    "fcc7aa54-b795-4805-ad22-ed036fd022fa",
    "a515ca7e-7137-449a-aa0f-0273a33b2224",
    "c426964c-f024-40d4-97a6-c4792d289142",
    "61ba39a7-3430-4731-82b1-f6889d6e67e7",
]
export const sources = ids.map((id, i) => ({ id, revision: [4, 5, 4, 4][i], design: [palm, barrel, chest, lamp][i] }))
export function draft(asset, design) {
    parts = []
    const colors = design()
    const a = schema.parse({
        ...preset("assembly"),
        name: asset.name,
        colors,
        parts,
        bakedLight: 0.92,
        sunlight: 0.88,
        lodError: 0.021,
    })
    const size = (a) => build(a).geometry.boundingBox.getSize(new Vector3())
    const scale = size(asset).divide(size(a))
    Object.assign(a, { width: scale.x, height: scale.y, depth: scale.z })
    if (design === palm)
        a.distanceModel = {
            ...a,
            bakedLight: undefined,
            parts: parts.filter((p) => !p.name.startsWith("Blattrippe")).map(({ finish, ...p }) => p),
        }
    if (design !== palm) {
        const keep =
            design === barrel
                ? ["Dunkle Fugen", "Eisenreif", "Siegelgrund", "Piratensiegel", "Augen", "Knochen"]
                : design === chest
                  ? [
                        "Korpus",
                        "Bodenbeschlag",
                        "Zedernplanken",
                        "Schatzkante",
                        "Messingband",
                        "Gewölbter Deckel",
                        "Goldrahmen",
                        "Samtfutter",
                        "Rautenschloss",
                        "Dublonen",
                        "Griffplatte",
                        "Tragebügel",
                    ]
                  : ["Sockel", "Schaft", "Kragen", "Schale", "Goldsaum", "Honigglas", "Streben", "Kuppel", "Spitze"]
        const low = parts
            .filter((p) => keep.includes(p.name))
            .map(({ finish, ...p }) => {
                if (p.name === "Piratensiegel")
                    return {
                        ...p,
                        type: "mesh",
                        mesh: { v: p.profile.map(([x, y]) => [x, y, 0]), f: [p.profile.map((_, k) => k)] },
                        at: [0, 0.585, 0.569],
                        size: [1, 1, 1],
                    }
                if (p.name === "Siegelgrund") return { ...p, at: [0, 0.585, 0.535], size: [0.37, 0.066, 0.37] }
                if (p.name === "Augen")
                    return {
                        ...p,
                        type: "mesh",
                        mesh: {
                            v: [
                                [-0.034, 0, -0.035],
                                [0.034, 0, -0.035],
                                [0.034, 0, 0.035],
                                [-0.034, 0, 0.035],
                            ],
                            f: [[0, 1, 2, 3]],
                        },
                        size: [1, 1, 1],
                        at: [0.05, 0.598, 0.572],
                    }
                if (p.name === "Eisenreif")
                    return { ...p, color: ink, profile: [p.profile[0], p.profile[2], p.profile[3], p.profile[5]] }
                if (p.name === "Dunkle Fugen")
                    return {
                        ...p,
                        color: 0,
                        profile: [
                            [0, 0],
                            [0.414, 0],
                            [0.488, 0.27],
                            [0.51, 0.56],
                            [0.48, 0.91],
                            [0.42, 1.13],
                            [0, 1.13],
                        ],
                    }
                if (p.name === "Dublonen") {
                    const h = p.mesh.v.at(-1)[1]
                    return {
                        type: "cylinder",
                        color: p.color,
                        at: [p.at[0], 0.58 + h / 2, p.at[2]],
                        size: [0.201, h, 0.201],
                    }
                }
                if (p.name === "Korpus") return { ...p, size: [1.28, 0.49, 0.79] }
                if (p.name === "Samtfutter") return { ...p, at: [0, 0.614, -0.27], size: [1, 1, 0.038] }
                return p
            })
        a.distanceModel = {
            ...a,
            bakedLight: undefined,
            parts: low,
            lodError: design === barrel ? 0.034 : design === lamp ? 0.011 : 0.015,
        }
    }
    return a
}
