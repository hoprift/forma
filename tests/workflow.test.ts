/**
 * Forma 0.6.0: modelling with little context. Forma Script, components, semantic edits, sessions with delta answers,
 * workflow op, token budget, context selection, cache, visual diff and the ultra dispatcher.
 * Every test works on a temporary library, output and session folder; the real library is never written.
 */
import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { schema } from "../catalog"
import { build, stats } from "../model"
import { call } from "../src/agents/ops"
import { runScript, evalNumber, parseValue } from "../src/agents/script"
import { transformParts } from "../src/agents/components"
import { select, boundsOf } from "../src/agents/semantic"
import { withBudget, more, estimateTokens } from "../src/agents/budget"
import { compactIds, delta, snapshot } from "../src/agents/workflow-ops"
import { taskWords } from "../src/agents/workflow-ops"
import { hashOf, stableJson, memo, cacheStats } from "../src/core/cache"
import { copies } from "../src/core/parts"
import { closeRenderPage } from "../src/agents/browser"

const SCOOTER = "97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed"
const CART = `new Market Cart
colors #c8402f #f2e6c8 #2b2f36
box#frame size=1.3,.07,.72 at=0,.36,0 c=2
planks#bed n=6 len=1.36 w=.11 gap=.014 at=0,.395,0
wheel#w r=.3 w=.07 spokes=8 axis=z at=.2,.3,.43 mirror=z
legs#stand w=.12 d=.6 h=.33 t=.04 at=-.55,0,0
handle#bar w=.6 h=.32 dir=z at=-.66,.5,0 yaw=-90`

function sandbox(ids = [SCOOTER]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-06-"))
    const lib = path.join(dir, "library")
    fs.mkdirSync(path.join(lib, "meta"), { recursive: true })
    for (const f of fs.readdirSync("library")) if (ids.some((p) => f.startsWith(p)) && f.endsWith(".json")) fs.copyFileSync(path.join("library", f), path.join(lib, f))
    for (const f of fs.readdirSync("library/meta")) if (ids.some((p) => f.startsWith(p))) fs.copyFileSync(path.join("library/meta", f), path.join(lib, "meta", f))
    const keys = ["FORMA_LIBRARY", "FORMA_OUTPUT", "FORMA_SESSIONS", "FORMA_CACHE"] as const
    const prev = Object.fromEntries(keys.map((k) => [k, process.env[k]]))
    process.env.FORMA_LIBRARY = lib
    process.env.FORMA_OUTPUT = path.join(dir, "output")
    process.env.FORMA_SESSIONS = path.join(dir, "sessions")
    process.env.FORMA_CACHE = path.join(dir, "cache")
    return {
        dir,
        lib,
        out: path.join(dir, "output"),
        revisions: () => fs.readdirSync(lib).filter((f) => f.endsWith(".json")),
        close() {
            for (const k of keys) prev[k] === undefined ? delete process.env[k] : (process.env[k] = prev[k])
            fs.rmSync(dir, { recursive: true, force: true })
        },
    }
}
type Any = Record<string, any>

test("script values: arithmetic, vectors, point lists, colours, words", () => {
    assert.equal(evalNumber(".4*2+(1-.5)/2"), 1.05)
    assert.equal(evalNumber("-.25"), -0.25)
    assert.throws(() => evalNumber("process.exit()"))
    assert.deepEqual(parseValue("0,.5*2,-1"), [0, 1, -1])
    assert.deepEqual(parseValue("0,0,0/0,1,0"), [
        [0, 0, 0],
        [0, 1, 0],
    ])
    assert.equal(parseValue("#AABBCC"), "#aabbcc")
    assert.equal(parseValue("gable"), "gable")
})

test("Forma Script compiles to an editable, grounded recipe with groups per component instance", () => {
    const r = runScript(undefined, CART)
    const a = schema.parse(r.asset)
    assert.deepEqual(r.created, ["frame", "bed", "w", "stand", "bar"])
    assert.equal(a.kind, "assembly")
    assert.equal(a.name, "Market Cart")
    assert.deepEqual(
        a.groups!.map((g) => [g.id, g.name]),
        [
            ["bed", "planks"],
            ["w", "wheel"],
            ["stand", "legs"],
            ["bar", "handle"],
        ]
    )
    assert.ok(a.parts!.every((p) => p.id && /^[A-Za-z0-9_-]{1,40}$/.test(p.id)))
    // Recipe rotations are radians; the script wrote yaw=-90 degrees.
    assert.equal(a.parts!.find((p) => p.id === "bar-grip")!.yaw, -1.570796)
    const m = build(a)
    const s = stats(m)
    assert.ok(s.triangles > 300 && s.triangles < 2000, String(s.triangles))
    // Wheels touch the ground: tyre radius 0.3 at axle height 0.3.
    assert.ok(Math.abs(boundsOf(a).get("w-tyre")!.min.y) < 1e-3)
    m.geometry.dispose()
    m.material.dispose()
})

