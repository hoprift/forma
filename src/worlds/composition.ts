import { elementBounds, validateWorld } from "./analyze"
import { bakeNav, type Area, type Options } from "./navigation"
import { playtest } from "./playtest"
import { production, produce } from "./production"
import type { World, Vec3 } from "./schema"
import { z } from "zod"

export const layoutSpec = z.object({
    position: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
    seed: z.number().int().default(7),
    span: z.number().min(56).max(160).default(96),
    rows: z.number().int().min(1).max(4).default(2),
    floors: z.number().int().min(1).max(4).default(2),
})

// Use intersecting footprints, not object centres: a large building spans multiple cells.
export function composition(w: World, area: Area, opts: Options = {}) {
    const bounds = elementBounds(w, opts)
    const byId = new Map<string, string>()
    for (const b of w.buildings) byId.set("buildings:" + b.id, b.style ?? b.type)
    for (const b of w.blocks) if (!b.building && b.size[1] > 0.45) byId.set("blocks:" + b.id, b.name || b.material)
    for (const p of w.props) if (!p.room) byId.set("props:" + p.id, p.kit ?? "asset")
    for (const m of w.meshes) byId.set("meshes:" + m.id, m.material)
    for (const m of w.modules) if (!m.building) byId.set("modules:" + m.id, m.kind)
    for (const r of w.rooms) if (!r.building) byId.set("rooms:" + r.id, r.fn)
    const cells = []
    const [dx, dz] = area.size.map((s) => s / 6)
    for (let i = 0; i < 36; i++) {
        const x = area.center[0] + ((i % 6) - 2.5) * dx,
            z = area.center[1] + (Math.floor(i / 6) - 2.5) * dz
        const kinds = new Map<string, number>()
        let height = 0,
            count = 0
        for (const [key, kind] of byId) {
            const b = bounds.get(key)
            if (!b || b.max[0] <= x - dx / 2 || b.min[0] >= x + dx / 2 || b.max[2] <= z - dz / 2 || b.min[2] >= z + dz / 2) continue
            kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
            height = Math.max(height, b.max[1] - b.min[1])
            count++
        }
        cells.push({ x, z, height, count, repeated: count >= 3 && Math.max(...kinds.values()) / count >= 0.75 })
    }
    const empty = cells.filter((c) => !c.count),
        repeated = cells.filter((c) => c.repeated)
    const average = cells.reduce((s, v) => s + v.height, 0) / 36
    const landmark = cells.some((c) => c.height > 4 && c.height > 1.5 * average)
    const hints = [
        ...(empty.length ? ["Check open space near " + [empty[0].x, empty[0].z].map(Math.round).join(", ")] : []),
        ...(repeated.length ? ["Vary repeated objects near " + [repeated[0].x, repeated[0].z].map(Math.round).join(", ")] : []),
        ...(!landmark ? ["Consider a taller landmark"] : []),
    ]
    return { empty: empty.length, repeated: repeated.length, landmark, hints, cells }
}
export function compareLayouts(w: World, spec: z.infer<typeof layoutSpec>, opts: Options = {}) {
    const [x, y, z] = spec.position
    const goal: Vec3 = [x, opts.height?.(x, z) ?? y, z]
    const candidates = ["standard", "close", "offset", "wide"]
        .map((layout, i) => {
            const step = { ...spec, op: "district", theme: "mixed", layout, seed: spec.seed + i }
            const draft = produce(w, production.parse(step), opts)
            const area = draft.navigation!
            const nav = bakeNav(draft, area, opts)
            const { bots, gap } = playtest(draft, nav, goal)
            const coverage = composition(draft, area, opts)
            const exposure = bots.reduce((sum, b) => sum + b.exposure / Math.max(0.01, b.seconds ?? 0), 0) / Math.max(1, bots.length)
            const valid = gap !== null && bots.every((b) => b.seconds !== null) && !validateWorld(draft, opts).errors.length
            const score = valid
                ? Math.max(
                      0,
                      Math.round(100 - gap * 10 - exposure * 35 - coverage.repeated * 0.5 - Math.max(0, coverage.empty - 12) - (coverage.landmark ? 0 : 5))
                  )
                : null
            return { step, score, gap, exposure, empty: coverage.empty, repeated: coverage.repeated, landmark: coverage.landmark }
        })
        .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
    return { candidates, best: candidates.find((c) => c.score !== null)?.step }
}
