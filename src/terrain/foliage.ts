/**
 * Vegetation and biomes. A foliage layer is a rule (assets with weights, density, minimum distance, filters,
 * exclusions, area, painted stamps, per-instance edits); its instances are derived deterministically from the seed
 * and the terrain. Every candidate belongs to a grid cell of minDistance size and wins against neighbouring
 * candidates by a hash priority, so the result of a cell never depends on the region that is evaluated: the editor,
 * the ops and the export all produce the same instances, and a brush stamp only changes instances under it.
 */
import { hashSeed, pickWeighted, prng } from "../scenes/placement"
import { polyDistance } from "./compose"
import { rasterRoad } from "./roads"
import { band } from "./compose"
import { tiltEuler, tiltFor } from "./placement"
import type { TerrainState } from "./compose"
import type { Rect } from "./shapes"
import { parseScene, SCENE_FORMAT, type AssetRef, type Scene } from "../scenes/schema"
import type { Biome, FoliageLayer, Terrain } from "./schema"
import type { World } from "../worlds/schema"

export type FoliageInstance = { key: string; layer: string; ref: AssetRef; position: [number, number, number]; rotation: [number, number, number]; scale: number; tint: number }

/** Built-in biomes (library assets, approved revisions where available; preset kinds as fallback). */
const ref = (asset: string): AssetRef => ({ asset, mode: "latest" })
export const BUILTIN_BIOMES: Biome[] = [
    {
        id: "mediterranean",
        name: "Mediterranean",
        layers: [
            {
                name: "Cypresses",
                visible: true,
                assets: [
                    { ref: ref("7fe06ed5-d83e-4716-8eed-1605d0db4dd8"), weight: 2, scale: [1.7, 2.4] },
                    { ref: ref("4f4b8334-200d-4f80-8921-1b13aa6215a8"), weight: 1, scale: [0.75, 1.05] },
                ],
                density: 0.25,
                minDistance: 7,
                seed: 11,
                slope: [0, 22],
                materials: ["dry_grass", "grass", "dirt"],
                avoid: { roads: 3, buildings: 3, water: 2 },
                align: 0,
                sink: 0.1,
                rotation: Math.PI,
                maxCount: 4000,
            },
            {
                name: "Agaves and shrubs",
                visible: true,
                assets: [
                    { ref: ref("f73cd7e2-54cc-4752-9d00-8baf575a32ec"), weight: 2, scale: [0.4, 0.65] },
                    { ref: ref("cfb123dc-833a-4d27-97f6-666fa3a45bf1"), weight: 2, scale: [0.3, 0.5] },
                    { ref: ref("6968503f-fb35-42ab-847b-80c670a6585e"), weight: 1, scale: [0.35, 0.55] },
                ],
                density: 0.9,
                minDistance: 3.5,
                seed: 12,
                slope: [0, 30],
                materials: ["dry_grass", "grass", "gravel", "dirt"],
                avoid: { roads: 1.5, buildings: 2, water: 1 },
                align: 0.3,
                sink: 0.05,
                rotation: Math.PI,
                maxCount: 12000,
            },
            {
                name: "Rocks",
                visible: true,
                assets: [
                    { ref: ref("198721aa-8bb9-498e-8df7-8a3a2341cf57"), weight: 2, scale: [0.25, 0.6] },
                    { ref: ref("76e551ed-9a6f-4970-a6e5-4f8e9ed1596a"), weight: 1, scale: [0.35, 0.7] },
                ],
                density: 0.35,
                minDistance: 5,
                seed: 13,
                slope: [12, 70],
                avoid: { roads: 1, buildings: 2, water: 0 },
                align: 0.8,
                sink: 0.25,
                rotation: Math.PI,
                maxCount: 5000,
            },
            {
                name: "Dry grass",
                visible: true,
                assets: [{ ref: ref("124c0c1f-095b-4ba7-ac34-5daaa7c30b30"), weight: 1, scale: [0.22, 0.38] }],
                density: 2.2,
                minDistance: 2,
                seed: 14,
                slope: [0, 25],
                materials: ["dry_grass", "grass"],
                avoid: { roads: 1, buildings: 1.5, water: 0.5 },
                align: 0.6,
                sink: 0.02,
                rotation: Math.PI,
                maxCount: 20000,
            },
        ],
    },
    {
        id: "forest",
        name: "Temperate forest",
        layers: [
            {
                name: "Oaks",
                visible: true,
                assets: [
                    { ref: ref("cc6af78b-c51d-4d1b-8e06-e7039b34722f"), weight: 2, scale: [1.5, 2.3] },
                    { ref: ref("d50fdd07-24ce-4110-8860-7e54e9bf8f35"), weight: 1, scale: [0.8, 1.15] },
                ],
                density: 0.7,
                minDistance: 5,
                seed: 21,
                slope: [0, 30],
                avoid: { roads: 2, buildings: 3, water: 1 },
                align: 0,
                sink: 0.1,
                rotation: Math.PI,
                maxCount: 15000,
            },
            {
                name: "Bushes",
                visible: true,
                assets: [{ ref: ref("cfb123dc-833a-4d27-97f6-666fa3a45bf1"), weight: 1, scale: [0.3, 0.5] }],
                density: 0.8,
                minDistance: 3,
                seed: 22,
                slope: [0, 35],
                avoid: { roads: 1, buildings: 2, water: 1 },
                align: 0.3,
                sink: 0.05,
                rotation: Math.PI,
                maxCount: 15000,
            },
            {
                name: "Rocks",
                visible: true,
                assets: [{ ref: ref("e95deb9b-6b2c-473a-85eb-7c0ad7371981"), weight: 1, scale: [0.15, 0.3] }],
                density: 0.2,
                minDistance: 6,
                seed: 23,
                slope: [10, 70],
                avoid: { roads: 1, buildings: 2, water: 0 },
                align: 0.8,
                sink: 0.2,
                rotation: Math.PI,
                maxCount: 4000,
            },
        ],
    },
    {
        id: "tropical",
        name: "Tropical",
        layers: [
            {
                name: "Palms",
                visible: true,
                assets: [
                    { ref: ref("fcc7aa54-b795-4805-ad22-ed036fd022fa"), weight: 2, scale: [1, 1.3] },
                    { ref: ref("aa049d3f-7278-4b46-b33a-6b0bcb37d440"), weight: 1, scale: [0.5, 0.7] },
                    { ref: ref("palm"), weight: 1, scale: [0.9, 1.2] },
                ],
                density: 0.5,
                minDistance: 6,
                seed: 31,
                slope: [0, 25],
                avoid: { roads: 2, buildings: 3, water: 1 },
                align: 0.1,
                sink: 0.1,
                rotation: Math.PI,
                maxCount: 8000,
            },
            {
                name: "Shrubs",
                visible: true,
                assets: [
                    { ref: ref("8f3ea42b-2df3-4b8e-9399-b2ca9044f8c5"), weight: 1, scale: [0.3, 0.45] },
                    { ref: ref("6968503f-fb35-42ab-847b-80c670a6585e"), weight: 1, scale: [0.35, 0.55] },
                ],
                density: 1,
                minDistance: 3,
                seed: 32,
                slope: [0, 35],
                avoid: { roads: 1, buildings: 2, water: 0.5 },
                align: 0.3,
                sink: 0.05,
                rotation: Math.PI,
                maxCount: 15000,
            },
        ],
    },
    {
        id: "alpine",
        name: "Alpine",
        layers: [
            {
                name: "Pines",
                visible: true,
                assets: [{ ref: ref("5e41186c-265e-4988-80fd-54f16bcfdb44"), weight: 1, scale: [1.4, 2.3] }],
                density: 0.8,
                minDistance: 4.5,
                seed: 41,
                slope: [0, 32],
                materials: ["grass", "forest_floor", "dirt"],
                avoid: { roads: 2, buildings: 3, water: 1 },
                align: 0,
                sink: 0.15,
                rotation: Math.PI,
                maxCount: 20000,
            },
            {
                name: "Boulders",
                visible: true,
                assets: [{ ref: ref("2476c191-7a46-4f73-9e3b-1cd7b72e1198"), weight: 1, scale: [1, 2.4] }],
                density: 0.2,
                minDistance: 8,
                seed: 42,
                slope: [15, 70],
                avoid: { roads: 1, buildings: 2, water: 0 },
                align: 0.8,
                sink: 0.3,
                rotation: Math.PI,
                maxCount: 4000,
            },
        ],
    },
]
/** Turn a biome into foliage layers for a terrain (new IDs, area = all or a region). */
export function biomeLayers(b: Biome, idPrefix: string, area: FoliageLayer["area"] = { kind: "all" }): FoliageLayer[] {
    return b.layers.map((l, i) => ({ ...l, id: l.id ?? idPrefix + (i + 1), area, stamps: [], edits: {} }) as FoliageLayer)
}
/** Resolve short asset IDs (first 8 hex digits) to full UUIDs from a list of known IDs. */
export function expandShortRefs(layers: FoliageLayer[], ids: string[]) {
    const byShort = new Map<string, string>()
    for (const id of ids) byShort.set(id.slice(0, 8), id)
    for (const l of layers) for (const a of l.assets) if (/^[0-9a-f]{8}$/.test(a.ref.asset) && byShort.has(a.ref.asset)) a.ref = { ...a.ref, asset: byShort.get(a.ref.asset)! }
    return layers
}

