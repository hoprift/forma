/**
 * Forma 0.5.0: token-efficient agent ops, ultra MCP mode, alias backfill, racing mapping registry, readiness,
 * track packs with incremental export and the extended createForma runtime.
 * Every test works on a temporary library copy (FORMA_LIBRARY) and a fake racing folder (FORMA_RACING_DIR);
 * the real library and the racing game are never written.
 */
import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { call } from "../src/agents/ops"
import { minify, signature } from "../src/agents/ultra"
import { partRuns, familyPlan } from "../src/agents/efficiency-ops"
import { parseSource } from "../src/racing/import"
import { toCsv } from "../src/racing/mappings"
// @ts-expect-error plain JS module without types
import { createForma } from "../forma-runtime.js"

const SCOOTER = "97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed" // Sole Scooter, Monte Sole
const CRATE = "e41b94f0-2ce3-4325-8015-3a781d64c895" // Rio Fruit Crate
const LAMP = "86a048e8-2173-46e8-b1f9-38fbe833a7dd" // Sole Piazza Lamp
const RIO_BENCH = "dc34905f-60a7-4d95-b877-1b790a64515b" // Rio Promenade Bench

/** Temporary library with the given assets (all revisions + meta) and an empty fake racing folder. */
function sandbox(ids = [SCOOTER, CRATE, LAMP, RIO_BENCH], full = false) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-05-"))
    const lib = path.join(dir, "library")
    if (full) fs.cpSync("library", lib, { recursive: true, filter: (src) => !src.includes(path.sep + "racing") && !src.includes(path.sep + "clusters") })
    else {
        fs.mkdirSync(path.join(lib, "meta"), { recursive: true })
        for (const f of fs.readdirSync("library"))
            if (ids.some((p) => f.startsWith(p)) && f.endsWith(".json")) fs.copyFileSync(path.join("library", f), path.join(lib, f))
        for (const f of fs.readdirSync("library/meta"))
            if (ids.some((p) => f.startsWith(p))) fs.copyFileSync(path.join("library/meta", f), path.join(lib, "meta", f))
    }
    // Small sandboxes get a Racing fixture in the tests that need one; the full copy keeps the real notes.
    if (!full) for (const f of fs.readdirSync(lib)) if (f.startsWith("Racing-")) fs.rmSync(path.join(lib, f))
    const racing = path.join(dir, "racing")
    fs.mkdirSync(path.join(racing, "districts"), { recursive: true })
    const prev = { lib: process.env.FORMA_LIBRARY, out: process.env.FORMA_OUTPUT, racing: process.env.FORMA_RACING_DIR }
    process.env.FORMA_LIBRARY = lib
    process.env.FORMA_OUTPUT = path.join(dir, "output")
    process.env.FORMA_RACING_DIR = racing
    const restore = (k: string, v?: string) => (v === undefined ? delete process.env[k] : (process.env[k] = v))
    return {
        dir,
        lib,
        latest(id: string) {
            const versions = fs.readdirSync(lib).filter((f) => f.startsWith(id + ".") && f.endsWith(".json"))
            return Math.max(...versions.map((f) => Number(f.split(".")[1])))
        },
        racing,
        out: path.join(dir, "output"),
        revisions: () =>
            fs
                .readdirSync(lib)
                .filter((f) => f.endsWith(".json"))
                .sort(),
        close() {
            restore("FORMA_LIBRARY", prev.lib)
            restore("FORMA_OUTPUT", prev.out)
            restore("FORMA_RACING_DIR", prev.racing)
            fs.rmSync(dir, { recursive: true, force: true })
        },
    }
}
type Any = Record<string, any>
const nodeLoader = (dir: string, counter: { n: number; fail?: Set<string> }) => async (url: string) => {
    counter.n++
    if (counter.fail?.has(url)) throw new Error("simulated network error")
    const buf = fs.readFileSync(path.join(dir, url))
    const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "")
    let mesh: T.Mesh | undefined
    gltf.scene.traverse((o) => (mesh ??= (o as T.Mesh).isMesh ? (o as T.Mesh) : undefined))
    return mesh!
}

// ---------- Phase 1 ----------

test("assets_outline: compact part runs, part and field selection, full recipe only on request", async () => {
    const box = sandbox()
    try {
        // Revision 2 has individual wheel cylinders. Later revisions group the wheels.
        const ids = [SCOOTER + "@2"]
        const o = (await call("assets_outline", { ids })) as Any
        assert.equal(o.rev, 2)
        assert.equal(o.asset, undefined)
        assert.deepEqual(o.dims.length, 5)
        assert.equal(o.colors.length, 3)
        assert.ok(
            o.parts.some((p: string) => /^p0-\d+ cylinder$/.test(p)),
            "implicit IDs collapse into runs"
        )
        const sel = (await call("assets_outline", { ids, parts: ["p8", "nope"], partFields: ["at"], fields: ["tris"] })) as Any
        assert.deepEqual(Object.keys(sel).sort(), ["id", "missingParts", "partDetail", "rev", "tris"])
        assert.deepEqual(Object.keys(sel.partDetail.p8), ["at"])
        assert.deepEqual(sel.missingParts, ["nope"])
        const full = (await call("assets_outline", { ids: ["bench", CRATE], full: true })) as Any[]
        assert.equal(full.length, 2)
        assert.equal(full[0].preset, true)
        assert.equal(full[1].asset.name, "Rio Fruit Crate")
        assert.deepEqual(
            partRuns([
                { type: "box", at: [0, 0, 0] },
                { type: "box", at: [0, 0, 0] },
                { type: "box", at: [0, 0, 0], id: "lid", group: "top" },
                { type: "pipe", at: [0, 0, 0] },
            ]),
            ["p0-1 box", "lid box@top", "p3 pipe"]
        )
    } finally {
        box.close()
    }
})

