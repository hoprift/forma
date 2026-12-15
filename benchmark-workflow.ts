/**
 * Extended token benchmark (0.6.0): complex single model, revision, asset pack and scene, each solved with the best
 * earlier workflow and with the ultra workflow (Forma Script, sessions, delta answers).
 *
 *   o200k   gpt-tokenizer o200k_base, always available, comparable with benchmark.ts
 *   claude  exact Claude token counts through the Anthropic SDK (messages.countTokens) when credentials are
 *           available (ANTHROPIC_API_KEY or an `ant auth login` profile); otherwise reported as null. o200k counts are
 *           NOT converted into Claude counts: the tokenizers differ, and an estimate would be wrong for Claude.
 *   cost    US$ per scenario from the Claude counts only: tool answers and discovery are input tokens of the agent,
 *           its tool calls are output tokens. Without prompt caching and without the agent's own reasoning.
 *
 * Every scenario writes into its own temporary copy of the library; the real library is never touched.
 * Usage: npm run benchmark:workflow [-- --claude-model claude-opus-5-5]
 */
import { encode } from "gpt-tokenizer/encoding/o200k_base"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { runScript } from "./src/agents/script"
import { schema } from "./catalog"
import { hashOf } from "./src/core/cache"

const o200k = (v: unknown) => encode(typeof v === "string" ? v : JSON.stringify(v)).length
const PRICES: Record<string, [number, number]> = {
    "claude-opus-5-5": [4, 20],
    "claude-sonnet-5-5": [2, 10],
    "claude-haiku-5-5": [0.1, 0.5],
}
const claudeModel = process.argv.includes("--claude-model") ? process.argv[process.argv.indexOf("--claude-model") + 1] : "claude-opus-5-5"

// ---------- Claude token counter (optional) ----------
type Counter = (text: string) => Promise<number>
async function claudeCounter(): Promise<{ count?: Counter; note: string }> {
    try {
        const { default: Anthropic } = await import("@anthropic-ai/sdk")
        const client = new Anthropic()
        const raw = async (text: string) => (await client.messages.countTokens({ model: claudeModel, messages: [{ role: "user", content: text }] })).input_tokens
        // The message frame costs a few tokens of its own; measure it once and subtract it.
        const frame = await raw(".")
        const dot = 1
        return { count: async (t: string) => (t ? Math.max(0, (await raw(t)) - frame + dot) : 0), note: "messages.countTokens, " + claudeModel }
    } catch (e) {
        return { note: "not counted: " + String((e as Error).message ?? e).split("\n")[0].slice(0, 160) + " (sign in with `ant auth login` or set ANTHROPIC_API_KEY)" }
    }
}

