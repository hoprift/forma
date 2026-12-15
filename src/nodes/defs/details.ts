/**
 * Detail generators: add construction details to the bounding box face of any incoming geometry, so a plain
 * panel, wall or housing gets frames, fasteners, joints, cladding or softened edges without hand placement.
 * Every node passes its input through and appends the new parts.
 */
import { type NodeDef, type Part, type Geo, type Face, FACES, r5, box, cyl, rep, mir, boundsOf, faceFrame, geo, join } from "../kit"

const n = (d: number, min?: number, max?: number, doc?: string) => ({ t: "num" as const, d, min, max, doc })
const i = (d: number, min?: number, max?: number, doc?: string) => ({ t: "int" as const, d, min, max, doc })
const col = (d: number | string, doc?: string) => ({ t: "color" as const, d, doc })
const face = { t: "enum" as const, d: "+z", opts: FACES, doc: "Fläche der Hüllbox" }
const AX = ["x", "y", "z"] as const
/** Cylinder turned onto the face normal. */
const normalTurn = (k: number) => (k === 0 ? { roll: 90 } : k === 2 ? { pitch: 90 } : {})

function frameOf(input: Geo, f: Face) {
    const b = boundsOf(input.parts)
    if (!b) return undefined
    return faceFrame(b, f)
}