test("assets_family: shared + variant deltas, axes with name template and alias prefix, all-or-nothing", async () => {
    const box = sandbox()
    try {
        const before = box.revisions().length
        const dry = (await call("assets_family", {
            base: CRATE,
            shared: { seed: 3 },
            axes: { width: [0.9, 1.1], "colors.0": ["#ff0000", "#00ff00"] },
            dryRun: true,
        })) as Any
        assert.equal(dry.items.length, 4)
        assert.equal(box.revisions().length, before, "dry run writes nothing")
        const plan = familyPlan({
            base: "x",
            axes: { width: [0.9, 1.1], "colors.0": ["#a00000", "#00a000"] },
            nameTemplate: "Crate {width}-{colors.0#} #{i}",
            aliasPrefix: "crt",
        })
        assert.deepEqual(
            plan.create.map((c) => [c.alias, (c.patches[1] as Any).name]),
            [
                ["crt-1", "Crate 0.9-1 #1"],
                ["crt-2", "Crate 0.9-2 #2"],
                ["crt-3", "Crate 1.1-1 #3"],
                ["crt-4", "Crate 1.1-2 #4"],
            ]
        )
        const made = (await call("assets_family", {
            base: CRATE,
            baseRevision: box.latest(CRATE),
            shared: { colors: { 2: "#6b4a2b" }, seed: 7 },
            variants: [{ name: "Explicit Crate", patch: { width: 1.3 } }],
            axes: { width: [0.8, 1] },
            nameTemplate: "Axis Crate {width}",
            aliasPrefix: "axis-crate",
            tags: ["fam-test"],
        })) as Any[]
        assert.equal(made.length, 3)
        assert.equal(box.revisions().length, before + 3)
        const o = (await call("assets_outline", { ids: ["axis-crate-3"] })) as Any
        assert.equal(o.name, "Axis Crate 1")
        assert.equal(o.colors[2], "#6b4a2b")
        assert.equal(o.dims[4], 7)
        const first = (await call("assets_outline", { ids: [made[0].id] })) as Any
        assert.equal(first.name, "Explicit Crate")
        assert.equal(first.dims[0], 1.3)
        const tagged = (await call("assets_meta", { ids: made.map((m) => m.id) })) as Any
        assert.ok(tagged.meta.every((m: Any) => m.tags.includes("fam-test")))
        // Revision safety and atomicity
        await assert.rejects(() => call("assets_family", { base: CRATE, baseRevision: 1, variants: [{ name: "X" }] }), /expected 1/)
        await assert.rejects(
            () => call("assets_family", { base: CRATE, variants: [{ name: "Ok" }, { name: "Too big", patch: { count: 16 } }], budget: 400 }),
            /nothing was written/
        )
        await assert.rejects(() => call("assets_family", { base: CRATE, axes: { "parts.p1": [1] } }), /top-level/)
        assert.equal(box.revisions().length, before + 3)
    } finally {
        box.close()
    }
})

test("assets_similar: local deterministic ranking, filters, breakdown on request", async () => {
    const box = sandbox()
    try {
        const a = (await call("assets_similar", { to: CRATE, limit: 5 })) as Any[]
        const b = (await call("assets_similar", { to: CRATE, limit: 5 })) as Any[]
        assert.deepEqual(a, b, "same input, same ranking")
        assert.ok(!a.some((r) => r[0] === CRATE), "excludes the asset itself")
        assert.equal(a[0][0], "crate", "the crate preset is the closest reusable base in this small library")
        assert.ok(a.every((r, i) => i === 0 || r[2] <= a[i - 1][2]))
        const q = (await call("assets_similar", { query: "bench", size: [1.8, 0.9, 0.6], presets: false, detail: true })) as Any[]
        assert.equal(q[0].id, RIO_BENCH)
        assert.ok(q[0].parts.name > 0 && "size" in q[0].parts)
        const rio = (await call("assets_similar", { query: "crate", track: "Rio" })) as Any[]
        assert.ok(rio.length >= 1 && rio.every((r) => r[0] !== "crate"))
        await assert.rejects(() => call("assets_similar", {}), /Give to/)
    } finally {
        box.close()
    }
})

