import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { Scene, PerspectiveCamera, type Mesh } from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { emptyWorld, applyWorldEdits, parseWorld } from "../src/worlds/schema"
import { workshop } from "../src/worlds/workshop"
import { inspectWorld } from "../src/worlds/inspection"
import { overrides } from "../src/worlds/prefabs"
import { worldPack } from "../src/worlds/export"
import { checkPackage } from "../src/worlds/verify"
import { call } from "../src/agents/ops"
import { save, get } from "../src/worlds/store"
import { closeRenderPage } from "../src/agents/browser"
import { compile } from "../src/worlds/kit"
import { navGraph } from "../src/worlds/analyze"
const blank = () => emptyWorld("Studio", "studio")
const seat = { op: "define", name: "seat", parts: [{ key: "one", content: { type: "kit", kit: "chair" } }] }
const placed = () =>
    workshop(blank(), [seat, { op: "variant", name: "special", base: "seat" }, { op: "place", name: "special", position: [0, 0, 0] }])
const plan = {
    op: "building",
    style: "modern",
    width: 14,
    depth: 12,
    floors: 2,
    facade: "facade",
    roof: "gable",
    type: "house",
    seed: 3,
    position: [0, 0, 0],
}
test("Template inheritance, instance overrides, reset, capture and detach", () => {
    const a = placed(),
        root = a.groups[0].id,
        id = a.props[0].id
    const b = applyWorldEdits(a, [{ op: "update", coll: "props", id, patch: { position: [4, 0, 0] } }])
    assert.equal(overrides(b, root).length, 1)
    const c = workshop(b, [{ ...seat, parts: [{ key: "one", at: [2, 0, 0], content: { type: "kit", kit: "table" } }] }])
    assert.equal(c.props[0].kit, "table")
    assert.equal(c.props[0].position[0], 4)
    const d = workshop(c, [
        { op: "reset", root },
        { op: "capture", name: "copy", group: root },
        { op: "unlink", root },
        seat,
        { op: "place", name: "copy", position: [1, 0, 0] },
    ])
    assert.deepEqual(
        d.props.map((p) => [p.position[0], p.kit]),
        [
            [2, "table"],
            [2, "table"],
        ]
    )
    assert.throws(() => workshop(a, [{ op: "variant", name: "seat", base: "special" }]), /Circular/)
})
test("Architectural styles, shell collider and door inspection", () => {
    for (const style of ["industrial", "modern", "japanese", "mediterranean"]) {
        const a = workshop(blank(), [{ ...plan, style }])
        assert.ok(a.rooms.length > 1 && a.blocks.length > 10)
        assert.deepEqual(workshop(blank(), [{ ...plan, style }]), a)
        const door = navGraph(a).edges.find((e) => e.kind === "door")!
        const b = applyWorldEdits(a, [{ op: "add", coll: "blocks", item: { shape: "box", position: door.at, size: [1, 2, 1], material: "wood" } }])
        assert.ok(inspectWorld(b).issues.some((i) => i.code === "BLOCKED_DOOR"))
        const shell = workshop(blank(), [{ ...plan, style, shell: true }])
        assert.equal(shell.rooms.length, 0)
        assert.ok(compile(shell).colliders.length)
    }
})
test("Support repair and geometry checks", () => {
    const box = (x: number, y: number) => ({ shape: "box", position: [x, y, 0], size: [1, 1, 1], material: "wood" })
    const w = applyWorldEdits(
        blank(),
        [box(0, 0), box(0.5, 0), box(3, 2), box(6, -0.3)].map((item) => ({ op: "add", coll: "blocks", item }))
    )
    const { issues } = inspectWorld(w)
    for (const code of ["FLOATING", "SUNKEN", "INTERSECTION"]) assert.ok(issues.some((i) => i.code === code))
    assert.deepEqual(
        inspectWorld(
            applyWorldEdits(
                w,
                issues.flatMap((i) => (i.fix ? [i.fix] : []))
            )
        ).issues.map((i) => i.code),
        ["INTERSECTION"]
    )
})
test("Narrow phase rejects empty cylinder corners and flags missing ground and displaced colliders", () => {
    const w = applyWorldEdits(blank(), [
        { op: "add", coll: "blocks", item: { shape: "cylinder", id: "tank", position: [0, 0, 0], size: [2, 2, 2] } },
        { op: "add", coll: "blocks", item: { shape: "box", id: "post", position: [0.9, 0, 0.9], size: [0.1, 1, 0.1] } },
        { op: "add", coll: "blocks", item: { shape: "box", position: [200, 0, 0], size: [1, 1, 1] } },
        { op: "add", coll: "colliders", item: { position: [5, 0, 0], size: [1, 1, 1], for: "tank" } },
    ])
    const { issues, pairs } = inspectWorld(w)
    assert.equal(pairs.length, 0)
    assert.ok(issues.some((i) => i.code === "NO_SUPPORT"))
    assert.ok(issues.some((i) => i.code === "COLLIDER_MISMATCH"))
    const moved = applyWorldEdits(w, [{ op: "update", coll: "blocks", id: "post", patch: { position: [0.98, 0.2, 0] } }])
    assert.ok(inspectWorld(moved).issues.some((i) => i.code === "INTERSECTION"))
})
function temp() {
    fs.mkdirSync("output", { recursive: true })
    return fs.mkdtempSync(path.resolve("output", "studio-test-"))
}
test("Pack loader toggles three detail levels in a real Three scene", async () => {
    const dir = temp()
    const load = GLTFLoader.prototype.loadAsync
    try {
        const w = workshop(blank(), [plan])
        const runtime = Object.fromEntries(["forma-world.js", "forma-terrain.js"].map((f) => [f, fs.readFileSync(f, "utf8")]))
        const { files } = await worldPack(w, { entries: [], approved: () => undefined, runtime, reproducible: true })
        const map = new Map(files.map((f) => [f.name, f.data]))
        checkPackage((k) => map.get(k))
        for (const [k, v] of map) if (k.endsWith(".js")) fs.writeFileSync(path.join(dir, k), v)
        GLTFLoader.prototype.loadAsync = async function (url) {
            return this.parseAsync(Uint8Array.from(map.get(path.basename(url))!).buffer, "")
        }
        const { loadWorld } = await import(pathToFileURL(path.join(dir, "forma-world.js")).href)
        const world = await loadWorld(new Scene(), "/world/", {
            fetch: async (url: string) => new Response(Uint8Array.from(map.get(path.basename(url))!)),
        })
        const camera = new PerspectiveCamera()
        const counts = [1, 50, 150, 1].map((z) => {
            camera.position.set(0, 2, z)
            world.update(camera, 0)
            let n = 0
            world.root.traverseVisible((m: Mesh) => {
                if (m.isMesh && m.userData.buildingLod) n += m.geometry.index?.count ?? m.geometry.attributes.position.count
            })
            return n
        })
        assert.ok(counts[0] > counts[1] && counts[1] > counts[2] && counts[2] > 0 && counts[3] === counts[0], JSON.stringify(counts))
        world.dispose()
    } finally {
        GLTFLoader.prototype.loadAsync = load
        fs.rmSync(dir, { recursive: true, force: true })
    }
})
test("Shared versions, cached context, resume, short IDs and aligned visual review", async () => {
    const dir = temp(),
        old = { ...process.env }
    process.env.FORMA_WORLDS = dir
    process.env.FORMA_RENDER_KEEPALIVE = "10000"
    process.env.FORMA_OUTPUT = dir
    try {
        const w = save(placed(), 0),
            id = w.id
        await call("prefab_library", { id, name: "special", publish: true, expected: 0 })
        await call("world_macro", { id, expectedRevision: 1, dryRun: true, steps: [{ op: "pull_prefab", name: "special", revision: 1 }] })
        const shared = (await call("prefab_library", { name: "special" })) as object
        assert.equal(
            workshop(blank(), [
                { op: "import_prefab", ...shared },
                { op: "place", name: "special", position: [0, 0, 0] },
            ]).props.length,
            1
        )
        const query = { id, task: "chair", short: true, graph: true, budget: 200, session: "test", resume: true }
        const ctx = async () => (await call("world_context", query)) as { rows: string[][] }
        const key = (await ctx()).rows.find((r) => r[1].includes("chair"))![0]
        assert.match(key, /^@/)
        assert.equal((await ctx()).rows.length, 0)
        await call("world_macro", {
            id,
            expectedRevision: 1,
            steps: [{ op: "edit", edits: [{ op: "update", coll: "props", id: key, patch: { position: [2, 0, 0] } }] }],
        })
        assert.equal(get(id).props[0].position[0], 2)
        assert.ok((await ctx()).rows.length)
        const feedback = async (since: number) =>
            ((await call("world_feedback", { id, since, maxDiff: 0, changedOnly: true })) as { sheet: { pass: boolean; comparison: string } }).sheet
        const changed = await feedback(1)
        assert.equal(changed.pass, false)
        assert.ok(fs.existsSync(changed.comparison))
        assert.equal((await feedback(2)).pass, true)
    } finally {
        await closeRenderPage()
        for (const k of ["FORMA_WORLDS", "FORMA_RENDER_KEEPALIVE", "FORMA_OUTPUT"])
            if (old[k] === undefined) delete process.env[k]
            else process.env[k] = old[k]
        fs.rmSync(dir, { recursive: true, force: true })
    }
})