test("errors name the line and list what exists", () => {
    assert.throws(() => runScript(undefined, "box#a\nwheeel r=.3"), /line 2 .*Unknown command wheeel.*wheel/)
    assert.throws(() => runScript(runScript(undefined, CART).asset, "scale foo 2"), /Nothing matches "foo". Known: .*wheel/)
    assert.throws(() => runScript(undefined, "box#a\nbox#a"), /ID a exists/)
    assert.throws(() => runScript(undefined, Array.from({ length: 49 }, (_, i) => "box at=" + i + ",0,0").join("\n")), /49 parts, at most 48/)
})

test("radial centre and mirror planes follow placement, scale and quarter turns", () => {
    const spokes = runScript(undefined, "wheel#w r=.3 spokes=4 axis=x at=2,.3,1").asset.parts!.find((p) => p.id === "w-spokes")!
    assert.deepEqual(spokes.radialCenter, [2, 0.3, 1])
    // Every spoke copy circles the hub, not the model origin.
    for (const c of copies(spokes)) assert.ok(Math.hypot(c.at[1] - 0.3, c.at[2] - 1) < 0.3 && Math.abs(c.at[0] - 2) < 1e-6)
    const legs = runScript(undefined, "legs#l w=.8 d=.4 at=3,0,0").asset.parts![0]
    assert.equal(legs.mirrorOffset, 3)
    const turned = transformParts([legs], { origin: [3, 0, 0], yaw: 90 })[0]
    assert.equal(turned.mirrorAxis, "z")
    assert.throws(() => transformParts([legs], { yaw: 45 }), /steps of 90/)
    // A mirrored instance of a component that mirrors internally gets the second pair as its own part.
    const pair = runScript(undefined, "legs#l w=.8 d=.4 at=1,0,0 mirror=x").asset
    assert.deepEqual(
        pair.parts!.map((p) => [p.id, p.mirrorOffset]),
        [
            ["l-legs", 1],
            ["l-legs-m", -1],
        ]
    )
})

test("semantic edits: selectors, plural and German names, per-unit scale, align, replace keeps IDs", () => {
    const a = schema.parse(runScript(undefined, CART).asset)
    assert.deepEqual(
        select(a, "wheels").map((u) => u.id),
        ["w"]
    )
    assert.deepEqual(
        select(a, "räder").map((u) => u.id),
        ["w"]
    )
    assert.deepEqual(
        select(a, "type:box").map((u) => u.id),
        ["frame", "bed-boards", "w-spokes", "stand-legs"]
    )
    assert.deepEqual(
        select(a, "b*").map((u) => u.id).sort(),
        ["bar", "bed"]
    )
    const before = boundsOf(a).get("w-tyre")!.clone()
    const b = schema.parse(runScript(a, "scale wheels 1.2").asset)
    const after = boundsOf(b).get("w-tyre")!
    // Scaled about its base point: still on the ground, 20 % taller, same IDs.
    assert.ok(Math.abs(after.min.y) < 1e-3)
    assert.ok(Math.abs((after.max.y - after.min.y) / (before.max.y - before.min.y) - 1.2) < 0.01)
    assert.deepEqual(
        b.parts!.map((p) => p.id),
        a.parts!.map((p) => p.id)
    )
    const c = schema.parse(runScript(a, "move wheels 0,.2,0\nalign wheels ground\nreplace bar with handle w=.4 dir=y\ncolor bed #112233\nremove stand").asset)
    assert.ok(Math.abs(boundsOf(c).get("w-tyre")!.min.y) < 1e-3)
    assert.ok(c.groups!.some((g) => g.id === "bar" && g.name === "handle"))
    assert.ok(!c.parts!.some((p) => p.group === "stand") && !c.groups!.some((g) => g.id === "stand"))
    assert.equal(c.parts!.find((p) => p.id === "bed-boards")!.color, "#112233")
    const d = runScript(a, "dup w 0,0,-.86\nselect wheel*").asset
    assert.ok(d.groups!.some((g) => g.id === "w2" && g.name === "wheel"))
    assert.ok(d.parts!.some((p) => p.id === "w2-tyre" && p.group === "w2"))
})

