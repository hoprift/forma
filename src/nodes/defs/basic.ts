/**
 * General nodes: values, math, primitives, geometry operations, point sets, components and subgraphs.
 */
import { BUILTINS, transformParts } from "../../agents/components"
import { runScript } from "../../agents/script"
import { FormaError } from "../../core/errors"
import {
    type NodeDef,
    type Geo,
    type Pt,
    type Vec3,
    type Part,
    r5,
    v5,
    rad,
    box,
    rbox,
    cyl,
    cone,
    ball,
    tube,
    lathe,
    slab,
    join,
    empty,
    geo,
    range,
    boundsOf,
} from "../kit"

const vec = (d: number[] = [0, 0, 0]) => ({ t: "vec" as const, d })
const n = (d: number, min?: number, max?: number, doc?: string) => ({ t: "num" as const, d, min, max, doc })
const i = (d: number, min?: number, max?: number, doc?: string) => ({ t: "int" as const, d, min, max, doc })
const col = (d: number | string, doc?: string) => ({ t: "color" as const, d, doc })
const AXES = ["x", "y", "z"] as const
/** Turn that lays a y-axis primitive onto the given axis. */
const along = (axis: string) => (axis === "x" ? { roll: 90 } : axis === "z" ? { pitch: 90 } : {})

/** Flip a copy of a part across a plane: exact for boxes, cylinders, spheres, cones and tubes. */
function flipPart(p: Part, axis: "x" | "y" | "z", offset: number): Part {
    const k = AXES.indexOf(axis)
    const q: Part = JSON.parse(JSON.stringify(p))
    const at = [...q.at] as Vec3
    at[k] = r5(2 * offset - at[k])
    q.at = at
    if (q.step) {
        const s = [...q.step] as Vec3
        s[k] = -s[k]
        q.step = s
    }
    if (q.path) q.path = q.path.map((pt) => pt.map((c, j) => (j === k ? -c : c)) as Vec3)
    if (q.radialCenter) {
        const c = [...q.radialCenter] as Vec3
        c[k] = r5(2 * offset - c[k])
        q.radialCenter = c
    }
    // A mirror flips the rotation about the two other axes.
    if (axis === "x") {
        if (q.yaw) q.yaw = -q.yaw
        if (q.roll) q.roll = -q.roll
    } else if (axis === "z") {
        if (q.yaw) q.yaw = -q.yaw
        if (q.pitch) q.pitch = -q.pitch
    } else {
        if (q.pitch) q.pitch = -q.pitch
        if (q.roll) q.roll = -q.roll
    }
    if (q.mirror && (q.mirrorAxis ?? "x") === axis) q.mirrorOffset = r5(2 * offset - (q.mirrorOffset ?? 0)) || undefined
    return q
}