/** Exclusion raster (1 = blocked) for roads, buildings and water at terrain vertex resolution, per avoid distances. */
function exclusionTest(state: TerrainState, world: World, avoid: FoliageLayer["avoid"]) {
    const g = state.grid,
        t = state.terrain
    const blocked = new Uint8Array(g.nx * g.nz)
    const all = { i0: 0, j0: 0, i1: g.nx - 1, j1: g.nz - 1 }
    for (const p of state.roads) {
        const ext = { ...p, blend: avoid.roads + (p.kind === "river" ? avoid.water + 2 : 0) }
        rasterRoad(ext, g.nx, g.origin, g.cell, all, (k, d, _y, half) => {
            if (d <= half + ext.blend) blocked[k] = 1
        })
    }
    const mark = (x0: number, z0: number, x1: number, z1: number) => {
        const w = state.win({ x0, z0, x1, z1 })
        if (!w) return
        for (let j = w.j0; j <= w.j1; j++) blocked.fill(1, j * g.nx + w.i0, j * g.nx + w.i1 + 1)
    }
    for (const block of world.blocks) {
        if ((block.level ?? 0) !== 0) continue
        const [x, , z] = block.position
        const [w, , d] = block.size
        const c = Math.abs(Math.cos(block.yaw)),
            s = Math.abs(Math.sin(block.yaw))
        const dx = (w * c + d * s) / 2,
            dz = (d * c + w * s) / 2
        mark(x - dx, z - dz, x + dx, z + dz)
    }
    for (const b of world.buildings) mark(b.min[0] - avoid.buildings, b.min[1] - avoid.buildings, b.min[0] + b.size[0] + avoid.buildings, b.min[1] + b.size[1] + avoid.buildings)
    for (const r of world.rooms) if (!r.building) mark(r.min[0] - avoid.buildings, r.min[1] - avoid.buildings, r.min[0] + r.size[0] + avoid.buildings, r.min[1] + r.size[1] + avoid.buildings)
    const sea = t.water.sea.enabled ? t.water.sea.level : -Infinity
    return (x: number, z: number) => {
        const i = Math.round((x - g.origin[0]) / g.cell),
            j = Math.round((z - g.origin[1]) / g.cell)
        if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) return true
        if (blocked[j * g.nx + i]) return true
        if (state.data.heightAt(x, z) < sea + avoid.water) return true
        for (const b of t.water.bodies) if (polyDistance(b.points, x, z) < avoid.water) return true
        return state.data.isHole(x, z)
    }
}

