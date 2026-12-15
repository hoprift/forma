/**
 * Modular building nodes. Shared frame: width w along x, depth d along z, front facade at z = +d/2, floor k
 * spans y = k·fh … (k+1)·fh, ground at y = 0. Modules (mass, windows, balconies, shop front, roof) read the same
 * frame values, so a graph keeps them consistent through expressions such as "=floors".
 *
 * Part budget: a facade grid repeats along one axis and iterates the other (the shorter one), so a 5 × 4 facade
 * costs 4 × (parts per window) instead of 20 ×.
 */
import { BUILTINS, transformParts } from "../../agents/components"
import { type NodeDef, type Part, type Color, r5, box, rbox, cyl, prism, tube, rep, mir, geo, empty, join, shade } from "../kit"

const n = (d: number, min?: number, max?: number, doc?: string) => ({ t: "num" as const, d, min, max, doc })
const i = (d: number, min?: number, max?: number, doc?: string) => ({ t: "int" as const, d, min, max, doc })
const col = (d: number | string, doc?: string) => ({ t: "color" as const, d, doc })
const frame = { w: n(9, 3, 40, "Breite (x)"), d: n(9, 3, 30, "Tiefe (z)"), floors: i(3, 1, 12, "Geschosse"), fh: n(3.1, 2.3, 5, "Geschosshöhe") }
const xsOf = (w: number, bays: number) => Array.from({ length: bays }, (_, k) => r5((k - (bays - 1) / 2) * (w / bays)))

/**
 * Grid of identical elements at columns xs and floors fs. Repeats along the longer axis and iterates the
 * shorter one. make(x, y, suffix) returns the parts of one element.
 */
function grid(xs: number[], ys: number[], pitch: number, fh: number, make: (x: number, y: number) => Part[], extra: Partial<Part> = {}): Part[] {
    if (!xs.length || !ys.length) return []
    const out: Part[] = []
    if (ys.length <= xs.length)
        ys.forEach((y, k) => {
            for (const p of make(xs[0], y)) out.push({ ...p, id: p.id + (ys.length > 1 ? "-f" + k : ""), ...rep(xs.length, [pitch, 0, 0]), ...extra } as Part)
        })
    else
        xs.forEach((x, k) => {
            for (const p of make(x, ys[0])) out.push({ ...p, id: p.id + (xs.length > 1 ? "-c" + k : ""), ...rep(ys.length, [0, fh, 0]), ...extra } as Part)
        })
    return out
}

