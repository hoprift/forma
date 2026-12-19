import { z } from "zod"
import type { studioProps } from "../library/studio-props"
import { TerrainState } from "../terrain/compose"
import { terrainSchema } from "../terrain/schema"
import { TileStore, TileEditor, newF32 } from "../terrain/tiles"
import { emptyWorld, parseWorld } from "../worlds/schema"

const point = z.strictObject({ x: z.number().min(-58).max(58), z: z.number().min(-46).max(46) })
const item = point.extend({
    kind: z.enum([
        "fir",
        "oak",
        "sakura",
        "palm",
        "house",
        "stall",
        "bench",
        "lamp",
        "crate",
        "fence",
        "pot",
        "rail",
        "stand",
        "umbrella",
        "fountain",
        "wall",
        "asset",
    ]),
    asset: z.strictObject({ id: z.uuid(), revision: z.int().positive(), name: z.string().min(1).max(160) }).optional(),
    angle: z.int().min(0).max(359),
    scale: z.number().min(0.3).max(2),
    solid: z.boolean(),
})
export const layoutSchema = z
    .strictObject({
        name: z.string().trim().min(1).max(48),
        ground: z.enum(["Snow", "Grass", "Sand"]),
        road: z.boolean(),
        markers: z.array(point).min(2).max(13),
        width: z.int().min(24).max(120).optional(),
        depth: z.int().min(20).max(96).optional(),
        strokes: z
            .array(point.extend({ radius: z.number().min(1).max(22), height: z.number().min(-10).max(10) }))
            .max(128)
            .optional(),
        water: z.number().min(-8).max(6).optional(),
        paths: z
            .array(
                z.strictObject({
                    kind: z.enum(["asphalt", "dirt", "footpath", "cobble"]),
                    width: z.number().min(1).max(10),
                    points: z.array(point).min(2).max(64),
                })
            )
            .max(12)
            .optional(),
        ordered: z.boolean().optional(),
        target: z.int().min(1).max(12).optional(),
        items: z.array(item).max(96),
    })
    .refine(
        (l) =>
            l.items.every((i) => (i.kind === "asset") === !!i.asset) &&
            (!l.target || l.target < l.markers.length) &&
            [...l.items, ...l.markers, ...(l.strokes ?? []), ...(l.paths ?? []).flatMap((p) => p.points)].every(
                (p) => Math.abs(p.x) <= (l.width ?? 60) / 2 - 2 && Math.abs(p.z) <= (l.depth ?? 36) / 2 - 2
            ) &&
            (l.paths ?? []).every((p) => p.points.every((a, i) => !i || Math.hypot(a.x - p.points[i - 1].x, a.z - p.points[i - 1].z) >= 0.5))
    )
    .refine(
        ({ markers }) => markers.every((m, i) => markers.slice(0, i).every((p) => Math.hypot(m.x - p.x, m.z - p.z) >= 4)),
        "Space markers at least 4 m apart"
    )

type Project = ReturnType<ReturnType<typeof studioProps>>
const id = "studio"
function valley(l: z.infer<typeof layoutSchema>) {
    const w = (l.width ?? 60) / 2,
        h = (l.depth ?? 36) / 2
    const sx = Math.max(48, Math.ceil((w + 10) / 16) * 16),
        sz = Math.max(48, Math.ceil((h + 10) / 16) * 16)
    const store = new TileStore()
    const editor = new TileEditor(store, {}, newF32)
    for (let z = -sz; z <= sz; z++)
        for (let x = -sx; x <= sx; x++) {
            const d = Math.max(0, Math.abs(x) - w, Math.abs(z) - h)
            let y = Math.min(d, 12) * (0.59 + 0.22 * Math.sin(x * 0.43 + z * 0.13) + 0.18 * Math.cos(z * 0.39 - x * 0.21))
            for (const b of l.strokes ?? []) y += b.height * Math.max(0, 1 - ((x - b.x) ** 2 + (z - b.z) ** 2) / b.radius ** 2) ** 2
            if (y) editor.set(x, z, Math.max(-12, Math.min(18, y)))
        }
    const terrain = terrainSchema.parse({
        size: [sx * 2, sz * 2],
        roads: [
            ...(l.paths ?? []),
            ...(l.road && l.strokes?.length
                ? [
                      {
                          kind: "asphalt",
                          width: 7,
                          points: [
                              { x: -w + 0.5, z: 0 },
                              { x: w - 0.5, z: 0 },
                          ],
                      },
                  ]
                : []),
        ].map((p, i) => ({
            id: "path" + i,
            kind: p.kind,
            width: p.width,
            points: p.points.map((q) => [q.x, q.z]),
            curve: "linear",
            conform: false,
            smooth: 0,
            offset: 0.08,
        })),
        water: l.water === undefined ? undefined : { sea: { enabled: true, level: l.water } },
        cell: 1,
        chunk: 32,
        seed: 42,
        layers: [
            { id: "ridge", kind: "sculpt", name: "Valley rim", tiles: editor.commit() },
            ...(l.paths?.length || l.strokes?.length ? [{ id: "roads", kind: "roads", name: "Routes" }] : []),
        ],
    })
    return { terrain, store, blobs: new Map(store.takeNew().map((h) => [h, store.bytes(h)])) }
}