test("components: save from script and from session parts, versions, nesting, reserved names", async () => {
    const box = sandbox()
    try {
        const v1 = (await call("components", {
            action: "save",
            name: "cart_wheel",
            script: "wheel#w r=$r spokes=$n axis=z; bolts ring=$r*.3 n=$n r=.008 axis=z",
            params: { r: 0.25, n: 6 },
            tags: ["wheel"],
        })) as Any
        assert.deepEqual(v1, { name: "cart_wheel", version: 1 })
        await assert.rejects(call("components", { action: "save", name: "cart_wheel", script: "box", expectedVersion: 0 }), /CONFLICT|version 1/)
        await assert.rejects(call("components", { action: "save", name: "wheel", script: "box" }), /reserved/)
        await assert.rejects(call("components", { action: "save", name: "broken", script: "box at=$x" }), /Unknown parameter \$x/)
        const r = runScript(undefined, "cart_wheel#cw r=.2 at=0,.2,.3 rep=2 step=0,0,-.6")
        assert.deepEqual(
            r.asset.groups!.filter((g) => !g.parent).map((g) => g.id),
            ["cw1", "cw2"]
        )
        assert.ok(r.asset.parts!.some((p) => p.id === "cw2-w-tyre"))
        assert.throws(() => runScript(undefined, "cart_wheel spokes=3"), /unknown parameter spokes/)
        await call("model", { s: "c", from: "new", script: CART })
        const saved = (await call("components", { action: "save", name: "cart_bed", s: "c", sel: "bed,frame" })) as Any
        assert.equal(saved.parts, 2)
        const list = (await call("components", {})) as Any
        assert.ok(list.builtin.some((d: string) => d.startsWith("wheel(")))
        assert.deepEqual(
            list.user.map((u: unknown[]) => u[0]),
            ["cart_bed", "cart_wheel"]
        )
        const used = schema.parse(runScript(undefined, "cart_bed#b at=0,0,0").asset)
        assert.ok(Math.abs(boundsOf(used).get("b-frame")!.min.y) < 1e-3, "component origin is the base point of the selection")
    } finally {
        box.close()
    }
})

