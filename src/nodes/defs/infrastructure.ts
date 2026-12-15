/**
 * Street and infrastructure nodes. Frame: the element runs along x, centred at the origin; +z is the road side
 * (curb, beam face). Repeated members (posts, pickets, joints) use repeat/step so long runs stay cheap.
 */
import { type NodeDef, type Part, r5, box, rbox, cyl, cone, tube, pipePath, rep, mir, geo } from "../kit"

const n = (d: number, min?: number, max?: number, doc?: string) => ({ t: "num" as const, d, min, max, doc })
const i = (d: number, min?: number, max?: number, doc?: string) => ({ t: "int" as const, d, min, max, doc })
const col = (d: number | string, doc?: string) => ({ t: "color" as const, d, doc })
/** Up to 48 evenly spaced members in at most two repeat parts. */
function members(id: string, make: (x0: number, extra: Partial<Part>) => Part, count: number, x0: number, step: number): Part[] {
    const a = Math.min(24, count),
        b = Math.min(24, count - a)
    const out = [make(x0, rep(a, [step, 0, 0]))]
    if (b > 0) out.push({ ...make(x0 + a * step, rep(b, [step, 0, 0])), id: id + "-2" } as Part)
    return out
}

export const infrastructureNodes: Record<string, NodeDef> = {
    infra_sidewalk: {
        cat: "infrastructure",
        label: "Gehweg",
        doc: "Gehwegplatte mit Bordstein, Quer- und Längsfugen und Bordsteinstößen",
        fresh: true,
        in: {
            len: n(8, 1, 60),
            w: n(2.4, 0.8, 8),
            h: n(0.15, 0.04, 0.4, "Höhe"),
            tiles: i(8, 1, 48, "Platten entlang"),
            rows: i(2, 1, 6, "Plattenreihen"),
            curb: { t: "bool", d: true },
            c: col("#cdc6ba", "Platten"),
            cc: col("#9a958c", "Bordstein"),
            jc: col("#7b756d", "Fugen"),
        },
        out: { geo: "geo" },
        run(x) {
            const parts: Part[] = [box("slab", x.c, [0, x.h / 2, 0], [x.len, x.h, x.w])]
            const pitch = x.len / x.tiles
            if (x.tiles > 1) parts.push(...members("joints-x", (x0, e) => box("joints-x", x.jc, [x0, x.h + 0.002, 0], [0.02, 0.006, x.w - 0.04], e), x.tiles - 1, -x.len / 2 + pitch, pitch))
            if (x.rows > 1) parts.push(box("joints-z", x.jc, [0, x.h + 0.002, -x.w / 2 + x.w / x.rows], [x.len - 0.04, 0.006, 0.02], rep(x.rows - 1, [0, 0, x.w / x.rows])))
            if (x.curb) {
                const segs = Math.max(1, Math.round(x.len / 1))
                parts.push(rbox("curb", x.cc, [0, (x.h + 0.05) / 2 - 0.02, x.w / 2 + 0.11], [x.len, x.h + 0.05, 0.22], 0.025))
                if (segs > 1) parts.push(...members("curb-joints", (x0, e) => box("curb-joints", x.jc, [x0, x.h + 0.033, x.w / 2 + 0.11], [0.015, 0.006, 0.2], e), segs - 1, -x.len / 2 + x.len / segs, x.len / segs))
            }
            return { geo: geo(...parts) }
        },
    },
    infra_guardrail: {
        cat: "infrastructure",
        label: "Leitplanke",
        doc: "Schutzplanke: Pfosten, Distanzstücke, Profilband mit Sicke, Schrauben und abgesenkte Enden",
        fresh: true,
        in: { len: n(8, 2, 60), spacing: n(2, 0.8, 4, "Pfostenabstand"), h: n(0.75, 0.4, 1.3), ends: { t: "bool", d: true }, c: col(2, "Pfosten"), bc: col(0, "Planke") },
        out: { geo: "geo" },
        run(x) {
            const posts = Math.max(2, Math.round(x.len / x.spacing) + 1)
            const step = x.len / (posts - 1)
            const x0 = -x.len / 2
            const parts: Part[] = [
                ...members("posts", (a, e) => box("posts", x.c, [a, x.h / 2, -0.1], [0.1, x.h, 0.14], e), posts, x0, step),
                ...members("blocks", (a, e) => box("blocks", x.c, [a, x.h - 0.2, 0.04], [0.12, 0.24, 0.16], e), posts, x0, step),
                box("ridges", x.bc, [0, x.h - 0.11, 0.17], [x.len, 0.09, 0.06], rep(2, [0, -0.17, 0])),
                box("valley", x.bc, [0, x.h - 0.195, 0.145], [x.len, 0.3, 0.03]),
                ...members("bolts", (a, e) => cyl("bolts", "#9aa1a8", [a, x.h - 0.195, 0.165], 0.02, 0.03, { pitch: 90, ...e }), posts, x0, step),
            ]
            if (x.ends) parts.push(rbox("ends", x.bc, [x.len / 2 + 0.3, x.h - 0.3, 0.06], [0.65, 0.3, 0.05], 0.02, { yaw: -18, roll: -14, ...mir("x") }))
            return { geo: geo(...parts) }
        },
    },
    infra_fence: {
        cat: "infrastructure",
        label: "Zaun",
        doc: "Zaun: picket (Latten mit Spitzen), rail (Querriegel) oder panel (Füllung) mit Pfosten und Kappen",
        fresh: true,
        in: { len: n(6, 1, 40), h: n(1.1, 0.4, 2.5), posts: i(4, 2, 24), style: { t: "enum", d: "picket", opts: ["picket", "rail", "panel"] }, gap: n(0.06, 0.01, 0.3, "Lattenabstand"), c: col(0, "Latten"), pc: col(2, "Pfosten") },
        out: { geo: "geo" },
        run(x, ctx) {
            const step = x.len / (x.posts - 1),
                x0 = -x.len / 2
            const parts: Part[] = [
                rbox("posts", x.pc, [x0, (x.h + 0.1) / 2, 0], [0.11, x.h + 0.1, 0.11], 0.015, rep(x.posts, [step, 0, 0])),
                box("caps", x.pc, [x0, x.h + 0.12, 0], [0.15, 0.04, 0.15], rep(x.posts, [step, 0, 0])),
            ]
            const rails = x.style === "rail" ? 3 : 2
            parts.push(box("rails", x.pc, [0, x.h * 0.22, 0.07], [x.len, 0.07, 0.04], rep(rails, [0, (x.h * 0.6) / (rails - 1), 0])))
            if (x.style === "picket") {
                const pw = 0.08
                let count = Math.floor(x.len / (pw + x.gap))
                if (count > 48) {
                    ctx.note(`infra_fence: ${count} pickets reduced to 48`)
                    count = 48
                }
                const pitch = x.len / count
                const start = -x.len / 2 + pitch / 2
                parts.push(...members("pickets", (a, e) => box("pickets", x.c, [a, (x.h - 0.08) / 2 + 0.03, 0.105], [pw, x.h - 0.08, 0.025], e), count, start, pitch))
                parts.push(...members("tips", (a, e) => box("tips", x.c, [a, x.h - 0.03, 0.105], [pw * 0.71, pw * 0.71, 0.025], { roll: 45, ...e }), count, start, pitch))
            } else if (x.style === "panel") {
                parts.push(box("panels", x.c, [x0 + step / 2, x.h * 0.52, 0.06], [step - 0.14, x.h * 0.66, 0.025], rep(x.posts - 1, [step, 0, 0])))
            }
            return { geo: geo(...parts) }
        },
    },
    infra_bridge: {
        cat: "infrastructure",
        label: "Brücke",
        doc: "Balkenbrücke: Fahrbahnplatte, Gesimse, Längsträger, Pfeiler mit Lagerbank, Widerlager, Geländer und Markierungen",
        fresh: true,
        in: {
            span: n(18, 4, 80),
            w: n(6, 2, 16),
            h: n(4, 0.8, 16, "Fahrbahnhöhe"),
            piers: i(2, 0, 6),
            railing: { t: "bool", d: true },
            markings: { t: "bool", d: true },
            c: col(1, "Beton"),
            rc: col(2, "Geländer"),
            mc: col("#f4f1e6", "Markierung"),
        },
        out: { geo: "geo", deck: "num" },
        run(x) {
            const top = x.h
            const parts: Part[] = [
                rbox("deck", x.c, [0, top - 0.25, 0], [x.span, 0.5, x.w], 0.04),
                box("asphalt", "#3d4044", [0, top + 0.01, 0], [x.span, 0.02, x.w - 0.9]),
                box("fascia", x.c, [0, top - 0.32, x.w / 2 + 0.04], [x.span, 0.5, 0.18], mir("z")),
                box("girders", x.c, [0, top - 0.85, x.w * 0.28], [x.span, 0.6, 0.5], mir("z")),
                box("abutments", x.c, [x.span / 2 + 0.6, top / 2 - 0.3, 0], [1.2, top + 0.6, x.w + 0.4], mir("x")),
            ]
            if (x.piers > 0) {
                const sp = x.span / (x.piers + 1)
                const ph = top - 1.15
                parts.push(
                    cyl("piers", x.c, [-x.span / 2 + sp, ph / 2, x.w * 0.25], 0.42, ph, { ...rep(x.piers, [sp, 0, 0]), ...mir("z") }),
                    rbox("pier-caps", x.c, [-x.span / 2 + sp, ph + 0.2, 0], [1, 0.4, x.w * 0.85], 0.04, rep(x.piers, [sp, 0, 0]))
                )
            }
            if (x.railing) {
                const posts = Math.min(24, Math.max(2, Math.round(x.span / 1.6) + 1))
                const ps = x.span / (posts - 1)
                parts.push(
                    box("rail-posts", x.rc, [-x.span / 2, top + 0.5, x.w / 2 - 0.12], [0.08, 1, 0.08], { ...rep(posts, [ps, 0, 0]), ...mir("z") }),
                    cyl("handrails", x.rc, [0, top + 1.02, x.w / 2 - 0.12], 0.045, x.span, { roll: 90, ...mir("z") }),
                    cyl("midrails", x.rc, [0, top + 0.55, x.w / 2 - 0.12], 0.025, x.span, { roll: 90, ...mir("z") }),
                    rbox("kerbs", x.c, [0, top + 0.1, x.w / 2 - 0.25], [x.span, 0.2, 0.4], 0.03, mir("z"))
                )
            }
            if (x.markings) {
                const dashes = Math.min(24, Math.max(1, Math.floor(x.span / 3)))
                parts.push(
                    box("centre-line", x.mc, [-x.span / 2 + 1.5, top + 0.025, 0], [1.5, 0.01, 0.12], rep(dashes, [3, 0, 0])),
                    box("edge-lines", x.mc, [0, top + 0.025, x.w / 2 - 0.6], [x.span, 0.01, 0.1], mir("z"))
                )
            }
            return { geo: geo(...parts), deck: r5(top) }
        },
    },
    infra_powerline: {
        cat: "infrastructure",
        label: "Stromleitung",
        doc: "Masten mit Querträger, Streben und Isolatoren; durchhängende Leiterseile über alle Felder",
        fresh: true,
        in: {
            len: n(40, 8, 140),
            poles: i(3, 2, 7),
            h: n(9, 4, 24),
            cables: i(3, 1, 4),
            sag: n(0.8, 0, 4, "Durchhang"),
            kind: { t: "enum", d: "wood", opts: ["wood", "steel"] },
            c: col("#7a5a3c", "Mast"),
            cc: col("#2a2c2e", "Seil"),
            ic: col("#d9e3e8", "Isolator"),
        },
        out: { geo: "geo" },
        run(x) {
            const sp = x.len / (x.poles - 1),
                x0 = -x.len / 2
            const arm = (x.cables - 1) * 0.9 + 0.7
            const armY = x.h - 0.45
            const steel = x.kind === "steel"
            const parts: Part[] = [
                steel ? box("poles", x.c, [x0, x.h / 2, 0], [0.26, x.h, 0.26], rep(x.poles, [sp, 0, 0])) : cyl("poles", x.c, [x0, x.h / 2, 0], 0.14, x.h, rep(x.poles, [sp, 0, 0])),
                box("arms", x.c, [x0, armY, 0], [0.14, 0.14, arm], rep(x.poles, [sp, 0, 0])),
                tube("braces", x.c, [x0, armY - 0.9, 0], [x0, armY - 0.05, arm * 0.35], 0.03, { ...rep(x.poles, [sp, 0, 0]), ...mir("z") }),
            ]
            if (steel) parts.push(cone("tops", x.c, [x0, x.h + 0.25, 0], 0.13, 0.5, rep(x.poles, [sp, 0, 0])))
            // Cable z positions: symmetric pairs mirror across z = 0, an odd cable runs in the middle.
            const zs = Array.from({ length: x.cables }, (_, k) => r5((k - (x.cables - 1) / 2) * 0.9)).filter((z) => z >= 0)
            const y = armY + 0.3
            for (const [k, z] of zs.entries()) {
                const pair = z > 0 ? { ...{ mirror: true, mirrorAxis: "z" as const } } : {}
                parts.push(cyl("insulators-" + k, x.ic, [x0, armY + 0.15, z], 0.05, 0.22, { ...rep(x.poles, [sp, 0, 0]), ...pair }))
                const pts: number[][] = []
                for (let s = 0; s < x.poles - 1; s++)
                    for (let q = 0; q < 4; q++) {
                        const t = q / 4
                        pts.push([x0 + sp * (s + t), y - 4 * x.sag * t * (1 - t), z])
                    }
                pts.push([x0 + sp * (x.poles - 1), y, z])
                parts.push(pipePath("cable-" + k, x.cc, pts, 0.018, pair))
            }
            return { geo: geo(...parts) }
        },
    },
}
