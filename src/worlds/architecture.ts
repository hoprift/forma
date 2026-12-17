import { addBuilding, TYPE_PRESETS, prng } from "./generate"
import {
    block,
    building,
    parseWorld,
    usedIds,
    nextId,
    sideLine,
    SIDES,
    type World,
    type Vec3,
    type RoomFunction,
    type Side,
    type Building,
    type Block,
} from "./schema"
export const styles = {
    mediterranean: { wall: "plaster", trim: "stone", accent: "wood", roof: "roof_tile", eave: 0.35 },
    industrial: { wall: "brick", trim: "concrete", accent: "steel_dark", roof: "metal", eave: 0.2 },
    modern: { wall: "concrete", trim: "plaster", accent: "metal", roof: "concrete", eave: 0.45 },
    japanese: { wall: "plaster", trim: "wood_dark", accent: "wood_dark", roof: "roof_slate", eave: 0.8 },
}
type Plan = {
    position: Vec3
    width: number
    depth: number
    type: Building["type"]
    floors: number
    roof: "flat" | "gable"
    furnish: boolean
    facade: string
    seed: number
    shell: boolean
    style?: keyof typeof styles
    program?: RoomFunction[][]
}
export function architecture(input: World, a: Plan) {
    const [x, y, z] = a.position
    const style = a.style ?? (a.shell ? "modern" : undefined)
    const palette = styles[style ?? "modern"]
    const rng = prng(a.seed)
    const program =
        a.program ??
        (style
            ? Array.from({ length: a.floors }, (_, level) => {
                  const defaults = TYPE_PRESETS[a.type].program
                  const rooms = [...defaults[Math.min(level, defaults.length - 1)]]
                  if (rooms.length > 1 && level > 0) rooms.push(...rooms.splice(0, Math.floor(rng() * rooms.length)))
                  return rooms
              })
            : undefined)
    const facade = style && a.facade === "facade" ? palette.wall : a.facade
    const roof = { type: a.roof, ...(style ? { material: palette.roof, overhang: palette.eave } : {}) }
    const min: [number, number] = [x - a.width / 2, z - a.depth / 2]
    const size: [number, number] = [a.width, a.depth]
    let w: World
    if (a.shell) {
        w = structuredClone(input)
        w.buildings.push(
            building.parse({ id: nextId(w, "b"), type: a.type, name: a.type + " exterior", y, min, size, storeys: a.floors, facade, roof })
        )
    } else {
        w = addBuilding(input, {
            type: a.type,
            min,
            y: y + input.settings.slab,
            size,
            storeys: a.floors,
            facade,
            roof,
            program,
            seed: a.seed,
            furnish: a.furnish,
        }).world
    }
    if (!style) return w
    const b = w.buildings.at(-1)!
    Object.assign(b, { style, shell: a.shell, seed: a.seed })
    const ids = usedIds(w),
        top = b.y + b.storeys * b.storeyHeight,
        wall = w.settings.wall / 2
    function part(position: Vec3, size: Vec3, material: string, detail: Block["detail"], solid = false) {
        if (w.blocks.length >= 20000) throw Error("Building detail exceeds world capacity")
        const id = nextId(ids, "arch" + ids.size + "_")
        w.blocks.push(
            block.parse({
                id,
                building: b.id,
                name: style + " " + detail,
                position,
                size,
                material,
                detail,
                level: Math.max(0, Math.min(a.floors - 1, Math.floor((position[1] - b.y + 0.03) / b.storeyHeight))),
                collider: solid ? "auto" : "none",
            })
        )
    }
    if (a.shell) part([x, y, z], [a.width, top - y, a.depth], facade, "shell", true)
    for (const side of SIDES) {
        const n = side === "n" || side === "w" ? -1 : 1,
            axis = side === "n" || side === "s",
            length = axis ? a.width : a.depth
        const along = axis ? x : z
        const edge = (axis ? z : x) + n * ((axis ? a.depth : a.width) / 2 + (a.shell ? 0 : wall))
        const put = (
            u: number,
            h: number,
            offset: number,
            width: number,
            height: number,
            depth: number,
            material: string,
            role: Block["detail"] = "trim",
            solid = false
        ) => {
            const f = edge + n * offset
            part(axis ? [u, h, f] : [f, h, u], axis ? [width, height, depth] : [depth, height, width], material, role, solid)
        }
        put(along, top - 0.12, 0.06, length + 0.16, 0.15, 0.16, palette.accent, "gutter")
        if (side === "w" || side === "e") put(along - length / 2 + 0.24, y, 0.06, 0.09, top - y, 0.12, "metal", "gutter")
        for (let l = 1; l < a.floors; l++)
            put(along, b.y + l * b.storeyHeight - 0.14, 0.065, length, 0.14, style === "japanese" ? 0.53 : 0.15, palette.trim)
        for (const u of [along - length / 2 + 0.06, along + length / 2 - 0.06]) put(u, y, 0.035, 0.16, top - y, 0.09, palette.trim)
        let previous = -Infinity
        function windowAt(u: number, sill: number, width: number, h: number, level: number) {
            const trim = palette.trim,
                accent = palette.accent
            if (a.shell) put(u, sill, 0.035, width, h, 0.06, "glass", "window")
            for (const s of [-1, 1]) put(u + s * (width / 2 + 0.04), sill, 0.06, 0.08, h, 0.13, trim)
            put(u, sill - 0.08, 0.09, width + 0.26, 0.08, 0.23, trim)
            put(u, sill + h, 0.07, width + 0.2, 0.09, 0.16, accent)
            if (style === "mediterranean") {
                for (const s of [-1, 1]) put(u + s * (width / 2 + 0.19), sill, 0.035, 0.19, h, 0.06, accent)
            } else if (style === "industrial" || style === "japanese") {
                put(u, sill, 0.055, 0.045, h, 0.05, accent)
                put(u, sill + h * 0.52, 0.06, width, 0.045, 0.055, accent)
                if (style === "japanese") put(u, sill + h + 0.1, 0.23, width + 0.35, 0.085, 0.52, palette.roof)
            }
            if (level > 0 && side === "s" && Math.abs(u - previous) > width + 1 && (style === "modern" || rng() > 0.35)) {
                const base = b.y + level * b.storeyHeight
                const span = width + 0.65
                put(u, base - 0.12, 0.52, span, 0.12, 1.08, trim, "balcony", true)
                put(u, base + 1, 1, span, 0.07, 0.07, accent, "balcony")
                for (let i = 0; i <= 6; i++) put(u + (i / 6 - 0.5) * (span - 0.06), base, 1, 0.04, 1, 0.04, accent, "balcony")
                for (const d of [-1, 1]) put(u + (d * (span - 0.06)) / 2, base + 1, 0.5, 0.055, 0.07, 1, accent, "balcony")
                previous = u
            }
        }
        if (a.shell) {
            const cols = Math.max(1, Math.floor(length / (style === "modern" ? 3.7 : 2.9)))
            for (let l = 0; l < a.floors; l++)
                for (let i = 0; i < cols; i++)
                    windowAt(
                        along + length * ((i + 0.5) / cols - 0.5),
                        y + l * b.storeyHeight + 0.86,
                        Math.min((length / cols) * 0.62, style === "modern" ? 2.45 : 1.55),
                        1.46,
                        l
                    )
        } else
            for (const r of w.rooms.filter((r) => r.building === b.id)) {
                const line = sideLine(r, side as Side)
                if (Math.abs(line.fixed - (edge - n * wall)) > 0.01) continue
                for (const o of r.openings)
                    if (o.side === side && o.kind === "window") windowAt(line.a + o.at, r.y + o.sill, o.width, o.height, r.level)
            }
    }
    return parseWorld(w)
}