test("model op: session, delta answers, check with new and fixed issues, undo, save as revision, conflicts, dry run", async () => {
    const box = sandbox()
    try {
        const first = (await call("model", { s: "t", from: "new", script: CART, check: true })) as Any
        assert.equal(first.step, 1)
        assert.equal(typeof first.tris, "number")
        assert.deepEqual(Object.keys(first.model.groups), ["planks", "wheel", "legs", "handle"])
        assert.ok(["passed", "warning"].includes(first.status))
        // Second step: only what changed comes back.
        const second = (await call("model", { s: "t", script: "scale wheels 1.2", check: true })) as Any
        assert.deepEqual(second.parts, { "~": ["w-{tyre,hub,spokes}"] })
        assert.equal(second.model, undefined)
        assert.ok(Array.isArray(second.tris) && second.tris.length === 2)
        const third = (await call("model", { s: "t", script: "box#flag size=.02,.02,.02 at=0,3,0" , check: true})) as Any
        assert.deepEqual(third.parts, { "+": ["flag"] })
        // The cart's push bar already floats: the finding gets worse (changed) or appears (new).
        assert.ok([...(third.issues?.new ?? []), ...(third.issues?.changed ?? [])].some((x: string[]) => x[0] === "floating"), JSON.stringify(third.issues))
        const fourth = (await call("model", { s: "t", script: "remove flag", check: true })) as Any
        assert.deepEqual(fourth.parts, { "-": ["flag"] })
        assert.ok(fourth.issues?.fixed?.includes("floating") || fourth.issues?.changed?.some((x: string[]) => x[0] === "floating"), JSON.stringify(fourth.issues))
        const undone = (await call("model", { s: "t", undo: 1 })) as Any
        assert.deepEqual(undone.parts, { "+": ["flag"] })
        await call("model", { s: "t", script: "remove flag" })
        // Budget: a rejected step leaves the session unchanged.
        await assert.rejects(call("model", { s: "t", script: "wheel#big r=.3 at=0,.3,0", budget: 100 }), /BUDGET|exceed/)
        const status = (await call("session", { s: "t" })) as Any
        assert.equal(status.step, 6)
        // Save: a new asset first, then revisions of it.
        const n0 = box.revisions().length
        const s1 = (await call("model", { s: "t", save: { alias: "market-cart", tags: ["cart"] } })) as Any
        assert.equal(s1.saved[1], 1)
        assert.equal(s1.saved[2], "market-cart")
        const s2 = (await call("model", { s: "t", script: "color bed 1", save: true })) as Any
        assert.deepEqual(s2.saved, [s1.saved[0], 2])
        assert.equal(box.revisions().length, n0 + 2)
        await assert.rejects(call("model", { s: "t", script: "color bed 2", save: { expectedRevision: 1 } }), /CONFLICT|expected 1/)
        // Load a saved asset by alias, change it, dry run keeps everything.
        const loaded = (await call("model", { s: "u", from: "market-cart" })) as Any
        assert.equal(loaded.model.name, "Market Cart")
        const dry = (await call("model", { s: "u", script: "remove bar", save: true, dryRun: true })) as Any
        assert.equal(dry.dryRun, true)
        assert.equal(box.revisions().length, n0 + 2)
        assert.equal(((await call("session", { s: "u" })) as Any).step, 1)
        // Another writer moved the asset on: saving the stale session is a conflict.
        await call("model", { s: "t", script: "color bed 0", save: true })
        await assert.rejects(call("model", { s: "u", script: "remove bar", save: true }), /moved on to revision 3/)
        const script = (await call("session", { s: "t", action: "script" })) as Any
        assert.match(script.script, /scale wheels 1.2/)
        // Sessions survive a restart: they are read back from disk.
        assert.ok(fs.existsSync(path.join(box.dir, "sessions", "t.json")))
        await call("session", { s: "u", action: "close" })
        assert.ok(!((await call("session", { action: "list" })) as Any).sessions.includes("u"))
    } finally {
        box.close()
    }
})

test("delta helpers: compact IDs and snapshots", () => {
    assert.deepEqual(compactIds(["w-tyre", "w-hub", "frame", "bar-grip"]), ["w-{tyre,hub}", "frame", "bar-grip"])
    const a = schema.parse(runScript(undefined, CART).asset)
    const s1 = snapshot(a)
    const s2 = snapshot(schema.parse(runScript(a, "move bar 0,.1,0").asset))
    const d = delta(s1, s2) as Any
    assert.deepEqual(d.parts, { "~": ["bar-grip"] })
    assert.equal(d.tris[1], 0)
})

test("token budget: lists are cut by items, the rest comes with more; small answers stay untouched", () => {
    const value = { total: 300, items: Array.from({ length: 300 }, (_, i) => ["asset-" + i, "Name " + i, i]) }
    assert.deepEqual(withBudget({ a: 1 }, 100), { a: 1 })
    const cut = withBudget(value, 400) as Any
    assert.ok(estimateTokens(cut) <= 420, String(estimateTokens(cut)))
    assert.equal(cut.total, 300)
    assert.ok(cut.items.length > 5 && cut.items.length < 300)
    const rest: unknown[] = []
    let next: Any = more(cut.more, 100000)
    rest.push(...next.items)
    assert.equal(cut.items.length + rest.length, 300)
    assert.deepEqual(rest[0], ["asset-" + cut.items.length, "Name " + cut.items.length, cut.items.length])
    assert.throws(() => more(cut.more), /Unknown or expired/)
    const fields = withBudget(Object.fromEntries(Array.from({ length: 40 }, (_, i) => ["field" + i, "x".repeat(40)])), 120) as Any
    assert.ok(fields.more && fields.left > 0)
    next = more(fields.more, 100000)
    assert.equal(Object.keys(fields).length - 2 + Object.keys(next).length, 40)
})