function areaRect(l: FoliageLayer, t: Terrain, full: Rect): Rect | undefined {
    const a = l.area
    if (a.kind === "none") return undefined
    if (a.kind === "rect" && a.min && a.max) return { x0: Math.min(a.min[0], a.max[0]), z0: Math.min(a.min[1], a.max[1]), x1: Math.max(a.min[0], a.max[0]), z1: Math.max(a.min[1], a.max[1]) }
    if (a.kind === "circle" && a.center) return { x0: a.center[0] - (a.radius ?? 20), z0: a.center[1] - (a.radius ?? 20), x1: a.center[0] + (a.radius ?? 20), z1: a.center[1] + (a.radius ?? 20) }
    if (a.kind === "region" && a.region) {
        const r = t.regions.find((x) => x.id === a.region)
        if (r?.min && r.max) return { x0: r.min[0], z0: r.min[1], x1: r.max[0], z1: r.max[1] }
        if (r?.center) return { x0: r.center[0] - (r.radius ?? 20), z0: r.center[1] - (r.radius ?? 20), x1: r.center[0] + (r.radius ?? 20), z1: r.center[1] + (r.radius ?? 20) }
        return undefined
    }
    return full
}
function inArea(l: FoliageLayer, t: Terrain, x: number, z: number): boolean {
    const a = l.area
    let inside = false
    if (a.kind === "all") inside = true
    else if (a.kind === "rect" && a.min && a.max)
        inside = x >= Math.min(a.min[0], a.max[0]) && x <= Math.max(a.min[0], a.max[0]) && z >= Math.min(a.min[1], a.max[1]) && z <= Math.max(a.min[1], a.max[1])
    else if (a.kind === "circle" && a.center) inside = Math.hypot(x - a.center[0], z - a.center[1]) <= (a.radius ?? 20)
    else if (a.kind === "region" && a.region) {
        const r = t.regions.find((q) => q.id === a.region)
        if (r?.min && r.max) inside = x >= r.min[0] && x <= r.max[0] && z >= r.min[1] && z <= r.max[1]
        else if (r?.center) inside = Math.hypot(x - r.center[0], z - r.center[1]) <= (r.radius ?? 20)
    }
    for (const s of l.stamps) if (Math.hypot(x - s.center[0], z - s.center[1]) <= s.radius) inside = !s.erase
    return inside
}