export const buildingNodes: Record<string, NodeDef> = {
    building_mass: {
        cat: "building",
        label: "Baukörper",
        doc: "Wände, Sockel, Geschossbänder, Ecklisenen und gestuftes Kranzgesims",
        fresh: true,
        in: { ...frame, plinth: n(0.45, 0, 1.5, "Sockelhöhe"), bands: { t: "bool", d: true }, corners: { t: "bool", d: true }, cornice: { t: "bool", d: true }, c: col(1, "Putz"), tc: col(2, "Gesims"), pc: col("#8c8478", "Sockel") },
        out: { geo: "geo", top: "num", height: "num" },
        run(x) {
            const H = x.floors * x.fh
            const parts: Part[] = [box("walls", x.c, [0, H / 2, 0], [x.w, H, x.d])]
            if (x.plinth > 0) parts.push(box("plinth", x.pc, [0, x.plinth / 2, 0], [x.w + 0.1, x.plinth, x.d + 0.1]))
            if (x.bands && x.floors > 1) parts.push(box("bands", x.tc, [0, x.fh, 0], [x.w + 0.12, 0.14, x.d + 0.12], rep(x.floors - 1, [0, x.fh, 0])))
            if (x.corners) parts.push(box("corners", x.tc, [x.w / 2 - 0.1, H / 2, x.d / 2 - 0.1], [0.32, H, 0.32], { ...rep(2, [0, 0, -(x.d - 0.2)]), ...mir("x") }))
            let top = H
            if (x.cornice) {
                parts.push(box("cornice-step", x.tc, [0, H - 0.07, 0], [x.w + 0.2, 0.14, x.d + 0.2]), rbox("cornice", x.tc, [0, H + 0.13, 0], [x.w + 0.4, 0.26, x.d + 0.4], 0.05))
                top = H + 0.26
            }
            return { geo: geo(...parts), top: r5(top), height: r5(H) }
        },
    },
    building_windows: {
        cat: "building",
        label: "Fenster",
        doc: "Fensterachsen auf Vorder- (und Rück-)fassade, optional Seitenfassaden; Rahmen, Glas, Bank, Sturz, Sprossen, Läden",
        fresh: true,
        in: {
            ...frame,
            bays: i(3, 1, 12, "Achsen vorn"),
            side: i(0, 0, 8, "Achsen seitlich"),
            from: i(0, 0, 11, "erstes Geschoss mit Fenstern"),
            ww: n(1.1, 0.4, 3.5, "Fensterbreite"),
            wh: n(1.45, 0.5, 3.5, "Fensterhöhe"),
            sill: n(0.9, 0.1, 2, "Brüstungshöhe"),
            cross: { t: "bool", d: true, doc: "Sprossenkreuz" },
            shutters: { t: "bool", d: false, doc: "Fensterläden" },
            back: { t: "bool", d: true, doc: "Rückfassade spiegeln" },
            budget: i(18, 4, 40, "maximale Bauteile"),
            copies: i(150, 20, 220, "maximale Kopien (Wiederholungen × Spiegelungen)"),
            c: col(2, "Rahmen"),
            gc: col("#4f7f93", "Glas"),
            sc: col(0, "Läden"),
        },
        out: { geo: "geo" },
        run(x, ctx) {
            const ys = Array.from({ length: Math.max(0, x.floors - x.from) }, (_, k) => r5((x.from + k) * x.fh + x.sill + x.wh / 2))
            const xs = xsOf(x.w, x.bays),
                pitch = x.w / x.bays
            const ww = Math.min(x.ww, pitch - 0.35),
                wh = Math.min(x.wh, x.fh - x.sill - 0.25)
            if (ww < x.ww - 1e-6) ctx.note(`building_windows: window width reduced to ${r5(ww)} m to fit ${x.bays} bays`)
            if (wh < x.wh - 1e-6) ctx.note(`building_windows: window height reduced to ${r5(wh)} m to fit the floor height`)
            const zf = x.d / 2
            const iters = Math.min(ys.length, xs.length)
            let lintel = true,
                shutters = !!x.shutters,
                cross = !!x.cross
            const per = () => 3 + (lintel ? 1 : 0) + (cross ? 2 : 0) + (shutters ? 2 : 0)
            let side = x.side as number
            const sideIters = () => (side > 0 ? Math.min(ys.length, side) : 0)
            const budget = () => iters * per() + sideIters() * 3
            // Copies (repeat × mirror) are capped per recipe as well: windows × parts × facades.
            let back = !!x.back
            const sideCopies = () => (side > 0 ? ys.length * side * 3 * 2 : 0)
            const copies = () => ys.length * xs.length * per() * (back ? 2 : 1) + sideCopies()
            for (const drop of ["lintel", "shutters", "cross", "side", "back"] as const) {
                if (budget() <= x.budget && copies() <= x.copies) break
                if (drop === "lintel") lintel = false
                if (drop === "shutters" && shutters) (shutters = false), ctx.note("building_windows: shutters dropped to stay within the part budget")
                if (drop === "cross" && cross) (cross = false), ctx.note("building_windows: muntins dropped to stay within the part budget")
                if (drop === "side" && side) (side = 0), ctx.note("building_windows: side facade windows dropped to stay within the budget")
                if (drop === "back" && back && copies() > x.copies) (back = false), ctx.note("building_windows: rear facade windows dropped to stay within the copy budget")
            }
            const sw = ww * 0.5
            const front = (cx: number, cy: number): Part[] => {
                const out = [
                    box("frame", x.c, [cx, cy, zf + 0.03], [ww + 0.16, wh + 0.16, 0.06]),
                    box("glass", x.gc, [cx, cy, zf + 0.07], [ww, wh, 0.02]),
                    box("sill", x.c, [cx, cy - wh / 2 - 0.1, zf + 0.09], [ww + 0.3, 0.07, 0.18]),
                ]
                if (lintel) out.push(box("lintel", x.c, [cx, cy + wh / 2 + 0.14, zf + 0.05], [ww + 0.36, 0.14, 0.1]))
                if (cross) out.push(box("mullion", x.c, [cx, cy, zf + 0.085], [0.05, wh, 0.03]), box("transom", x.c, [cx, cy + wh * 0.18, zf + 0.085], [ww, 0.05, 0.03]))
                if (shutters) out.push(box("shutter-l", x.sc, [cx - ww / 2 - sw / 2 - 0.08, cy, zf + 0.04], [sw, wh + 0.1, 0.04]), box("shutter-r", x.sc, [cx + ww / 2 + sw / 2 + 0.08, cy, zf + 0.04], [sw, wh + 0.1, 0.04]))
                return out
            }
            const parts = grid(xs, ys, pitch, x.fh, front, back ? mir("z") : {})
            if (sideIters()) {
                const zs = xsOf(x.d, side),
                    sp = x.d / side
                const sw2 = Math.min(ww, sp - 0.35)
                const sideWin = (cz: number, cy: number): Part[] => [
                    box("side-frame", x.c, [x.w / 2 + 0.03, cy, cz], [0.06, wh + 0.16, sw2 + 0.16]),
                    box("side-glass", x.gc, [x.w / 2 + 0.07, cy, cz], [0.02, wh, sw2]),
                    box("side-sill", x.c, [x.w / 2 + 0.09, cy - wh / 2 - 0.1, cz], [0.18, 0.07, sw2 + 0.3]),
                ]
                // Side facades: columns along z, mirrored to the other side.
                const out: Part[] = []
                if (ys.length <= zs.length) ys.forEach((y, k) => sideWin(zs[0], y).forEach((p) => out.push({ ...p, id: p.id + "-f" + k, ...rep(zs.length, [0, 0, sp]), ...mir("x") } as Part)))
                else zs.forEach((z, k) => sideWin(z, ys[0]).forEach((p) => out.push({ ...p, id: p.id + "-c" + k, ...rep(ys.length, [0, x.fh, 0]), ...mir("x") } as Part)))
                parts.push(...out)
            }
            return { geo: geo(...parts) }
        },
    },
    building_balconies: {
        cat: "building",
        label: "Balkone",
        doc: "Balkonplatten mit U-Brüstung und Handlauf an Fensterachsen; place: none|center|sides|all",
        fresh: true,
        in: {
            ...frame,
            bays: i(3, 1, 12),
            from: i(1, 1, 11, "erstes Geschoss mit Balkon"),
            place: { t: "enum", d: "center", opts: ["none", "center", "sides", "all"] },
            bw: n(1.8, 0.8, 5, "Balkonbreite"),
            bd: n(0.95, 0.4, 2.5, "Auskragung"),
            rail: { t: "enum", d: "solid", opts: ["solid", "glass"] },
            rh: n(1, 0.8, 1.3, "Brüstungshöhe"),
            c: col(2, "Platte"),
            rc: col(2, "Brüstung"),
        },
        out: { geo: "geo" },
        run(x, ctx) {
            if (x.place === "none" || x.from >= x.floors) return { geo: empty() }
            const pitch = x.w / x.bays,
                xs = xsOf(x.w, x.bays)
            const bw = Math.min(x.bw, x.place === "all" ? pitch - 0.2 : x.w * 0.45)
            if (bw < x.bw - 1e-6) ctx.note(`building_balconies: width reduced to ${r5(bw)} m so neighbouring balconies do not touch`)
            // Column entries: a single centred one, or mirrored pairs (x > 0 mirrored to -x).
            const entries: { x: number; pair: boolean }[] = []
            const right = xs.filter((v) => v > 1e-6)
            if (x.place === "center") entries.push(x.bays % 2 ? { x: 0, pair: false } : { x: right[0], pair: true })
            else if (x.place === "sides") entries.push(x.bays > 1 ? { x: right[right.length - 1], pair: true } : { x: 0, pair: false })
            else {
                if (x.bays % 2) entries.push({ x: 0, pair: false })
                for (const v of right) entries.push({ x: v, pair: true })
            }
            const levels = x.floors - x.from
            const y0 = x.from * x.fh
            const zf = x.d / 2,
                t = 0.07
            const railC: Color = x.rail === "glass" ? "#8fc3cf" : x.rc
            const parts: Part[] = []
            entries.forEach((e, k) => {
                const ex = { ...rep(levels, [0, x.fh, 0]), ...(e.pair ? mir("x") : {}) }
                const u = [
                    [-bw / 2, 0],
                    [-bw / 2, x.bd],
                    [bw / 2, x.bd],
                    [bw / 2, 0],
                    [bw / 2 - t, 0],
                    [bw / 2 - t, x.bd - t],
                    [-bw / 2 + t, x.bd - t],
                    [-bw / 2 + t, 0],
                ]
                parts.push(
                    rbox("slab-" + k, x.c, [e.x, y0 - 0.02, zf + x.bd / 2], [bw + 0.1, 0.16, x.bd + 0.05], 0.03, ex),
                    prism("rail-" + k, railC, [e.x, y0 + 0.06, zf], u, x.rh - (x.rail === "glass" ? 0.08 : 0.05), ex),
                    prism("handrail-" + k, x.rc, [e.x, y0 + 0.06 + x.rh - (x.rail === "glass" ? 0.08 : 0.05), zf], u.map(([a, b]) => [a * 1.02, b * 1.02]), 0.06, ex)
                )
            })
            return { geo: geo(...parts) }
        },
    },
    building_shop: {
        cat: "building",
        label: "Ladenfront",
        doc: "Erdgeschoss-Laden: Sockelblende, Schaufenster mit Pfosten, Tür, Schild und Markise mit Streifen",
        fresh: true,
        in: {
            w: frame.w,
            d: frame.d,
            fh: n(3.4, 2.6, 5.5, "Höhe des Erdgeschosses"),
            bays: i(3, 1, 8, "Schaufensterfelder"),
            door: { t: "enum", d: "center", opts: ["center", "left", "right"] },
            awning: { t: "bool", d: true },
            stripes: i(5, 0, 12, "Markisenstreifen"),
            sign: { t: "bool", d: true },
            c: col(2, "Rahmen"),
            gc: col("#4f7f93", "Glas"),
            ac: col(0, "Markise"),
            sc: col("#f4ecd8", "Streifen"),
        },
        out: { geo: "geo" },
        run(x) {
            const W = x.w - 0.4,
                zf = x.d / 2,
                gh = x.fh - 1.25
            const parts: Part[] = [
                box("kick", x.c, [0, 0.2, zf + 0.06], [W, 0.4, 0.12]),
                box("frame", x.c, [0, 0.4 + (gh + 0.3) / 2, zf + 0.05], [W, gh + 0.3, 0.1]),
                box("glass", x.gc, [0, 0.55 + gh / 2, zf + 0.115], [W - 0.3, gh, 0.03]),
            ]
            const pitch = (W - 0.3) / x.bays
            if (x.bays > 1) parts.push(box("posts", x.c, [-(W - 0.3) / 2 + pitch, 0.55 + gh / 2, zf + 0.135], [0.08, gh, 0.05], rep(x.bays - 1, [pitch, 0, 0])))
            const dx = x.door === "center" ? 0 : (x.door === "left" ? -1 : 1) * (W / 2 - 0.8)
            parts.push(
                box("door", "#3a302a", [dx, 1.15, zf + 0.15], [1.05, 2.3, 0.05]),
                box("door-glass", x.gc, [dx, 1.45, zf + 0.18], [0.7, 1.3, 0.02]),
                box("handle", "#c9ced3", [dx + 0.38, 1.1, zf + 0.2], [0.04, 0.3, 0.04])
            )
            if (x.sign) parts.push(rbox("sign", x.ac, [0, x.fh - 0.42, zf + 0.09], [W, 0.55, 0.14], 0.03), box("sign-panel", x.sc, [0, x.fh - 0.42, zf + 0.165], [Math.min(W - 0.6, 3.5), 0.3, 0.02]))
            if (x.awning) {
                const L = 1.35,
                    th = 20,
                    s = Math.sin((th * Math.PI) / 180),
                    c = Math.cos((th * Math.PI) / 180)
                const yTop = x.fh - 0.8
                const centre = [0, yTop - (s * L) / 2, zf + (c * L) / 2]
                parts.push(box("awning", x.ac, centre, [W - 0.2, 0.05, L], { pitch: th }))
                if (x.stripes > 0) {
                    const sw = (W - 0.2) / (2 * x.stripes + 1)
                    parts.push(box("stripes", x.sc, [-(W - 0.2) / 2 + sw * 1.5, centre[1] + c * 0.03, centre[2] + s * 0.03], [sw, 0.02, L], { pitch: th, ...rep(x.stripes, [2 * sw, 0, 0]) }))
                }
                const edge = [0, yTop - s * L, zf + c * L]
                parts.push(box("valance", x.ac, [0, edge[1] - 0.12, edge[2]], [W - 0.2, 0.24, 0.03]))
                parts.push(tube("arms", x.c, [W / 2 - 0.25, yTop - 0.9, zf + 0.02], [W / 2 - 0.25, edge[1] - 0.02, edge[2] - 0.05], 0.025, mir("x")))
            }
            return { geo: geo(...parts) }
        },
    },
    building_roof: {
        cat: "building",
        label: "Dach",
        doc: "Satteldach, Pultdach oder Flachdach mit Attika; Traufrinnen und Schornstein",
        fresh: true,
        in: {
            w: frame.w,
            d: frame.d,
            top: n(9.3, 0, 80, "Traufhöhe"),
            type: { t: "enum", d: "gable", opts: ["gable", "shed", "flat"] },
            ridge: { t: "enum", d: "x", opts: ["x", "z"], doc: "First parallel zu x (Straße) oder z" },
            h: n(2.2, 0.3, 8, "Dachhöhe"),
            over: n(0.35, 0, 1.2, "Überstand"),
            chimney: { t: "bool", d: true },
            c: col(0, "Dach"),
            ec: col(1, "Giebel/Attika"),
            tc: col(2, "Rinnen"),
        },
        out: { geo: "geo" },
        run(x) {
            const along = x.ridge === "x"
            // The roof component runs its ridge along z; for a ridge along x it is built rotated.
            const rw = along ? x.d : x.w,
                rd = along ? x.w : x.d
            const parts: Part[] = []
            if (x.type === "flat") {
                parts.push(rbox("deck", x.c, [0, x.top + 0.06, 0], [x.w + 0.1, 0.12, x.d + 0.1], 0.03))
                parts.push(box("parapet-fb", x.ec, [0, x.top + 0.45, x.d / 2 - 0.1], [x.w + 0.1, 0.7, 0.2], mir("z")))
                parts.push(box("parapet-lr", x.ec, [x.w / 2 - 0.1, x.top + 0.45, 0], [0.2, 0.7, x.d - 0.3], mir("x")))
                parts.push(box("coping", x.tc, [0, x.top + 0.83, x.d / 2 - 0.1], [x.w + 0.2, 0.06, 0.28], mir("z")))
            } else {
                const local = BUILTINS.roof.build({ type: x.type, w: rw, d: rd, h: x.h, t: 0.14, over: x.over, c: x.c, ec: x.ec }).parts
                parts.push(...transformParts(local, { yaw: along ? 90 : 0, translate: [0, x.top, 0] }))
                if (x.type === "gable") {
                    // Gutters along both eaves.
                    const drop = x.over * (x.h / (rw / 2))
                    const ex = rw / 2 + x.over
                    const g = along
                        ? cyl("gutter", x.tc, [0, x.top - drop - 0.05, ex], 0.06, rd + 2 * x.over, { roll: 90, ...mir("z") })
                        : cyl("gutter", x.tc, [ex, x.top - drop - 0.05, 0], 0.06, rd + 2 * x.over, { pitch: 90, ...mir("x") })
                    parts.push(g)
                }
            }
            if (x.chimney) {
                const ch = x.type === "flat" ? 1.4 : x.h + 0.9
                const cx = along ? x.w * 0.28 : x.w * 0.18,
                    cz = along ? -x.d * 0.12 : x.d * 0.25
                parts.push(box("chimney", "#9b5a43", [cx, x.top + ch / 2, cz], [0.6, ch, 0.6]), rbox("chimney-cap", x.tc, [cx, x.top + ch + 0.06, cz], [0.76, 0.12, 0.76], 0.02))
            }
            return { geo: geo(...parts) }
        },
    },
}
export { join, shade }