test("assets_check: batch audit over all LODs, grouped problems, tag selection, unresolved refs", async () => {
    const box = sandbox()
    try {
        await call("assets_meta", { ids: [CRATE, LAMP], addTags: ["chk"] })
        const r = (await call("assets_check", { ids: ["bench", "missing-thing"], tags: ["chk"] })) as Any
        assert.equal(r.checked, 3)
        assert.equal(r.passed + r.warnings + r.errors, 4, "unresolved refs count as errors")
        assert.equal(r.unresolved[0].ref, "missing-thing")
        for (const [id, severity, detail, assets] of r.issues ?? []) {
            assert.ok(typeof id === "string" && ["error", "warning"].includes(severity) && typeof detail === "string")
            assert.ok(Array.isArray(assets) && assets.length >= 1)
        }
        const d = (await call("assets_check", { ids: [CRATE], detail: true })) as Any
        assert.equal(d.items[0].lods.length, 3, "all three LODs measured")
        assert.equal(d.items[0].roundTrip, true)
        const strict = (await call("assets_check", { ids: [CRATE], budget: { triangles: [100, 80, 40] } })) as Any
        assert.equal(strict.warnings, 1, "over budget is a warning, as in assets_audit")
        assert.ok(strict.issues.some((x: Any[]) => x[0] === "budget"))
        await assert.rejects(() => call("assets_check", { tags: ["nothing-has-this"] }), /Give ids or tags/)
    } finally {
        box.close()
    }
})

test("ultra mode: one tool, signatures on demand, minified answers", async () => {
    assert.deepEqual(minify({ a: 1.23456, b: null, c: false, d: [], e: {}, f: [{ id: "x", revision: 1, triangles: 9, alias: "y" }] }), {
        a: 1.235,
        f: [["y", 1, 9]],
    })
    assert.deepEqual(minify([{ id: "x", revision: 2, triangles: 5 }]), [["x", 2, 5]])
    const { ops } = await import("../src/agents/ops")
    assert.match(signature(ops.assets_family), /^\{base:str,.*variants\?:\{name\?:str,alias\?:str,patch\?:obj\}\[\].*\}$/)
    const box = sandbox()
    const client = new Client({ name: "t", version: "1" })
    try {
        await client.connect(
            new StdioClientTransport({
                command: process.execPath,
                args: ["--import", "tsx", "mcp.ts"],
                env: { ...(process.env as Record<string, string>), FORMA_MCP_TOOLS: "ultra" },
            })
        )
        const tools = (await client.listTools()).tools
        assert.deepEqual(
            tools.map((t) => t.name),
            ["forma"]
        )
        assert.ok(JSON.stringify(tools).length < 1600)
        const ask = async (op: string, a: Any = {}) => {
            const r = await client.callTool({ name: "forma", arguments: { op, a } })
            return { error: !!r.isError, value: JSON.parse((r.content as { text: string }[])[0].text) }
        }
        const help = await ask("help", { op: "assets_check" })
        assert.match(help.value.a, /ids\?:str\[\]/)
        const fam = await ask("assets_family", { base: CRATE, axes: { width: [0.9, 1.1] }, aliasPrefix: "ultra-crate" })
        assert.deepEqual(
            fam.value.map((x: unknown[]) => x[0]),
            ["ultra-crate-1", "ultra-crate-2"]
        )
        const search = await ask("search", { id: "scooter" })
        assert.ok(Array.isArray(search.value[0]))
        const bad = await ask("nope")
        assert.equal(bad.error, true)
        assert.equal(bad.value.error.code, "NOT_FOUND")
    } finally {
        await client.close()
        box.close()
    }
})

// ---------- Phase 2 ----------

test("alias backfill: deterministic plan, numbered collisions, manual aliases kept, explicit apply, no revisions", async () => {
    const box = sandbox()
    try {
        // Two assets with the same name collide; one manual alias must survive.
        const twin = (await call("assets_batch", { create: [{ from: CRATE, patch: { name: "Rio Fruit Crate" } }] })) as Any[]
        await call("assets_meta", { ids: [LAMP], patch: { alias: "my-lamp" } })
        const before = box.revisions()
        const a = (await call("assets_alias_backfill", {})) as Any
        const b = (await call("assets_alias_backfill", {})) as Any
        assert.equal(a.planHash, b.planHash)
        assert.equal(a.kept, 1)
        assert.equal(a.proposed, 4)
        const plan = Object.fromEntries(a.items.map((x: string[]) => [x[0], x[1]]))
        assert.equal(plan[CRATE], "rio-fruit-crate", "the older asset keeps the plain name")
        assert.equal(plan[twin[0].id], "rio-fruit-crate-2")
        assert.equal(plan[LAMP], undefined)
        await assert.rejects(() => call("assets_alias_backfill", { apply: true }), /planHash/)
        await assert.rejects(() => call("assets_alias_backfill", { apply: true, planHash: "0000" }), /changed since the dry run/)
        const applied = (await call("assets_alias_backfill", { apply: true, planHash: a.planHash })) as Any
        assert.equal(applied.applied, 4)
        assert.deepEqual(box.revisions(), before, "metadata only")
        assert.equal(((await call("assets_outline", { ids: ["rio-fruit-crate-2"] })) as Any).id, twin[0].id)
        assert.equal(((await call("assets_outline", { ids: ["rio-fruit-crate"] })) as Any).id, CRATE)
        assert.equal(((await call("assets_meta", { ids: [LAMP] })) as Any).meta[0].alias, "my-lamp")
        assert.equal(((await call("assets_alias_backfill", {})) as Any).proposed, 0)
    } finally {
        box.close()
    }
})

