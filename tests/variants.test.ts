import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { preset, schema, workload, adjustable, type Asset } from "../catalog"
import { build, stats } from "../model"
import { generateVariants, generateSimilar, MAX_AXIS_RATIO, type VariantOptions, type VariantResult } from "../src/variants/generate"
import { BUILTIN_PRESETS, findPreset, loadCustomPresets } from "../src/variants/presets"

const kit = (): Asset => ({
    ...preset("assembly"),
    name: "Kit Cart",
    parts: [
        { type: "box", id: "deck", at: [0, 0.4, 0], size: [1.2, 0.1, 0.6], color: 0 },
        { type: "cylinder", id: "wheel", at: [-0.45, 0.15, 0.32], size: [0.3, 0.08, 0.3], pitch: 1.5708, repeat: 3, step: [0.45, 0, 0], color: 2, mirror: true, mirrorAxis: "z" },
        { type: "bevel", id: "seat", at: [0, 0.6, 0], size: [0.5, 0.3, 0.4], radius: 0.05, color: 1, locked: true },
        { type: "crate", at: [0.3, 0.45, 0], size: [0.5, 0.5, 0.5], count: 4 },
    ],
})
const opts = (o: Partial<VariantOptions> = {}): VariantOptions => ({ count: 8, seed: 11, strength: 0.6, ...o })

function assertValid(base: Asset, results: VariantResult[]) {
    for (const v of results) {
        const a = schema.parse(v.asset)
        assert.ok(workload(a) <= 256)
        for (const ax of ["width", "height", "depth"] as const) assert.ok(a[ax] >= 0.5 && a[ax] <= 1.8, ax + " in range")
        assert.ok(a.count >= 3 && a.count <= 16 && Number.isInteger(a.count))
        assert.ok(a.seed >= 0 && a.seed <= 99999)
        assert.ok((a.parts ?? []).every((p) => (p.repeat ?? 1) <= 24))
        const r = (["width", "height", "depth"] as const).map((ax) => a[ax] / base[ax])
        assert.ok(Math.max(...r) / Math.min(...r) <= MAX_AXIS_RATIO + 1e-6, "axis ratio")
        if (!adjustable[a.kind]) assert.equal(a.count, base.count, "count only changes for kinds that use it")
        assert.equal(a.kind, base.kind)
        assert.ok(v.changes.length > 0)
        assert.ok(a.name.length <= 48)
        const m = build(a)
        const s = stats(m)
        m.geometry.dispose()
        m.material.dispose()
        assert.equal(s.triangles, v.triangles)
        assert.deepEqual(s.size, v.size)
    }
    // No duplicates and none equal to the base
    const keys = results.map((v) => JSON.stringify({ ...v.asset, name: "" }))
    assert.equal(new Set(keys).size, keys.length)
    assert.ok(!keys.includes(JSON.stringify({ ...schema.parse(base), name: "" })))
}

test("variants are deterministic per seed and differ across seeds", () => {
    const a = generateVariants(preset("stall"), opts())
    const b = generateVariants(preset("stall"), opts())
    assert.deepEqual(a, b)
    assert.equal(a.length, 8)
    const c = generateVariants(preset("stall"), opts({ seed: 12 }))
    assert.notDeepEqual(
        a.map((v) => v.asset),
        c.map((v) => v.asset)
    )
    assert.deepEqual(
        a.map((v) => v.asset.name),
        Array.from({ length: 8 }, (_, i) => "Market Stall V" + (i + 1))
    )
    for (const n of [4, 12, 16] as const) assert.equal(generateVariants(preset("bench"), opts({ count: n })).length, n)
})

