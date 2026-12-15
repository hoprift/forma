import type { NodeDef, Inputs, Pt, Socket } from "../kit"
import { v5 } from "../kit"
import { generateHeights, presetGen } from "../../terrain/generate"
import { gridOf, PRESETS } from "../../terrain/schema"
import { TerrainData } from "../../../forma-terrain.js"

// Bounded local field for prop generators. No implicit reads of the open world.
const inputs: Record<string, Socket> = {
    preset: { t: "enum", opts: PRESETS.filter((x) => x !== "image"), d: "rolling_hills" },
    size: { t: "num", d: 32, min: 8, max: 512 },
    relief: { t: "num", d: 3, min: 0, max: 100 },
    scale: { t: "num", d: 18, min: 4, max: 512 },
    seed: { t: "int", d: 1, min: 0, max: 2147483646 },
}
function field(x: Inputs) {
    const terrain = { size: [x.size, x.size] as [number, number], cell: x.size / 64, min: -500, max: 500 }
    const grid = gridOf(terrain)
    const gen = presetGen(x.preset, { seed: x.seed, relief: x.relief, scale: x.scale })
    gen.erosion.thermal = gen.erosion.hydraulic = 0
    return new TerrainData({ ...grid, heights: generateHeights(gen, grid, terrain) })
}
export const terrainNodes: Record<string, NodeDef> = {
    terrain_sample: {
        cat: "math",
        label: "Gelände abfragen",
        doc: "Höhe, Neigung in Grad und Normale am lokalen XZ-Punkt im Generatorfeld ohne Erosion.",
        in: { ...inputs, at: { t: "vec", d: [0, 0, 0] } },
        out: { height: "num", slope: "num", normal: "vec" },
        run(x) {
            const f = field(x)
            const [u, , v] = x.at
            return { height: f.heightAt(u, v), slope: f.slopeAt(u, v), normal: v5(f.normalAt(u, v)) }
        },
    },
    terrain_project: {
        cat: "points",
        label: "Punkte auf Gelände",
        doc: "Setzt Punkte im lokalen Generatorfeld auf die Oberfläche. Y bleibt als Abstand erhalten. Entfernt Punkte außerhalb der Fläche oder über maxSlope.",
        in: { ...inputs, pts: { t: "pts" }, maxSlope: { t: "num", min: 0, max: 90, d: 90 } },
        out: { pts: "pts" },
        run(x) {
            const f = field(x)
            return {
                pts: (x.pts as Pt[]).flatMap((p) => {
                    const [a, b, c] = p.at
                    return f.inside(a, c) && f.slopeAt(a, c) <= x.maxSlope ? [{ ...p, at: v5([a, b + f.heightAt(a, c), c]) }] : []
                }),
            }
        },
    },
}