const FIXTURE = `# Racing · Test

| Modell | Quelle | ID | Maße | LOD 0 / 1 / 2 | Besonderheit |
|---|---|---|---|---|---|
| Rio Fruit Crate | breakables.js · rio / fruit | ${CRATE} | 1 × 1 × 1 | 1 / 1 / 1 | x |
| Sole Scooter | sole-streets.js · scooter | ${SCOOTER} | 1 × 1 × 1 | 1 / 1 / 1 | x |
| Sole Piazza Lamp | districts/leipzig-park.js · 10–20 | ${LAMP} | 1 × 1 × 1 | 1 / 1 / 1 | track mismatch |
| Rio Promenade Bench | scene-life.js · 5–9 | ${RIO_BENCH} | 1 × 1 × 1 | 1 / 1 / 1 | track from name |
| Ghost Prop | venues.js · 1–2 | 00000000-0000-4000-8000-000000000000 | 1 × 1 × 1 | 1 / 1 / 1 | missing |
`
const FIXTURE_REV2 = `# Racing · Revision 2

| Modell | Quelle | ID | Maße | Dreiecke LOD 0 / 1 / 2 |
|---|---|---|---|---|
| Rio Fruit Crate | breakables.js · rio / fruit | ${CRATE} | 1 × 1 × 1 | 1 / 1 / 1 |
`
function racingFixture(box: ReturnType<typeof sandbox>) {
    fs.writeFileSync(path.join(box.lib, "Racing-90.md"), FIXTURE)
    fs.writeFileSync(path.join(box.lib, "Racing-91.md"), FIXTURE_REV2)
    fs.writeFileSync(path.join(box.racing, "breakables.js"), "const v = { rio: { kind: 'fruit' } }\n")
    fs.writeFileSync(path.join(box.racing, "sole-streets.js"), "export function scooter() {}\n")
    fs.writeFileSync(path.join(box.racing, "scene-life.js"), "\n".repeat(40))
    fs.writeFileSync(path.join(box.racing, "districts", "leipzig-park.js"), "\n".repeat(40))
}

test("racing import: parses notes, cautious confidence, never verified, idempotent, revision notes merged", async () => {
    const box = sandbox()
    try {
        racingFixture(box)
        assert.deepEqual(parseSource("districts/leipzig-centre.js · 418–432"), {
            file: "districts/leipzig-centre.js",
            fn: "418–432",
            lines: [418, 432],
            track: "Leipzig",
            tokens: [],
        })
        assert.equal(parseSource("breakables.js · savanna / cargo")!.track, "Safari")
        const dry = (await call("racing_import", { detail: true })) as Any
        assert.equal(dry.rows, 6)
        assert.equal(dry.candidates, 5, "Revision 2 note merges into the first row")
        assert.deepEqual(dry.problems, [])
        const by = Object.fromEntries(dry.items.map((c: Any) => [c.key, c]))
        assert.equal(by["rio-fruit-crate"].confidence, "high")
        assert.equal(by["rio-fruit-crate"].track, "Rio")
        assert.deepEqual(by["rio-fruit-crate"].classes, ["interactive", "collision"])
        assert.equal(by["rio-fruit-crate"].origin, "Racing-90.md, Racing-91.md")
        assert.equal(by["sole-scooter"].confidence, "high")
        assert.equal(by["sole-piazza-lamp"].confidence, "low", "source track Leipzig vs name track Monte Sole")
        assert.equal(by["rio-promenade-bench"].confidence, "medium", "line range cannot be verified")
        assert.equal(by["ghost-prop"].confidence, "low")
        assert.equal(by["ghost-prop"].asset, undefined)
        assert.ok(dry.items.every((c: Any) => c.status === "imported"))
        assert.equal(fs.existsSync(path.join(box.lib, "racing", "mappings.json")), false, "dry run writes nothing")
        const applied = (await call("racing_import", { apply: true })) as Any
        assert.equal(applied.added, 5)
        // A reviewer's change survives a second import.
        const list = (await call("racing_mappings", { query: "rio-fruit" })) as Any
        await call("racing_mapping_save", { items: [{ id: list.items[0].id, status: "reviewed", notes: "checked" }], expectedEtag: list.etag })
        const again = (await call("racing_import", { apply: true })) as Any
        assert.equal(again.added, 0)
        assert.equal(((await call("racing_mappings", { query: "rio-fruit" })) as Any).items[0].status, "reviewed")
        // Without the racing folder nothing is high confidence.
        process.env.FORMA_RACING_DIR = path.join(box.dir, "nowhere")
        const blind = (await call("racing_import", { detail: true })) as Any
        assert.equal(blind.confidence.high ?? 0, 0)
    } finally {
        box.close()
    }
})