test("all variants are schema-valid, buildable and in range for several kinds", () => {
    for (const kind of ["stall", "bench", "lamp", "crate", "palm"] as const) {
        const base = preset(kind)
        assertValid(base, generateVariants(base, opts({ strength: 1, count: 12 })))
        assertValid(base, generateVariants(base, opts({ strength: 0.2, seed: 99 })))
    }
    const k = kit()
    const res = generateVariants(k, opts({ strength: 1, count: 16 }))
    assert.equal(res.length, 16)
    assertValid(k, res)
    // Locked part never changes, repeat stays within ±strength and ≤ 24
    for (const v of res) {
        assert.deepEqual(v.asset.parts![2], k.parts![2])
        const rep = v.asset.parts![1].repeat!
        assert.ok(rep >= 2 && rep <= 5, "repeat " + rep)
        // Part jitter is small: size at most +6 % / -2 %
        v.asset.parts![0].size!.forEach((s, i) => assert.ok(s / k.parts![0].size![i] <= 1.061 && s / k.parts![0].size![i] >= 0.979))
    }
    assert.ok(res.some((v) => v.asset.parts![1].repeat !== 3))
    assert.ok(res.some((v) => v.asset.parts![3].count !== 4))
})

test("locks are respected", () => {
    const base = { ...preset("bench"), style: "Riviera" as const, surface: "Grain" as const }
    const locks = ["width", "depth", "colors.0", "colors.2", "surface", "style", "seed", "count"]
    const res = generateVariants(base, opts({ locks, strength: 1, count: 16 }))
    assert.ok(res.length > 0)
    for (const v of res) {
        assert.equal(v.asset.width, base.width)
        assert.equal(v.asset.depth, base.depth)
        assert.equal(v.asset.colors[0], base.colors[0])
        assert.equal(v.asset.colors[2], base.colors[2])
        assert.equal(v.asset.surface, "Grain")
        assert.equal(v.asset.style, "Riviera")
        assert.equal(v.asset.seed, base.seed)
        assert.equal(v.asset.count, base.count)
        assert.ok(v.asset.height / base.height <= MAX_AXIS_RATIO && base.height / v.asset.height <= MAX_AXIS_RATIO)
    }
    // Parts lock freezes all parts of an assembly
    const k = kit()
    for (const v of generateVariants(k, opts({ locks: ["parts"], strength: 1 }))) assert.deepEqual(v.asset.parts, k.parts)
    // Toggles: only colour may change
    const only = generateVariants(preset("lamp"), opts({ toggles: { material: false, size: false, proportion: false, partCount: false, parameters: false } }))
    for (const v of only) {
        const { colors: _c, name: _n, ...rest } = v.asset
        const { colors: _bc, name: _bn, ...baseRest } = preset("lamp")
        assert.deepEqual(rest, baseRest)
    }
    // Everything locked or disabled → no variants instead of fake duplicates
    const none = generateVariants(preset("lamp"), opts({ toggles: { color: false, material: false, size: false, proportion: false, partCount: false, parameters: false } }))
    assert.equal(none.length, 0)
})

test("generate similar stays closer to the chosen variant", () => {
    const first = generateVariants(preset("crate"), opts({ strength: 0.8 }))[2]
    const sim = generateSimilar(first, opts({ strength: 0.8, seed: 5 }))
    assert.equal(sim.length, 8)
    assertValid(first.asset, sim)
    assert.equal(sim[0].asset.name, first.asset.name + ".1")
    assert.deepEqual(sim, generateSimilar(first, opts({ strength: 0.8, seed: 5 })))
    const spread = (list: VariantResult[], base: Asset) => list.reduce((s, v) => s + Math.abs(v.asset.width - base.width) + Math.abs(v.asset.height - base.height), 0)
    assert.ok(spread(sim, first.asset) < spread(generateVariants(first.asset, opts({ strength: 0.8, seed: 5 })), first.asset))
})

test("presets produce valid recipes", () => {
    assert.ok(BUILTIN_PRESETS.length >= 7)
    for (const name of ["Mediterranean", "Tropical", "Industrial", "Urban", "Minimal", "Colorful", "Weathered"]) assert.ok(findPreset(name), name)
    assert.deepEqual(loadCustomPresets(), [], "no storage in Node")
    for (const p of BUILTIN_PRESETS) {
        for (const base of [preset("umbrella"), kit()]) {
            const res = generateVariants(base, opts({ preset: p.name, count: 4 }))
            assert.equal(res.length, 4, p.name)
            assertValid(base, res)
            for (const v of res) if (v.asset.surface) assert.ok(p.surfaces.includes(v.asset.surface) || v.asset.surface === base.surface)
        }
    }
    assert.throws(() => generateVariants(preset("bench"), opts({ preset: "Nope" })), /Unknown variant preset/)
})