export async function saveLayout(project: Project, layout: z.infer<typeof layoutSchema>, base: number) {
    const { name, items, markers, road } = layoutSchema.parse(layout)
    const { terrain, store, blobs } = valley(layout)
    const w = (layout.width ?? 60) / 2,
        h = (layout.depth ?? 36) / 2
    const state = new TerrainState(store)
    state.update(parseWorld({ ...emptyWorld(name, id), terrain }))
    const y = (x: number, z: number) => state.data.heightAt(x, z)
    if (layout.water !== undefined && markers.some((m) => y(m.x, m.z) < layout.water!)) throw Error("Underwater marker")
    const blocks: unknown[] = []
    if (road && !layout.strokes?.length) {
        blocks.push({ id: "road", position: [0, 0.01, 0], size: [2 * w - 1, 0.03, 7], color: "#465368", collider: "none" })
        for (const z of [-3.35, 3.35])
            blocks.push({ id: z > 0 ? "left" : "right", position: [0, 0.03, z], size: [2 * w - 1, 0.02, 0.14], color: "#fff5d8", collider: "none" })
        for (let i = 0; i < Math.floor(w / 2); i++)
            blocks.push({ id: "dash" + i, position: [i * 4 - w + 2, 0.03, 0], size: [2, 0.02, 0.14], color: "#ffd35e", collider: "none" })
    }
    const props: unknown[] = []
    items.forEach(({ kind, x, z, scale, angle, solid, asset }, i) => {
        const transform = { id: "object" + i, yaw: (angle * Math.PI) / 180, collider: solid ? "auto" : "none" }
        if (kind === "wall")
            blocks.push({ ...transform, position: [x, y(x, z) + 0.6 * scale, z], size: [4 * scale, 1.2 * scale, 0.55 * scale], color: "#a86747" })
        else
            props.push({
                ...transform,
                position: [x, y(x, z), z],
                scale,
                ref: asset ? { asset: asset.id, mode: "pinned", revision: asset.revision } : { asset: kind, mode: "latest" },
            })
    })
    const world = parseWorld({
        ...emptyWorld(name, id),
        blocks,
        props,
        materials: { valley: { color: { Snow: "#d6e8f4", Grass: "#91bf60", Sand: "#f3c477" }[layout.ground] } },
        colliders: [-1, 1].flatMap((s) => [
            { id: s < 0 ? "north" : "south", position: [0, 1, s * h], size: [2 * w, 2, 0.25] },
            { id: s < 0 ? "west" : "east", position: [s * w, 1, 0], size: [0.25, 2, 2 * h] },
        ]),
        markers: markers.map(({ x, z }, i) => ({
            id: i ? "gate" + i : "start",
            kind: i ? "goal" : "spawn",
            position: [x, y(x, z), z],
            yaw: i ? 0 : Math.PI / 2,
            ...(i ? { size: [3, 3, 6.6] } : {}),
        })),
    })
    return (await project.saveTerrainWorld(world, base, terrain, blobs)).world.revision
}