export const detailNodes: Record<string, NodeDef> = {
    detail_frame: {
        cat: "detail",
        label: "Rahmen",
        doc: "Umlaufender Rahmen auf einer Fläche (Leisten oben/unten und links/rechts)",
        fresh: true,
        in: { geo: { t: "geo" }, face, t: n(0.08, 0.005, 1, "Leistenbreite"), depth: n(0.035, 0.002, 0.5, "Aufbau"), inset: n(0, 0, 2, "Abstand zum Rand"), c: col(2) },
        out: { geo: "geo" },
        run(x) {
            const F = frameOf(x.geo, x.face)
            if (!F) return { geo: x.geo }
            const uLen = F.uMax - F.uMin - 2 * x.inset,
                vLen = F.vMax - F.vMin - 2 * x.inset
            const uc = (F.uMin + F.uMax) / 2,
                vc = (F.vMin + F.vMax) / 2
            const parts: Part[] = [
                box("frame-h", x.c, F.point(uc, F.vMin + x.inset + x.t / 2, x.depth / 2), F.size(uLen, x.t, x.depth), rep(2, F.axisVec(F.v, vLen - x.t))),
                box("frame-v", x.c, F.point(F.uMin + x.inset + x.t / 2, vc, x.depth / 2), F.size(x.t, Math.max(0.01, vLen - 2 * x.t), x.depth), rep(2, F.axisVec(F.u, uLen - x.t))),
            ]
            return { geo: join(x.geo, geo(...parts)) }
        },
    },
    detail_fasteners: {
        cat: "detail",
        label: "Befestigungen",
        doc: "Schraubenköpfe/Nieten: corners (4 Ecken), edges (entlang der Ränder) oder grid",
        fresh: true,
        in: { geo: { t: "geo" }, face, pattern: { t: "enum", d: "corners", opts: ["corners", "edges", "grid"] }, count: i(4, 2, 24, "je Rand / Reihe"), inset: n(0.06, 0, 2), r: n(0.015, 0.003, 0.2), c: col("#9aa1a8") },
        out: { geo: "geo" },
        run(x) {
            const F = frameOf(x.geo, x.face)
            if (!F) return { geo: x.geo }
            const l = Math.max(0.008, x.r * 0.9)
            const u0 = F.uMin + x.inset,
                u1 = F.uMax - x.inset,
                v0 = F.vMin + x.inset,
                v1 = F.vMax - x.inset
            const vc = (F.vMin + F.vMax) / 2,
                uc = (F.uMin + F.uMax) / 2
            const head = (id: string, u: number, v: number, extra: Partial<Part>) => cyl(id, x.c, F.point(u, v, l / 2), x.r, l, { ...normalTurn(F.k), ...extra })
            const mirV = mir(AX[F.v], vc),
                mirU = mir(AX[F.u], uc)
            const parts: Part[] = []
            if (x.pattern === "corners") parts.push(head("bolts", u0, v0, { ...rep(2, F.axisVec(F.u, u1 - u0)), ...mirV }))
            else if (x.pattern === "edges") {
                parts.push(head("bolts-u", u0, v0, { ...rep(x.count, F.axisVec(F.u, (u1 - u0) / (x.count - 1))), ...mirV }))
                if (x.count > 2) parts.push(head("bolts-v", u0, v0 + (v1 - v0) / (x.count - 1), { ...rep(x.count - 2, F.axisVec(F.v, (v1 - v0) / (x.count - 1))), ...mirU }))
            } else {
                const rows = Math.min(4, Math.max(2, Math.round(((v1 - v0) / Math.max(0.01, u1 - u0)) * x.count)))
                for (let k = 0; k < rows; k++) parts.push(head("bolts-" + k, u0, v0 + ((v1 - v0) * k) / (rows - 1), rep(x.count, F.axisVec(F.u, (u1 - u0) / (x.count - 1)))))
            }
            return { geo: join(x.geo, geo(...parts)) }
        },
    },
    detail_joints: {
        cat: "detail",
        label: "Fugen",
        doc: "Gleichmäßige Fugen/Stöße auf einer Fläche, quer (u) oder längs (v)",
        fresh: true,
        in: { geo: { t: "geo" }, face, count: i(4, 1, 24), dir: { t: "enum", d: "u", opts: ["u", "v"], doc: "u: senkrechte Fugen, v: waagerechte" }, w: n(0.015, 0.003, 0.2), depth: n(0.006, 0.001, 0.05), c: col("#3a3631") },
        out: { geo: "geo" },
        run(x) {
            const F = frameOf(x.geo, x.face)
            if (!F) return { geo: x.geo }
            const uLen = F.uMax - F.uMin,
                vLen = F.vMax - F.vMin
            const uc = (F.uMin + F.uMax) / 2,
                vc = (F.vMin + F.vMax) / 2
            const part =
                x.dir === "u"
                    ? box("joints", x.c, F.point(F.uMin + uLen / (x.count + 1), vc, x.depth / 2), F.size(x.w, vLen - 0.01, x.depth), rep(x.count, F.axisVec(F.u, uLen / (x.count + 1))))
                    : box("joints", x.c, F.point(uc, F.vMin + vLen / (x.count + 1), x.depth / 2), F.size(uLen - 0.01, x.w, x.depth), rep(x.count, F.axisVec(F.v, vLen / (x.count + 1))))
            return { geo: join(x.geo, geo(part)) }
        },
    },
    detail_cladding: {
        cat: "detail",
        label: "Verkleidung",
        doc: "Bretter/Paneele über einer Fläche mit Fugen; dir u = liegend, v = stehend; c2 färbt jedes zweite Brett",
        fresh: true,
        in: { geo: { t: "geo" }, face, boards: i(8, 2, 48), dir: { t: "enum", d: "u", opts: ["u", "v"] }, gap: n(0.012, 0, 0.1), t: n(0.02, 0.004, 0.2, "Stärke"), c: col(0), c2: { t: "color", d: "" } },
        out: { geo: "geo" },
        run(x) {
            const F = frameOf(x.geo, x.face)
            if (!F) return { geo: x.geo }
            const uLen = F.uMax - F.uMin,
                vLen = F.vMax - F.vMin
            const along = x.dir === "u"
            const span = along ? vLen : uLen
            const bw = (span - x.gap * (x.boards - 1)) / x.boards
            const pitch = bw + x.gap
            const two = x.c2 !== "" && x.c2 !== undefined
            const make = (id: string, c: number | string, k0: number, count: number, stepMul: number): Part => {
                const pos = (along ? F.vMin : F.uMin) + bw / 2 + k0 * pitch
                const at = along ? F.point((F.uMin + F.uMax) / 2, pos, x.t / 2) : F.point(pos, (F.vMin + F.vMax) / 2, x.t / 2)
                const size = along ? F.size(uLen, bw, x.t) : F.size(bw, vLen, x.t)
                return box(id, c, at, size, rep(count, F.axisVec(along ? F.v : F.u, pitch * stepMul)))
            }
            const parts: Part[] = []
            const split = (id: string, c: number | string, k0: number, count: number, mul: number) => {
                // More than 24 boards: a second part continues the run.
                const a = Math.min(24, count)
                parts.push(make(id, c, k0, a, mul))
                if (count > a) parts.push(make(id + "-2", c, k0 + a * mul, count - a, mul))
            }
            if (two) {
                split("boards", x.c, 0, Math.ceil(x.boards / 2), 2)
                split("boards-alt", x.c2, 1, Math.floor(x.boards / 2), 2)
            } else split("boards", x.c, 0, x.boards, 1)
            return { geo: join(x.geo, geo(...parts)) }
        },
    },
    detail_bevel: {
        cat: "detail",
        label: "Kanten brechen",
        doc: "Macht Quader zu abgerundeten Quadern (gebrochene Kanten); min überspringt kleine Teile",
        in: { geo: { t: "geo" }, r: n(0.02, 0.002, 0.3), min: n(0.15, 0, 10, "kleinste Kantenlänge"), segments: i(1, 1, 3) },
        out: { geo: "geo" },
        run(x) {
            const parts = (x.geo.parts as Part[]).map((p) => {
                if (p.type !== "box" || !p.size || Math.min(...p.size) < x.min) return p
                return { ...p, type: "bevel", radius: r5(Math.min(x.r, ...p.size.map((s) => s / 2 - 0.001))), segments: x.segments } as Part
            })
            return { geo: { parts, groups: x.geo.groups } }
        },
    },
}
