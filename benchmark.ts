import { encode } from "gpt-tokenizer/encoding/o200k_base"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
/**
 * Token cost of serialized MCP payloads (o200k_base).
 * Part 1, read-only: discovery for all tools, FORMA_MCP_TOOLS=core and =compact, plus typical calls on the real library.
 * Part 2, scenario: one identical task solved with the previous tools (default mode) and with the compact mode.
 * Part 3, family20: 20 related props created, checked and exported, compact mode (0.4.0 tools) against ultra mode.
 * The scenario writes, so each run gets its own temporary copy of the library; the real library is never touched.
 */
const count = (value: unknown) => encode(JSON.stringify(value)).length
async function connect(env?: Record<string, string>) {
    const client = new Client({ name: "payload-meter", version: "1" })
    await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", "tsx", "mcp.ts"], env: env ? { ...(process.env as Record<string, string>), ...env } : undefined }))
    return client
}
async function discovery(env: Record<string, string>) {
    const c = await connect(env)
    try {
        return count(await c.listTools())
    } finally {
        await c.close()
    }
}
const coreDiscovery = await discovery({ FORMA_MCP_TOOLS: "core" })
const compactDiscovery = await discovery({ FORMA_MCP_TOOLS: "compact" })
const ultraDiscovery = await discovery({ FORMA_MCP_TOOLS: "ultra" })