test("mapping registry: rules, etag conflicts, one asset on several tracks, reports and filters", async () => {
    const box = sandbox()
    try {
        const base = { sourceFile: "breakables.js", sourceFunction: "rio / fruit", asset: "rio-fruit-crate" }
        await call("assets_meta", { ids: [CRATE], patch: { alias: "rio-fruit-crate" } })
        const r1 = (await call("racing_mapping_save", { items: [{ ...base, key: "fruit-crate", track: "Rio", classes: ["static"] }] })) as Any
        assert.equal(r1.etag, 1)
        const r2 = (await call("racing_mapping_save", { items: [{ ...base, key: "fruit-crate", track: "Hawaii" }], expectedEtag: 1 })) as Any
        assert.equal(r2.etag, 2)
        await assert.rejects(() => call("racing_mapping_save", { items: [{ ...base, key: "x", track: "Rio" }], expectedEtag: 1 }), /etag 2/)
        const ls = (await call("racing_mappings", { asset: CRATE })) as Any
        assert.equal(ls.total, 2, "one asset, two tracks")
        assert.ok(
            ls.items.every((m: Any) => m.asset === CRATE),
            "aliases are stored as UUIDs"
        )
        const rio = ls.items.find((m: Any) => m.track === "Rio")
        // Low confidence can never be verified; verified needs a pinned revision.
        await assert.rejects(() => call("racing_mapping_save", { items: [{ id: rio.id, status: "verified" }] }), /Low-confidence/)
        await assert.rejects(() => call("racing_mapping_save", { items: [{ id: rio.id, status: "verified", confidence: "high" }] }), /pinned revision/)
        const ok = (await call("racing_mapping_save", { items: [{ id: rio.id, status: "verified", confidence: "high", revision: 2 }] })) as Any
        assert.equal(ok.saved[0][3], "verified")
        await assert.rejects(() => call("racing_mapping_save", { items: [{ key: "bad", sourceFile: "a.js", asset: CRATE, cluster: "c" }] }), /not both/)
        await assert.rejects(
            () => call("racing_mapping_save", { items: [{ key: "bad", sourceFile: "a.js", asset: "no-such-alias" }] }),
            /Unknown asset ID or alias/
        )
        await call("racing_mapping_save", { items: [{ key: "open-end", sourceFile: "venues.js", track: "Rio" }] })
        const missing = (await call("racing_mappings", { missing: true })) as Any
        assert.deepEqual(
            missing.items.map((m: Any) => m.key),
            ["open-end"]
        )
        const csv = (await call("racing_mappings", { track: "Rio", report: "csv", inline: true })) as Any
        assert.match(csv.text.split("\n")[0], /^id,key,track,sourceFile/)
        assert.equal(csv.text.trim().split("\n").length, 3)
        const json = (await call("racing_mappings", { report: "json", file: "maps" })) as Any
        const parsed = JSON.parse(fs.readFileSync(json.file, "utf8"))
        assert.equal(parsed.format, "forma.racing-report")
        assert.equal(parsed.mappings.length, 3)
        assert.equal(toCsv([{ id: "a", key: 'q"x,y' }]).split("\n")[1], 'a,"q""x,y",,,,,,,,,,,,')
        const removed = (await call("racing_mapping_save", { remove: [missing.items[0].id] })) as Any
        assert.equal(removed.removed, 1)
    } finally {
        box.close()
    }
})

test("readiness: missing references, invalid revisions, duplicate aliases, approvals, missing GLBs", async () => {
    const box = sandbox()
    try {
        // The fixture needs an unapproved lamp regardless of the live library's release state.
        fs.writeFileSync(path.join(box.lib, "meta", LAMP + ".json"), JSON.stringify({ id: LAMP, status: "Draft" }))
        await call("racing_mapping_save", {
            items: [
                { key: "crate", sourceFile: "breakables.js", track: "Rio", asset: CRATE, revision: 9, classes: ["static"], confidence: "high" },
                { key: "lamp", sourceFile: "sole.js", track: "Monte Sole", asset: LAMP, classes: ["static"], confidence: "high", status: "approved" },
                { key: "ghost", sourceFile: "x.js", track: "Rio", asset: "00000000-0000-4000-8000-000000000000" },
                { key: "nothing", sourceFile: "x.js", track: "Rio" },
            ],
        })
        // Hand-edited metadata with a duplicated alias.
        for (const id of [CRATE, SCOOTER]) {
            const f = path.join(box.lib, "meta", id + ".json")
            const m = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : { id }
            fs.writeFileSync(f, JSON.stringify({ ...m, id, alias: "twin" }))
        }
        const r = (await call("racing_readiness", { detail: true })) as Any
        const codes = (track: string) => r.tracks.find((t: Any) => t.track === track).problems
        assert.deepEqual(Object.keys(codes("Rio")).sort(), [
            "duplicate-alias",
            "invalid-revision",
            "low-confidence",
            "missing-reference",
            "unclassified",
            "unresolved",
        ])
        assert.equal(r.tracks.find((t: Any) => t.track === "Rio").ready, false)
        const sole = r.tracks.find((t: Any) => t.track === "Monte Sole")
        assert.equal(sole.ready, true, "approved, classified, high confidence, no errors")
        const prod = (await call("racing_readiness", { track: "Monte Sole", production: true, detail: true })) as Any
        assert.equal(prod.tracks[0].ready, false)
        assert.ok(prod.problems.some((p: Any) => p.code === "not-approved"))
        await call("assets_approve", { id: LAMP, revision: 1 })
        await call("runtime_track_pack", { tracks: ["Monte Sole"], production: true, dir: "pack", lods: [0] })
        const withPack = (await call("racing_readiness", { track: "Monte Sole", production: true, package: "pack", detail: true })) as Any
        assert.equal(withPack.tracks[0].ready, true)
        fs.rmSync(path.join(box.out, "pack", "assets"), { recursive: true })
        const broken = (await call("racing_readiness", { track: "Monte Sole", production: true, package: "pack", report: "md", file: "ready" })) as Any
        assert.equal(broken.tracks[0].ready, false)
        assert.match(fs.readFileSync(broken.file, "utf8"), /missing-glb/)
    } finally {
        box.close()
    }
})