export const basicNodes: Record<string, NodeDef> = {
    // ---------- Inputs & math ----------
    value: { cat: "input", label: "Wert", doc: "Konstante oder Ausdruck (=floors*3)", in: { v: n(1) }, out: { v: "num" }, run: (x) => ({ v: x.v }) },
    vector: { cat: "input", label: "Vektor", doc: "Vektor aus x, y, z", in: { x: n(0), y: n(0), z: n(0) }, out: { v: "vec" }, run: (x) => ({ v: v5([x.x, x.y, x.z]) }) },
    random: {
        cat: "input",
        label: "Zufall",
        doc: "Zahl zwischen min und max aus dem Seed; key wählt eine andere Zahl",
        in: { min: n(0), max: n(1), key: i(0, 0, 9999), int: { t: "bool", d: false } },
        out: { v: "num" },
        run(x, ctx) {
            const v = range(ctx.rand(x.key), x.min, x.max)
            return { v: x.int ? Math.round(v) : r5(v) }
        },
    },
    math: {
        cat: "math",
        label: "Rechnen",
        doc: "a op b",
        in: { op: { t: "enum", d: "add", opts: ["add", "sub", "mul", "div", "min", "max", "pow", "mod", "floor", "round", "abs"] }, a: n(0), b: n(0) },
        out: { v: "num" },
        run({ op, a, b }) {
            const f: Record<string, () => number> = {
                add: () => a + b,
                sub: () => a - b,
                mul: () => a * b,
                div: () => (b === 0 ? 0 : a / b),
                min: () => Math.min(a, b),
                max: () => Math.max(a, b),
                pow: () => Math.pow(a, b),
                mod: () => (b === 0 ? 0 : a % b),
                floor: () => Math.floor(a),
                round: () => Math.round(a),
                abs: () => Math.abs(a),
            }
            return { v: r5(f[op]()) }
        },
    },
    // ---------- Primitives ----------
    box: {
        cat: "primitive",
        label: "Quader",
        doc: "Quader; bevel>0 rundet die Kanten ab",
        fresh: true,
        in: { size: vec([1, 1, 1]), at: vec([0, 0.5, 0]), yaw: n(0), pitch: n(0), roll: n(0), bevel: n(0, 0, 1), c: col(0) },
        out: { geo: "geo" },
        run: (x) => ({ geo: geo(x.bevel > 0 ? rbox("box", x.c, x.at, x.size, x.bevel, { yaw: x.yaw, pitch: x.pitch, roll: x.roll }) : box("box", x.c, x.at, x.size, { yaw: x.yaw, pitch: x.pitch, roll: x.roll })) }),
    },
    cylinder: {
        cat: "primitive",
        label: "Zylinder",
        doc: "Zylinder entlang axis (Mitte at)",
        fresh: true,
        in: { r: n(0.25, 0.002, 50), h: n(1, 0.002, 100), at: vec([0, 0.5, 0]), axis: { t: "enum", d: "y", opts: AXES }, c: col(0) },
        out: { geo: "geo" },
        run: (x) => ({ geo: geo(cyl("cyl", x.c, x.at, x.r, x.h, along(x.axis))) }),
    },
    cone: {
        cat: "primitive",
        label: "Kegel",
        doc: "Kegel mit Spitze nach oben",
        fresh: true,
        in: { r: n(0.3, 0.002, 50), h: n(1, 0.002, 100), at: vec([0, 0.5, 0]), c: col(0) },
        out: { geo: "geo" },
        run: (x) => ({ geo: geo(cone("cone", x.c, x.at, x.r, x.h)) }),
    },
    sphere: {
        cat: "primitive",
        label: "Kugel",
        doc: "Facettierte Kugel (Ikosaeder) mit Größe x, y, z",
        fresh: true,
        in: { size: vec([0.5, 0.5, 0.5]), at: vec([0, 0.25, 0]), c: col(0) },
        out: { geo: "geo" },
        run: (x) => ({ geo: geo(ball("ball", x.c, x.at, x.size)) }),
    },
    tube: {
        cat: "primitive",
        label: "Rohr",
        doc: "Gerades Rohr von from nach to",
        fresh: true,
        in: { from: vec([0, 0, 0]), to: vec([0, 1, 0]), r: n(0.03, 0.002, 5), c: col(2) },
        out: { geo: "geo" },
        run: (x) => ({ geo: geo(tube("tube", x.c, x.from, x.to, x.r)) }),
    },
    lathe: {
        cat: "primitive",
        label: "Drehkörper",
        doc: "Profil r,y,r,y,... um die y-Achse gedreht",
        fresh: true,
        in: { profile: { t: "vec", d: [0.3, 0, 0.4, 0.5, 0.15, 1] }, at: vec([0, 0, 0]), c: col(0) },
        out: { geo: "geo" },
        run(x) {
            const pts: number[][] = []
            for (let k = 0; k + 1 < x.profile.length; k += 2) pts.push([x.profile[k], x.profile[k + 1]])
            if (pts.length < 3) throw new FormaError("INVALID", "lathe: profile needs at least 3 points (6 numbers)")
            return { geo: geo(lathe("lathe", x.c, x.at, pts)) }
        },
    },
    extrude: {
        cat: "primitive",
        label: "Extrusion",
        doc: "Seitenprofil x,y,x,y,... entlang z extrudiert (Mitte at)",
        fresh: true,
        in: { profile: { t: "vec", d: [-0.5, 0, 0.5, 0, 0, 0.6] }, depth: n(0.2, 0.002, 100), at: vec([0, 0, 0]), c: col(0) },
        out: { geo: "geo" },
        run(x) {
            const pts: number[][] = []
            for (let k = 0; k + 1 < x.profile.length; k += 2) pts.push([x.profile[k], x.profile[k + 1]])
            if (pts.length < 3) throw new FormaError("INVALID", "extrude: profile needs at least 3 points (6 numbers)")
            return { geo: geo(slab("extrude", x.c, x.at, pts, x.depth)) }
        },
    },
    // ---------- Geometry operations ----------
    join: {
        cat: "geometry",
        label: "Verbinden",
        doc: "Fügt mehrere Geometrien zusammen",
        in: { items: { t: "geo", multi: true } },
        out: { geo: "geo" },
        run: (x) => ({ geo: join(...(x.items as Geo[])) }),
    },
    transform: {
        cat: "geometry",
        label: "Transformieren",
        doc: "Skalieren (um origin), um y drehen (Grad), verschieben",
        in: { geo: { t: "geo" }, move: vec([0, 0, 0]), yaw: n(0, -360, 360), scale: n(1, 0.01, 100), origin: vec([0, 0, 0]) },
        out: { geo: "geo" },
        run: (x) => ({ geo: { parts: transformParts(x.geo.parts, { origin: x.origin, scale: x.scale, yaw: x.yaw, translate: x.move }), groups: x.geo.groups } }),
    },
    array: {
        cat: "geometry",
        label: "Reihe",
        doc: "Wiederholt die Geometrie count-mal mit Abstand step (ohne neue Bauteile, wenn möglich)",
        in: { geo: { t: "geo" }, count: i(3, 1, 24), step: vec([1, 0, 0]) },
        out: { geo: "geo" },
        run(x, ctx) {
            if (x.count <= 1) return { geo: x.geo }
            const parts: Part[] = []
            for (const p of x.geo.parts as Part[]) {
                if (!(p.repeat && p.repeat > 1) && !p.radial) parts.push({ ...p, repeat: x.count, step: v5(x.step) })
                else {
                    // Already an array: copy instead (costs extra parts).
                    for (let k = 0; k < x.count; k++) parts.push({ ...p, id: (p.id ?? "p") + (k ? "-" + k : ""), at: v5([p.at[0] + x.step[0] * k, p.at[1] + x.step[1] * k, p.at[2] + x.step[2] * k]) })
                    ctx.note(`array: ${p.id} is already repeated, ${x.count} copies created`)
                }
            }
            return { geo: { parts, groups: x.geo.groups } }
        },
    },
    radial: {
        cat: "geometry",
        label: "Kreisanordnung",
        doc: "Ordnet jedes Bauteil count-mal um center an (arc in Grad)",
        in: { geo: { t: "geo" }, count: i(6, 2, 24), center: vec([0, 0, 0]), axis: { t: "enum", d: "y", opts: AXES }, arc: n(360, 1, 360) },
        out: { geo: "geo" },
        run(x, ctx) {
            const parts = (x.geo.parts as Part[]).map((p) => {
                if (p.repeat && p.repeat > 1) ctx.note(`radial: ${p.id} loses its linear repeat`)
                const { step: _s, ...rest } = p
                return { ...rest, radial: true, repeat: x.count, radialCenter: v5(x.center), ...(x.axis !== "y" ? { radialAxis: x.axis } : {}), ...(x.arc < 360 ? { arc: x.arc } : {}) } as Part
            })
            return { geo: { parts, groups: x.geo.groups } }
        },
    },
    mirror: {
        cat: "geometry",
        label: "Spiegeln",
        doc: "Spiegelt an der Ebene axis = offset; bereits gespiegelte Teile werden kopiert",
        in: { geo: { t: "geo" }, axis: { t: "enum", d: "x", opts: AXES }, offset: n(0) },
        out: { geo: "geo" },
        run(x) {
            const out: Part[] = []
            for (const p of x.geo.parts as Part[]) {
                if (!p.mirror) out.push({ ...p, mirror: true, ...(x.axis !== "x" ? { mirrorAxis: x.axis } : { mirrorAxis: undefined }), ...(x.offset ? { mirrorOffset: r5(x.offset) } : { mirrorOffset: undefined }) })
                else out.push(p, { ...flipPart(p, x.axis, x.offset), id: (p.id ?? "p") + "-m" })
            }
            for (const p of out) for (const k of Object.keys(p) as (keyof Part)[]) if (p[k] === undefined) delete p[k]
            return { geo: { parts: out, groups: x.geo.groups } }
        },
    },
    recolor: {
        cat: "geometry",
        label: "Einfärben",
        doc: "Setzt die Farbe aller Bauteile (Slot 0-2 oder #rrggbb)",
        in: { geo: { t: "geo" }, c: col(1) },
        out: { geo: "geo" },
        run: (x) => ({ geo: { parts: (x.geo.parts as Part[]).map((p) => ({ ...p, color: x.c })), groups: x.geo.groups } }),
    },
    switch: {
        cat: "geometry",
        label: "Weiche",
        doc: "Gibt a aus, wenn when wahr ist, sonst b",
        in: { when: { t: "bool", d: true }, a: { t: "geo" }, b: { t: "geo" } },
        out: { geo: "geo" },
        run: (x) => ({ geo: (x.when ? x.a : x.b) ?? empty() }),
    },
    ground: {
        cat: "geometry",
        label: "Auf Boden",
        doc: "Verschiebt die Geometrie, sodass ihr tiefster Punkt auf y = 0 liegt",
        in: { geo: { t: "geo" } },
        out: { geo: "geo", height: "num" },
        run(x) {
            const b = boundsOf(x.geo.parts)
            if (!b) return { geo: x.geo, height: 0 }
            return { geo: { parts: transformParts(x.geo.parts, { translate: [0, -b.min[1], 0] }), groups: x.geo.groups }, height: r5(b.max[1] - b.min[1]) }
        },
    },
    bounds: {
        cat: "geometry",
        label: "Maße",
        doc: "Breite, Höhe, Tiefe und Mittelpunkt der Geometrie",
        in: { geo: { t: "geo" } },
        out: { w: "num", h: "num", d: "num", center: "vec", top: "num" },
        run(x) {
            const b = boundsOf(x.geo.parts) ?? { min: [0, 0, 0], max: [0, 0, 0] }
            return {
                w: r5(b.max[0] - b.min[0]),
                h: r5(b.max[1] - b.min[1]),
                d: r5(b.max[2] - b.min[2]),
                center: v5([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]),
                top: r5(b.max[1]),
            }
        },
    },
    // ---------- Points & instancing ----------
    points_line: {
        cat: "points",
        label: "Punkte: Linie",
        doc: "count Punkte gleichmäßig von from bis to",
        in: { from: vec([-2, 0, 0]), to: vec([2, 0, 0]), count: i(5, 1, 48), yaw: n(0) },
        out: { pts: "pts" },
        run(x) {
            const pts: Pt[] = []
            for (let k = 0; k < x.count; k++) {
                const t = x.count === 1 ? 0.5 : k / (x.count - 1)
                pts.push({ at: v5([0, 1, 2].map((a) => x.from[a] + (x.to[a] - x.from[a]) * t)), yaw: x.yaw, s: 1 })
            }
            return { pts }
        },
    },
    points_grid: {
        cat: "points",
        label: "Punkte: Raster",
        doc: "Raster nx × nz mit Abstand dx, dz um center",
        in: { nx: i(3, 1, 12), nz: i(2, 1, 12), dx: n(2, 0.01), dz: n(2, 0.01), center: vec([0, 0, 0]) },
        out: { pts: "pts" },
        run(x) {
            const pts: Pt[] = []
            for (let a = 0; a < x.nx; a++)
                for (let b = 0; b < x.nz; b++) pts.push({ at: v5([x.center[0] + (a - (x.nx - 1) / 2) * x.dx, x.center[1], x.center[2] + (b - (x.nz - 1) / 2) * x.dz]), yaw: 0, s: 1 })
            return { pts }
        },
    },
    points_circle: {
        cat: "points",
        label: "Punkte: Kreis",
        doc: "count Punkte auf einem Kreis; face dreht sie nach außen",
        in: { count: i(6, 1, 48), r: n(2, 0.01), center: vec([0, 0, 0]), face: { t: "bool", d: true } },
        out: { pts: "pts" },
        run(x) {
            const pts: Pt[] = []
            for (let k = 0; k < x.count; k++) {
                const t = (k / x.count) * Math.PI * 2
                pts.push({ at: v5([x.center[0] + Math.sin(t) * x.r, x.center[1], x.center[2] + Math.cos(t) * x.r]), yaw: x.face ? r5((t * 180) / Math.PI) : 0, s: 1 })
            }
            return { pts }
        },
    },
    points_scatter: {
        cat: "points",
        label: "Punkte: Streuen",
        doc: "Zufällige Punkte in einer Fläche w × d mit Mindestabstand, Drehung und Skalierung aus dem Seed",
        in: { count: i(8, 1, 48), w: n(6, 0.1), d: n(6, 0.1), spacing: n(0.8, 0), center: vec([0, 0, 0]), smin: n(0.8, 0.05, 10), smax: n(1.2, 0.05, 10), turn: { t: "bool", d: true }, key: i(0, 0, 9999) },
        out: { pts: "pts" },
        run(x, ctx) {
            const r = ctx.rand(x.key)
            const pts: Pt[] = []
            for (let tries = 0; pts.length < x.count && tries < x.count * 40; tries++) {
                const at: Vec3 = v5([x.center[0] + (r() - 0.5) * x.w, x.center[1], x.center[2] + (r() - 0.5) * x.d])
                if (pts.some((p) => Math.hypot(p.at[0] - at[0], p.at[2] - at[2]) < x.spacing)) continue
                pts.push({ at, yaw: x.turn ? r5(r() * 360) : 0, s: r5(range(r, x.smin, Math.max(x.smin, x.smax))) })
            }
            if (pts.length < x.count) ctx.note(`points_scatter: only ${pts.length} of ${x.count} points fit with spacing ${x.spacing}`)
            return { pts }
        },
    },
    instance: {
        cat: "points",
        label: "Auf Punkte",
        doc: "Setzt eine Kopie der Geometrie auf jeden Punkt (Drehung und Skalierung des Punktes). Jede Kopie kostet Bauteile",
        in: { geo: { t: "geo" }, pts: { t: "pts" } },
        out: { geo: "geo" },
        run(x) {
            const pts = x.pts as Pt[]
            const parts: Part[] = []
            pts.forEach((pt, k) => {
                const moved = transformParts(x.geo.parts, { scale: pt.s, yaw: pt.yaw, translate: pt.at })
                for (const p of moved) parts.push({ ...p, id: (p.id ?? "p") + "-" + (k + 1) })
            })
            return { geo: { parts, groups: x.geo.groups } }
        },
    },
    // ---------- Components & subgraphs ----------
    component: {
        cat: "component",
        label: "Komponente",
        doc: "Eingebaute oder gespeicherte Komponente aus Forma Script: name und args wie im Skript (r=.3 spokes=8 axis=x)",
        fresh: true,
        in: { name: { t: "str", d: "wheel" }, args: { t: "str", d: "" }, at: vec([0, 0, 0]), yaw: n(0), scale: n(1, 0.01, 100) },
        out: { geo: "geo" },
        run(x) {
            const name = String(x.name).trim()
            if (!/^[a-z][a-z0-9_]{1,31}$/.test(name)) throw new FormaError("INVALID", "component: invalid name " + name)
            const args = String(x.args ?? "").replace(/[;\n]/g, " ")
            // Built-ins run directly; saved components go through Forma Script, which resolves $params and versions.
            let parts: Part[], groups: Geo["groups"] = []
            if (BUILTINS[name] && !/\bat=|\bmirror=|\brep=/.test(args)) {
                const parsed: Record<string, number | string | number[]> = {}
                for (const tok of args.split(/\s+/).filter(Boolean)) {
                    const m = /^([a-z][a-z0-9]*)=(.+)$/i.exec(tok)
                    if (!m) throw new FormaError("INVALID", "component: argument " + tok + " must be key=value")
                    const v = m[2]
                    parsed[m[1]] = v.includes(",") ? v.split(",").map(Number) : /^-?(\d+\.?\d*|\.\d+)$/.test(v) ? Number(v) : v
                }
                parts = BUILTINS[name].build(parsed).parts
            } else {
                const res = runScript(undefined, `new Component\n${name} ${args}`)
                parts = (res.asset.parts ?? []).filter((p) => p.id)
                groups = res.asset.groups ?? []
            }
            const placed = transformParts(parts, { scale: x.scale, yaw: x.yaw, translate: x.at })
            return { geo: { parts: placed, groups } }
        },
    },
    subgraph: {
        cat: "component",
        label: "Generator",
        doc: "Ruft einen anderen Generator auf (name, optional version); weitere Eingänge werden als dessen Parameter übergeben",
        fresh: true,
        open: true,
        in: { name: { t: "str", d: "vegetation.tree" }, version: i(0, 0, 9999, "0 = neueste"), at: vec([0, 0, 0]), yaw: n(0), scale: n(1, 0.01, 100) },
        out: { geo: "geo" },
        run(x, ctx) {
            if (!ctx.subgraph) throw new FormaError("UNSUPPORTED", "subgraph not available here")
            const { name, version, at, yaw, scale, ...params } = x
            const g = ctx.subgraph(String(name), version || undefined, params)
            return { geo: { parts: transformParts(g.parts, { scale, yaw, translate: at }), groups: g.groups } }
        },
    },
    output: {
        cat: "output",
        label: "Ausgabe",
        doc: "Ergebnis des Generators",
        in: { geo: { t: "geo" } },
        out: { geo: "geo" },
        run: (x) => ({ geo: x.geo ?? empty() }),
    },
}
export { rad }
