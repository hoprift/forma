/**
 * New terrains and preset application, shared by the editor and the terrain ops.
 *
 * Default layer stack (bottom to top):
 *   base (generate) · mountains (shapes) · sculpt · details (shapes) · roads · foundations · water · paint
 * Height layers added later are inserted below the roads layer, so roads and foundations always grade the final
 * landscape.
 */
import { defaultCell, terrainSchema, type Gen, type Layer, type LayerKind, type Preset, type Terrain } from "./schema"
import { PRESET_DEFS, presetGen } from "./generate"
import { BUILTIN_BIOMES, biomeLayers } from "./foliage"

export type NewTerrain = {
    size?: number | [number, number]
    cell?: number
    min?: number
    max?: number
    seed?: number
    style?: Terrain["style"]
    chunk?: Terrain["chunk"]
    origin?: [number, number]
    preset?: Preset
    gen?: Partial<Gen>
    /** Sea level; null switches the sea off; undefined takes the preset's. */
    sea?: number | null
    /** Add the preset's material rules (default true). */
    auto?: boolean
    /** Add the preset's biome vegetation (default false). */
    biome?: boolean
}
export const LAYER_NAMES: Record<string, string> = {
    base: "Base Terrain",
    mountains: "Mountains & Hills",
    sculpt: "Sculpting",
    details: "Surface Details",
    roads: "Roads",
    foundations: "Building Foundations",
    water: "Water",
    paint: "Material Painting",
    erosion: "Erosion",
}
const L = (id: string, kind: LayerKind, extra: Partial<Layer> = {}): Layer => ({ id, name: LAYER_NAMES[id] ?? id, kind, visible: true, locked: false, opacity: 1, ...extra })

export function newTerrain(o: NewTerrain = {}): Terrain {
    const size: [number, number] = Array.isArray(o.size) ? o.size : [o.size ?? 512, o.size ?? 512]
    const preset = o.preset ?? "flat"
    const g = presetGen(preset, { seed: o.seed ?? 1, ...(o.gen ?? {}) })
    const t = terrainSchema.parse({
        size,
        cell: o.cell ?? defaultCell(Math.max(size[0], size[1])),
        ...(o.origin ? { origin: o.origin } : {}),
        min: o.min ?? -100,
        max: o.max ?? Math.max(500, Math.ceil((g.base + g.relief * 1.5) / 100) * 100),
        seed: o.seed ?? 1,
        style: o.style ?? "lowpoly",
        chunk: o.chunk ?? 64,
        layers: [
            L("base", "generate", { gen: g }),
            L("mountains", "shapes", { shapes: [] }),
            L("sculpt", "sculpt"),
            L("details", "shapes", { shapes: [] }),
            L("roads", "roads"),
            L("foundations", "foundations"),
            L("water", "water"),
            L("paint", "paint"),
        ],
    })
    return applyPreset(t, preset, { gen: o.gen, seed: o.seed, sea: o.sea, auto: o.auto, biome: o.biome })
}

/** Set the base generator to a preset (keeps sculpting, shapes, roads...). */
export function applyPreset(t: Terrain, preset: Preset, o: { gen?: Partial<Gen>; seed?: number; sea?: number | null; auto?: boolean; biome?: boolean; layer?: string } = {}): Terrain {
    const d = PRESET_DEFS[preset]
    const target = o.layer ?? t.layers.find((l) => l.kind === "generate")?.id
    const g = presetGen(preset, { seed: o.seed ?? t.seed, ...(o.gen ?? {}) })
    let layers = t.layers
    if (target && layers.some((l) => l.id === target)) layers = layers.map((l) => (l.id === target ? { ...l, gen: { ...g, tiles: preset === "image" ? l.gen?.tiles : undefined } } : l))
    else layers = insertLayer(layers, L(target ?? "base", "generate", { gen: g }), 0)
    const sea = o.sea === undefined ? d.sea : o.sea
    const next: Terrain = {
        ...t,
        layers,
        seed: o.seed ?? t.seed,
        max: Math.max(t.max, Math.ceil((g.base + g.relief * 1.5) / 100) * 100),
        auto: o.auto === false ? t.auto : d.auto,
        water: sea === undefined ? t.water : { ...t.water, sea: { enabled: sea !== null, level: sea ?? t.water.sea.level } },
    }
    if (o.biome && d.biome) {
        const b = BUILTIN_BIOMES.find((x) => x.id === d.biome)
        if (b) next.foliage = [...next.foliage.filter((f) => !f.id.startsWith(b.id.slice(0, 3) + "_")), ...biomeLayers(b, b.id.slice(0, 3) + "_")]
    }
    return terrainSchema.parse(next)
}

/** Insert a layer: height layers go below the roads layer unless an index is given. */
export function insertLayer(layers: Layer[], l: Layer, index?: number): Layer[] {
    const out = [...layers]
    let at = index
    if (at === undefined) {
        const roads = out.findIndex((x) => x.kind === "roads")
        at = l.kind === "paint" || roads < 0 ? out.length : roads
    }
    out.splice(Math.max(0, Math.min(out.length, at)), 0, l)
    return out
}
/** Next free ID with a prefix (r1, r2 ...). */
export function nextTid(used: Iterable<string>, prefix: string) {
    const set = new Set(used)
    for (let i = 1; ; i++) if (!set.has(prefix + i)) return prefix + i
}
