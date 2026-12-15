import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import * as T from "three"
import { preset, schema, type Asset } from "../catalog"
import { build, stats, partId } from "../model"
import { History } from "../src/core/history"
import * as P from "../src/core/parts"
import { snapValue, snapAngle, snapScale, PointIndex, snapAnchors, boxAnchors } from "../src/core/snap"
import { classify, budgetFor, DEFAULT_BUDGETS } from "../src/core/budgets"
import { deriveTrack, matchesRule, collectionCycle, STARTER_COLLECTIONS } from "../src/core/meta"
import { recipeDiff } from "../src/core/diff"
import { geometryAudit } from "../src/quality/checks"
import { partBounds } from "../src/modeling/bounds"

const kit = (): Asset => ({
    ...preset("assembly"),
    parts: [
        { type: "box", at: [0, 0.5, 0] },
        { type: "box", at: [2, 0.5, 0], size: [1, 1, 1] },
        { type: "cylinder", at: [-2, 0.5, 0] },
    ],
})

test("history: transactions produce one undo step, cancel restores", () => {
    const h = new History(0)
    h.set(1)
    h.begin()
    for (let i = 2; i < 10; i++) h.set(i)
    h.commit()
    assert.equal(h.current, 9)
    h.undo()
    assert.equal(h.current, 1)
    h.redo()
    assert.equal(h.current, 9)
    h.begin()
    h.set(42)
    h.cancel()
    assert.equal(h.current, 9)
    assert.equal(h.depth.undo, 2)
    h.set(10)
    assert.equal(h.canRedo, false)
})

test("snapping math", () => {
    assert.equal(snapValue(0.137, 0.05), 0.15)
    assert.equal(snapValue(-0.26, 0.25), -0.25)
    assert.ok(Math.abs(snapAngle(0.3, 15) - Math.PI / 12) < 1e-9)
    assert.equal(snapScale(0.02, 0.1), 0.1)
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
    const idx = new PointIndex(positions, 0.5)
    assert.deepEqual(idx.vertex(new T.Vector3(0.95, 0.04, 0), 0.2)!.point.toArray(), [1, 0, 0])
    const e = idx.edge(new T.Vector3(0.5, -0.05, 0), 0.2)!
    assert.ok(Math.abs(e.point.x - 0.5) < 1e-6 && Math.abs(e.point.y) < 1e-6)
    const hit = snapAnchors([new T.Vector3(0.9, 0.3, 0)], { boxes: [new T.Box3(new T.Vector3(1, 0, 0), new T.Vector3(2, 1, 1))] }, ["bbox"], 0.4)!
    assert.equal(hit.mode, "bbox")
    assert.equal(boxAnchors(new T.Box3(new T.Vector3(), new T.Vector3(1, 1, 1))).length, 15)
    const g = snapAnchors([new T.Vector3(0, 0.04, 0)], { ground: 0 }, ["ground"], 0.1)!
    assert.ok(Math.abs(g.delta.y + 0.04) < 1e-9)
})

test("stable ids, groups, cycles and outliner tree", () => {
    let a = P.ensureIds(kit())
    assert.deepEqual(P.ids(a), ["p0", "p1", "p2"])
    const g1 = P.createGroup(a, ["p0", "p1"], "Pair")
    a = g1.asset
    const g2 = P.createGroup(a, ["p2"], "Outer")
    a = P.setGroupParent(g2.asset, g1.id, g2.id)
    assert.throws(() => P.setGroupParent(a, g2.id, g1.id), /Cyclic/)
    assert.throws(() => build({ ...a, groups: [{ id: "x", name: "x", parent: "y" }, { id: "y", name: "y", parent: "x" }] }), /Cyclic/)
    const roots = P.tree(a)
    assert.equal(roots.length, 1)
    assert.deepEqual(P.partsInGroup(a, g2.id).sort(), ["p0", "p1", "p2"])
    a = P.updateGroup(a, g2.id, { hidden: true })
    assert.equal(P.effective(a, "p0").hidden, true)
    a = P.ungroup(a, g1.id)
    assert.equal(P.findPart(a, "p0")!.group, g2.id)
    // Survives save/load
    const parsed = schema.parse(JSON.parse(JSON.stringify(a)))
    assert.deepEqual(parsed.groups, a.groups)
    // Reorder keeps ids
    const r = P.reorder(a, ["p2"], "p0")
    assert.deepEqual(P.ids(r), ["p2", "p0", "p1"])
})