type Step = { name: string; arguments: Record<string, unknown> }
/** Run a task step by step; plan(previous results) returns the next call or undefined when done. */
async function scenario(env: Record<string, string>, plan: (results: unknown[]) => Step | undefined) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-bench-"))
    fs.cpSync("library", path.join(dir, "library"), { recursive: true })
    const c = await connect({ ...env, FORMA_LIBRARY: path.join(dir, "library"), FORMA_OUTPUT: path.join(dir, "output") })
    try {
        const discovery = count(await c.listTools())
        const results: unknown[] = []
        const steps: { tool: string; request: number; response: number }[] = []
        for (let step = plan(results); step; step = plan(results)) {
            const response = await c.callTool(step)
            if (response.isError) throw new Error(step.name + ": " + JSON.stringify(response.content).slice(0, 300))
            results.push(JSON.parse((response.content as { text: string }[])[0].text))
            steps.push({ tool: step.name, request: count(step), response: count(response) })
        }
        const input = steps.reduce((n, x) => n + x.request, 0)
        const output = steps.reduce((n, x) => n + x.response, 0)
        const calls = input + output
        return { discovery, input, output, calls, total: discovery + calls, roundTrips: steps.length, steps }
    } finally {
        await c.close()
        fs.rmSync(dir, { recursive: true, force: true })
    }
}
// Task: find the park bench, create five width variants within 500 triangles, recolour the second (slot 1),
// widen the fourth, export the fourth as GLB.
const widths = [0.9, 1, 1.1, 1.2, 1.3]
const recolour = ["#be7240", "#2f7d6b", "#344553"]
const before = await scenario({}, (r) => {
    if (r.length === 0) return { name: "assets_search", arguments: { id: "parkbank" } }
    if (r.length === 1) return { name: "assets_describe", arguments: { id: "bench" } }
    if (r.length < 7) {
        const w = widths[r.length - 2]
        return { name: "assets_variant", arguments: { id: "bench", patch: { name: "Bench W" + w, width: w }, budget: 500 } }
    }
    const id = (k: number) => (r[2 + k] as { id: string }).id
    if (r.length === 7) return { name: "assets_revise", arguments: { id: id(1), expectedRevision: 1, patch: { colors: recolour } } }
    if (r.length === 8) return { name: "assets_revise", arguments: { id: id(3), expectedRevision: 1, patch: { width: 1.35 } } }
    if (r.length === 9) return { name: "assets_export", arguments: { id: id(3) } }
})
const after = await scenario({ FORMA_MCP_TOOLS: "compact" }, (r) => {
    if (r.length === 0) return { name: "assets_search", arguments: { id: "parkbank" } }
    if (r.length === 1) return { name: "assets_describe", arguments: { id: "bench" } }
    if (r.length === 2)
        return { name: "assets_batch", arguments: { create: widths.map((w) => ({ from: "bench", patch: { name: "Bench W" + w, width: w } })), budget: 500 } }
    const id = (k: number) => (r[2] as { id: string }[])[k].id
    if (r.length === 3)
        return {
            name: "assets_batch",
            arguments: { update: [{ id: id(1), expectedRevision: 1, patch: { colors: { 1: recolour[1] } } }, { id: id(3), expectedRevision: 1, patch: { width: 1.35 } }] },
        }
    if (r.length === 4) return { name: "assets_export", arguments: { id: id(3) } }
})
// ---------- Part 3: 20 related props ----------
// Task: find a reusable base for a Rio market crate family, inspect it, create 20 variants (5 widths x 4 fruit colours,
// shared darker wood and a fixed seed), check all 20 (geometry, LODs, budget) and export them as one runtime package.
const BASE = "e41b94f0-2ce3-4325-8015-3a781d64c895" // Rio Fruit Crate
const fruit = ["#e8a23a", "#c8402f", "#7fae3f", "#8a3f8f"]
const famWidths = [0.8, 0.9, 1, 1.1, 1.2]
const variants = fruit.flatMap((c, k) => famWidths.map((w) => ({ name: "Rio Crate " + "ABCD"[k] + w * 10, patch: { width: w, colors: { 0: c } } })))
const shared = { colors: { 2: "#6b4a2b" }, seed: 7 }
const created = (r: unknown) => (Array.isArray(r) ? (r as unknown[]).map((x) => (Array.isArray(x) ? x[0] : (x as { id: string }).id) as string) : [])
const family20Compact = await scenario({ FORMA_MCP_TOOLS: "compact" }, (r) => {
    if (r.length === 0) return { name: "assets_search", arguments: { id: "fruit crate" } }
    if (r.length === 1) return { name: "assets_describe", arguments: { id: BASE } }
    if (r.length === 2)
        return {
            name: "assets_batch",
            arguments: { create: variants.map((v) => ({ from: BASE, patch: { ...v.patch, colors: { ...shared.colors, ...v.patch.colors }, seed: shared.seed, name: v.name } })), budget: 1200 },
        }
    const ids = created(r[2])
    if (r.length < 3 + ids.length) return { name: "assets_validate", arguments: { id: ids[r.length - 3], budget: 1200 } }
    if (r.length === 3 + ids.length) return { name: "runtime_export", arguments: { assets: ids, dir: "rio-crates" } }
})
const ULTRA_OPS = ["assets_similar", "assets_outline", "assets_family", "assets_check", "runtime_export"]
/** Ultra workflow. axes=true uses family axes, an alias prefix and tag selection; false lists 20 variants and 20 UUIDs. */
const ultraPlan = (axes: boolean) => (r: unknown[]) => {
    const f = (op: string, a: Record<string, unknown>) => ({ name: "forma", arguments: { op, a } })
    // The agent fetches the signature of every op it uses once (counted).
    if (r.length < ULTRA_OPS.length) return f("help", { op: ULTRA_OPS[r.length] })
    const k = r.length - ULTRA_OPS.length
    if (k === 0) return f("assets_similar", { query: "rio fruit crate", limit: 5 })
    if (k === 1) return f("assets_outline", { ids: [BASE] })
    if (k === 2)
        return axes
            ? f("assets_family", {
                  base: BASE,
                  shared,
                  axes: { "colors.0": fruit, width: famWidths },
                  nameTemplate: "Rio Crate {colors.0#}-{width}",
                  aliasPrefix: "rio-crate",
                  tags: ["rio-crates"],
                  budget: 1200,
              })
            : f("assets_family", { base: BASE, shared, variants, budget: 1200 })
    const ids = created(r[ULTRA_OPS.length + 2])
    if (k === 3) return f("assets_check", axes ? { tags: ["rio-crates"] } : { ids })
    if (k === 4) return f("runtime_export", axes ? { tags: ["rio-crates"], dir: "rio-crates" } : { assets: ids, dir: "rio-crates" })
}
const family20Ultra = await scenario({ FORMA_MCP_TOOLS: "ultra" }, ultraPlan(true))
const family20UltraExplicit = await scenario({ FORMA_MCP_TOOLS: "ultra" }, ultraPlan(false))
const pct = (a: number, b: number) => +(1 - a / b).toFixed(3)
const family20 = {
    task: "find base, inspect, create 20 crate variants (shared + individual deltas), check all 20, export runtime package",
    compact: { mode: "FORMA_MCP_TOOLS=compact (0.4.0 workflow: search, describe, batch, 20 x validate, export)", ...family20Compact },
    ultra: { mode: "FORMA_MCP_TOOLS=ultra (5 x help, similar, outline, family with axes + alias prefix + tag, check by tag, export by tag)", ...family20Ultra },
    ultraExplicit: {
        mode: "FORMA_MCP_TOOLS=ultra with 20 listed variants and 20 UUIDs (no axes, no tag selection)",
        ...family20UltraExplicit,
        saving: pct(family20UltraExplicit.total, family20Compact.total),
    },
    saving: {
        discovery: pct(family20Ultra.discovery, family20Compact.discovery),
        input: pct(family20Ultra.input, family20Compact.input),
        output: pct(family20Ultra.output, family20Compact.output),
        total: pct(family20Ultra.total, family20Compact.total),
        withoutDiscovery: pct(family20Ultra.calls, family20Compact.calls),
    },
    // Same comparison when the compact workflow skips the 20 single validations (it then checks nothing).
    compactWithoutValidation: (() => {
        const steps = family20Compact.steps.filter((x) => x.tool !== "assets_validate")
        const calls = steps.reduce((n, x) => n + x.request + x.response, 0)
        return { calls, total: family20Compact.discovery + calls, roundTrips: steps.length, ultraSaving: pct(family20Ultra.total, family20Compact.discovery + calls) }
    })(),
}

