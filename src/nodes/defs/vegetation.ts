/**
 * Vegetation nodes with seeds: trees (broadleaf, conifer, palm, birch), bushes, flower beds, grass tufts, rocks.
 * Foliage uses the faceted icosahedron spheres of the recipe format, which read as stylised leaf clusters.
 * The same seed always gives the same plant; key selects an independent variation inside one graph.
 */
import { type NodeDef, type Part, type Color, r5, box, rbox, cyl, cone, ball, tube, pipePath, rep, radial, geo, range, clamp } from "../kit"

const n = (d: number, min?: number, max?: number, doc?: string) => ({ t: "num" as const, d, min, max, doc })
const i = (d: number, min?: number, max?: number, doc?: string) => ({ t: "int" as const, d, min, max, doc })
const col = (d: number | string, doc?: string) => ({ t: "color" as const, d, doc })
const key = i(0, 0, 9999, "Variation")

export const vegetationNodes: Record<string, NodeDef> = {
    veg_tree: {
        cat: "vegetation",
        label: "Baum",
        doc: "Baum aus Seed: broadleaf|conifer|palm|birch mit Stamm, Ästen, Krone",
        fresh: true,
        in: {
            type: { t: "enum", d: "broadleaf", opts: ["broadleaf", "conifer", "palm", "birch"] },
            h: n(6, 1.5, 25, "Höhe"),
            trunk: n(0.2, 0.04, 1, "Stammradius"),
            crown: n(3.4, 0.8, 14, "Kronendurchmesser"),
            lean: n(6, 0, 30, "Neigung (Grad)"),
            clusters: i(6, 3, 12, "Laubbüschel / Ebenen"),
            key,
            c: col(0, "Laub"),
            c2: col(1, "Laub 2"),
            tc: col(2, "Stamm"),
        },
        out: { geo: "geo", top: "num" },
        run(x, ctx) {
            const r = ctx.rand(x.key)
            const dir = r() * Math.PI * 2,
                lean = Math.tan((x.lean * Math.PI) / 180)
            const off = (y: number) => [Math.cos(dir) * lean * y, Math.sin(dir) * lean * y]
            const parts: Part[] = []
            const leaf = (k: number): Color => (k % 2 ? x.c2 : x.c)
            if (x.type === "conifer") {
                const trunkH = x.h * 0.32
                parts.push(cyl("trunk", x.tc, [0, trunkH / 2, 0], x.trunk, trunkH), cone("flare", x.tc, [0, 0.15, 0], x.trunk * 1.6, 0.3))
                const tiers = clamp(Math.round(x.clusters / 2) + 1, 3, 6)
                for (let k = 0; k < tiers; k++) {
                    const t = k / tiers
                    const rr = (x.crown / 2) * (1 - t * 0.72) * range(r, 0.92, 1.06)
                    const hh = (x.h - trunkH * 0.6) * (0.42 - t * 0.12)
                    const y = trunkH * 0.6 + (x.h - trunkH * 0.6) * t * 0.82 + hh / 2
                    const [ox, oz] = off(y)
                    parts.push(cone("tier-" + k, leaf(k), [ox, y, oz], rr, hh, { yaw: r() * 60 }))
                }
                return { geo: geo(...parts), top: r5(x.h) }
            }
            if (x.type === "palm") {
                const bend = 0.12 + lean
                const pts = Array.from({ length: 6 }, (_, k) => {
                    const t = k / 5,
                        y = x.h * t
                    return [Math.cos(dir) * bend * x.h * t * t, y, Math.sin(dir) * bend * x.h * t * t]
                })
                parts.push(pipePath("trunk", x.tc, pts, x.trunk), cone("flare", x.tc, [0, 0.2, 0], x.trunk * 1.7, 0.4))
                // Bark rings at the joints, tilted with the trunk.
                for (let k = 1; k < 5; k += 1) {
                    const [a, b] = [pts[k], pts[k + 1]]
                    const tilt = Math.atan2(Math.hypot(b[0] - a[0], b[2] - a[2]), b[1] - a[1]) * (180 / Math.PI)
                    parts.push(cyl("ring-" + k, x.tc, a, x.trunk * 1.18, 0.08, { yaw: -(dir * 180) / Math.PI, roll: -tilt }))
                }
                const top = pts[5]
                const L = x.crown / 2
                const fronds = clamp(x.clusters + 2, 5, 12)
                // Two segments per frond (inner rising, outer drooping) and a second, shorter layer between them.
                parts.push(
                    box("fronds", x.c, [top[0], top[1] + 0.05, top[2] + L * 0.28], [0.32, 0.04, L * 0.58], { pitch: -12, ...radial(fronds, top) }),
                    box("tips", x.c2, [top[0], top[1] - L * 0.12, top[2] + L * 0.78], [0.24, 0.03, L * 0.46], { pitch: 38, ...radial(fronds, top) }),
                    box("inner", x.c2, [top[0] + Math.sin(Math.PI / fronds) * L * 0.25, top[1] + 0.18, top[2] + Math.cos(Math.PI / fronds) * L * 0.25], [0.26, 0.04, L * 0.5], { yaw: 180 / fronds, pitch: -30, ...radial(fronds, top) }),
                    ball("nuts", "#6b4a2b", [top[0], top[1] - 0.12, top[2] + 0.16], [0.16, 0.18, 0.16], radial(3, top))
                )
                return { geo: geo(...parts), top: r5(top[1] + 0.3) }
            }
            // Broadleaf and birch: lean trunk, branches, clustered crown.
            const birch = x.type === "birch"
            const stemH = x.h * (birch ? 0.62 : 0.52)
            const [tx, tz] = off(stemH)
            parts.push(pipePath("trunk", birch ? "#ece6da" : x.tc, [[0, 0, 0], [tx * 0.3, stemH * 0.4, tz * 0.3], [tx, stemH, tz]], x.trunk))
            parts.push(cone("flare", birch ? "#ece6da" : x.tc, [0, 0.18, 0], x.trunk * 1.7, 0.36))
            if (birch) parts.push(box("marks", "#2f2b28", [x.trunk * 0.98, stemH * 0.2, 0], [0.04, 0.06, x.trunk * 0.7], rep(Math.max(2, Math.floor(stemH / 0.7)), [0, 0.62, 0])))
            const cy = stemH + x.crown * (birch ? 0.5 : 0.32)
            const branches = birch ? 2 : 3
            for (let k = 0; k < branches; k++) {
                const a = dir + (k * Math.PI * 2) / branches + r() * 0.6
                const by = stemH * range(r, 0.7, 0.92)
                const reach = x.crown * range(r, 0.28, 0.38)
                parts.push(tube("branch-" + k, x.tc, [tx * (by / stemH), by, tz * (by / stemH)], [tx + Math.cos(a) * reach, by + x.crown * 0.32, tz + Math.sin(a) * reach], x.trunk * 0.42))
            }
            const cl = clamp(x.clusters, 3, 12)
            const R = x.crown / 2
            parts.push(ball("crown", x.c, [tx, cy, tz], [R * 1.5, R * (birch ? 1.9 : 1.25), R * 1.5], { yaw: r() * 90 }))
            for (let k = 0; k < cl - 1; k++) {
                const a = (k / (cl - 1)) * Math.PI * 2 + r() * 0.5
                const dist = R * range(r, 0.45, 0.7)
                const s = R * range(r, 0.62, 0.9)
                const y = cy + R * range(r, birch ? -0.6 : -0.35, birch ? 0.7 : 0.35)
                parts.push(ball("leaves-" + k, leaf(k + 1), [tx + Math.cos(a) * dist, y, tz + Math.sin(a) * dist], [s, s * (birch ? 1.15 : 0.82), s], { yaw: r() * 90 }))
            }
            return { geo: geo(...parts), top: r5(cy + R * 1.1) }
        },
    },
    veg_bush: {
        cat: "vegetation",
        label: "Busch",
        doc: "Busch aus Laubbüscheln, optional mit Blüten",
        fresh: true,
        in: { w: n(1.4, 0.3, 6), h: n(0.9, 0.2, 4), clusters: i(5, 3, 10), flowers: { t: "bool", d: false }, key, c: col(0), c2: col(1), fc: col("#f2c94c", "Blüten") },
        out: { geo: "geo" },
        run(x, ctx) {
            const r = ctx.rand(x.key)
            const parts: Part[] = [ball("core", x.c, [0, x.h * 0.45, 0], [x.w * 0.75, x.h * 0.9, x.w * 0.75], { yaw: r() * 90 })]
            for (let k = 0; k < x.clusters - 1; k++) {
                const a = (k / (x.clusters - 1)) * Math.PI * 2 + r() * 0.7
                const s = x.w * range(r, 0.38, 0.55)
                parts.push(ball("puff-" + k, k % 2 ? x.c2 : x.c, [Math.cos(a) * x.w * 0.3, s * 0.42, Math.sin(a) * x.w * 0.3], [s, s * 0.85 * (x.h / Math.max(0.3, x.w)) * 1.1, s], { yaw: r() * 90 }))
            }
            if (x.flowers) {
                parts.push(ball("blooms", x.fc, [0, x.h * 0.8, x.w * 0.3], [0.1, 0.1, 0.1], radial(9, [0, 0, 0])))
                parts.push(ball("blooms-low", x.fc, [x.w * 0.18, x.h * 0.55, x.w * 0.36], [0.09, 0.09, 0.09], radial(11, [0, 0, 0])))
            }
            return { geo: geo(...parts) }
        },
    },
    veg_flowers: {
        cat: "vegetation",
        label: "Blumen",
        doc: "Blumengruppe in Ringen: tulip|daisy|lavender mit Stielen und Blättern",
        fresh: true,
        in: {
            count: i(12, 3, 48),
            r: n(0.6, 0.15, 3, "Radius"),
            h: n(0.4, 0.1, 1.4, "Höhe"),
            kind: { t: "enum", d: "tulip", opts: ["tulip", "daisy", "lavender"] },
            leaves: { t: "bool", d: true },
            key,
            c: col(0, "Blüte"),
            c2: col("#f2c94c", "Blüte 2"),
            sc: col("#4f8a3a", "Stiel"),
        },
        out: { geo: "geo" },
        run(x, ctx) {
            const r = ctx.rand(x.key)
            const rings = x.count <= 8 ? 1 : x.count <= 20 ? 2 : 3
            const weights = Array.from({ length: rings }, (_, k) => k + 1)
            const total = weights.reduce((a, b) => a + b, 0)
            const parts: Part[] = []
            weights.forEach((wgt, k) => {
                const cnt = Math.max(2, Math.round((x.count * wgt) / total))
                const rr = (x.r * (k + 1)) / rings
                const h = x.h * range(r, 0.8, 1.1) * (1 - k * 0.08)
                const a0 = r() * Math.PI * 2
                const at = (y: number, rad = rr) => [Math.sin(a0) * rad, y, Math.cos(a0) * rad]
                const ring = radial(Math.min(24, cnt), [0, 0, 0])
                const bloom = k % 2 ? x.c2 : x.c
                parts.push(cyl("stems-" + k, x.sc, at(h / 2), 0.012, h, ring))
                if (x.kind === "tulip") parts.push(ball("heads-" + k, bloom, at(h + 0.04), [0.08, 0.11, 0.08], ring))
                else if (x.kind === "daisy") parts.push(cyl("petals-" + k, bloom === x.c ? "#f7f3ea" : bloom, at(h), 0.06, 0.02, ring), ball("eyes-" + k, "#f2b632", at(h + 0.015), [0.04, 0.03, 0.04], ring))
                else parts.push(ball("spikes-" + k, bloom, at(h + 0.06), [0.04, 0.16, 0.04], ring))
                if (x.leaves) parts.push(box("leaves-" + k, x.sc, at(0.06, rr + 0.03), [0.05, 0.12, 0.012], { roll: 25, ...ring }))
            })
            return { geo: geo(...parts) }
        },
    },
    veg_grass: {
        cat: "vegetation",
        label: "Gras",
        doc: "Grasbüschel aus geneigten Halmen in zwei Ringen",
        fresh: true,
        in: { blades: i(14, 4, 40), h: n(0.45, 0.08, 1.6), r: n(0.12, 0.02, 1), tilt: n(22, 3, 50, "Neigung (Grad)"), key, c: col(0), c2: col(1) },
        out: { geo: "geo" },
        run(x, ctx) {
            const r = ctx.rand(x.key)
            const blade = (id: string, c: Color, count: number, rad0: number, h: number, tilt: number, phase: number) => {
                const t = (tilt * Math.PI) / 180
                // Blade base on the ring, leaning outwards: roll tips the cone's axis towards +x before the radial turn.
                return cone(id, c, [Math.cos(phase) * (rad0 + (Math.sin(t) * h) / 2), Math.cos(t) * (h / 2), Math.sin(phase) * (rad0 + (Math.sin(t) * h) / 2)], 0.022, h, {
                    yaw: (-phase * 180) / Math.PI,
                    roll: -tilt,
                    ...radial(Math.min(24, count), [0, 0, 0]),
                })
            }
            const outer = Math.ceil(x.blades * 0.6),
                inner = Math.max(2, x.blades - outer)
            return {
                geo: geo(
                    blade("outer", x.c, outer, x.r, x.h * range(r, 0.85, 1), x.tilt, r() * 6),
                    blade("inner", x.c2, inner, x.r * 0.35, x.h * range(r, 1.05, 1.25), x.tilt * 0.45, r() * 6),
                    ...(x.blades > 10 ? [blade("tall", x.c, 3, x.r * 0.15, x.h * 1.35, x.tilt * 0.2, r() * 6)] : [])
                ),
            }
        },
    },
    veg_rock: {
        cat: "vegetation",
        label: "Felsen",
        doc: "Felsgruppe: round (facettiert) oder angular (Kanten), optional Moos",
        fresh: true,
        in: {
            size: n(1, 0.15, 6),
            flat: n(0.6, 0.25, 1.4, "Höhenverhältnis"),
            pieces: i(3, 1, 7),
            kind: { t: "enum", d: "round", opts: ["round", "angular"] },
            moss: { t: "bool", d: false },
            key,
            c: col("#8d8a84", "Stein"),
            mc: col("#6f8f4a", "Moos"),
        },
        out: { geo: "geo" },
        run(x, ctx) {
            const r = ctx.rand(x.key)
            const parts: Part[] = []
            const make = (id: string, at: number[], s: number[]) =>
                x.kind === "angular"
                    ? rbox(id, x.c, at, s.map((v) => v * 0.8), Math.min(...s) * 0.12, { yaw: r() * 90, pitch: range(r, -12, 12), roll: range(r, -12, 12) })
                    : ball(id, x.c, at, s, { yaw: r() * 90, pitch: range(r, -10, 10), roll: range(r, -10, 10) })
            const S = x.size
            parts.push(make("main", [0, S * x.flat * 0.38, 0], [S, S * x.flat, S * range(r, 0.75, 0.95)]))
            for (let k = 1; k < x.pieces; k++) {
                const a = r() * Math.PI * 2,
                    s = S * range(r, 0.28, 0.55)
                parts.push(make("piece-" + k, [Math.cos(a) * S * 0.55, s * x.flat * 0.35, Math.sin(a) * S * 0.55], [s, s * x.flat * range(r, 0.8, 1.2), s * range(r, 0.7, 1)]))
            }
            if (x.moss) parts.push(ball("moss", x.mc, [S * 0.05, S * x.flat * 0.8, 0], [S * 0.55, S * 0.08, S * 0.45], { yaw: r() * 90 }))
            return { geo: geo(...parts) }
        },
    },
}