// ---------- Phase 3 ----------

test("track packs: shared GLBs once, per-track manifests, deterministic, production pins approved revisions", async () => {
    const box = sandbox()
    try {
        const crateRef = CRATE + "@" + box.latest(CRATE)
        fs.writeFileSync(path.join(box.lib, "meta", CRATE + ".json"), JSON.stringify({ id: CRATE, status: "Draft" }))
        await call("cluster_save", {
            id: "rio-corner",
            expectedRevision: 0,
            members: [{ ref: { asset: CRATE } }, { ref: { asset: "bench" }, position: [2, 0, 0] }],
        })
        await call("racing_mapping_save", {
            items: [
                {
                    key: "fruit-crate",
                    sourceFile: "breakables.js",
                    track: "Rio",
                    asset: CRATE,
                    classes: ["interactive"],
                    transform: { position: [0, 0.1, 0], rotation: [0, 1.5708, 0], scale: [1, 1, 1] },
                },
                { key: "corner", sourceFile: "scene-life.js", track: "Rio", cluster: "rio-corner" },
                { key: "fruit-crate", sourceFile: "breakables.js", track: "Hawaii", asset: CRATE },
                { key: "lamp", sourceFile: "sole.js", track: "Monte Sole", asset: LAMP },
                { key: "old", sourceFile: "sole.js", track: "Monte Sole", asset: SCOOTER, status: "legacy-removed" },
                { key: "todo", sourceFile: "sole.js", track: "Monte Sole" },
            ],
        })
        const a = (await call("runtime_track_pack", { tracks: ["Rio", "Hawaii", "Monte Sole"], dir: "tracks", detail: true })) as Any
        assert.deepEqual(a.tracks.Rio, { props: 2, assets: 2, manifest: "track-rio.json" })
        assert.equal(a.tracks.Hawaii.assets, 1)
        assert.equal(a.assets, 3, "crate shared by Rio and Hawaii, bench from the cluster, lamp; scooter is legacy")
        assert.equal(a.skipped, 1)
        assert.equal(a.changes.added, a.files)
        const dir = path.join(box.out, "tracks")
        const forma = JSON.parse(fs.readFileSync(path.join(dir, "forma.json"), "utf8"))
        assert.equal(forma.createdAt, undefined)
        assert.deepEqual(Object.keys(forma.tracks), ["Hawaii", "Monte Sole", "Rio"])
        assert.equal(forma.tracks.Rio.props["fruit-crate"].asset, crateRef)
        assert.deepEqual(forma.tracks.Rio.props["fruit-crate"].transform.position, [0, 0.1, 0])
        const rio = JSON.parse(fs.readFileSync(path.join(dir, "track-rio.json"), "utf8"))
        assert.deepEqual(Object.keys(rio.assets).sort(), ["bench", crateRef])
        assert.ok(rio.props.corner.cluster === "rio-corner" && rio.clusters["rio-corner"])
        const glbs = fs.readdirSync(path.join(dir, "assets"))
        assert.equal(glbs.length, 3)
        // Deterministic and incremental: a second run changes nothing and generates no GLB.
        const bytes = fs.readFileSync(path.join(dir, "forma.json"), "utf8")
        const b = (await call("runtime_track_pack", { tracks: ["Rio", "Hawaii", "Monte Sole"], dir: "tracks" })) as Any
        assert.deepEqual(b.changes, { added: 0, changed: 0, unchanged: a.files, obsolete: 0, removed: 0 })
        assert.equal(fs.readFileSync(path.join(dir, "forma.json"), "utf8"), bytes)
        // Production: approval required, then the approved revision is pinned even when newer revisions exist.
        await assert.rejects(() => call("runtime_track_pack", { tracks: ["Rio"], production: true, dir: "prod" }), /cannot be packed for production/)
        await call("assets_approve", { id: CRATE, revision: 1 })
        const p = (await call("runtime_track_pack", { tracks: ["Hawaii"], production: true, dir: "prod", lods: [0] })) as Any
        assert.equal(p.assets, 1)
        const prod = JSON.parse(fs.readFileSync(path.join(box.out, "prod", "forma.json"), "utf8"))
        assert.deepEqual(Object.keys(prod.assets), [CRATE + "@1"])
        await assert.rejects(() => call("runtime_track_pack", { tracks: ["Atlantis"] }), /No mappings for track/)
    } finally {
        box.close()
    }
})

