import * as T from "three"
import { custom, pipe, sources } from "./tools3d"
import { reference } from "./originals.js"
import { palm, broadleaf, fir } from "./vegetation.js"
import { type Asset, preset, schema, workload } from "./catalog"
import { needsKernel, isKernelType, evaluatePart, resolveConstraints, consumedTargets, groupChainMatrix, hasTransform } from "./src/geometry/stack"
import { toGeometry } from "./src/geometry/mesh"
import { bakeTint, profileGeometry, bakeSunlight } from "./src/geometry/finish"
const tau = Math.PI * 2
export const recipes = new WeakMap<T.Mesh, Asset>()
/** Triangle range of one editable part inside the merged geometry. Base generator geometry uses part "base". */
export type Range = { part: string; start: number; count: number }
export const BASE = "base"
const unit = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const
/** Stable part ID. Older recipes without id get a positional fallback. */
export function partId(p: { id?: string }, index: number) {
    return p.id ?? "p" + index
}
export function assertAcyclic(groups: { id: string; parent?: string }[]) {
    const parent = new Map(groups.map((g) => [g.id, g.parent]))
    for (const g of groups) {
        const seen = new Set<string>()
        for (let at: string | undefined = g.id; at; at = parent.get(at)) {
            if (seen.has(at)) throw Error("Cyclic group structure at " + g.id)
            seen.add(at)
        }
    }
}
export function build(input: Asset, low: boolean | number = false, original = false) {
    const a = schema.parse(input),
        g = new T.Group(),
        [A, B, C] = a.colors,
        n = a.count
    let seed = ((a.seed + 1) * 48271) % 2147483647
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const shade = (c: string, f: number) => new T.Color(c).multiplyScalar(f)
    const wood = "#ad6234",
        light = "#e8a65d",
        dark = "#653b2a",
        ink = "#213436"
    const mat = new T.MeshBasicMaterial()
    function shape(parent: T.Group, geo: T.BufferGeometry, color: T.ColorRepresentation, x: number, y: number, z: number) {
        const m = new T.Mesh(geo, mat)
        m.userData.tint = new T.Color(color)
        m.position.set(x, y, z)
        parent.add(m)
        return m
    }
    type Color = T.ColorRepresentation
    const box = (c: Color, x: number, y: number, z: number, w: number, h: number, d: number) => shape(g, new T.BoxGeometry(w, h, d), c, x, y, z)
    const cyl = (c: Color, x: number, y: number, z: number, r: number, h: number, b = r, k = 10) => shape(g, new T.CylinderGeometry(r, b, h, k), c, x, y, z)
    const ball = (c: Color, x: number, y: number, z: number, r: number) => shape(g, new T.IcosahedronGeometry(r, 0), c, x, y, z)
    function fruitBox(x: number, y: number, z: number, col: string, w = 0.81, rows = 4, timber = wood) {
        box(timber, x, y + 0.095, z, w, 0.19, 0.59)
        if (low) {
            box(col, x, y + 0.205, z, w * 0.9, 0.09, 0.48)
            return
        }
        for (const s of [-1, 1]) {
            for (let j = 0; j < 2; j++) box(j ? light : timber, x, y + 0.058 + j * 0.108, z + s * 0.302, w, 0.092, 0.03)
            for (const t of [-1, 1]) box(light, x + s * (w / 2 - 0.043), y + 0.135, z + t * 0.283, 0.082, 0.27, 0.078)
        }
        for (let i = 0; i < rows; i++)
            for (let j = 0; j < 3; j++) {
                const px = x + w * ((i + 0.5) / rows - 0.5),
                    pz = z + (j - 1) * 0.178,
                    py = y + 0.24 + rand() * 0.04
                const r = Math.min((w / rows) * 0.53, 0.107)
                ball(shade(col, 0.7 + rand() * 0.56), px, py, pz, r).rotation.y = rand() * 3
                if (rand() > 0.54) {
                    const leaf = ball(a.kind === "crate" ? B : "#568633", px + 0.033, py + r, pz, 0.047)
                    leaf.scale.set(1.3, 0.4, 0.7)
                    leaf.rotation.z = 0.38
                }
            }
    }
    if (workload(a) > 256) throw Error("Reduce component copies")
    if (a.kind === "assembly" && !a.parts) throw Error("Missing parts")
    if (original && sources[a.kind]) reference(a.kind, g, shape)
    else
        switch (a.kind) {
            case "rail": {
                const path = Array.from({ length: n }, (_, i) => new T.Vector3((i - (n - 1) / 2) * 2.4, 0.74, Math.sin((i / (n - 1)) * Math.PI) * 0.65))
                for (const [i, p] of path.entries()) {
                    box(C, p.x, 0.5, p.z - 0.14, 0.16, 1, 0.21)
                    box(i % 2 ? B : "#ffefcf", p.x, 0.89, p.z + 0.085, 0.21, 0.23, 0.04)
                }
                for (const y of [0.5, 0.78]) pipeRail(y)
                function pipeRail(y: number) {
                    shape(
                        g,
                        pipe(
                            path.map((p) => p.clone().setY(y)),
                            0.14
                        ),
                        A,
                        0,
                        0,
                        0
                    )
                }
                break
            }
            case "stand": {
                for (let i = 0; i < n; i++) {
                    const z = n * 0.55 - i * 1.1,
                        y = 0.72 + i * 0.65
                    box(C, 0, y / 2, z, 24, y, 1.14)
                    for (let j = 0; j < 20; j++) {
                        const x = j * 1.17 - 11.1
                        box(j % 5 === 0 ? B : A, x, y + 0.18, z, 0.93, 0.32, 0.82)
                        box(A, x, y + 0.58, z - 0.38, 0.93, 0.65, 0.14)
                        if (rand() < 0.74) {
                            box([B, "#ed5647", "#e7e8ef", "#2999b3"][Math.floor(rand() * 4)], x, y + 0.68, z, 0.58, 0.68, 0.44)
                            ball(rand() > 0.4 ? "#efb187" : "#905538", x, y + 1.23, z, 0.27)
                        }
                    }
                }
                const height = n * 0.65 + 3.1
                for (const x of [-11.6, -4, 4, 11.6]) cyl(C, x, height / 2, -n * 0.55, height * 0.025, height)
                box(A, 0, height, 0, 25, 0.27, n * 1.24 + 2).rotation.x = -0.085
                box(B, 0, height + (n * 0.62 + 1) * 0.085, n * 0.62 + 1, 25, 0.53, 0.17)
                break
            }
            case "fountain": {
                const bowl = (coords: number[][], color: string) =>
                    shape(
                        g,
                        new T.LatheGeometry(
                            coords.map(([x, y]) => new T.Vector2(x, y)),
                            32
                        ),
                        color,
                        0,
                        0,
                        0
                    )
                bowl(
                    [
                        [0, 0],
                        [3.6, 0],
                        [3.6, 0.2],
                        [3.3, 0.25],
                        [3.3, 0.68],
                        [3.46, 0.75],
                        [3.46, 0.92],
                        [3, 0.92],
                        [3, 0.4],
                        [0, 0.4],
                    ],
                    A
                )
                cyl(B, 0, 0.68, 0, 3.01, 0.12, 3, 32)
                bowl(
                    [
                        [0.88, 0.5],
                        [0.74, 1.1],
                        [0.39, 1.32],
                        [0.27, 1.95],
                        [1.35, 2.38],
                        [1.41, 2.6],
                        [1.22, 2.6],
                        [0.26, 2.29],
                    ],
                    C
                )
                cyl(B, 0, 2.54, 0, 1.29, 0.08, 1.29, 32)
                cyl(A, 0, 2.86, 0, 0.15, 0.68, 0.3)
                ball(C, 0, 3.32, 0, 0.29)
                for (let i = 0; i < n; i++) {
                    const t = (i * tau) / n
                    const arc = Array.from({ length: 9 }, (_, j) => {
                        const u = j / 8,
                            r = 1.16 + 1.56 * u
                        return new T.Vector3(Math.cos(t) * r, 2.55 + 0.97 * u - 2.82 * u * u, Math.sin(t) * r)
                    })
                    shape(g, pipe(arc, 0.052), B, 0, 0, 0)
                    ball("#c6ffff", arc[8].x, 0.764, arc[8].z, 0.16)
                }
                break
            }
            case "stall": {
                box(shade(C, 0.62), 0, 0.543, 0, 3.54, 1.04, 1.58)
                for (const s of [-1, 1]) {
                    if (low !== 2) {
                        for (let i = 0; i < 16; i++) box(shade(C, 0.76 + 0.34 * rand()), (i - 7.5) * 0.22, 0.55, s * 0.8, 0.209, 0.92, 0.05)
                        for (let i = 0; i < 7; i++) box(shade(C, 0.74 + 0.3 * rand()), s * 1.78, 0.55, (i - 3) * 0.22, 0.04, 0.94, 0.21)
                    }
                    for (const t of [-1, 1]) {
                        box(wood, s * 1.69, 1.45, t * 0.7, 0.135, 2.9, 0.14)
                        box(dark, s * 1.69, 0.13, t * 0.7, 0.16, 0.26, 0.16)
                        box(light, s * 1.5, 2.57, t * 0.7, 0.09, 0.65, 0.1).rotation.z = -s * 0.77
                    }
                    box(wood, s * 1.7, 2.84, 0, 0.14, 0.15, 2.18)
                    box(wood, 0, 2.85, s * 0.72, 3.7, 0.16, 0.15)
                }
                for (const y of [0.109, 1.02]) box(wood, 0, y, 0, 3.72, 0.134, 1.78)
                box(light, 0, 1.13, 0, 3.93, 0.117, 2.02)
                for (let i = 0; i < 4; i++) fruitBox((i - 1.5) * 0.901, 1.193, 0.54, ["#ee4025", "#ff9d0b", "#8bc82b", "#f2ca18"][i])
                box(wood, 0, 1.63, -0.52, 3.44, 0.102, 0.48)
                for (let i = 0; i < 3; i++) fruitBox((i - 1) * 0.89, 1.69, -0.5, ["#91bb20", "#fc6526", "#a04878"][i])
                const w = 4.26 / n
                for (let i = 0; i < n; i++) {
                    const x = (i - (n - 1) / 2) * w,
                        c = i % 2 ? B : A
                    for (const s of [-1, 1]) {
                        if (low === 2) {
                            shape(g, new T.PlaneGeometry(w, 1.51), c, x, 3.19, s * 0.65).rotation.x = 0.486 * s - Math.PI / 2
                            shape(g, new T.PlaneGeometry(w, 0.33), c, x, 2.7, s * 1.31)
                            continue
                        }
                        box(c, x, 3.19, s * 0.65, w, 0.092, 1.51).rotation.x = 0.486 * s
                        box(c, x, 2.755, s * 1.31, w, 0.21, 0.076)
                        const drop = cyl(c, x, 2.663, s * 1.31, w / 2, 0.076, w / 2, low ? 8 : 16)
                        drop.rotation.x = Math.PI / 2
                        drop.scale.z = Math.min(1, 0.34 / w)
                    }
                }
                for (const s of [-1, 1]) {
                    const tri = new T.Shape()
                    tri.moveTo(-1.28, 0)
                    tri.lineTo(1.28, 0)
                    tri.lineTo(0, 0.678)
                    const end = shape(g, new T.ExtrudeGeometry(tri, { depth: 0.046, bevelEnabled: false }), B, 0, 0, 0)
                    end.rotation.y = Math.PI / 2
                    end.position.y = 2.84
                    end.position.x = s * 2.04 - 0.023
                }
                if (low) {
                    fruitBox(2.28, 0, 0.13, "#fa9320", 0.86)
                    fruitBox(2.28, 0.27, 0.13, "#ee4721", 0.86)
                    box(ink, -1.35, 0.55, 1.29, 0.666, 0.722, 0.04).rotation.x = -0.19
                    for (const s of [-1, 1]) box(wood, -1.35 + s * 0.33, 0.49, 1.21, 0.074, 1.04, 0.08).rotation.x = -0.19
                } else {
                    // Painted citrus medallion on each gable.
                    for (const s of [-1, 1]) {
                        cyl(A, s * 2.073, 3.096, 0, 0.173, 0.027, 0.173, 12).rotation.z = Math.PI / 2
                        ball(C, s * 2.09, 3.28, 0.092, 0.08).scale.set(0.38, 0.57, 1.31)
                    }
                    fruitBox(2.28, 0, 0.13, "#fa9320", 0.86)
                    fruitBox(2.28, 0.27, 0.13, "#ee4721", 0.86)
                    for (const s of [-1, 1]) box(wood, -1.35 + s * 0.33, 0.49, 1.21, 0.074, 1.04, 0.08).rotation.x = -0.19
                    box(light, -1.35, 0.55, 1.24, 0.76, 0.82, 0.08).rotation.x = -0.19
                    box(ink, -1.35, 0.55, 1.29, 0.666, 0.722, 0.04).rotation.x = -0.19
                    for (let j = 0; j < 3; j++) box(B, -1.35, 0.54 - j * 0.09, 1.32 + j * 0.017, 0.43 - j * 0.05, 0.024, 0.021)
                    ball(A, -1.35, 0.725, 1.29, 0.119).scale.z = 0.3
                    ball("#99cf55", -1.28, 0.83, 1.27, 0.05).scale.x = 1.6
                }
                break
            }
            case "palm":
            case "oak":
            case "fir":
            case "sakura": {
                const tree = (parent: T.Group, geo: T.BufferGeometry, c: number, x: number, y: number, z: number) => {
                    const color = new T.Color(c),
                        bark = [0x572c34, 0x593226, 0x714338, 0x633f36, 0x895032, 0xb57747, 0x804828, 0xaf712c].includes(c)
                    return shape(parent, geo, bark ? C : shade(color.g > 0.34 || color.r > 0.75 ? B : A, 0.65 + rand() * 0.52), x, y, z)
                }
                if (a.kind === "palm") {
                    const h = 6 + rand() * 2,
                        bend = Math.sin(h * 4) * 0.83
                    palm(g, tree, h, true)
                    if (!low)
                        for (let i = 1; i < 12; i++) {
                            const t = i / 12,
                                r = 0.49 - t * 0.28
                            const x = bend * (t < 0.51 ? (0.82 * t) / 0.51 : 0.82 + (0.18 * (t - 0.51)) / 0.49)
                            cyl(shade(C, i % 2 ? 0.54 : 0.73), x, h * t, 0, r, 0.088, r + 0.035, 6).rotation.z = (-bend * (t < 0.51 ? 1.6 : 0.36)) / h
                        }
                } else if (a.kind === "fir") fir(g, tree, a.style === "Alpine")
                else {
                    broadleaf(g, tree, 4.7, a.kind === "sakura" ? "sakura" : "oak", Array.from({ length: 6 }, rand) as never)
                    if (!low)
                        for (let i = 0; i < 5; i++) {
                            const theta = (tau * i) / 5
                            const root = ball(shade(C, 0.86), Math.cos(theta) * 0.33, 0.16, Math.sin(theta) * 0.33, 0.23)
                            root.scale.set(2, 0.7, 1)
                            root.rotation.y = -theta
                        }
                }
                g.rotation.y = rand() * tau
                break
            }
            case "bench":
                for (const s of [-1, 1]) {
                    for (const t of [-1, 1]) box(C, s * 1.29, 0.33, t * 0.34, 0.128, 0.66, 0.14)
                    box(C, s * 1.29, 0.6, 0, 0.16, 0.12, 1.02)
                    box(C, s * 1.29, 1, -0.475, 0.13, 1.08, 0.12).rotation.x = -0.135
                    box(C, s * 1.29, 0.842, 0.36, 0.078, 0.41, 0.09)
                    box(C, s * 1.29, 1.04, -0.026, 0.127, 0.09, 0.88)
                }
                for (let i = 0; i < n; i++) box(shade(A, 0.78 + rand() * 0.4), 0, 0.71, (i + 0.5) / n - 0.5, 3.34, 0.1, 0.91 / n)
                for (let i = 0; i < 3; i++) box(shade(B, 0.79 + rand() * 0.3), 0, 0.951 + i * 0.23, -0.387 - i * 0.032, 3.34, 0.2, 0.1).rotation.x = -0.135
                break
            case "lamp":
                cyl(A, 0, 0.34, 0, 0.17, 0.68, 0.26)
                cyl(A, 0, 2, 0, 0.072, 3, 0.12)
                for (const y of [0.11, 0.68, 3.34, 3.55]) cyl(C, 0, y, 0, y < 1 ? 0.226 : 0.144, 0.08)
                cyl(A, 0, 3.65, 0, 0.32, 0.18, 0.1, 6)
                cyl(B, 0, 4, 0, 0.38, 0.56, 0.27, 6)

                for (let i = 0; i < 6; i++) {
                    const t = (i * tau) / 6
                    box(A, 0.33 * Math.sin(t), 4, 0.33 * Math.cos(t), 0.042, 0.6, 0.042).rotation.set(0.19, t, 0, "YXZ")
                }
                cyl(A, 0, 4.45, 0, 0.063, 0.34, 0.52, 6)
                ball(C, 0, 4.68, 0, 0.11)
                break
            case "house":
                box(B, 0, n * 1.24, 0, 5, n * 2.48, 4)
                for (let i = 0; i < n; i++) {
                    box("#fff3d3", 0, i * 2.48 + 0.12, 0, 5.17, 0.23, 4.16)
                    for (let j = -1; j < 2; j++) {
                        const x = j * 1.58,
                            y = i * 2.48 + 1.25
                        if (i === 0 && j === 0) {
                            box(C, 0, 1.04, 2.1, 1.03, 2.08, 0.22)
                            box(wood, 0, 0.98, 2.22, 0.82, 1.96, 0.07)
                            ball(light, 0.29, 1, 2.28, 0.07)
                            continue
                        }
                        box(C, x, y, 2.052, 0.84, 1.38, 0.13)
                        box(ink, x, y, 2.13, 0.66, 1.17, 0.04)
                        box(B, x, y, 2.17, 0.05, 1.16, 0.06)
                        box("#fff4da", x, y - 0.72, 2.15, 1.1, 0.12, 0.32)
                        for (const s of [-1, 1]) box(C, s * 2.521, y, j * 1.22, 0.1, 1.38, 0.77)
                        if (j === 0 && i > 0) {
                            box("#fff4da", 0, y - 0.81, 2.4, 1.74, 0.14, 0.94)
                            box(ink, 0, y - 0.16, 2.81, 1.68, 0.065, 0.076)
                            for (let t = -3; t <= 3; t++) box(ink, t * 0.268, y - 0.47, 2.81, 0.045, 0.62, 0.045)
                            for (const s of [-1, 1]) box(ink, s * 0.81, y - 0.16, 2.47, 0.05, 0.06, 0.7)
                        }
                    }
                }
                for (const s of [-1, 1]) box(A, 0, n * 2.48 + 0.42, s * 1.14, 5.67, 0.24, 2.51).rotation.x = s * 0.38
                box(B, 0, n * 2.48 + 0.19, 0, 5, 0.42, 2.4)
                box(A, 1.5, n * 2.48 + 0.82, -0.6, 0.56, 1.3, 0.55)
                break
            case "umbrella":
                cyl(C, 0, 1.37, 0, 0.06, 2.74)
                cyl(C, 0, 0.07, 0, 0.31, 0.14, 0.41)
                for (let i = 0; i < n; i++) {
                    const panel = shape(g, new T.CylinderGeometry(0.02, 1.81, 0.72, 4, 1, true, (i * tau) / n, tau / n), i % 2 ? A : B, 0, 2.37, 0)
                    panel.rotation.y = a.seed * 0.1
                }
                break
            case "crate":
                fruitBox(0, 0, 0, A, n * 0.2, n, C)
                break
            case "pot":
                cyl(A, 0, 0.415, 0, 0.56, 0.83, 0.36)
                cyl(C, 0, 0.805, 0, 0.598, 0.132)
                cyl(dark, 0, 0.88, 0, 0.5, 0.04)
                for (let i = 0; i < n; i++) {
                    const t = i * 2.4
                    ball(shade(B, 0.65 + rand() * 0.65), Math.sin(t) * 0.32, 1.27 + rand() * 0.25, Math.cos(t) * 0.32, 0.34).scale.set(0.65, 1.62, 0.73)
                }
                break
            case "fence":
                for (let i = 0; i < n; i++) {
                    const x = (i - (n - 1) / 2) * 0.38
                    box(shade(A, 0.74 + rand() * 0.47), x, 0.71, 0, 0.31, 1.42, 0.09)
                    cyl(B, x, 1.53, 0, 0, 0.22, 0.215, 4).rotation.y = 0.785
                }
                for (const y of [0.32, 1.04]) box(C, 0, y, -0.101, n * 0.38, 0.126, 0.112)
                break
            case "promenade":
                box("#d7ba94", 0, -0.12, 0, n * 9, 0.24, 9)
                box("#489fae", 0, -0.33, 6, n * 9, 0.24, 3)
                for (let i = 0; i < n; i++) {
                    const x = (i - (n - 1) / 2) * 9
                    for (const [kind, dx, z] of [
                        ["stall", 0, -2],
                        ["palm", -3, 3],
                        ["bench", 1, 2.7],
                        ["lamp", 3.65, -1],
                    ] as const) {
                        const child = build({ ...preset(kind), seed: (a.seed + i) % 100000, ...(kind === "stall" ? { colors: a.colors } : {}) }, true)
                        child.position.set(x + dx, 0, z)
                        if (kind === "bench") child.rotation.y = Math.PI
                        g.add(child)
                    }
                }
        }
    if (a.groups) assertAcyclic(a.groups)
    // Modelling kernel: constraints adjust parts before placement, boolean cutters are consumed, group transforms nest.
    const { parts: placed, errors: constraintErrors } = original ? { parts: [], errors: [] } : resolveConstraints(a.parts ?? [])
    const consumed = consumedTargets(placed)
    const kernelReports: { part: string; index: number; type: string; error: string }[] = []
    const groupNodes = new Map<string, T.Group>()
    const groupNode = (id: string | undefined): T.Group => {
        const chainHasTransform = (gid: string | undefined): boolean => {
            for (let at = a.groups?.find((x) => x.id === gid); at; at = a.groups?.find((x) => x.id === at!.parent)) if (hasTransform(at)) return true
            return false
        }
        if (!id || !chainHasTransform(id)) return g
        let node = groupNodes.get(id)
        if (!node) {
            node = new T.Group()
            node.matrixAutoUpdate = false
            node.matrix.copy(groupChainMatrix(a.groups, id))
            g.add(node)
            groupNodes.set(id, node)
        }
        return node
    }
    for (const [index, part] of placed.entries()) {
        const count = part.repeat ?? 1,
            pid = partId(part, index)
        if (consumed.has(pid)) continue
        let kernelGeo: T.BufferGeometry | undefined
        if (needsKernel(part)) {
            try {
                const res = evaluatePart(a, placed, index)
                for (const r of res.report) if (r.error) kernelReports.push({ part: pid, index: r.index, type: r.type, error: r.error })
                kernelGeo = toGeometry(res.mesh)
            } catch (e) {
                kernelReports.push({ part: pid, index: -1, type: part.type, error: (e as Error).message })
            }
            // A kernel-only part without geometry is skipped; legacy primitives fall back to their plain shape.
            if (!kernelGeo && isKernelType(part.type)) continue
        }
        if (!kernelGeo && !part.snapshot && part.finish) kernelGeo = profileGeometry(part, a.sunlight)
        const parentNode = groupNode(part.group)
        for (let j = 0; j < count; j++)
            for (const sign of part.mirror ? [1, -1] : [1]) {
                const [x, y, z] = part.at,
                    [w, h, d] = part.size ?? [1, 1, 1],
                    color = typeof part.color === "string" ? part.color : a.colors[part.color ?? 0]
                let piece: T.Mesh
                if (kernelGeo) piece = shape(g, j || sign < 0 ? kernelGeo.clone() : kernelGeo, color, x, y, z)
                else if (part.snapshot) {
                    piece = build(part.snapshot)
                    piece.position.set(x, y, z)
                    piece.scale.set(w, h, d)
                    g.add(piece)
                } else
                    switch (part.type) {
                        case "pipe":
                        case "link":
                        case "bevel":
                        case "lathe":
                        case "extrude":
                            piece = shape(g, custom(part), color, x, y, z)
                            break
                        case "box":
                            piece = box(color, x, y, z, w, h, d)
                            break
                        case "cone":
                        case "cylinder":
                            piece = cyl(color, x, y, z, part.type === "cone" ? 0 : 0.5, h, 0.5)
                            piece.scale.set(w, 1, d)
                            break
                        case "sphere":
                            piece = ball(color, x, y, z, 0.5)
                            piece.scale.set(w, h, d)
                            break
                        case "mesh":
                        case "curve":
                        case "sweep":
                        case "loft":
                            throw Error("Kernel part without geometry") // unreachable: skipped above
                        default:
                            const base = preset(part.type)
                            piece = build({
                                ...base,
                                seed: a.seed,
                                colors: part.palette ?? (a.style ? a.colors : base.colors),
                                count: part.count ?? base.count,
                            })
                            piece.position.set(x, y, z)
                            piece.scale.set(w, h, d)
                            g.add(piece)
                    }
                piece.rotation.set(part.pitch ?? 0, part.yaw ?? 0, part.roll ?? 0, "YXZ")
                piece.userData.part = pid
                if (part.pivot) piece.position.sub(new T.Vector3(...part.pivot).applyEuler(piece.rotation))
                if (part.radial) {
                    const sweep = ((part.arc ?? 360) * Math.PI) / 180,
                        t = sweep >= tau - 1e-6 ? (sweep * j) / count : count > 1 ? (sweep * j) / (count - 1) : 0
                    const turn = new T.Vector3(...unit[part.radialAxis ?? "y"])
                    const centre = new T.Vector3(...(part.radialCenter ?? [0, 0, 0]))
                    piece.position.sub(centre).applyAxisAngle(turn, t).add(centre)
                    piece.rotateOnWorldAxis(turn, t)
                } else piece.position.addScaledVector(new T.Vector3(...(part.step ?? [1.2, 0, 0])), j)
                if (sign < 0) {
                    const mirror = new T.Group(),
                        k = "xyz".indexOf(part.mirrorAxis ?? "x")
                    mirror.scale.setComponent(k, -1)
                    mirror.position.setComponent(k, 2 * (part.mirrorOffset ?? 0))
                    mirror.add(piece)
                    g.add(mirror)
                }
                if (parentNode !== g) {
                    const top = piece.parent === g ? piece : piece.parent!
                    parentNode.add(top)
                }
            }
    }
    g.scale.set(a.width, a.height, a.depth)
    g.updateMatrixWorld(true)
    const extents: T.Box3[] = []
    const positions: number[] = [],
        normals: number[] = [],
        colors: number[] = []
    const ranges: Range[] = [],
        shapes: number[] = []
    g.traverse((o) => {
        if (!(o instanceof T.Mesh)) return
        let owner: string = BASE
        for (let p: T.Object3D | null = o; p && p !== g; p = p.parent)
            if (p.userData.part) {
                owner = p.userData.part
                break
            }
        const raw = o.geometry as T.BufferGeometry
        if (raw instanceof T.LatheGeometry && raw.index) {
            const indices = [],
                v = new T.Vector3(),
                w = new T.Vector3(),
                u = new T.Vector3()
            const attr = raw.attributes.position
            for (let i = 0; i < raw.index.count; i += 3) {
                const [x, y, z] = raw.index.array.slice(i, i + 3)
                u.fromBufferAttribute(attr, x)
                if (v.fromBufferAttribute(attr, y).sub(u).cross(w.fromBufferAttribute(attr, z).sub(u)).lengthSq() > 1e-16) indices.push(x, y, z)
            }
            raw.setIndex(indices)
        }
        const geo = (raw.index ? raw.toNonIndexed() : raw).applyMatrix4(o.matrixWorld)
        if (a.parts) {
            geo.computeBoundingBox()
            extents.push(geo.boundingBox!)
        }
        const c = o.userData.tint,
            start = positions.length / 9,
            tris = geo.attributes.position.count / 3,
            last = ranges.at(-1)
        if (last?.part === owner && last.start + last.count === start) last.count += tris
        else if (tris) ranges.push({ part: owner, start, count: tris })
        if (Array.isArray(o.userData.shapes)) for (const k of o.userData.shapes as number[]) shapes.push(start + k)
        else if (tris) shapes.push(start)
        for (const v of geo.attributes.position.array) positions.push(v)
        for (const v of geo.attributes.normal.array) normals.push(v)
        if (c && a.bakedLight && a.parts) bakeTint(geo, c, a.bakedLight, colors)
        else if (c) for (let i = 0; i < geo.attributes.position.count; i++) colors.push(c.r, c.g, c.b)
        else for (const v of geo.attributes.color.array) colors.push(v)
        raw.dispose()
        geo.dispose()
        o.material.dispose()
    })
    const geo = new T.BufferGeometry()
    for (const [name, list] of Object.entries({ position: positions, normal: normals, color: colors }))
        geo.setAttribute(name, new T.Float32BufferAttribute(list, 3))
    geo.computeBoundingBox()
    const b = geo.boundingBox!,
        center = b.getCenter(new T.Vector3()),
        floor = b.min.y // translate also updates the bounding box in place
    geo.translate(-center.x, -floor, -center.z)
    // Maps recipe coordinates (part.at) to mesh coordinates. Used by the editor for gizmos and snapping.
    const frame = new T.Matrix4().makeTranslation(-center.x, -floor, -center.z).multiply(g.matrixWorld)
    const pos = geo.attributes.position
    let stale = 0
    for (const edit of a.edits ?? []) {
        let found = false
        for (let i = 0; i < pos.count; i++)
            if (Math.hypot(pos.getX(i) - edit.from[0], pos.getY(i) - edit.from[1], pos.getZ(i) - edit.from[2]) < 0.00001) {
                pos.setXYZ(i, ...edit.to)
                found = true
            }
        if (!found) stale++
    }
    if (a.edits?.length) {
        geo.computeVertexNormals()
        geo.computeBoundingBox()
    }
    if (a.surface === "Grain")
        for (let i = 0; i < pos.count; i++) {
            const k = 0.875 + 0.125 * Math.sin(pos.getX(i) * 71 + pos.getY(i) * 19 + pos.getZ(i) * 9)
            for (let j = 0; j < 3; j++) geo.attributes.color.array[3 * i + j] *= k
        }
    if (a.sunlight && !original) bakeSunlight(geo, a.sunlight)
    const mesh = new T.Mesh(
        geo,
        new T.MeshStandardMaterial({
            vertexColors: true,
            roughness: a.surface === "Polished" ? 0.2 : 0.88,
            metalness: a.surface === "Metal" ? 0.56 : 0,
            flatShading: true,
            side: T.DoubleSide,
        })
    )
    mesh.userData.stale = stale
    if (kernelReports.length || constraintErrors.length) mesh.userData.kernel = { errors: kernelReports, constraints: constraintErrors }
    mesh.userData.ranges = ranges
    // First triangle of every source primitive. Lets audits tell touching primitives apart inside one part.
    mesh.userData.shapes = shapes
    mesh.userData.frame = frame.toArray()
    if (!original) recipes.set(mesh, a)
    // Broad-phase contact test only. A touching bounding box does not prove an attachment.
    if (extents.length && extents.length <= 512) {
        const connected = new Set(extents.filter((box) => box.min.y <= Math.min(...extents.map((t) => t.min.y)) + 0.002))
        for (const box of connected) {
            const test = box.clone().expandByScalar(0.005)
            for (const candidate of extents) if (!connected.has(candidate) && test.intersectsBox(candidate)) connected.add(candidate)
        }
        mesh.userData.floating = extents.length - connected.size
    }
    mesh.name = a.name
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
}
export function stats(m: ReturnType<typeof build>) {
    const size = m.geometry.boundingBox!.getSize(new T.Vector3()).toArray()
    if (!size.every((s) => Number.isFinite(s) && s > 0) || Object.values(m.geometry.attributes).some((attr) => !attr.array.every(Number.isFinite)))
        throw Error("Invalid geometry")
    return { triangles: m.geometry.attributes.position.count / 3, size: size.map((s) => +s.toFixed(2)), materials: 1, drawCalls: 1 }
}