// ---------- Scenario runner ----------
type Step = { name: string; arguments: Record<string, unknown> }
type Run = { discovery: number; input: number; output: number; total: number; roundTrips: number; texts: { discovery: string; requests: string[]; responses: string[] } }
async function scenario(env: Record<string, string>, plan: (results: unknown[]) => Step | undefined): Promise<Run> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-bench6-"))
    fs.cpSync("library", path.join(dir, "library"), { recursive: true })
    const c = new Client({ name: "payload-meter", version: "1" })
    await c.connect(
        new StdioClientTransport({
            command: process.execPath,
            args: ["--import", "tsx", "mcp.ts"],
            env: {
                ...(process.env as Record<string, string>),
                ...env,
                FORMA_LIBRARY: path.join(dir, "library"),
                FORMA_OUTPUT: path.join(dir, "output"),
                FORMA_SESSIONS: path.join(dir, "sessions"),
                FORMA_SCENES: path.join(dir, "scenes"),
            },
        })
    )
    try {
        const discovery = JSON.stringify(await c.listTools())
        const results: unknown[] = []
        const requests: string[] = [],
            responses: string[] = []
        for (let step = plan(results); step; step = plan(results)) {
            const response = await c.callTool(step)
            if (response.isError) throw new Error(step.name + ": " + JSON.stringify(response.content).slice(0, 400))
            results.push(JSON.parse((response.content as { text: string }[])[0].text))
            requests.push(JSON.stringify(step))
            responses.push(JSON.stringify(response))
        }
        const input = requests.reduce((n, x) => n + o200k(x), 0)
        const output = responses.reduce((n, x) => n + o200k(x), 0)
        const d = o200k(discovery)
        return { discovery: d, input, output, total: d + input + output, roundTrips: requests.length, texts: { discovery, requests, responses } }
    } finally {
        await c.close()
        fs.rmSync(dir, { recursive: true, force: true })
    }
}
const f = (op: string, a: Record<string, unknown>) => ({ name: "forma", arguments: { op, a } })
const ULTRA = { FORMA_MCP_TOOLS: "ultra" }
const COMPACT = { FORMA_MCP_TOOLS: "compact" }
const recipe = (script: string) => schema.parse(runScript(undefined, script).asset)
const patchOf = (script: string) => {
    const { kind: _k, ...rest } = recipe(script)
    return rest
}
const idOf = (r: unknown): string => {
    const v = r as Record<string, unknown>
    if (Array.isArray(v)) return (Array.isArray(v[0]) ? v[0][0] : (v[0] as { id: string }).id) as string
    if (Array.isArray(v.saved)) return v.saved[0] as string
    return v.id as string
}

// ---------- Models of the scenarios ----------
const CART = `new Market Cart
colors #c8402f #f2e6c8 #2b2f36
box#frame size=1.3,.07,.72 at=0,.36,0 c=2
planks#bed n=6 len=1.36 w=.11 gap=.014 at=0,.395,0 c=0
planks#sides n=3 len=1.36 w=.07 gap=.012 dir=y at=0,.42,.36 c=1
mirror sides z
wheel#w r=.3 w=.07 spokes=8 axis=z at=.2,.3,.43 mirror=z
bolts ring=.06 n=5 r=.008 l=.012 axis=z at=.2,.3,.47
legs#stand w=.12 d=.6 h=.33 t=.04 at=-.55,0,0
handle#bar w=.6 h=.32 r=.016 dir=z at=-.66,.5,0 yaw=-90`
const PACK: Record<string, string> = {
    cart: CART,
    bench: `new Pack Bench
colors #b46737 #e6aa45 #2b2f36
planks#seat n=4 len=1.4 w=.1 gap=.015 at=0,.43,0
planks#back n=3 len=1.4 w=.09 gap=.02 dir=y at=0,.55,-.2
legs#legs w=1.25 d=.42 h=.43 t=.06
bolts#b n=4 r=.01 l=.01 step=.4,0,0 at=-.6,.47,.1`,
    kiosk: `new Pack Kiosk
colors #26877a #ffdfa0 #3b3b3b
bevel#body size=1.6,1.9,1.2 at=0,.95,0 r=.04 c=1
window#front w=.9 h=.7 cross=1 at=0,.9,.61
roof#roof type=flat w=1.7 d=1.3 at=0,1.9,0
box#counter size=1.2,.06,.25 at=0,.9,.72 c=2`,
    crate: `new Pack Crate
colors #f99821 #76ad44 #bd723c
planks#sides n=3 len=.6 w=.08 gap=.02 dir=y at=0,0,.2 c=2
mirror sides z
planks#ends n=3 len=.4 w=.08 gap=.02 dir=y at=.3,0,0 c=2 yaw=90
mirror ends x
sphere#fruit r=.06 at=-.2,.25,-.1 n=4 step=.13,0,0 c=0`,
    post: `new Pack Lamp Post
colors #324457 #ffe09c #bc8851
post#pole h=2.4 r=.05 c=0
sphere#lamp r=.14 at=0,2.5,0 c=1
box#base size=.3,.1,.3 at=0,.05,0 c=2`,
    rail: `new Pack Railing
colors #abc1d3 #f24f31 #374552
railing#r len=3 h=.9 posts=6 c=2
box#band size=3,.08,.02 at=0,.7,0 c=1`,
}

