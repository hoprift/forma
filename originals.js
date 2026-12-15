import * as T from "three"
import { palm, broadleaf, fir } from "./vegetation.js"
// Local, static snapshots of the Racing generators. Strip world placement and animation.
export function reference(kind, g, shape) {
    const cube = new T.BoxGeometry(),
        leaf = new T.IcosahedronGeometry(0.5),
        spire = new T.ConeGeometry(0.5, 1, 8),
        pane = new T.PlaneGeometry()
    const cylinder = new T.CylinderGeometry(0.5, 0.5, 1, 16),
        fx = 0,
        fz = 0
    function put(c, x, y, z, w, h, d, yaw = 0, tilt = 0, geo = cube) {
        const m = shape(g, geo.clone(), c, x, y, z)
        m.rotation.set(0, yaw, tilt, "YXZ")
        m.scale.set(w, h, d)
        return m
    }
    function part(c, x, y, z, w, h, d, tilt, geo) {
        return put(c, x, y, z, w, h, d, 0, tilt, geo)
    }
    const cream = 0xffecc4,
        red = 0xe34f3c,
        teal = 0x14746b,
        ink = 0x183648,
        wood = 0x8b5034,
        gold = 0xffbb33
    const colors = [red, teal, gold, 0x459ad3, 0xf18493, 0x8446aa]
    function parasol(g, i) {
        const { part } = g
        part(wood, 0, 1.6, 0, 0.12, 3.2, 0.12)
        part(cream, 0, 0.96, 0, 1.9, 0.15, 1.9, 0, cylinder)
        part(colors[i % 6], 0, 3.13, 0, 4.7, 1.35, 4.7, 0, spire)
        part(cream, 0, 2.48, 0, 4.46, 0.17, 4.46, 0, cylinder)
        for (const s of [-1, 1]) {
            part(wood, 0, 0.36, s * 1.35, 0.8, 0.66, 0.68)
            part(teal, 0, 0.98, s * 1.66, 0.8, 0.84, 0.14)
            part(cream, 0.37 * s, 1.19, 0, 0.2, 0.3, 0.2, 0, cylinder)
        }
    }
    function lamp({ part }) {
        part(ink, 0, 2.48, 0, 0.16, 5.1, 0.16)
        part(ink, 0, 0.47, 0, 0.52, 1, 0.52)
        part(gold, 0, 4.86, 0, 0.74, 0.15, 0.74)
        part(0xfff0a3, 0, 5.42, 0, 0.6, 1, 0.6)
        part(ink, 0, 6.17, 0, 1.25, 0.64, 1.25, 0, spire)
    }
    function bench({ part }, side) {
        for (const v of [-1.25, 1.25]) part(ink, 0, 0.38, v, 0.7, 0.76, 0.2)
        part(wood, 0, 0.8, 0, 1, 0.18, 3.4)
        for (const y of [1.1, 1.46]) part(wood, 0.48 * side, y, 0, 0.15, 0.26, 3.4)
    }
    if (kind === "fountain") {
        function tier(color, y, w, h) {
            put(color, fx, y, fz, w, h, w, 0, 0, cylinder)
        }
        tier(0xb46747, 0.18, 18, 0.52)
        tier(cream, 0.75, 16, 1.1)
        tier(0x20b2d8, 1.33, 15, 0.14)
        tier(cream, 3, 2, 6)
        tier(cream, 4, 8, 0.52)
        tier(0x38d4ee, 4.32, 7.6, 0.18)
        tier(gold, 6, 2.8, 0.55)
        for (let i = 0; i < 32; i++) {
            const a = (i * Math.PI) / 16
            put(i % 2 ? red : cream, fx + 8.6 * Math.sin(a), 0.48, fz + 8.6 * Math.cos(a), 1.69, 0.34, 0.72, a)
            if (i % 4 === 0) put(gold, fx + 7.75 * Math.sin(a), 1.45, fz + 7.75 * Math.cos(a), 0.4, 0.4, 0.4, 0, 0, leaf)
        }
    }
    if (kind === "house") {
        const brick = 0xc25132

        function windowPane(color, x, y, z, w, h, side, alongX) {
            put(color, x, y, z, w, h, 1, alongX ? (side * Math.PI) / 2 : side < 0 ? Math.PI : 0, 0, pane)
        }
        function villa(x, y, z, i) {
            const floors = 2 + (i % 4),
                h = 4 * floors,
                paint = [0xf59a64, 0xffd184, 0xf48262, 0xffe3af, 0xeab57b][i % 5]
            put(paint, x, y + h / 2 - 2, z, 16, h + 4, 16)
            put(cream, x, y + h, z, 17, 0.6, 17)
            for (const s of [-1, 1]) put(brick, x + 4.25 * s, y + h + 1.4, z, 9, 0.55, 17.4, 0, -s * 0.28)
            put(wood, x + 5, y + h + 2, z - 4, 1.3, 3, 1.3)
            for (let f = 0; f < floors; f++) {
                const a = y + 2 + 4 * f
                for (const s of [-1, 1]) {
                    for (const k of [-5, 0, 5]) {
                        windowPane(teal, x + 8.12 * s, a, z + k, 3, 2.6, s, true)
                        windowPane(ink, x + 8.24 * s, a, z + k, 1.5, 2.3, s, true)
                        windowPane(ink, x + k, a, z + 8.12 * s, 1.85, 2.5, s, false)
                    }
                    if (f === 0) {
                        for (let j = -5; j <= 5; j++) put(j % 2 ? cream : i % 2 ? teal : brick, x + s * 9.2, y + 3.45, z + j, 3, 0.18, 1, 0, -s * 0.26)
                    } else {
                        put(cream, x + 8.6 * s, a - 1.4, z, 1.6, 0.24, 13)
                        put(wood, x + 9.3 * s, a - 0.64, z, 0.12, 0.17, 13)
                        for (const k of [-6, -3, 0, 3, 6]) put(wood, x + 9.3 * s, a - 1, z + k, 0.14, 0.8, 0.14)
                    }
                }
            }
        }
        villa(0, 0, 0, 1)
    }
    if (kind === "stall") {
        const sides = [-1, 1]
        const oak = 0x5b3529,
            wood = 0x97552e,
            reed = 0xc5843e,
            sun = 0xf1ba60,
            cream = 0xffe6af,
            ink = 0x212933
        const colors = [0xbf532a, 0x23665c, 0xe5a233, 0x406d8a]
        function market(p, i) {
            // Trim the buried foundations to street level for the isolated comparison.
            p(wood, 0, -0.05, 0.76, 7.8, 0.1, 5.15)
            for (const s of sides) for (const t of sides) p(oak, s * 2.87, 1.6875, t * 1.57, 0.18, 3.375, 0.18)
            for (let j = -4; j <= 4; j++) {
                const paint = j % 2 ? cream : colors[i % 4]
                p(paint, j * 0.76, 3.37, 0, 0.78, 0.26, 4.17)
                p(paint, j * 0.76, 3.04, 2, 0.77, 0.57, 0.17)
            }
            p(wood, 0, 0.5425, 1, 5.87, 1.085, 1.19)
            p(oak, 0, 1.04, 1, 6.15, 0.21, 1.35)
            for (let j = -2; j <= 2; j++) {
                p(reed, j * 1.1, 1.21, 1, 0.97, 0.28, 0.97)
                for (let k = 0; k < 4; k++)
                    p(
                        [0xffae0a, 0xe84c32, 0x84a339][(j + 2) % 3],
                        j * 1.1 + 0.23 * (k % 2 ? 1 : -1),
                        1.42,
                        1 + (k > 1 ? 0.21 : -0.21),
                        0.48,
                        0.46,
                        0.49,
                        "tree"
                    )
            }
        }
        market((c, x, y, z, w, h, d, geo) => part(c, x, y, z, w, h, d, 0, geo ? leaf : cube), 0)
    }
    if (kind === "bench") {
        bench({ part }, 1)
        g.rotation.y = Math.PI / 2
    }
    if (kind === "lamp") lamp({ part })
    if (kind === "umbrella") parasol({ part }, 0)
    if (kind === "palm") palm(g, shape, 7)
    if (kind === "fir") fir(g, shape, false)
    if (kind === "oak" || kind === "sakura") broadleaf(g, shape, 4.7, kind)
    if (kind === "rail") {
        part(0x190f30, 0, 0.34, 0, 12, 0.68, 0.02)
        for (const [y, h] of [
            [0.605, 0.13],
            [0.195, 0.05],
        ])
            part(0x15dfed, 0, y, 0.025, 12, h, 0.02)
        for (const x of [-6, 0, 6]) part(0x100d22, x, 0.37, -0.16, 0.39, 0.82, 0.32)
    }
    if (kind === "stand") {
        const d = 52,
            navy = 0x172b47,
            box = (_, ...args) => part(...args)
        for (let row = 0; row < 4; row++) {
            box(g, 0x283954, -row * 1.1, row * 0.68, 0, 1.3, 1.65, 25)
            for (let j = 0; j < 20; j++) {
                const z = j * 1.2 - 11.4,
                    y = row * 0.68 + 1.25
                const shirt = [0x1badec, 0xff285e, 0xffcb53, 0x5b4cd6, 0xeaf0ff][(j * 7 + row + d) % 5]
                box(g, shirt, -row * 1.1, y, z, 0.42, 0.88, 0.52)
                box(g, j % 3 ? 0xffbe86 : 0xa55735, -row * 1.1, y + 0.62, z, 0.34, 0.36, 0.33)
                if (j % 3 === 0) {
                    const arm = box(g, shirt, -row * 1.1, y + 0.47, z + 0.39, 0.17, 0.89, 0.16)
                }
            }
        }
        for (const z of [-11, 11]) box(g, navy, -3.6, 3, z, 0.29, 7, 0.25)
        box(g, 0xd1e4fa, -1, 6.35, 0, 6, 0.22, 25)
        g.rotation.y = -Math.PI / 2
    }
}
