import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test, { type TestContext } from "node:test"
import { preset } from "../catalog"
import { listAt, save } from "../library"
import { resolveProp, loadProp, projectWorldOps } from "../src/library/resolve-prop"
import { fixture, lampId, makeWorld, exportWorld, privateRecipe } from "../tools/studio-targets"

function setup(t: TestContext) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "forma-resolution-"))
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    return { root, ...fixture(root) }
}
const unexpected = () => assert.fail("Unexpected modelling request")

test("Approved pin, translated name, dimensions, category and colour", async (t) => {
    const { a } = setup(t)
    for (const query of ["Laterne", "lantern"]) {
        const r = await resolveProp(a, { query, category: "Urban", size: [0.9, 4.77, 1.04] }, unexpected)
        assert.equal(r.status, "exact")
        assert.deepEqual(r.hit, { id: lampId, revision: 1, source: "shared", reason: "matched Lantern", name: "Lantern" })
    }
    assert.equal(loadProp(a, lampId).revision, 1)
    assert.throws(() => loadProp(a, lampId, 2), /no revision/)
    assert.equal((await resolveProp(a, { query: "Unpublished Beacon" })).status, "missing")
    assert.equal((await resolveProp(a, { query: "lantern", category: "Nature" })).status, "missing")
    assert.equal((await resolveProp(a, { query: "lantern", size: [1, 1, 1] })).status, "missing")
    const v = await resolveProp(a, { query: "Laterne", color: "#cc3344" }, unexpected)
    assert.equal(v.status, "variant")
    assert.match(v.hit.reason, /#cc3344/)
    assert.equal((await resolveProp(a, { query: "lamp" }, unexpected)).status, "ambiguous")
    assert.equal(listAt(a.project).length, 0)
})
test("Project precedence, ambiguous peers and unavailable library never create", async (t) => {
    const { a } = setup(t)
    const lamp = { ...preset("lamp"), name: "Lantern" }
    save(lamp, "22222222-2222-4222-8222-222222222222", 0, a.project)
    const first = await resolveProp(a, { query: "lantern" }, unexpected)
    assert.equal(first.status, "exact")
    assert.equal(first.hit.source, "project")
    save(lamp, "33333333-3333-4333-8333-333333333333", 0, a.project)
    const both = await resolveProp(a, { query: "lantern" }, unexpected)
    assert.equal(both.status, "ambiguous")
    assert.equal(both.candidates.length, 2)
    for (const ctx of [
        { ...a, shared: a.shared + "-offline" },
        { ...a, shared: a.project },
    ]) {
        assert.equal((await resolveProp(ctx, { query: "Quay Seat" }, unexpected)).status, "search_error")
    }
    assert.equal(listAt(a.project).length, 2)
})
test("Audited draft stays private and repeated request uses its original revision", async (t) => {
    const { a, b } = setup(t)
    const q = { query: "Quay Seat" }
    const approval = path.join(a.shared, "meta", lampId + ".json")
    const before = fs.readFileSync(approval)
    assert.equal((await resolveProp(a, q)).status, "missing")
    const r = await resolveProp(a, q, privateRecipe)
    assert.equal(r.status, "created")
    assert.equal(r.audit.lods.length, 3)
    assert.ok(r.audit.roundTrip?.ok)
    assert.equal(loadProp(a, r.hit.id, 1).asset.name, q.query)
    assert.equal((await resolveProp(b, q)).status, "missing")
    assert.throws(() => loadProp(b, r.hit.id), /Unknown asset/)
    assert.throws(() => loadProp(b, r.hit.id, 1), /Unknown asset/)
    save({ ...privateRecipe(), name: "Updated" }, r.hit.id, 1, a.project)
    const retry = await resolveProp({ ...a }, q, unexpected)
    assert.equal(retry.status, "exact")
    assert.equal(retry.hit.id, r.hit.id)
    assert.equal(retry.hit.revision, 1)
    assert.equal(listAt(a.project).length, 2)
    assert.equal(listAt(a.shared).length, 2)
    assert.deepEqual(fs.readFileSync(approval), before)
})
test("Reload pinned world and compare complete Kern packages", async (t) => {
    const { a, b, root } = setup(t)
    const old = process.env.FORMA_WORLDS
    t.after(() => {
        if (old === undefined) delete process.env.FORMA_WORLDS
        else process.env.FORMA_WORLDS = old
    })
    process.env.FORMA_WORLDS = path.join(root, "worlds")
    const w = await makeWorld(a)
    const first = path.join(root, "first"),
        second = path.join(root, "second")
    await exportWorld(a, first)
    const foreign = projectWorldOps(b)
    const input = { id: w.id, revision: 1, kern: true, out: second }
    assert.equal((await foreign.world_validate.run(input)).ok, false)
    await assert.rejects(async () => foreign.world_export.run(input), /Missing asset/)
    const seat = w.props[1].ref!.asset
    save({ ...privateRecipe(), width: 1.5 }, seat, 1, a.project)
    // A separate store path forces a fresh parse, bypassing the world cache.
    const reloaded = path.join(root, "reloaded")
    fs.cpSync(process.env.FORMA_WORLDS, reloaded, { recursive: true })
    process.env.FORMA_WORLDS = reloaded
    await exportWorld(a, second)
    const read = (file: string) => JSON.parse(fs.readFileSync(path.join(second, file), "utf8"))
    const manifest = read("manifest.json")
    assert.equal(manifest.kern.version, 1)
    assert.deepEqual(manifest.dependencies.assets.map((e: { key: string }) => e.key).sort(), [lampId + "@1", seat + "@1"].sort())
    const cols = read("colliders.json").colliders
    for (const src of ["lamp", "seat"]) assert.ok(cols.some((c: { src: string; shape: string }) => c.src === src && c.shape === "box"))
    assert.deepEqual(
        cols.filter((c: { trigger: boolean }) => c.trigger).map((c: { id: string }) => c.id),
        ["target_1", "target_2", "target_3"]
    )
    assert.deepEqual(
        read("markers.json").markers.map((m: { kind: string }) => m.kind),
        ["spawn", "goal", "goal", "goal"]
    )
    assert.deepEqual(fs.readdirSync(first), fs.readdirSync(second))
    for (const file of fs.readdirSync(first))
        assert.deepEqual(fs.readFileSync(path.join(first, file)), fs.readFileSync(path.join(second, file)), file)
})