test("context: German tasks map to components, materials, type and budget", async () => {
    assert.ok(taskWords("Holzwagen mit Rädern").includes("cart"))
    assert.ok(taskWords("Holzwagen mit Rädern").includes("wood"))
    assert.ok(taskWords("Holzwagen mit Rädern").includes("wheel"))
    const c = (await call("context", { task: "Holzwagen mit Rädern und Griff" })) as Any
    assert.ok(c.components.some((d: string) => d.startsWith("wheel(")))
    assert.ok(c.components.some((d: string) => d.startsWith("handle(")))
    assert.equal(c.surface, "Grain")
    assert.equal(c.type, "Vehicles")
    assert.equal(c.budget.length, 3)
    assert.ok(c.quality.some((q: string) => q.startsWith(SCOOTER)))
    const k = (await call("context", { task: "Kiosk mit Flachdach und Fenstern" })) as Any
    assert.ok(k.components.some((d: string) => d.startsWith("roof(")) && k.components.some((d: string) => d.startsWith("window(")))
    assert.equal(k.type, "Architecture")
    assert.ok(k.refs.every((r: unknown[]) => Number(r[2]) > 0))
})

test("cache: stable hashes, memoised snapshots", () => {
    assert.equal(stableJson({ b: 1, a: [2, { d: 1, c: undefined }] }), '{"a":[2,{"d":1}],"b":1}')
    assert.equal(hashOf({ a: 1, b: 2 }), hashOf({ b: 2, a: 1 }))
    let n = 0
    memo("t", "k", () => ++n)
    memo("t", "k", () => ++n)
    assert.equal(n, 1)
    const a = schema.parse(runScript(undefined, CART).asset)
    const hits = cacheStats.hits
    snapshot(a)
    snapshot(structuredClone(a))
    assert.ok(cacheStats.hits > hits)
})

test("visual diff: only changed views, cached by content, one warm browser", { timeout: 240000 }, async () => {
    const box = sandbox()
    process.env.FORMA_RENDER_KEEPALIVE = "30000"
    try {
        await call("model", { s: "v", from: "new", script: CART })
        const d = (await call("model", { s: "v", script: "scale wheels 1.3", render: "diff", top: 1 })) as Any
        assert.ok(d.render.file && fs.existsSync(d.render.file))
        assert.ok(d.render.changed.length >= 1 && d.render.changed.every((x: unknown[]) => Number(x[1]) > 0))
        const same = (await call("model", { s: "v", script: "set bar hidden=false", render: "diff" })) as Any
        assert.equal(same.render.same, true)
        const rev = (await call("assets_visual_diff", { a: SCOOTER + "@1", b: SCOOTER + "@2", views: ["side"] })) as Any
        assert.equal(rev.changed[0][0], "side")
        const again = (await call("assets_visual_diff", { a: SCOOTER + "@1", b: SCOOTER + "@2", views: ["side"] })) as Any
        assert.deepEqual(again, rev)
        const sheet = (await call("model", { s: "v", render: "sheet", refs: [SCOOTER + "@2"], views: ["angle"] })) as Any
        assert.ok(fs.existsSync(sheet.render.file))
    } finally {
        await closeRenderPage()
        delete process.env.FORMA_RENDER_KEEPALIVE
        box.close()
    }
})

test("ultra dispatcher: batched help with known docs, script reference, token budget and more", { timeout: 120000 }, async () => {
    const box = sandbox()
    const c = new Client({ name: "test", version: "1" })
    try {
        await c.connect(
            new StdioClientTransport({
                command: process.execPath,
                args: ["--import", "tsx", "mcp.ts"],
                env: { ...(process.env as Record<string, string>), FORMA_MCP_TOOLS: "ultra" },
            })
        )
        const ask = async (op: string, a: Any = {}, max?: number) => {
            const r = await c.callTool({ name: "forma", arguments: { op, a, ...(max ? { max } : {}) } })
            const value = JSON.parse((r.content as { text: string }[])[0].text)
            if (r.isError) throw new Error(JSON.stringify(value))
            return value
        }
        const docs = await ask("help", { ops: ["model", "script"] })
        assert.ok(docs.model.a.includes("script?:str"))
        assert.ok(docs.script.components.length >= 10)
        const again = await ask("help", { ops: ["model", "context"] })
        assert.deepEqual(again.known, ["model"])
        assert.ok(again.context)
        const m = await ask("model", { from: "new", script: CART, check: true })
        assert.equal(m.step, 1)
        const e = await ask("model", { script: "align wheels ground" })
        assert.equal(e.step, 2)
        const cut = await ask("help", { op: "script", again: true }, 80)
        assert.ok(cut.more && cut.left > 0)
        const rest = await ask("more", { h: cut.more })
        assert.ok(Object.keys(rest).length > 0)
    } finally {
        await c.close()
        box.close()
    }
})