test("duplicate, delete, transforms, align and distribute", () => {
    let a = P.ensureIds(kit())
    const d = P.duplicate(a, ["p1"], [0, 0, 1])
    assert.equal(d.asset.parts!.length, 4)
    assert.deepEqual(P.findPart(d.asset, d.ids[0])!.at, [2, 0.5, 1])
    assert.throws(() => P.remove({ ...preset("assembly"), parts: [{ type: "box", at: [0, 0, 0], id: "only" }] }, ["only"]))
    a = P.translate(a, ["p0", "p1"], [1, 0, 0])
    assert.deepEqual(P.findPart(a, "p0")!.at, [1, 0.5, 0])
    const q = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 2)
    const rotated = P.rotate(a, ["p1"], q, new T.Vector3(0, 0, 0))
    const at = P.findPart(rotated, "p1")!.at
    assert.ok(Math.abs(at[0]) < 1e-6 && Math.abs(at[2] + 3) < 1e-6)
    assert.ok(Math.abs(P.findPart(rotated, "p1")!.yaw! - Math.PI / 2) < 1e-6)
    const scaled = P.scale(a, ["p1"], [2, 2, 2])
    assert.deepEqual(P.findPart(scaled, "p1")!.size, [2, 2, 2])
    const b = partBounds(build(a))
    const aligned = P.align(a, ["p0", "p1", "p2"], "y", "min", b)
    const ab = partBounds(build(aligned))
    assert.ok(Math.abs(ab.get("p0")!.min.y - ab.get("p1")!.min.y) < 1e-4)
    const spread = P.distribute(P.translate(a, ["p2"], [-10, 0, 0]), ["p0", "p1", "p2"], "x", partBounds(build(P.translate(a, ["p2"], [-10, 0, 0]))))
    const sb = partBounds(build(spread))
    const order = ["p2", "p0", "p1"].map((id) => sb.get(id)!)
    const gap1 = order[1].min.x - order[0].max.x,
        gap2 = order[2].min.x - order[1].max.x
    assert.ok(Math.abs(gap1 - gap2) < 1e-3)
    const lifted = P.translate(a, ["p0"], [0, 3, 0])
    const dropped = P.dropToGround(lifted, ["p0"], partBounds(build(lifted)))
    assert.ok(Math.abs(partBounds(build(dropped)).get("p0")!.min.y) < 1e-4)
})

test("part ranges map merged triangles back to parts", () => {
    const a = P.ensureIds(kit())
    const m = build({ ...a, parts: a.parts!.map((p, i) => (i === 1 ? { ...p, repeat: 3, mirror: true } : p)) })
    const ranges = m.userData.ranges as { part: string; start: number; count: number }[]
    assert.deepEqual(
        ranges.map((r) => r.part),
        ["p0", "p1", "p2"]
    )
    assert.equal(ranges[1].count, 12 * 6)
    assert.equal(
        ranges.reduce((n, r) => n + r.count, 0),
        stats(m).triangles
    )
    assert.equal(partId({}, 4), "p4")
})