test("incremental export: changed, unchanged, obsolete; prune deletes only files it wrote", async () => {
    const box = sandbox()
    try {
        await call("racing_mapping_save", {
            items: [
                { key: "crate", sourceFile: "breakables.js", track: "Rio", asset: CRATE },
                { key: "bench", sourceFile: "scene-life.js", track: "Rio", asset: RIO_BENCH },
            ],
        })
        const first = (await call("runtime_track_pack", { tracks: ["Rio"], dir: "inc" })) as Any
        const dir = path.join(box.out, "inc")
        fs.writeFileSync(path.join(dir, "notes-by-the-game-team.txt"), "keep me")
        fs.mkdirSync(path.join(dir, "assets", "custom"), { recursive: true })
        fs.writeFileSync(path.join(dir, "assets", "custom", "mine.glb"), "keep me too")
        // New revision of the bench: its three GLBs and the manifests change, the crate stays.
        const previousRevision = box.latest(RIO_BENCH)
        await call("assets_batch", { update: [{ id: RIO_BENCH, patch: { width: 1.2 } }] })
        const second = (await call("runtime_track_pack", { tracks: ["Rio"], dir: "inc", detail: true })) as Any
        assert.equal(second.changes.added, 3, "new bench revision")
        assert.equal(second.changes.unchanged, 3 + 4, "crate LODs + runtime scripts")
        for (const script of ["runtime.js", "forma-runtime.js", "forma-game.js", "game-cache.js"])
            assert.ok(second.report.unchanged.includes(script), script)
        assert.equal(second.changes.changed, 2, "forma.json + track-rio.json")
        assert.equal(second.changes.obsolete, 3, "old bench revision")
        assert.ok(
            second.report.obsolete.every((f: string) => f.includes(RIO_BENCH + "-v" + previousRevision + "/")),
            "files of the previous bench revision"
        )
        assert.equal(fs.existsSync(path.join(dir, second.report.obsolete[0])), true, "reported, not deleted")
        const pruned = (await call("runtime_track_pack", { tracks: ["Rio"], dir: "inc", prune: true, detail: true })) as Any
        assert.equal(pruned.changes.removed, 3)
        assert.equal(fs.existsSync(path.join(dir, second.report.obsolete[0])), false)
        assert.equal(fs.readFileSync(path.join(dir, "notes-by-the-game-team.txt"), "utf8"), "keep me")
        assert.equal(fs.readFileSync(path.join(dir, "assets", "custom", "mine.glb"), "utf8"), "keep me too")
        assert.equal(first.files, 3 * 2 + 2 + 4)
        // runtime_export uses the same cache.
        const r1 = (await call("runtime_export", { assets: [CRATE], dir: "rt", lods: [0] })) as Any
        const r2 = (await call("runtime_export", { assets: [CRATE], dir: "rt", lods: [0] })) as Any
        assert.equal(r1.changes.added, 6)
        assert.equal(r2.changes.unchanged, 5, "GLB and scripts; forma.json carries a timestamp")
    } finally {
        box.close()
    }
})