/**
 * Instances of all visible foliage layers (or of the given layers), optionally only inside a rectangle.
 * limit caps the total (deterministic order).
 */
export function deriveFoliage(world: World, state: TerrainState, opts: { layers?: string[]; rect?: Rect; limit?: number } = {}): FoliageInstance[] {
    // Layers and regions come from the document (may be newer than the composited state); ground from the state.
    const t = { ...state.terrain, foliage: world.terrain?.foliage ?? state.terrain.foliage, regions: world.terrain?.regions ?? state.terrain.regions }
    const out: FoliageInstance[] = []
    const full = state.fullRect()
    const avoidCache = new Map<string, (x: number, z: number) => boolean>()
    const matIds = t.materials.map((m) => m.id)
    for (const l of t.foliage) {
        if (opts.layers ? !opts.layers.includes(l.id) : !l.visible) continue
        const key = JSON.stringify(l.avoid)
        let blocked = avoidCache.get(key)
        if (!blocked) avoidCache.set(key, (blocked = exclusionTest(state, world, l.avoid)))
        let r = areaRect(l, t, full)
        for (const s of l.stamps)
            if (!s.erase)
                r = r
                    ? { x0: Math.min(r.x0, s.center[0] - s.radius), z0: Math.min(r.z0, s.center[1] - s.radius), x1: Math.max(r.x1, s.center[0] + s.radius), z1: Math.max(r.z1, s.center[1] + s.radius) }
                    : { x0: s.center[0] - s.radius, z0: s.center[1] - s.radius, x1: s.center[0] + s.radius, z1: s.center[1] + s.radius }
        if (!r) continue
        r = { x0: Math.max(r.x0, full.x0), z0: Math.max(r.z0, full.z0), x1: Math.min(r.x1, full.x1), z1: Math.min(r.z1, full.z1) }
        if (opts.rect) r = { x0: Math.max(r.x0, opts.rect.x0), z0: Math.max(r.z0, opts.rect.z0), x1: Math.min(r.x1, opts.rect.x1), z1: Math.min(r.z1, opts.rect.z1) }
        if (r.x1 < r.x0 || r.z1 < r.z0) continue
        const c = l.minDistance
        // Probability that a cell holds a candidate: density per 100 m² times the cell area.
        const p = Math.min(1, (l.density * c * c) / 100)
        const cand = (cx: number, cz: number) => {
            const h = hashSeed(l.seed, cx, cz)
            const rnd = prng(h)
            if (rnd() > p) return undefined
            return { x: (cx + 0.15 + rnd() * 0.7) * c, z: (cz + 0.15 + rnd() * 0.7) * c, prio: h, rnd }
        }
        const ca = Math.floor(r.x0 / c),
            cb = Math.floor(r.x1 / c),
            za = Math.floor(r.z0 / c),
            zb = Math.floor(r.z1 / c)
        let count = 0
        for (let cz = za; cz <= zb && count < l.maxCount; cz++)
            for (let cx = ca; cx <= cb && count < l.maxCount; cx++) {
                const me = cand(cx, cz)
                if (!me) continue
                // Neighbour with a higher priority (smaller hash) too close wins.
                let lose = false
                for (let dz = -1; dz <= 1 && !lose; dz++)
                    for (let dx = -1; dx <= 1 && !lose; dx++) {
                        if (!dx && !dz) continue
                        const o = cand(cx + dx, cz + dz)
                        if (o && o.prio < me.prio && Math.hypot(o.x - me.x, o.z - me.z) < c) lose = true
                    }
                if (lose) continue
                const ekey = cx + "," + cz
                const edit = l.edits[ekey]
                if (edit?.removed) continue
                const x = me.x + (edit?.dx ?? 0),
                    z = me.z + (edit?.dz ?? 0)
                if (!state.data.inside(x, z) || !inArea(l, t, x, z)) continue
                if (blocked(x, z)) continue
                const h = state.data.heightAt(x, z)
                if (l.height && band(h, l.height[0], l.height[1], 0.5) < 0.5) continue
                const n = state.data.normalAt(x, z)
                const slope = (Math.acos(Math.min(1, n[1])) * 180) / Math.PI
                if (l.slope && (slope < l.slope[0] || slope > l.slope[1])) continue
                if (l.materials?.length) {
                    const m = state.data.materialAt(x, z)
                    if (!l.materials.includes(matIds[m.index])) continue
                }
                const rnd = me.rnd
                const a = pickWeighted(l.assets, rnd())
                const s = (a.scale[0] + (a.scale[1] - a.scale[0]) * rnd()) * (edit?.scale ?? 1)
                const yaw = edit?.yaw ?? (rnd() * 2 - 1) * l.rotation
                const tilt = tiltFor(n, yaw, l.align)
                out.push({
                    key: ekey,
                    layer: l.id,
                    ref: a.ref,
                    position: [x, h - l.sink, z],
                    rotation: tiltEuler(yaw, tilt.pitch, tilt.roll),
                    scale: s,
                    tint: 0.88 + rnd() * 0.24,
                })
                count++
            }
        if (opts.limit && out.length >= opts.limit) return out.slice(0, opts.limit)
    }
    return out
}