const client = await connect()
try {
    const listed = await client.listTools()
    const catalog = count(listed)
    const perTool = Object.fromEntries(listed.tools.map((t) => [t.name, count(t)]))
    const calls = [
        { name: "assets_search", arguments: { id: "parkbank" } },
        { name: "assets_describe", arguments: { id: "bench" } },
        { name: "assets_validate", arguments: { id: "bench", patch: { width: 1.15, seed: 65 }, budget: 500 } },
        { name: "assets_history", arguments: { id: "97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed", limit: 5 } },
        { name: "assets_diff", arguments: { a: "97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed@1", b: "97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed@2" } },
        { name: "assets_audit", arguments: { id: "bench", mode: "summary" } },
        { name: "assets_audit", arguments: { id: "bench", mode: "detail" } },
        { name: "assets_collection", arguments: { action: "list" } },
        { name: "assets_variations", arguments: { id: "bench", count: 4, seed: 7 } },
        { name: "scene_create", arguments: { name: "Bench row", dryRun: true } },
    ]
    const results = []
    for (const request of calls) {
        const t0 = performance.now()
        const response = await client.callTool(request)
        const ms = Math.round(performance.now() - t0)
        results.push({ tool: request.name, request: count(request), response: count(response), ms, ...(response.isError ? { error: JSON.stringify(response.content).slice(0, 160) } : {}) })
    }
    console.log(
        JSON.stringify(
            {
                encoding: "o200k_base",
                scope: "serialized MCP payloads only",
                discovery: catalog,
                tools: listed.tools.length,
                discoveryCore: coreDiscovery,
                discoveryCompact: compactDiscovery,
                discoveryUltra: ultraDiscovery,
                scenario: {
                    task: "search bench, 5 width variants within 500 tris, recolour one, widen one, export GLB",
                    before: { mode: "default (all tools)", ...before },
                    after: { mode: "FORMA_MCP_TOOLS=compact", ...after },
                    saving: +(1 - after.total / before.total).toFixed(3),
                    savingWithoutDiscovery: +(1 - after.calls / before.calls).toFixed(3),
                },
                family20,
                perTool,
                calls: results,
                totalWithoutDiscovery: results.filter((r) => !("error" in r)).reduce((n, r) => n + r.request + r.response, 0),
            },
            null,
            2
        )
    )
} finally {
    await client.close()
}
