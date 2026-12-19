import fs from "node:fs"
import type { z } from "zod"
import { layoutSchema } from "./world"
import { approved } from "./catalog"

type Layout = z.infer<typeof layoutSchema>

// Bounded commands until Studio connects its language model. Geometry stays in Forma.
export function worldPrompt(text: string, previous?: Layout | null): Layout {
    const desert = /copper bend|wüst|wuest|desert|oase|oasis/i.test(text)
    const snow = /frostpine|bergpass|snow|schnee|alpine|mountain pass/i.test(text)
    if (!previous && !desert && !snow && !/welt|world|karte|map/i.test(text)) throw Error("Unknown world")
    const l: Layout = previous
        ? structuredClone(previous)
        : desert || snow
          ? JSON.parse(fs.readFileSync(new URL(desert ? "./copper-bend.json" : "./frostpine.json", import.meta.url), "utf8"))
          : { name: "Meadow", ground: "Grass", road: false, markers: [-23, -13, 1, 20].map((x) => ({ x, z: 0 })), items: [] }
    const size = /(\d{2,3})\s*(?:x|×|mal|by)\s*(\d{2,3})/i.exec(text)
    if (size) {
        l.width = +size[1]
        l.depth = +size[2]
    }
    const w = (l.width ?? 60) / 2,
        d = (l.depth ?? 36) / 2
    const n = /(\d+|zwei|drei|vier|fünf|two|three|four|five)\s+(?:tore?|ziele?|zielmarker|goals?|gates?)/i.exec(text)?.[1]?.toLowerCase()
    const counts: Record<string, number> = { zwei: 2, drei: 3, vier: 4, fünf: 5, two: 2, three: 3, four: 4, five: 5 }
    const count = n ? (counts[n] ?? Number(n)) : 0
    if (n && (count < 1 || count > 12)) throw Error("Invalid goal count")
    const target = /gewinn|sieg|reichen|genügen|to win|enough/i.test(text)
    if ((n && !target && count !== l.markers.length - 1) || size) {
        const gates = !target && count ? count : l.markers.length - 1
        l.markers = Array.from({ length: gates + 1 }, (_, i) => ({ x: Math.round((w - 4) * ((2 * i) / gates - 1)), z: 0 }))
        delete l.target
    }
    if (n && target) l.target = count
    if (/beliebig|freie[rn]? reihenfolge|any order|unordered/i.test(text)) l.ordered = false
    else if (/feste[rn]? reihenfolge|der reihe nach|in order/i.test(text)) l.ordered = true
    if (/ohne (wasser|see)|remove (the )?(lake|water)/i.test(text)) delete l.water
    else if (/\b(see|lake|wasser|water)\b/i.test(text)) {
        l.water = -1
        if (!l.strokes?.some((s) => s.height < 0)) (l.strokes ??= []).push({ x: 0, z: -d * 0.6, radius: Math.min(8, d * 0.5), height: -4 })
    }
    if (/hügel|huegel|hill/i.test(text)) (l.strokes ??= []).push({ x: w * 0.6, z: d * 0.6, radius: Math.min(9, d * 0.45), height: 5 })
    if (/ohne straße|ohne strasse|no road/i.test(text)) l.road = false
    else if (/straße|strasse|\broad\b/i.test(text) && !l.paths?.some((p) => p.kind === "asphalt")) l.road = true
    if (/fußweg|fussweg|footpath/i.test(text) && !l.paths?.some((p) => p.kind === "footpath"))
        (l.paths ??= []).push({
            kind: "footpath",
            width: 2,
            points: [
                { x: -w * 0.8, z: d * 0.55 },
                { x: 0, z: d * 0.35 },
                { x: w * 0.75, z: d * 0.6 },
            ],
        })
    const named = /(?:asset|modell|prop)\s+["„“]([^"”“]+)["”“]/i.exec(text)?.[1]
    if (named) {
        const hits = approved().filter((e) => e.name.toLowerCase() === named.toLowerCase())
        if (hits.length !== 1) throw Error("Model unavailable or ambiguous")
        const { id, revision, name } = hits[0]
        l.items.push({ kind: "asset", asset: { id, revision, name }, x: 0, z: Math.min(d - 2, 7), angle: 0, scale: 1, solid: true })
    }
    if (/\b(bank|bench)\b/i.test(text)) {
        if (/entfern|remove/i.test(text)) l.items = l.items.filter((p) => p.kind !== "bench")
        else
            l.items.push({
                kind: "bench",
                x: 0,
                z: Math.min(10, d - 2),
                angle: /45/.test(text) ? 45 : 0,
                scale: /1[,.]1/.test(text) ? 1.1 : 1,
                solid: !/ohne kollision|no collision/i.test(text),
            })
    }
    if (/gras|grass/i.test(text)) l.ground = "Grass"
    if (/sand/i.test(text)) l.ground = "Sand"
    if (/schnee|snow/i.test(text)) l.ground = "Snow"
    const result = layoutSchema.parse(l)
    if (previous && JSON.stringify(result) === JSON.stringify(layoutSchema.parse(previous))) throw Error("No recognized world change")
    return result
}
