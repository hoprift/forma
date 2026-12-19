import { createHash } from "node:crypto"
import { preset } from "../../catalog"
import type { studioProps } from "../library/studio-props"
import { terrainSchema } from "../terrain/schema"
import { TileStore, TileEditor, newF32 } from "../terrain/tiles"
import { emptyWorld, parseWorld, type World } from "../worlds/schema"

type Project = ReturnType<ReturnType<typeof studioProps>>
const id = "marea"
const lampQuery = { query: "Marea Quayside" }
const extraLights = [
    [-1.4, 11],
    [1.4, 11],
    [-1.4, 15],
    [1.4, 15],
]
function lights(asset: string, revision: number, extra: boolean) {
    return (
        extra
            ? extraLights
            : [
                  [-20, -3.9],
                  [-11, 3.9],
                  [-4, -3.9],
                  [5, 3.9],
                  [12, -3.9],
                  [20, 3.9],
              ]
    ).map(([x, z], i) => ({
        id: (extra ? "pier_lamp" : "lamp") + i,
        position: [x, extra ? 0.16 : 0, z],
        scale: 0.76,
        yaw: x < 0 ? 0 : Math.PI,
        ref: { asset, revision, mode: "pinned" },
    }))
}

function coastline() {
    const store = new TileStore()
    const editor = new TileEditor(store, {}, newF32)
    for (let j = -48; j <= 48; j++)
        for (let i = -48; i <= 48; i++) {
            const d = Math.hypot(i / 29, j / 14.5) + 0.026 * Math.cos(i * 0.41 + j * 0.51) + 0.035 * Math.sin(i * 0.27 - j * 0.39)
            if (d > 0.88) editor.set(i, j, -Math.min(4, (d - 0.88) * 10))
        }
    const terrain = terrainSchema.parse({
        size: [96, 96],
        cell: 1,
        chunk: 32,
        seed: 27,
        layers: [{ id: "coast", kind: "sculpt", name: "Marea coast", tiles: editor.commit() }],
        water: { sea: { enabled: true, level: -1.45 } },
    })
    return { terrain, blobs: new Map(store.takeNew().map((h) => [h, store.bytes(h)])) }
}
function village(asset: string, revision: number) {
    const props: unknown[] = [...lights(asset, revision, false)]
    function place(kind: string, x: number, z: number, scale: number, yaw = 0, y = 0) {
        props.push({ id: kind + props.length, position: [x, y, z], yaw, scale, ref: { asset: kind, mode: "latest" } })
    }
    for (const [x, z, s] of [
        [-16, -7, 0.69],
        [-10, -8, 0.85],
        [-3, -7, 0.68],
        [4, -9, 0.82],
        [11, -7, 0.72],
        [17, -6, 0.62],
    ])
        place("house", x, z, s)
    for (const [x, z, s] of [
        [-22, -5, 0.56],
        [-14, -10, 0.6],
        [-7, -6, 0.48],
        [1, -6, 0.53],
        [8, -6, 0.62],
        [20, -5, 0.55],
        [-20, 6, 0.45],
        [-12, 8, 0.64],
        [5, 9, 0.5],
        [18, 6, 0.52],
    ])
        place("palm", x, z, s)
    for (const x of [-16, -8, 9, 15]) place("stall", x, 6, 0.78, Math.PI)
    for (const x of [-6, 6]) place("bench", x, 5, 0.65, Math.PI)
    for (const x of [-10, 12]) place("umbrella", x, 8, 0.77)
    for (const x of [-4, 3, 4]) place("crate", x, 7, 0.9)
    const blocks: unknown[] = []
    function board(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
        blocks.push({ id: "board" + blocks.length, position: [x, y, z], size: [w, h, d], material: "wood", color, collider: "none" })
    }
    board(0, 0.01, 0, 49, 0.025, 6, "#d8b683")
    for (const z of [-3, 3]) board(0, 0.04, z, 49, 0.04, 0.16, "#fff1c8")
    for (let x = -22; x <= 22; x += 3) board(x, 0.04, 0, 1.3, 0.02, 0.1, "#fff1c8")
    for (let i = 0; i < 24; i++) board(0, -0.04, 6 + i * 0.49, 3.5, 0.2, 0.47, i % 2 ? "#b57543" : "#cc9058")
    for (const x of [-1.52, 1.52]) for (const z of [7, 10, 13, 16, 17.4]) board(x, -2, z, 0.24, 2.52, 0.24, "#644232")
    for (const side of [-1, 1]) {
        const x = side * 3.4,
            z = side > 0 ? 16 : 15
        board(x, -1.6, z, 1.7, 0.58, 3.8, side > 0 ? "#db533a" : "#257ba1")
        board(x, -1.02, z, 1.54, 0.12, 3.6, "#fff4ce")
        board(x, -0.9, z, 0.1, 3.3, 0.1, "#71472d")
        for (let i = 0; i < 10; i++) board(x, -0.65 + i * 0.28, z + 0.68 - i * 0.06, 0.07, 0.29, 1.45 - i * 0.13, "#fff0c1")
    }
    return parseWorld({
        ...emptyWorld("Marea · Lantern Run", id),
        props,
        blocks,
        colliders: [-1, 1].flatMap((sign) => [
            { id: sign < 0 ? "north" : "south", position: [0, 1, sign * 4.3], size: [51, 2, 0.22] },
            { id: sign < 0 ? "west" : "east", position: [sign * 25, 1, 0], size: [0.3, 2, 8.6] },
        ]),
        markers: [-21, -13, 0, 18].map((x, i) => ({
            kind: i ? "goal" : "spawn",
            id: i ? "gate" + i : "start",
            position: [x, 0, 0],
            yaw: i ? 0 : Math.PI / 2,
            ...(i ? { size: [3, 3, 6.6] } : {}),
        })),
    })
}

async function save(project: Project, world: World, base: number) {
    // Validate before publishing a new pin.
    await project.exportKern({ ...world, revision: base + 1 }, 1)
    return (await project.saveWorld(world, base, 1)).world.revision
}

export async function createIsland(project: Project) {
    const lamp = await project.resolve(lampQuery, () => ({ ...preset("lamp"), name: lampQuery.query }))
    if (lamp.status !== "created" && lamp.status !== "exact") throw Error("Lamp unavailable: " + lamp.status)
    const { terrain, blobs } = coastline()
    await project.saveTerrain(id, 0, terrain, blobs)
    return save(project, village(lamp.hit.id, lamp.hit.revision), 0)
}

export async function editIsland(project: Project, revision: number, base: number, extra: boolean) {
    const { world } = await project.loadWorld(id, revision)
    const ref = world.props.find((p) => p.id === "lamp0")!.ref!
    const props = world.props.filter((p) => !p.id.startsWith("pier_lamp"))
    if (extra) props.push(...parseWorld({ ...world, props: lights(ref.asset, ref.revision!, true) }).props)
    return save(project, parseWorld({ ...world, props }), base)
}

export async function islandPackage(project: Project, revision: number, id = "marea") {
    const { files } = await project.exportWorldKern(id, revision)
    const bytes = files.find((f) => f.name === "manifest.json")!.data
    const manifest = JSON.parse(Buffer.from(bytes).toString())
    const assets: Record<string, number> = {}
    for (const e of manifest.dependencies.assets) if (e.revision) assets[e.id] = e.revision
    const pin = {
        world: { id, revision },
        manifestHash: createHash("sha256").update(bytes).digest("hex"),
        sourceHash: manifest.source.worldHash,
        assets,
    }
    return { files, pin }
}