// ---------- Scenario A: one complex model ----------
async function complexModel() {
    const patch = patchOf(CART)
    const compact = await scenario(COMPACT, (r) => {
        if (r.length === 0) return { name: "assets_describe", arguments: { id: "assembly" } }
        if (r.length === 1) return { name: "assets_batch", arguments: { create: [{ from: "assembly", patch }], budget: 3000 } }
        if (r.length === 2) return { name: "assets_validate", arguments: { id: idOf(r[1]), budget: 3000 } }
    })
    const ultra = await scenario(ULTRA, (r) => {
        if (r.length === 0) return f("help", { ops: ["model", "script"] })
        if (r.length === 1) return f("model", { from: "new", script: CART, check: true, save: true })
    })
    return { task: "build a 9-component market cart (wheels, planks, legs, handle, bolts), check, save", compact, ultra }
}
// ---------- Scenario B: revision ----------
async function revision() {
    const before = recipe(CART)
    const after = schema.parse(runScript(before, "scale wheels 1.2\nalign wheels ground").asset)
    // Best earlier practice: delta update with only the changed parts, merged by part ID.
    const changed = after.parts!.filter((p) => hashOf(p) !== hashOf(before.parts!.find((q) => q.id === p.id)))
    const save = (env: Record<string, string>) => (r: unknown[]): Step | undefined =>
        r.length === 0 ? (env === ULTRA ? f("model", { from: "new", script: CART, save: true }) : { name: "assets_batch", arguments: { create: [{ from: "assembly", patch: patchOf(CART) }] } }) : undefined
    // Setup (saving the cart) is not counted: run it inside the measured connection and subtract.
    const compact = await scenario(COMPACT, (r) => {
        const s = save(COMPACT)(r)
        if (s) return s
        const id = idOf(r[0])
        if (r.length === 1) return { name: "assets_describe", arguments: { id } }
        if (r.length === 2) return { name: "assets_batch", arguments: { update: [{ id, expectedRevision: 1, patch: { parts: changed } }] } }
        if (r.length === 3) return { name: "assets_validate", arguments: { id } }
    })
    const ultra = await scenario(ULTRA, (r) => {
        const s = save(ULTRA)(r)
        if (s) return s
        const id = idOf(r[0])
        if (r.length === 1) return f("help", { op: "model" })
        if (r.length === 2) return f("model", { s: "rev", from: id, script: "scale wheels 1.2\nalign wheels ground", check: true, save: true })
    })
    const drop = (x: Run): Run => {
        const input = x.input - o200k(x.texts.requests[0]),
            output = x.output - o200k(x.texts.responses[0])
        return { ...x, input, output, total: x.discovery + input + output, roundTrips: x.roundTrips - 1, texts: { ...x.texts, requests: x.texts.requests.slice(1), responses: x.texts.responses.slice(1) } }
    }
    return { task: "saved cart: read it, wheels 20 % larger and back on the ground, check, new revision", changedParts: changed.length, compact: drop(compact), ultra: drop(ultra) }
}
// ---------- Scenario C: asset pack ----------
async function assetPack() {
    const names = Object.keys(PACK)
    const compact = await scenario(COMPACT, (r) => {
        if (r.length === 0) return { name: "assets_describe", arguments: { id: "assembly" } }
        if (r.length === 1) return { name: "assets_batch", arguments: { create: names.map((n) => ({ from: "assembly", patch: patchOf(PACK[n]) })) } }
        const ids = (r[1] as unknown[]).map((x) => (Array.isArray(x) ? x[0] : (x as { id: string }).id) as string)
        if (r.length < 2 + ids.length) return { name: "assets_validate", arguments: { id: ids[r.length - 2] } }
        if (r.length === 2 + ids.length) return { name: "runtime_export", arguments: { assets: ids, dir: "pack" } }
    })
    const ultra = await scenario(ULTRA, (r) => {
        if (r.length === 0) return f("help", { ops: ["model", "script", "runtime_export"] })
        if (r.length <= names.length) return f("model", { s: names[r.length - 1], from: "new", script: PACK[names[r.length - 1]], check: true, save: { tags: ["pack6"] } })
        if (r.length === names.length + 1) return f("runtime_export", { tags: ["pack6"], dir: "pack" })
    })
    return { task: "six different props (cart, bench, kiosk, crate, lamp post, railing), check each, export one runtime package", compact, ultra }
}
// ---------- Scenario D: scene ----------
async function sceneTask() {
    const instances = Array.from({ length: 12 }, (_, i) => ({
        op: "add_instance",
        instance: { ref: { asset: ["bench", "lamp", "crate", "umbrella"][i % 4], mode: "latest" }, position: [(i % 6) * 2.5, 0, Math.floor(i / 6) * 3], rotation: [0, (i % 4) * 0.5, 0], scale: [1, 1, 1] },
    }))
    const run = (env: Record<string, string>) =>
        scenario(env, (r) => {
            const call = (name: string, a: Record<string, unknown>) => (env === ULTRA ? f(name, a) : { name, arguments: a })
            const help = env === ULTRA ? 1 : 0
            if (help && r.length === 0) return f("help", { ops: ["scene_create", "scene_edit", "scene_validate"] })
            const k = r.length - help
            if (k === 0) return call("scene_create", { name: "Market Row" })
            const id = (r[help] as { id: string }).id
            if (k === 1) return call("scene_edit", { id, expectedRevision: 1, edits: instances })
            if (k === 2) return call("scene_validate", { id })
        })
    return { task: "create a scene, place 12 props, validate", default: await run({}), ultra: await run(ULTRA) }
}