test("pivot, array, mirror and bevel keep geometry and stay serialisable", () => {
    let a = P.ensureIds({ ...kit(), parts: [{ type: "box", at: [1, 0.5, 0], size: [2, 1, 1], id: "b" }] })
    const before = partBounds(build(a)).get("b")!
    a = P.setPivot(a, "b", new T.Vector3(0, 0.5, 0))
    const after = partBounds(build(a)).get("b")!
    assert.ok(before.min.distanceTo(after.min) < 1e-4 && before.max.distanceTo(after.max) < 1e-4)
    // Rotation now turns around the new pivot
    const turned = P.rotate(a, ["b"], new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI))
    const tb = partBounds(build(turned)).get("b")!
    assert.ok(Math.abs(tb.min.x + 2) < 1e-4)
    // Linear array preview equals baked parts
    const arr = P.updateParts(P.ensureIds(kit()), ["p0"], { repeat: 3, step: [0, 0, 2] })
    const baked = P.applyArray(arr, "p0")
    assert.equal(baked.ids.length, 3)
    assert.deepEqual(stats(build(arr)).size, stats(build(baked.asset)).size)
    // Radial array over 180 degrees on Z
    const rad = P.updateParts(P.ensureIds(kit()), ["p1"], { repeat: 4, radial: true, radialAxis: "z", arc: 180 })
    const rb = P.applyArray(rad, "p1")
    assert.deepEqual(stats(build(rad)).size, stats(build(rb.asset)).size)
    // Mirror on Y with offset, baked mirror equals linked mirror
    const mir = P.updateParts(P.ensureIds(kit()), ["p1"], { mirror: true, mirrorAxis: "z", mirrorOffset: 1, yaw: 0.4 })
    const mb = P.applyMirror(mir, "p1")
    assert.deepEqual(stats(build(mir)).size, stats(build(mb.asset)).size)
    assert.throws(() => P.applyMirror(P.updateParts(P.ensureIds({ ...kit(), parts: [{ type: "pipe", at: [0, 0, 0] }] }), ["p0"], { mirror: true }), "p0"))
    // Bevel: boxes only, radius clamped
    const bv = P.bevel(P.ensureIds(kit()), ["p0", "p2"], 5, 3)
    assert.deepEqual(bv.skipped, ["p2"])
    const part = P.findPart(bv.asset, "p0")!
    assert.equal(part.type, "bevel")
    assert.ok(part.radius! < 0.5)
    assert.ok(stats(build(bv.asset)).triangles > 0)
    schema.parse(bv.asset)
})

test("budgets, classification and metadata rules", () => {
    assert.equal(classify({ kind: "palm", name: "Palm" }), "Vegetation")
    assert.equal(classify({ kind: "assembly", name: "Rio Taxi" }), "Vehicles")
    assert.equal(classify({ kind: "assembly", name: "Rio Bus Stop" }), "Architecture")
    assert.equal(classify({ kind: "assembly", name: "Pirate Barrel", size: [1, 1.1, 1] }), "Small Props")
    assert.equal(classify({ kind: "lamp", name: "Street Lamp", size: [0.9, 4.77, 1.04] }), "Medium Props")
    assert.equal(budgetFor("Small Props").triangles[0], DEFAULT_BUDGETS["Small Props"].triangles[0])
    assert.deepEqual(budgetFor("Small Props", { triangles: [10, 5, 2] }).triangles, [10, 5, 2])
    assert.equal(deriveTrack("Sole Scooter"), "Monte Sole")
    assert.equal(deriveTrack("Hawaii Fruit Crate"), "Hawaii")
    assert.equal(deriveTrack("Mystery"), undefined)
    const facts = { id: "x", name: "Rio Bench", track: "Rio", assetType: "Medium Props", tags: ["wood"], status: "Draft" as const, text: "Rio Bench wood" }
    assert.ok(matchesRule({ track: "Rio", tag: "wood" }, facts))
    assert.ok(matchesRule({ query: "lamp bench" }, facts))
    assert.ok(!matchesRule({ status: "Approved" }, facts))
    assert.ok(collectionCycle([{ id: "a", name: "A" }, { id: "b", name: "B", parent: "a" }], "a", "b"))
})

test("starter collections group Sole lamps by track, lighting and prop size", () => {
    const facts = { id: "x", name: "Sole Piazza Lamp", track: "Sole", assetType: "Medium Props", tags: [], status: "Draft" as const, text: "Sole Piazza Lamp" }
    const groups = STARTER_COLLECTIONS.filter((c) => c.rule && matchesRule(c.rule, facts))
    assert.ok(groups.some((c) => c.id === "monte-sole" && c.parent === "tracks"))
    assert.ok(groups.some((c) => c.id === "lighting"))
    assert.ok(groups.some((c) => c.id === "medium-props"))
    assert.equal(groups.filter((c) => c.parent === "tracks").length, 1)
})

test("recipe diff and geometry audit", () => {
    const a = P.ensureIds(kit())
    const b = P.translate({ ...a, name: "Changed" }, ["p1"], [0, 1, 0])
    const d = recipeDiff(a, b)
    assert.deepEqual(
        d.fields.map((f) => f.field),
        ["name"]
    )
    assert.deepEqual(d.parts.changed, [{ id: "p1", fields: ["at"] }])
    assert.ok(recipeDiff(a, a).identical)
    const audit = geometryAudit(build(b))
    const floating = audit.findings.find((f) => f.id === "floating")!
    assert.equal(floating.severity, "warning")
    assert.deepEqual(floating.parts, ["p1"])
    assert.ok(floating.heuristic)
    const overlap = geometryAudit(build({ ...a, parts: [a.parts![0], { ...a.parts![0], id: "q" }] }))
    assert.equal(overlap.findings.find((f) => f.id === "duplicates")!.severity, "warning")
    assert.equal(geometryAudit(build(preset("lamp"))).findings.find((f) => f.id === "finite")!.severity, "passed")
})

