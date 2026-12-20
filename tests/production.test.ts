import { preset } from "../catalog"
import { save as storeAsset } from "../library"
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { Scene, PerspectiveCamera } from "three"
import { call } from "../src/agents/ops"
import { emptyWorld, applyWorldEdits, type World } from "../src/worlds/schema"
import { workshop } from "../src/worlds/workshop"
import { bakeNav } from "../src/worlds/navigation"
import { worldPack } from "../src/worlds/export"
import { checkPackage } from "../src/worlds/verify"
import { save, get } from "../src/worlds/store"
const empty = () => emptyWorld("Production", "production")
function add(w: World, id: string, position: number[], size: number[]) {
    return applyWorldEdits(w, [{ op: "add", coll: "blocks", item: { id, position, size } }])
}
const area = { center: [0, 0] as [number, number], size: [16, 16] as [number, number], cell: 0.5 }
test("Navigation finds a detour, detects occlusion and isolates disconnected islands", () => {
    const nav = bakeNav(add(empty(), "wall", [0, 0, 0], [1, 3, 6]), area)
    assert.ok(nav.route([-5, 0, 0], [5, 0, 0])!.length > 12)
    assert.equal(nav.sight([-5, 1, 0], [5, 1, 0]), false)
    assert.equal(bakeNav(add(empty(), "wall", [0, 0, 0], [1, 3, 18]), area).route([-5, 0, 0], [5, 0, 0]), null)
})
test("District themes, grounded vegetation, interior and placement", () => {
    for (const theme of ["market", "industrial", "residential", "harbor"]) {
        const step = { op: "district", theme, rows: 1, span: 72, seed: 4 }
        const w = workshop(empty(), [step])
        assert.equal(w.buildings.length, 2)
        assert.equal(w.markers.length, 2)
        const nav = bakeNav(w, w.navigation!)
        assert.ok(nav.route(w.markers[0].position, w.markers[1].position))
        assert.ok(nav.summary.spawns.every((s) => s.cover > 0 && s.visible.length === 0))
        assert.deepEqual(w, workshop(empty(), [step]))
        assert.throws(() => workshop(w, [step]), /Occupied/)
    }
    const table = add(empty(), "table", [0, 0, 0], [2, 1, 1])
    const placed = workshop(table, [{ op: "arrange", target: "table", relation: "chairs" }])
    assert.ok(placed.props.length >= 2)
    const garden = workshop(empty(), [{ op: "grove", species: "trees", count: 3 }], { height: () => 2 })
    assert.equal(garden.blocks.filter((b) => b.position[1] === 2).length, 3)
})
function tmp() {
    fs.mkdirSync("output", { recursive: true })
    return fs.mkdtempSync(path.resolve("output", "production-test-"))
}
test("Interactive pack contains reproducible nav, runtime bodies, fragments, zones and streamed geometry", async () => {
    const dir = tmp(),
        load = GLTFLoader.prototype.loadAsync
    try {
        const source = applyWorldEdits(empty(), [
            { op: "add", coll: "props", item: { id: "kitSeat", kit: "chair", position: [6, 0, 0] } },
            { op: "add", coll: "props", item: { id: "seat", position: [-6, 0, 0], ref: { asset: "bench" } } },
        ])
        const w = workshop(
            add(add(add(source, "door", [1, 0, 1], [1, 2, 0.2]), "crate", [4, 0, 2], [1, 1, 1]), "switch", [1, 1, 2], [0.2, 0.2, 0.2]),
            [
                { op: "body", id: "door", item: { kind: "door" } },
                { op: "body", id: "crate", item: { kind: "breakable" } },
                { op: "body", id: "switch", item: { kind: "switch", target: "door" } },
                { op: "audio", name: "hall", item: { position: [0, 1, 0], size: [8, 4, 8], kind: "room" } },
                { op: "navmesh", area },
                { op: "optimize", settings: { radius: 95, parallel:1, budgetMB:8, adaptive:true } },
                { op: "sky", hour: 14, bake: true },
                {op:"particles",kind:"embers"},
                { op: "decal", design: "warning" },
                { op: "finish", name: "wood", pattern: "grain" },
                { op: "grove", count: 2, species: "grass", position: [-3, 0, -3] },
            ]
        )
        const runtime = Object.fromEntries(["forma-world.js", "forma-terrain.js"].map((f) => [f, fs.readFileSync(f, "utf8")]))
        const pack = async () =>
            new Map((await worldPack(w, { entries: [], approved: () => undefined, runtime, reproducible: true })).files.map((f) => [f.name, f.data]))
        const map = await pack()
        checkPackage((k) => map.get(k))
        assert.ok(map.has("navmesh.json"))
        assert.deepEqual(map, await pack())
        for (const [k, v] of map) if (k.endsWith(".js")) fs.writeFileSync(path.join(dir, k), v)
        GLTFLoader.prototype.loadAsync = async function (url) {
            return this.parseAsync(Uint8Array.from(map.get(url.slice(7))!).buffer, "")
        }
        const { loadWorld } = await import(pathToFileURL(path.join(dir, "forma-world.js")).href)
        const world = await loadWorld(new Scene(), "/world/", {
            streaming: true,
            adaptiveStreaming: false,
            fetch: async (url: string) => new Response(Uint8Array.from(map.get(url.slice(7))!)),
        })
        const camera = new PerspectiveCamera(),
            s = world.studio
        assert.equal(s.zoneAt([0, 1, 0]).kind, "room")
        assert.ok(s.toggle("switch"))
        assert.ok(s.states.get("door").on)
        world.update(camera, 0)
        world.update(camera, 0.1)
        await s.ready()
        assert.ok(s.states.get("door").obj.quaternion.y !== 0)
        assert.ok(s.tiles.some((t: any) => t.root))
        assert.ok(world.prop("seat"))
        for (const z of [40, 75, 1]) {
            camera.position.z = z
            world.update(camera, 0.2)
            await s.ready()
            const lodTiles = s.tiles.filter((t: any) => t.files.length === 3)
            assert.equal(lodTiles.length, 2)
            assert.ok(lodTiles.every((t: any) => t.level === (z === 40 ? 1 : z === 75 ? 2 : 0)))
            assert.ok(world.prop("seat"))
        }
        assert.ok(s.streamingStats.plannedBytes>0)
        const plans=s.streamingStats.plans
        for(let i=0;i<60;i++)world.update(camera,.2)
        assert.equal(s.streamingStats.plans,plans)
        const tile=s.tiles.find((t:any)=>t.files.length===3)
        tile.bytes[0]=10*1048576
        s.invalidateStreaming()
        world.update(camera,.21)
        await s.ready()
        assert.equal(tile.level,1)
        tile.bytes.fill(10*1048576)
        s.invalidateStreaming()
        world.update(camera,.22)
        assert.equal(tile.root,null)
        assert.ok(s.streamingStats.skipped>=1)
        assert.ok(s.damage("crate", 100))
        assert.equal(s.states.get("crate").obj.visible, false)
        camera.position.x = 300
        world.update(camera, 0.2)
        assert.ok(s.tiles.every((t: any) => !t.root))
        assert.equal(world.prop("seat"), null)
        world.dispose()

        const adaptive = await loadWorld(new Scene(), "/world/", {
            streaming: true,
            adaptiveStreaming: { tier: 2 },
            fetch: async (url: string) => new Response(Uint8Array.from(map.get(url.slice(7))!)),
        })
        camera.position.set(0, 0, 21)
        const { streamingStats: stats, tiles, ready } = adaptive.studio
        let time = 0
        adaptive.update(camera, time)
        await ready()
        assert.equal(stats.tier, 2)
        assert.equal(stats.maxBytes, 8 * 1048576)
        assert.equal(stats.parallel, 1)
        assert.ok(stats.plannedTriangles > 0 && stats.plannedDraws > 0)
        const chair = tiles.find((t: any) => t.files[0].startsWith("tiles/kit"))
        assert.equal(chair.level, 0)
        // A slow frame and a long tab suspension must not change quality.
        adaptive.update(camera, (time += .08))
        adaptive.update(camera, (time += 12))
        assert.equal(stats.tier, 2)
        for (let i = 0; i < 50; i++) adaptive.update(camera, (time += .05))
        await ready()
        assert.equal(stats.tier, 1)
        assert.equal(chair.level, 1)
        assert.ok(adaptive.prop("seat"))
        for (let i = 0; i < 490; i++) adaptive.update(camera, (time += 1/60))
        await ready()
        assert.equal(stats.tier, 2)
        assert.equal(chair.level, 0)
        adaptive.dispose()

        const limited = await loadWorld(new Scene(), "/world/", {
            streaming: true,
            adaptiveStreaming: { tier: 0, triangles: 1, drawCalls: 1 },
            fetch: async (url: string) => new Response(Uint8Array.from(map.get(url.slice(7))!)),
        })
        limited.update(camera, 0)
        await limited.studio.ready()
        assert.ok(limited.studio.streamingStats.skipped > 0)
        assert.ok(limited.studio.streamingStats.plannedTriangles <= 1)
        assert.ok(limited.studio.streamingStats.plannedDraws <= 1)
        assert.ok(limited.studio.states.get("door"))
        limited.dispose()
    } finally {
        GLTFLoader.prototype.loadAsync = load
        fs.rmSync(dir, { recursive: true, force: true })
    }
})
test("Tiled PBR patterns deduplicate and shape search ranks a matching bench", async () => {
    const dir = tmp()
    const prior = process.env.FORMA_LIBRARY,
        tex = process.env.FORMA_TEXTURES
    process.env.FORMA_LIBRARY = dir
    process.env.FORMA_TEXTURES = path.join(dir, "textures")
    try {
        const pattern = async () =>
            (await call("material_pattern", { pattern: "grain", resolution: 128 })) as { created: boolean; item: { texture: { id: string } } }
        const first = await pattern(),
            next = await pattern()
        assert.ok(first.created)
        assert.ok(!next.created)
        assert.deepEqual(first.item, next.item)
        const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
        storeAsset(preset("bench"), ids[0])
        storeAsset({ ...preset("bench"), name: "Garden seat" }, ids[1])
        storeAsset(preset("lamp"), ids[2])
        const layered = { pattern:"grain", substrate:"planks", grime:.65, resolution:128 }
        const bake = async () => (await call("material_pattern", layered)) as typeof first
        const planks = await bake()
        assert.notEqual(planks.item.texture.id, first.item.texture.id)
        assert.deepEqual(planks.item, (await bake()).item)
        await assert.rejects(call("style_memory", { ids: [ids[0]] }), /unapproved/)
        await call("assets_approve", {id:ids[0],revision:1})
        storeAsset({...preset("bench"),colors:["#000000","#000000","#000000"]},ids[0],1)
        const style = await call("style_memory", {ids:[ids[0]], asset:preset("lamp")}) as {revision:number;asset:{colors:string[]}}
        assert.equal(style.revision,1)
        assert.deepEqual(style.asset.colors,preset("bench").colors)
        const search = async (query: object) => (await call("asset_embedding", query)) as string[][]
        assert.equal((await search({ like: ids[0] }))[0][0], ids[1])
        assert.equal((await search({ query: "Laterne" }))[0][0], ids[2])
    } finally {
        if (prior === undefined) delete process.env.FORMA_LIBRARY
        else process.env.FORMA_LIBRARY = prior
        if (tex === undefined) delete process.env.FORMA_TEXTURES
        else process.env.FORMA_TEXTURES = tex
        fs.rmSync(dir, { recursive: true, force: true })
    }
})
test("Agent planning and guarded support fixes, terrain presets and blueprints", async () => {
    const dir = tmp(),
        old = process.env.FORMA_WORLDS
    process.env.FORMA_WORLDS = dir
    try {
        const { id } = save(add(empty(), "a", [0, 0.2, 0], [1, 1, 1]), 0)
        const opts = { id, expectedRevision: 1, render: false }
        const plan = (await call("world_quality", opts)) as any
        assert.equal(plan.saved, false)
        assert.equal(get(id).revision, 1)
        assert.equal(plan.fixes.length, 1)
        await call("world_quality", { ...opts, apply: true, maxTriangles: 1 })
        assert.equal(get(id).revision, 1)
        await call("world_quality", { ...opts, apply: true })
        assert.equal(get(id).revision, 2)
        await call("world_gameplay", { id, area, from: [-5, 0, 0], to: [5, 0, 0] })
        for (const kind of ["coast", "river", "highlands"]) await call("world_landscape", { id, expectedRevision: 2, kind, size: 64 })
        await call("agent_memory", { project: "qa", key: "park", expected: 0, macro: [{ op: "grove", count: 3, radius: 3 }] })
        await call("world_macro", { id, expectedRevision: 2, macro: "park", project: "qa", origin: [20, 0, 0] })
        assert.ok(get(id).blocks.at(-1)!.position[0] > 16)
    } finally {
        if (old === undefined) delete process.env.FORMA_WORLDS
        else process.env.FORMA_WORLDS = old
        fs.rmSync(dir, { recursive: true, force: true })
    }
})
