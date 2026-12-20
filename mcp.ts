import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { args, run, tools } from "./agent"
import { ops, call } from "./src/agents/ops"
import { toErrorPayload, FormaError } from "./src/core/errors"
import { minify, signature, ultraDescription } from "./src/agents/ultra"
import { withBudget } from "./src/agents/budget"
import { scriptDoc } from "./src/agents/script"
import fs from "node:fs"
import { fileURLToPath } from "node:url"
import { z } from "zod"
process.chdir(fileURLToPath(new URL(".", import.meta.url)))
const server = new McpServer({ name: "forma", version: "0.6.0" })
// Keep the headless render page warm between calls of one agent connection (closed after 2 minutes idle).
process.env.FORMA_RENDER_KEEPALIVE ??= "120000"
/** Default token budget per answer (estimated tokens); 0 = unlimited. Ultra calls may pass their own max. */
const MAX_TOKENS = Number(process.env.FORMA_MCP_MAX_TOKENS ?? 0)
/**
 * FORMA_MCP_TOOLS limits discovery cost:
 *   "core"     the six original tools
 *   "compact"  core + assets_batch, cluster_save, runtime_export, with minimal answers (implies FORMA_MCP_COMPACT=1)
 *   "ultra"    one dispatcher tool "forma" {op, a} for every op; signatures on demand (op "help"); minified answers
 *   a comma list of tool names
 * Default: all tools (original six + the shared op registry, see docs/MCP.md).
 * FORMA_MCP_COMPACT=1 switches to minimal answers with any tool set. Every tool then accepts detail=true for the
 * full answer of the normal mode.
 */
const filter = process.env.FORMA_MCP_TOOLS?.trim()
const COMPACT_EXTRA = ["assets_batch", "cluster_save", "runtime_export"]
const compactMode = filter === "compact" || process.env.FORMA_MCP_COMPACT === "1"
const wanted = (name: string, core: boolean) =>
    !filter ||
    filter === "all" ||
    (filter === "core"
        ? core
        : filter === "compact"
          ? core || COMPACT_EXTRA.includes(name)
          : filter
                .split(",")
                .map((s) => s.trim())
                .includes(name))
const text = (value: unknown, isError = false, max = MAX_TOKENS) => ({
    content: [{ type: "text" as const, text: JSON.stringify(isError ? value : withBudget(value, max)) }],
    ...(isError ? { isError } : {}),
})
function respond(name: string, result: unknown, compact = false, max = MAX_TOKENS) {
    const reply = text(compact ? minify(result) : result, false, max)
    if (name !== "world_vision") return reply
    const { images } = result as { images: { file: string }[] }
    const sheets = images.map(({ file }) => ({
        type: "image" as const, mimeType: "image/png", data: fs.readFileSync(file).toString("base64"),
    }))
    return { content: [...reply.content, ...sheets] }
}
const detailFlag = { detail: z.boolean().optional().describe("Full answer") }
/** Minimal answers of the original tools in compact mode. */
function compactOriginal(op: string, r: any): unknown {
    if (op === "search") return (r as any[]).map((x) => (x.alias ? [x.id, x.name, x.alias] : [x.id, x.name]))
    if (op === "describe") return { asset: r.asset, count: r.count }
    if (op === "validate")
        return { triangles: r.triangles, size: r.size, withinBudget: r.withinBudget, ...(r.warnings?.length ? { warnings: r.warnings } : {}) }
    if (op === "variant") return { id: r.id, revision: r.revision }
    if (op === "export") return { file: r.file, triangles: r.triangles }
    return r
}

