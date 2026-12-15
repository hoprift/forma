/**
 * Vehicle nodes. Frame: length along z (front at +z), width along x, ground at y = 0.
 * vehicle_body exposes wheelbase, belt line, roof height and cabin position so wheels, interior and attachments
 * can be wired to the body instead of repeating numbers.
 */
import { BUILTINS, transformParts } from "../../agents/components"
import { type NodeDef, type Part, r5, rad, box, rbox, cyl, ball, tube, pipePath, prism, rep, mir, geo } from "../kit"

const n = (d: number, min?: number, max?: number, doc?: string) => ({ t: "num" as const, d, min, max, doc })
const i = (d: number, min?: number, max?: number, doc?: string) => ({ t: "int" as const, d, min, max, doc })
const col = (d: number | string, doc?: string) => ({ t: "color" as const, d, doc })

/** Side profile (z, y) extruded across the width: the part is turned 90° so its extrusion runs along x. */
function sideProfile(id: string, color: number | string, points: number[][], width: number): Part {
    // Yaw +90° maps local (u, v, w) to world (w, v, -u): profile u = -z, extrusion along +x from at.x.
    return { id, type: "extrude", at: [r5(-width / 2), 0, 0], profile: points.map(([z, y]) => [r5(-z), r5(y)] as [number, number]), size: [1, 1, r5(width)], yaw: rad(90), color } as Part
}

const SHAPES = {
    // cabin: rear and front end of the greenhouse as fractions of the length (from the front), slope of screens.
    sedan: { belt: 0.5, cab: [0.22, 0.72], screen: 0.42, rear: 0.3, wb: 0.6 },
    hatch: { belt: 0.5, cab: [0.25, 0.95], screen: 0.4, rear: 0.12, wb: 0.64 },
    van: { belt: 0.42, cab: [0.06, 0.99], screen: 0.25, rear: 0.02, wb: 0.62 },
    pickup: { belt: 0.52, cab: [0.27, 0.6], screen: 0.35, rear: 0.05, wb: 0.64 },
} as const