// ---------- Report ----------
const counter = await claudeCounter()
async function withClaude(x: Run) {
    const base = { discovery: x.discovery, input: x.input, output: x.output, total: x.total, roundTrips: x.roundTrips }
    if (!counter.count) return { o200k: base, claude: null }
    const discovery = await counter.count(x.texts.discovery)
    const requests = await counter.count(x.texts.requests.join("\n"))
    const responses = await counter.count(x.texts.responses.join("\n"))
    const [pin, pout] = PRICES[claudeModel] ?? PRICES["claude-opus-5-5"]
    // Agent view: discovery and tool answers are read (input), tool calls are written (output).
    const usd = ((discovery + responses) * pin + requests * pout) / 1e6
    return { o200k: base, claude: { discovery, calls: requests, answers: responses, total: discovery + requests + responses, usd: +usd.toFixed(5) } }
}
const pct = (a: number, b: number) => +(1 - a / b).toFixed(3)
const results: Record<string, unknown> = {}
for (const [name, fn] of Object.entries({ complexModel, revision, assetPack, scene: sceneTask })) {
    const r = (await fn()) as Record<string, unknown>
    const [baseKey, base] = Object.entries(r).find(([k]) => k === "compact" || k === "default") as [string, Run]
    const ultra = r.ultra as Run
    const a = await withClaude(base),
        b = await withClaude(ultra)
    results[name] = {
        task: r.task,
        ...(r.changedParts ? { changedParts: r.changedParts } : {}),
        [baseKey]: a,
        ultra: b,
        saving: {
            o200k: pct(ultra.total, base.total),
            o200kWithoutDiscovery: pct(ultra.input + ultra.output, base.input + base.output),
            ...(a.claude && b.claude ? { claude: pct(b.claude.total, a.claude.total), usd: [a.claude.usd, b.claude.usd] } : {}),
        },
    }
}
console.log(JSON.stringify({ encoding: "o200k_base", claude: counter.note, prices: PRICES[claudeModel] ? { model: claudeModel, usdPerMTok: PRICES[claudeModel] } : undefined, results }, null, 2))