test("runtime: preload, preloadTrack, has, progress, prop transforms, failures with retry, track switch, disposal", async () => {
    const box = sandbox()
    try {
        await call("assets_meta", { ids: [CRATE], patch: { alias: "rio-fruit-crate" } })
        await call("cluster_save", {
            id: "rio-corner",
            expectedRevision: 0,
            members: [{ ref: { asset: CRATE } }, { ref: { asset: "bench" }, position: [2, 0, 0] }],
        })
        await call("racing_mapping_save", {
            items: [
                {
                    key: "fruit-crate",
                    sourceFile: "breakables.js",
                    track: "Rio",
                    asset: CRATE,
                    transform: { position: [0, 1, 0], rotation: [0, 0, 0], scale: [2, 2, 2] },
                },
                { key: "corner", sourceFile: "scene-life.js", track: "Rio", cluster: "rio-corner" },
                { key: "lamp", sourceFile: "sole.js", track: "Monte Sole", asset: LAMP },
                { key: "fruit-crate", sourceFile: "sole.js", track: "Monte Sole", asset: SCOOTER },
            ],
        })
        await call("runtime_track_pack", { tracks: ["Rio", "Monte Sole"], dir: "game" })
        const dir = path.join(box.out, "game")
        const manifest = JSON.parse(fs.readFileSync(path.join(dir, "forma.json"), "utf8"))
        const scene = new T.Scene()
        const counter = { n: 0, fail: new Set<string>() }
        const progress: Any[] = []
        const errors: Any[] = []
        const forma = await createForma(scene, manifest, {
            load: nodeLoader(dir, counter),
            retries: 1,
            retryDelay: 1,
            onProgress: (p: Any) => progress.push(p),
            onError: (e: Any) => errors.push(e),
        })
        assert.deepEqual(forma.tracks(), ["Monte Sole", "Rio"])
        assert.equal(forma.has("fruit-crate"), false, "key exists on two tracks and no track is active")
        assert.equal(forma.has("fruit-crate", "Rio"), true)
        assert.equal(forma.has("rio-fruit-crate"), true)
        assert.equal(forma.has("rio-corner"), true)
        assert.equal(forma.has("nope"), false)
        assert.throws(
            () => forma.spawn("nope"),
            (e: Any) => e.code === "UNKNOWN_NAME"
        )
        await assert.rejects(
            () => forma.preloadTrack("Atlantis"),
            (e: Any) => e.code === "UNKNOWN_TRACK"
        )
        await forma.preloadTrack("Rio")
        assert.equal(forma.track, "Rio")
        assert.equal(counter.n, 6, "crate and bench, three LODs each, nothing else")
        assert.deepEqual(progress.at(-1), { loaded: 6, failed: 0, total: 6, url: progress.at(-1).url })
        const crate = forma.spawn("fruit-crate", [10, 0, 0])
        const e = new T.Vector3().setFromMatrixPosition(crate.matrix)
        assert.deepEqual(e.toArray(), [10, 1, 0], "mapping transform applied after the game transform")
        assert.ok(Math.abs(new T.Vector3().setFromMatrixScale(crate.matrix).x - 2) < 1e-9)
        forma.move(crate, [20, 0, 0])
        assert.deepEqual(new T.Vector3().setFromMatrixPosition(crate.matrix).toArray(), [20, 1, 0])
        const corner = forma.spawn("corner", [0, 0, 5])
        assert.equal(corner.children.length, 2)
        for (let i = 0; i < 40; i++) forma.spawn("rio-fruit-crate", [i, 0, -5])
        await forma.ready
        forma.update(new T.PerspectiveCamera())
        assert.equal(forma.stats().instances, 1 + 2 + 40)
        assert.equal(counter.n, 6, "no file loaded twice")
        // Track switch: clear instances, release GPU memory, preload the next track.
        forma.clear()
        assert.equal(forma.stats().instances, 0)
        assert.equal(forma.release(), 2)
        assert.equal(forma.stats().files, 0)
        // A failing file: retried, then reported; retry() succeeds once the file is back.
        const lampFile = manifest.assets[Object.keys(manifest.assets).find((k) => k.startsWith(LAMP))!].lods[1]
        counter.fail.add(lampFile)
        const before = counter.n
        await assert.rejects(
            () => forma.preloadTrack("Monte Sole"),
            (err: Any) => err.code === "LOAD_FAILED" && err.failed.length === 1
        )
        assert.equal(counter.n - before, 6 + 1, "two assets, one extra attempt for the failing file")
        assert.equal(errors.length, 1)
        assert.equal(errors[0].code, "LOAD_FAILED")
        assert.equal(forma.failed().length, 1)
        const lamp = forma.spawn("lamp", [0, 0, 0])
        await assert.rejects(() => lamp.ready)
        assert.equal(forma.spawn("fruit-crate", [0, 0, 0]).key.startsWith(SCOOTER), true, "active track Monte Sole now")
        counter.fail.clear()
        await forma.retry()
        await lamp.ready
        assert.equal(forma.failed().length, 0)
        forma.update(new T.PerspectiveCamera())
        assert.equal(forma.stats().failed, 0)
        // Disposal frees everything; geometry that arrives later is freed at once.
        const slow = await createForma(new T.Scene(), manifest, {
            load: async (url: string) => {
                await new Promise((r) => setTimeout(r, 20))
                return nodeLoader(dir, { n: 0 })(url)
            },
        })
        const pending = slow.preload("lamp")
        slow.dispose()
        await assert.rejects(() => pending)
        assert.throws(
            () => slow.spawn("lamp"),
            (err: Any) => err.code === "DISPOSED"
        )
        forma.dispose()
        assert.equal(scene.children.length, 0)
    } finally {
        box.close()
    }
})

test("large library: plan and export a pack over 500+ mapped assets", async () => {
    const box = sandbox([], true)
    try {
        const imp = (await call("racing_import", { apply: true })) as Any
        assert.ok(imp.added > 500, "real Racing notes give " + imp.added + " candidates")
        const tracks = ((await call("racing_mappings", { limit: 1 })) as Any).stats.byTrack
        const names = Object.keys(tracks).filter((t) => t !== "(no track)")
        const t0 = performance.now()
        const dry = (await call("runtime_track_pack", { tracks: names, dir: "all", dryRun: true })) as Any
        const ms = performance.now() - t0
        assert.ok(dry.assets > 500, dry.assets + " assets")
        assert.equal(dry.changes.added, dry.files)
        assert.ok(ms < 60000, "planning took " + Math.round(ms) + " ms")
        const r = (await call("racing_readiness", {})) as Any
        assert.equal(r.ready, 0, "imported candidates never make a track ready")
        assert.ok(r.mappings > 500)
    } finally {
        box.close()
    }
})