test("metadata store, collections, approval and revision conflicts (isolated library)", async () => {
    const prev = process.env.FORMA_LIBRARY
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-lib-"))
    process.env.FORMA_LIBRARY = dir
    try {
        const { save } = await import("../library")
        const store = await import("../src/library/store")
        const { call } = await import("../src/agents/ops")
        const e = save({ ...preset("bench"), name: "Rio Bench" })
        save({ ...e.asset, width: 1.2 }, e.id, 1)
        // Metadata lives apart from revisions
        assert.equal(store.readMeta(e.id).status, "Draft")
        const m = store.writeMeta(e.id, { tags: ["wood", "wood", "rio"], favorite: true })
        assert.deepEqual(m.tags, ["wood", "rio"])
        assert.throws(() => store.writeMeta(e.id, { favorite: false }, 0), /etag/)
        assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith(".json")).length, 2)
        // Approval pins revision 1, a later revision does not move it
        await call("assets_approve", { id: e.id, revision: 1 })
        const rev = (await call("assets_revise", { id: e.id, expectedRevision: 2, patch: { width: 1.3 } })) as { revision: number }
        assert.equal(rev.revision, 3)
        assert.equal(store.readMeta(e.id).approvedRevision, 1)
        await assert.rejects(call("assets_revise", { id: e.id, expectedRevision: 2, patch: { width: 1.4 } }), /Latest revision is 3/)
        const dry = (await call("assets_revise", { id: e.id, expectedRevision: 3, patch: { width: 1.5 }, dryRun: true })) as { dryRun: boolean }
        assert.ok(dry.dryRun)
        assert.equal(store.revisionsOf(e.id).length, 3)
        // History
        const h = (await call("assets_history", { id: e.id })) as { latest: number; approvedRevision: number; revisions: { items: unknown[] } }
        assert.equal(h.latest, 3)
        assert.equal(h.approvedRevision, 1)
        // Collections: create nested, assign, auto rule, delete keeps assets
        const parent = (await call("assets_collection", { action: "create", name: "Props" })) as { collection: { id: string } }
        const child = (await call("assets_collection", { action: "create", name: "Benches", parent: parent.collection.id })) as { collection: { id: string } }
        await call("assets_collection", { action: "assign", id: child.collection.id, assets: [e.id] })
        await assert.rejects(call("assets_collection", { action: "move", id: parent.collection.id, parent: child.collection.id }), /themselves/)
        const listed = (await call("assets_collection", { action: "list", members: true })) as { collections: { id: string; count: number; members: string[] }[] }
        assert.equal(listed.collections.find((c) => c.id === parent.collection.id)!.count, 1)
        assert.equal(listed.collections.find((c) => c.id === "rio")!.count, 1)
        await call("assets_collection", { action: "delete", id: child.collection.id })
        assert.deepEqual(store.readMeta(e.id).collections, [])
        assert.equal(store.revisionsOf(e.id).length, 3)
        // Archive / restore
        await call("assets_meta", { ids: [e.id], archive: true })
        assert.equal(store.readMeta(e.id).status, "Archived")
        await call("assets_meta", { ids: [e.id], archive: false })
        assert.equal(store.readMeta(e.id).status, "Approved")
        const page = (await call("assets_list", { limit: 1 })) as { total: number; items: { id: string }[] }
        assert.equal(page.total, 1)
        assert.deepEqual(Object.keys(page.items[0]), ["id", "name", "revision", "status"])
        const diff = (await call("assets_diff", { a: e.id + "@1", b: e.id + "@3" })) as { recipe: { fields: string[] } }
        assert.deepEqual(diff.recipe.fields, ["width"])
    } finally {
        if (prev === undefined) delete process.env.FORMA_LIBRARY
        else process.env.FORMA_LIBRARY = prev
        fs.rmSync(dir, { recursive: true, force: true })
    }
})