const helpSent = new Set<string>()
if (filter === "ultra") {
    // Original tools keep their short names (search, describe, ...), registry ops their full names.
    const names = [
        ...Object.keys(tools),
        ...Object.entries(ops)
            .filter(([, o]) => o.mcp)
            .map(([n]) => n),
    ]
    server.registerTool(
        "forma",
        {
            description: ultraDescription(names),
            inputSchema: { op: z.string(), a: z.record(z.string(), z.unknown()).optional(), max: z.number().int().min(32).optional() },
        },
        async ({ op, a = {}, max = MAX_TOKENS }) => {
            try {
                if (op === "help") {
                    // help {op} or {ops:[...]}; "script" gives the Forma Script reference. Docs already sent on this
                    // connection come back as "known" (the agent still has them) unless again=true.
                    const h = a as { op?: unknown; ops?: unknown; again?: boolean }
                    const wanted = [...(Array.isArray(h.ops) ? h.ops.map(String) : []), ...(h.op ? [String(h.op)] : [])]
                    if (!wanted.length) throw new FormaError("INVALID", "help needs op or ops")
                    const docs: Record<string, unknown> = {}
                    const known: string[] = []
                    for (const name of wanted) {
                        if (helpSent.has(name) && !h.again) {
                            known.push(name)
                            continue
                        }
                        if (name === "script") docs[name] = scriptDoc()
                        else if (name in tools) docs[name] = { d: tools[name as keyof typeof tools], a: "{id?:str,patch?:obj,components?:{id,at}[],budget?:int,lod?:int,view?:str}" }
                        else {
                            const o = ops[name]
                            if (!o?.mcp) throw new FormaError("NOT_FOUND", "Unknown op " + name)
                            docs[name] = { d: o.description, a: signature(o) }
                        }
                        helpSent.add(name)
                    }
                    const single = wanted.length === 1 && !known.length
                    return text(single ? docs[wanted[0]] : { ...docs, ...(known.length ? { known } : {}) }, false, max)
                }
                if (op in tools) {
                    const { detail, ...rest } = a as { detail?: boolean }
                    const result = await run(op, args.parse(rest))
                    return text(minify(detail ? result : compactOriginal(op, result)), false, max)
                }
                if (!ops[op]?.mcp) throw new FormaError("NOT_FOUND", "Unknown op " + op + ". Ops: " + names.join(" "))
                return respond(op, await call(op, a), true, max)
            } catch (e) {
                return text(minify(toErrorPayload(e)), true)
            }
        }
    )
    await server.connect(new StdioServerTransport())
} else {
    // Original tools, unchanged contract. run() validates the full recipe after the call.
    const compact = args.extend({
        patch: z.record(z.string(), z.unknown()).optional().describe("Recipe overrides from describe, e.g. width, colors, style, parts or seed"),
    })
    const registered = new Set<string>()
    for (const [op, description] of Object.entries(tools)) {
        const name = "assets_" + op
        registered.add(name)
        if (!wanted(name, true)) continue
        const schema = op === "search" || op === "describe" ? args.pick({ id: true }) : compact
        server.registerTool(name, { description, inputSchema: compactMode ? schema.extend(detailFlag) : schema }, async (input) => {
            try {
                const result = await run(op, args.parse(input))
                if (op === "preview" && "file" in result)
                    return { content: [{ type: "image", mimeType: "image/png", data: fs.readFileSync(result.file).toString("base64") }] }
                return text(compactMode && !(input as { detail?: boolean }).detail ? compactOriginal(op, result) : result)
            } catch (e) {
                return text(toErrorPayload(e), true)
            }
        })
    }
    // Shared business layer: the same ops serve the editor (dev server API), the CLI and MCP.
    for (const [name, op] of Object.entries(ops)) {
        if (!op.mcp || registered.has(name) || !wanted(name, false)) continue
        registered.add(name)
        // Registry ops answer in summary form by default already (mode/fields); compact mode maps detail=true to mode "detail".
        const hasMode = "mode" in op.input.shape
        const hasDetail = "detail" in op.input.shape
        const inputSchema = compactMode && !hasDetail ? op.input.extend(detailFlag) : op.input
        server.registerTool(name, { description: op.description, inputSchema }, async (input) => {
            try {
                const { detail, ...rest } = input as { detail?: boolean }
                const args = hasDetail ? input : compactMode && detail && hasMode && !("mode" in rest) ? { ...rest, mode: "detail" } : rest
                return respond(name, await call(name, args))
            } catch (e) {
                return text(toErrorPayload(e), true)
            }
        })
    }
    await server.connect(new StdioServerTransport())
}