test("saved library asset (Sole Scooter) produces valid variants", async () => {
    const { list } = await import("../library")
    const entry = list().find((e) => e.id.startsWith("97b4ac0a"))
    assert.ok(entry, "library asset 97b4ac0a present")
    const res = generateVariants(entry.asset, opts({ count: 8, preset: "Urban" }))
    assert.equal(res.length, 8)
    assertValid(entry.asset, res)
    assert.ok(res.every((v) => v.asset.name.startsWith(entry.asset.name + " V")))
})

test("assets_variations op: dryRun and save use an isolated library only", async () => {
    const real = fs.existsSync("library") ? fs.readdirSync("library", { recursive: true }).map(String).sort() : []
    const realStamp = (f: string) => fs.statSync(path.join("library", f)).mtimeMs
    const stamps = real.map(realStamp)
    const prev = process.env.FORMA_LIBRARY
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-var-"))
    process.env.FORMA_LIBRARY = dir
    try {
        const { variantOps } = await import("../src/agents/variant-ops")
        const { save, list } = await import("../library")
        const op = variantOps.assets_variations
        assert.ok(op.mcp && op.browser)
        const call = (input: unknown) => Promise.resolve(op.run(op.input.parse(input) as never)) as Promise<Record<string, unknown>>

        const summary = await call({ id: "bench", count: 4, seed: 3 })
        const rows = summary.variants as { index: number; seed: number; name: string; triangles: number; size: number[]; changes: string[]; asset?: unknown }[]
        assert.equal(rows.length, 4)
        assert.deepEqual(Object.keys(rows[0]), ["index", "seed", "name", "triangles", "size", "changes"])
        assert.ok(!JSON.stringify(summary).includes("base64"))
        const detail = await call({ id: "bench", count: 4, seed: 3, mode: "detail" })
        const drows = detail.variants as { asset: Asset }[]
        assert.ok(schema.parse(drows[0].asset))
        assert.deepEqual(
            drows.map((r) => r.asset),
            generateVariants(preset("bench"), { count: 4, seed: 3 }).map((v) => v.asset)
        )
        const fields = await call({ id: "bench", count: 4, seed: 3, fields: ["name", "triangles"] })
        assert.deepEqual(Object.keys((fields.variants as object[])[0]), ["name", "triangles"])

        // dryRun with save writes nothing
        const dry = await call({ id: "crate", count: 4, save: true, dryRun: true, preset: "Weathered" })
        assert.equal((dry.wouldSave as unknown[]).length, 4)
        assert.equal(dry.dryRun, true)
        assert.equal(list().length, 0)

        // Library refs: uuid, uuid@rev, uuid@approved
        const e = save({ ...preset("lamp"), name: "Test Lamp" })
        const byId = await call({ id: e.id, count: 4 })
        assert.equal((byId.base as { revision: number }).revision, 1)
        await assert.rejects(Promise.resolve().then(() => call({ id: e.id + "@approved" })), /no approved revision/)
        await assert.rejects(Promise.resolve().then(() => call({ id: "bench", preset: "Nope" })), /Unknown preset/)

        // save creates new entries, the base revision stays untouched
        const saved = await call({ id: e.id + "@1", count: 4, seed: 9, save: true })
        const ids = (saved.saved as { id: string; revision: number }[]).map((s) => s.id)
        assert.equal(new Set(ids).size, 4)
        assert.ok(!ids.includes(e.id))
        assert.equal(list().length, 5)
        assert.ok((saved.saved as { revision: number }[]).every((s) => s.revision === 1))
        const similar = await call({ id: ids[0], similar: true, count: 4 })
        assert.equal((similar.variants as unknown[]).length, 4)
    } finally {
        if (prev === undefined) delete process.env.FORMA_LIBRARY
        else process.env.FORMA_LIBRARY = prev
        fs.rmSync(dir, { recursive: true, force: true })
    }
    const after = fs.existsSync("library") ? fs.readdirSync("library", { recursive: true }).map(String).sort() : []
    assert.deepEqual(after, real, "real library unchanged")
    assert.deepEqual(after.map(realStamp), stamps)
})