/**
 * Library props along roads (lamps, posts, bollards ...). spacing in metres along the road, offset measured from the
 * road edge outwards, bothSides mirrors them; placed on the terrain beside the road (on the deck on bridges).
 */
export function roadProps(state: TerrainState): FoliageInstance[] {
    const out: FoliageInstance[] = []
    for (const r of state.terrain.roads) {
        if (!r.props.length) continue
        const p = state.roads.find((x) => x.id === r.id)
        if (!p || p.samples.length < 2) continue
        r.props.forEach((rule, ri) => {
            const rnd = prng(hashSeed("road", r.id, ri, rule.seed))
            let si = 0
            for (let s = rule.spacing / 2, n = 0; s <= p.length; s += rule.spacing, n++) {
                while (si < p.samples.length - 2 && p.samples[si + 1].s < s) si++
                const a = p.samples[si],
                    b = p.samples[si + 1]
                const u = Math.max(0, Math.min(1, (s - a.s) / Math.max(1e-6, b.s - a.s)))
                const x = a.x + (b.x - a.x) * u,
                    z = a.z + (b.z - a.z) * u,
                    w = a.w + (b.w - a.w) * u,
                    y = a.y + (b.y - a.y) * u
                const tx = a.tx,
                    tz = a.tz
                for (const side of rule.bothSides ? [1, -1] : [1]) {
                    const off = (w / 2 + rule.offset) * side
                    const px = x - tz * off,
                        pz = z + tx * off
                    if (!state.data.inside(px, pz)) continue
                    const bridge = a.bridge || b.bridge
                    const h = bridge ? y + p.offset : state.data.heightAt(px, pz)
                    out.push({
                        key: r.id + ":" + ri + ":" + n + (side < 0 ? "b" : ""),
                        layer: "road:" + r.id,
                        ref: rule.ref,
                        position: [px, h, pz],
                        rotation: [0, Math.atan2(tx, tz) + rule.yaw + (side < 0 ? Math.PI : 0), 0],
                        scale: 1,
                        tint: 0.95 + rnd() * 0.1,
                    })
                }
            }
        })
    }
    return out
}

/** Vegetation and road props of a terrain as a forma.scene (instanced rendering, GLB export). */
export function foliageScene(world: World, state: TerrainState, lod: [number, number, number] = [40, 140, 700]): Scene {
    const inst = [...deriveFoliage(world, state), ...roadProps(state)]
    return parseScene({
        format: SCENE_FORMAT,
        id: "terrain_foliage",
        name: "Vegetation",
        rules: { collision: false, groundAlign: false },
        render: { lodDistances: lod, instancing: true },
        instances: inst.map((f) => ({
            id: "f" + f.layer.replace(/[^A-Za-z0-9_-]/g, "_") + "_" + f.key.replace(/[^A-Za-z0-9_-]/g, "_"),
            ref: f.ref,
            position: f.position,
            rotation: f.rotation,
            scale: [f.scale, f.scale, f.scale],
            tint: f.tint,
        })),
    })
}