export const vehicleNodes: Record<string, NodeDef> = {
    vehicle_body: {
        cat: "vehicle",
        label: "Karosserie",
        doc: "Karosserie (sedan|hatch|van|pickup|kart) mit Glasaufbau, Fugen, Stoßfängern, Lichtern, Spiegeln; open = Cabrio",
        fresh: true,
        in: {
            type: { t: "enum", d: "sedan", opts: ["sedan", "hatch", "van", "pickup", "kart"] },
            len: n(4.3, 1.6, 8, "Länge"),
            wid: n(1.8, 1, 2.6, "Breite"),
            h: n(1.45, 0.5, 3.2, "Höhe"),
            clear: n(0.2, 0.04, 0.6, "Bodenfreiheit"),
            open: { t: "bool", d: false, doc: "offen (ohne Dach)" },
            c: col(0, "Lack"),
            gc: col("#2c3e48", "Glas"),
            tc: col(2, "Anbauteile"),
            lc: col("#fff3c4", "Scheinwerfer"),
            rl: col("#c9302c", "Rückleuchten"),
        },
        out: { geo: "geo", wheelbase: "num", axle: "num", belt: "num", roof: "num", cabinZ: "num", cabinLen: "num", floor: "num" },
        run(x) {
            const L = x.len,
                W = x.wid,
                c0 = x.clear
            if (x.type === "kart") {
                const fl = c0 + 0.04
                const parts: Part[] = [
                    box("pan", x.tc, [0, fl, -0.05], [W * 0.5, 0.04, L * 0.8]),
                    pipePath("frame", x.tc, [[W * 0.25, fl + 0.03, L * 0.42], [W * 0.3, fl + 0.03, 0], [W * 0.27, fl + 0.03, -L * 0.42]], 0.022, mir("x")),
                    rbox("pods", x.c, [W * 0.36, fl + 0.12, -0.02], [W * 0.16, 0.2, L * 0.38], 0.05, mir("x")),
                    rbox("nose", x.c, [0, fl + 0.12, L * 0.43], [W * 0.62, 0.18, L * 0.16], 0.05, { pitch: -8 }),
                    tube("rear-bar", x.tc, [-W * 0.42, fl + 0.12, -L / 2], [W * 0.42, fl + 0.12, -L / 2], 0.025),
                    rbox("engine", "#4a4f55", [W * 0.22, fl + 0.18, -L * 0.36], [0.26, 0.26, 0.3], 0.03),
                    cyl("exhaust", "#9aa1a8", [W * 0.3, fl + 0.24, -L * 0.45], 0.035, 0.3, { pitch: 90 }),
                    box("number", "#f4f1e6", [0, fl + 0.24, L * 0.5], [0.24, 0.16, 0.02], { pitch: -20 }),
                ]
                return { geo: geo(...parts), wheelbase: r5(L * 0.68), axle: r5(-L * 0.02), belt: r5(fl + 0.2), roof: r5(fl + 0.2), cabinZ: r5(-L * 0.1), cabinLen: r5(L * 0.4), floor: r5(fl) }
            }
            const s = SHAPES[x.type as keyof typeof SHAPES]
            const belt = c0 + (x.h - c0) * s.belt
            const zf = L / 2,
                zr = -L / 2
            const nose = x.type === "van" ? 0.12 : 0.32
            const lower = [
                [zr + 0.08, c0],
                [zr, c0 + 0.1],
                [zr, belt - 0.1],
                [zr + 0.08, belt],
                [zf - nose - 0.25, belt],
                [zf - 0.1, belt - nose * 0.45],
                [zf, belt - nose * 0.75],
                [zf, c0 + 0.1],
                [zf - 0.08, c0],
            ]
            const parts: Part[] = [sideProfile("body", x.c, lower, W)]
            // Greenhouse: trapezoid from the rear to the front of the cabin, screens sloped.
            const cf = zf - L * s.cab[0],
                cr = zf - L * s.cab[1]
            const top = x.h
            const ch = top - belt
            let cabinZ = (cf + cr) / 2,
                cabinLen = cf - cr
            if (!x.open) {
                const glass = [
                    [cr, belt],
                    [cr + ch * s.rear, top - 0.06],
                    [cf - ch * s.screen, top - 0.06],
                    [cf, belt],
                ]
                parts.push(sideProfile("glass", x.gc, glass, W * 0.88))
                const roofLen = cf - ch * s.screen - (cr + ch * s.rear)
                parts.push(rbox("roof", x.c, [0, top - 0.035, (cf - ch * s.screen + cr + ch * s.rear) / 2], [W * 0.9, 0.07, roofLen + 0.06], 0.03))
                parts.push(box("b-pillar", x.c, [0, belt + ch / 2 - 0.03, cabinZ + (x.type === "van" ? cabinLen * 0.25 : 0)], [W * 0.9, ch - 0.06, 0.12]))
                parts.push(box("mirrors", x.c, [W / 2 + 0.06, belt + 0.12, cf - 0.15], [0.12, 0.1, 0.07], mir("x")))
            } else {
                // Convertible: only the windscreen frame stands up.
                parts.push(sideProfile("screen", x.gc, [[cf - 0.06, belt], [cf - 0.06 - 0.28 * s.screen * 2, belt + 0.42], [cf - 0.28 * s.screen * 2, belt + 0.42], [cf, belt]], W * 0.86))
                parts.push(box("mirrors", x.c, [W / 2 + 0.06, belt + 0.1, cf - 0.15], [0.12, 0.1, 0.07], mir("x")))
            }
            if (x.type === "pickup") {
                const bedLen = cr - (zr + 0.05)
                const t = 0.06
                parts.push(
                    prism(
                        "bed",
                        x.c,
                        [0, belt - 0.02, cr - 0.02],
                        [
                            [-W / 2, 0],
                            [-W / 2, -bedLen],
                            [W / 2, -bedLen],
                            [W / 2, 0],
                            [W / 2 - t, 0],
                            [W / 2 - t, -bedLen + t],
                            [-W / 2 + t, -bedLen + t],
                            [-W / 2 + t, 0],
                        ],
                        0.32
                    ),
                    box("bed-floor", x.tc, [0, belt - 0.01, (cr + zr) / 2], [W - 0.14, 0.03, bedLen - 0.1])
                )
            }
            // Door seams (joints), handles, skirts, bumpers, lights, grille.
            const doors = x.type === "van" ? [cf - 0.05, cabinZ] : x.type === "pickup" ? [cf - 0.05, cr + 0.08] : [cf - 0.05, cabinZ, cr + 0.1]
            parts.push(box("seams", "#1e2326", [0, (c0 + belt) / 2 + 0.05, doors[0]], [W + 0.006, belt - c0 - 0.25, 0.012], rep(doors.length, [0, 0, r5((doors[doors.length - 1] - doors[0]) / Math.max(1, doors.length - 1))])))
            parts.push(box("handles", x.tc, [W / 2 + 0.004, belt - 0.12, doors[0] - 0.25], [0.02, 0.035, 0.16], { ...mir("x"), ...rep(doors.length - 1, [0, 0, r5((doors[doors.length - 1] - doors[0]) / Math.max(1, doors.length - 1))]) }))
            parts.push(box("skirts", x.tc, [W / 2 - 0.02, c0 + 0.08, 0], [0.06, 0.12, L * 0.62], mir("x")))
            parts.push(rbox("bumpers", x.tc, [0, c0 + 0.16, zf + 0.04], [W + 0.04, 0.2, 0.16], 0.04, rep(2, [0, 0, -(L + 0.08)])))
            parts.push(box("headlights", x.lc, [W / 2 - 0.26, belt - nose * 0.5 - 0.06, zf - 0.02], [0.3, 0.12, 0.06], mir("x")))
            parts.push(box("taillights", x.rl, [W / 2 - 0.2, belt - 0.14, zr - 0.01], [0.24, 0.14, 0.04], mir("x")))
            parts.push(box("grille", "#1e2326", [0, c0 + 0.38, zf + 0.005], [W * 0.42, 0.16, 0.04]))
            if (x.type === "van") cabinLen = Math.min(cabinLen, 1.6)
            if (x.type === "van") cabinZ = cf - 1.0
            return {
                geo: geo(...parts),
                wheelbase: r5(L * s.wb),
                axle: r5(x.type === "van" ? -L * 0.02 : -L * 0.03),
                belt: r5(belt),
                roof: r5(x.open ? belt : top),
                cabinZ: r5(cabinZ),
                cabinLen: r5(cabinLen),
                floor: r5(c0 + 0.15),
            }
        },
    },
    vehicle_wheels: {
        cat: "vehicle",
        label: "Räder",
        doc: "Räder mit Reifenprofil, Felge, Speichen und Bremsscheibe an 2-3 Achsen, links und rechts gespiegelt",
        fresh: true,
        in: {
            wheelbase: n(2.6, 0.5, 8),
            track: n(1.55, 0.4, 2.6, "Spurweite"),
            z: n(0, -4, 4, "Mitte der Achsen"),
            r: n(0.33, 0.08, 0.9, "Radius"),
            w: n(0.22, 0.04, 0.6, "Breite"),
            axles: i(2, 2, 3),
            spokes: i(5, 0, 12),
            brakes: { t: "bool", d: true },
            c: col("#22262a", "Reifen"),
            rc: col("#c9ced3", "Felge"),
        },
        out: { geo: "geo" },
        run(x) {
            const zs = [x.z + x.wheelbase / 2, x.z - x.wheelbase / 2]
            if (x.axles === 3) zs.push(zs[1] - x.r * 2.25)
            const local = BUILTINS.wheel.build({ r: x.r, w: x.w, spokes: x.spokes, hub: 0.32, axis: "x", c: x.c, rc: x.rc }).parts
            const parts: Part[] = []
            zs.forEach((z, k) => {
                for (const p of transformParts(local, { translate: [x.track / 2, x.r, z] })) parts.push({ ...p, id: p.id + "-" + k, ...mir("x") } as Part)
            })
            if (x.brakes) parts.push(cyl("discs", "#8d949b", [x.track / 2 - x.w * 0.3, x.r, zs[0]], x.r * 0.55, 0.02, { roll: 90, ...mir("x"), ...rep(2, [0, 0, -x.wheelbase]) }))
            return { geo: geo(...parts) }
        },
    },
    vehicle_interior: {
        cat: "vehicle",
        label: "Innenraum",
        doc: "Sitzreihen mit Lehnen und Kopfstützen, Armaturenbrett, Lenkrad und Boden",
        fresh: true,
        in: {
            len: n(1.8, 0.5, 6, "Innenraumlänge"),
            wid: n(1.5, 0.5, 2.5, "Innenraumbreite"),
            floor: n(0.35, 0, 2),
            z: n(0, -4, 4, "Mitte"),
            rows: i(2, 1, 4),
            single: { t: "bool", d: false, doc: "ein mittiger Sitz (Kart)" },
            steering: { t: "bool", d: true },
            c: col("#4b3b33", "Sitze"),
            tc: col(2, "Armaturen"),
        },
        out: { geo: "geo" },
        run(x) {
            const front = x.z + x.len / 2 - 0.55
            const pitch = Math.min(0.9, (x.len - 0.6) / Math.max(1, x.rows - 0.5))
            const sx = x.single ? 0 : x.wid / 4
            const seatEx = { ...(x.single ? {} : mir("x")), ...rep(x.single ? 1 : x.rows, [0, 0, -pitch]) }
            const parts: Part[] = [
                rbox("seats", x.c, [sx, x.floor + 0.22, front - 0.05], [0.48, 0.14, 0.48], 0.04, seatEx),
                rbox("backs", x.c, [sx, x.floor + 0.55, front - 0.3], [0.46, 0.6, 0.12], 0.04, { pitch: -12, ...seatEx }),
                rbox("headrests", x.c, [sx, x.floor + 0.93, front - 0.37], [0.24, 0.16, 0.09], 0.03, seatEx),
                box("carpet", "#2d2a28", [0, x.floor + 0.02, x.z], [x.wid * (x.single ? 0.5 : 0.92), 0.04, x.len * 0.92]),
            ]
            if (!x.single) parts.push(rbox("dash", x.tc, [0, x.floor + 0.55, x.z + x.len / 2 - 0.12], [x.wid * 0.92, 0.26, 0.3], 0.05))
            if (x.steering) {
                const cx = x.single ? 0 : sx,
                    cy = x.floor + (x.single ? 0.45 : 0.72),
                    cz = front + (x.single ? 0.42 : 0.3),
                    rr = x.single ? 0.14 : 0.18
                const tilt = (x.single ? 35 : 25) * (Math.PI / 180)
                const ring = Array.from({ length: 13 }, (_, k) => {
                    const t = (k / 12) * Math.PI * 2
                    return [cx + Math.cos(t) * rr, cy + Math.sin(t) * rr * Math.cos(tilt), cz - Math.sin(t) * rr * Math.sin(tilt)]
                })
                parts.push(pipePath("wheel", "#1e2326", ring, 0.02), tube("column", "#1e2326", [cx, cy, cz], [cx, cy - 0.28, cz + 0.3], 0.025))
            }
            return { geo: geo(...parts) }
        },
    },
    vehicle_attach: {
        cat: "vehicle",
        label: "Anbauteil",
        doc: "Anbauteil: roofrack|spoiler|bullbar|ladder|lightbar|towbar, an Dach (roof), Gürtellinie (belt) oder Enden",
        fresh: true,
        in: {
            kind: { t: "enum", d: "roofrack", opts: ["roofrack", "spoiler", "bullbar", "ladder", "lightbar", "towbar"] },
            len: n(4.3, 1.5, 8),
            wid: n(1.8, 1, 2.6),
            roof: n(1.45, 0.3, 3.5, "Dachhöhe"),
            belt: n(0.85, 0.2, 2, "Gürtellinie"),
            z: n(0, -4, 4, "Dachmitte"),
            rlen: n(1.4, 0.3, 5, "Dachlänge"),
            c: col(2),
        },
        out: { geo: "geo" },
        run(x) {
            const W = x.wid,
                L = x.len
            switch (x.kind) {
                case "roofrack":
                    return {
                        geo: geo(
                            box("rails", x.c, [W * 0.4, x.roof + 0.08, x.z], [0.05, 0.05, x.rlen], mir("x")),
                            box("feet", x.c, [W * 0.4, x.roof + 0.03, x.z + x.rlen / 2 - 0.08], [0.06, 0.06, 0.1], { ...mir("x"), ...rep(2, [0, 0, -(x.rlen - 0.16)]) }),
                            box("bars", x.c, [0, x.roof + 0.12, x.z + x.rlen / 2 - 0.2], [W * 0.86, 0.04, 0.05], rep(3, [0, 0, -(x.rlen - 0.4) / 2]))
                        ),
                    }
                case "spoiler":
                    return {
                        geo: geo(
                            rbox("wing", x.c, [0, x.belt + 0.22, -L / 2 + 0.18], [W * 0.92, 0.04, 0.26], 0.015, { pitch: -6 }),
                            box("uprights", x.c, [W * 0.35, x.belt + 0.1, -L / 2 + 0.18], [0.04, 0.2, 0.1], mir("x")),
                            box("endplates", x.c, [W * 0.46, x.belt + 0.24, -L / 2 + 0.18], [0.02, 0.12, 0.3], mir("x"))
                        ),
                    }
                case "bullbar":
                    return {
                        geo: geo(
                            pipePath("hoop", x.c, [[-W * 0.32, 0.3, L / 2 + 0.16], [-W * 0.3, x.belt + 0.05, L / 2 + 0.16], [0, x.belt + 0.12, L / 2 + 0.18], [W * 0.3, x.belt + 0.05, L / 2 + 0.16], [W * 0.32, 0.3, L / 2 + 0.16]], 0.03),
                            tube("cross", x.c, [-W * 0.3, x.belt - 0.15, L / 2 + 0.16], [W * 0.3, x.belt - 0.15, L / 2 + 0.16], 0.025),
                            box("lamps", "#fff3c4", [W * 0.18, x.belt + 0.16, L / 2 + 0.17], [0.12, 0.1, 0.06], mir("x"))
                        ),
                    }
                case "ladder":
                    return {
                        geo: geo(
                            box("stiles", x.c, [0.22, (x.roof + 0.3) / 2 + 0.1, -L / 2 - 0.05], [0.04, x.roof - 0.2, 0.04], mir("x")),
                            box("rungs", x.c, [0, 0.4, -L / 2 - 0.05], [0.44, 0.03, 0.03], rep(Math.max(2, Math.floor((x.roof - 0.4) / 0.3)), [0, 0.3, 0]))
                        ),
                    }
                case "lightbar":
                    return {
                        geo: geo(
                            rbox("bar", x.c, [0, x.roof + 0.07, x.z + x.rlen / 2 - 0.15], [W * 0.7, 0.1, 0.14], 0.03),
                            box("leds", "#fff3c4", [-W * 0.3, x.roof + 0.07, x.z + x.rlen / 2 - 0.075], [0.12, 0.06, 0.02], rep(5, [W * 0.15, 0, 0]))
                        ),
                    }
                default:
                    return { geo: geo(tube("towbar", x.c, [0, 0.38, -L / 2 + 0.05], [0, 0.4, -L / 2 - 0.22], 0.03), ball("towball", "#9aa1a8", [0, 0.47, -L / 2 - 0.24], [0.09, 0.09, 0.09])) }
            }
        },
    },
}
