import * as T from "three"
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js"
import type { Asset, Kind } from "./catalog"
export const styles = {
    Riviera: ["#e55f39", "#ffdfa0", "#267b74"],
    Alpine: ["#3c6591", "#e4f6ff", "#534a4a"],
    Safari: ["#c27636", "#f6d495", "#596738"],
    Neon: ["#ff3987", "#71f4ec", "#393065"],
}
export const materials = {
    Oak: "#b27948",
    Cedar: "#905036",
    Iron: "#344453",
    Brass: "#dc9b41",
    Limestone: "#ead5ab",
    Terracotta: "#bf5537",
    Pine: "#277154",
    Sea: "#298fa3",
}
export const sources: Partial<Record<Kind, string>> = {
    palm: "vegetation.js · palm",
    oak: "vegetation.js · broadleaf",
    fir: "vegetation.js · fir",
    sakura: "vegetation.js · broadleaf",
    lamp: "sole-streets.js · lamp",
    umbrella: "sole-streets.js · parasol",
    bench: "sole-streets.js · bench",
    fountain: "sole-streets.js · tier",
    house: "sole.js · villa",
    stall: "districts/safari-village.js · market",
    stand: "events.js · bleachers",
    rail: "track.js · strip",
}
const tags: Partial<Record<Kind, string>> = {
    palm: "palme strand beach tropic baum",
    oak: "laubbaum baum baume wald",
    fir: "baum tanne wald alpine",
    sakura: "baum kirschbaum japan",
    lamp: "laterne licht leuchte lichtmast",
    bench: "parkbank bank sitz holz wood seat",
    stall: "markt obst marktstand shop fruit",
    umbrella: "sonnenschirm strand cafe",
    house: "haus villa gebaude balkon fenster",
    rail: "leitplanke zaun barriere guardrail road",
    stand: "tribune stadion publikum fans crowd",
    fountain: "brunnen wasser wasserfontane water",
    pot: "topf pflanze blumenkubel",
    fence: "zaun holz",
    crate: "kiste obst apple",
    promenade: "promenade strand hafen",
}
function normalize(s: string) {
    return s
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
}
export function match(a: Asset, q: string, extra = "") {
    const words = normalize([extra, a.kind, a.name, a.style, tags[a.kind], sources[a.kind], ...(a.parts?.map((p) => p.type) ?? [])].join(" ")).split(/\W+/)
    return normalize(q)
        .trim()
        .split(/\s+/)
        .every((t) =>
            words.some(
                (w) =>
                    w.includes(t) ||
                    (t.length > 4 &&
                        Math.abs(t.length - w.length) <= 1 &&
                        Array.from(t).some(
                            (_, i) =>
                                t.slice(0, i) === w.slice(0, i) &&
                                (t.slice(i + 1) === w.slice(i + 1) || t.slice(i + 1) === w.slice(i) || t.slice(i) === w.slice(i + 1))
                        ))
            )
        )
}
export function pipe(points: T.Vector3[], r: number) {
    return new T.TubeGeometry(new T.CatmullRomCurve3(points), Math.max(4, points.length * 3), r, 6, false)
}
export function custom(p: NonNullable<Asset["parts"]>[number]) {
    const [w, h, d] = p.size ?? [1, 1, 1],
        r = p.radius ?? 0.08
    // Radius is clamped to half the shortest side so the rounded box cannot fold over itself.
    if (p.type === "bevel") return new RoundedBoxGeometry(w, h, d, p.segments ?? 2, Math.min(w / 2, h / 2, d / 2, r))
    if (p.type === "pipe" || p.type === "link") {
        const path = (
            p.path ??
            (p.type === "link"
                ? [
                      [0, 0, 0],
                      [1, 1, 0],
                  ]
                : [
                      [0, 0, 0],
                      [0, 1, 0],
                      [1, 1, 0],
                  ])
        ).map((t) => new T.Vector3(...t))
        return pipe(path, r).scale(w, h, d)
    }
    const pts = (
        p.profile ??
        (p.type === "lathe"
            ? [
                  [0.3, 0],
                  [0.5, 0.4],
                  [0.2, 1],
              ]
            : [
                  [-0.5, 0],
                  [0, 1],
                  [0.5, 0],
              ])
    ).map(([x, y]) => new T.Vector2(x, y))
    if (p.type === "lathe") return new T.LatheGeometry(pts, 18).scale(w, h, d)
    return new T.ExtrudeGeometry(new T.Shape(pts), { depth: 1, bevelEnabled: false }).scale(w, h, d)
}
