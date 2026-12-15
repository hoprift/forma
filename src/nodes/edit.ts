/**
 * Graph edits shared by the node editor and the MCP tool graph_edit. Each edit returns a new graph and never
 * mutates its input. Edits are small and composable so an agent can change a generator with a few tokens:
 *
 *   {op:"add", type, id?, in?, xy?, label?}        {op:"remove", node}
 *   {op:"set", node, in:{k:v|null}, label?, mute?}  {op:"link", from:"a.out", to:"b.in", append?}
 *   {op:"unlink", to:"b.in", from?}                 {op:"rename", node, to}        {op:"move", node, xy}
 *   {op:"param", param:{id,...}}  {op:"unparam", id}  {op:"rule", rule, at?}  {op:"unrule", index}
 *   {op:"output", node}           {op:"meta", name?, label?, description?, category?, tags?, asset?}
 */
import { z } from "zod"
import { FormaError } from "../core/errors"
import { graphSchema, nodeIdSchema, paramSchema, ruleSchema, inputValue, isLink, isLinkList, type Graph, type GraphNode, type Link } from "./schema"

export const editSchema = z.discriminatedUnion("op", [
    z.object({ op: z.literal("add"), type: z.string(), id: nodeIdSchema.optional(), in: z.record(z.string(), inputValue).optional(), xy: z.tuple([z.number(), z.number()]).optional(), label: z.string().max(40).optional() }),
    z.object({ op: z.literal("remove"), node: z.string() }),
    z.object({ op: z.literal("set"), node: z.string(), in: z.record(z.string(), z.union([inputValue, z.null()])).optional(), label: z.string().max(40).nullable().optional(), mute: z.boolean().optional() }),
    z.object({ op: z.literal("link"), from: z.string(), to: z.string(), append: z.boolean().optional() }),
    z.object({ op: z.literal("unlink"), to: z.string(), from: z.string().optional() }),
    z.object({ op: z.literal("rename"), node: z.string(), to: nodeIdSchema }),
    z.object({ op: z.literal("move"), node: z.string(), xy: z.tuple([z.number(), z.number()]) }),
    z.object({ op: z.literal("param"), param: paramSchema }),
    z.object({ op: z.literal("unparam"), id: z.string() }),
    z.object({ op: z.literal("rule"), rule: ruleSchema, at: z.number().int().min(0).optional() }),
    z.object({ op: z.literal("unrule"), index: z.number().int().min(0) }),
    z.object({ op: z.literal("output"), node: z.string() }),
    z.object({
        op: z.literal("meta"),
        name: z.string().optional(),
        label: z.string().optional(),
        description: z.string().optional(),
        category: z.string().optional(),
        tags: z.array(z.string()).optional(),
        asset: z.record(z.string(), z.unknown()).optional(),
    }),
])
export type Edit = z.infer<typeof editSchema>

const need = (g: Graph, id: string): GraphNode => {
    const n = g.nodes.find((x) => x.id === id)
    if (!n) throw new FormaError("NOT_FOUND", `Unknown node ${id}. Nodes: ${g.nodes.map((x) => x.id).join(", ")}`)
    return n
}
/** "a.out" or "a" → link. */
const parseEnd = (s: string): { node: string; port?: string } => {
    const [node, port] = s.split(".")
    return { node, ...(port ? { port } : {}) }
}
const replaceNode = (g: Graph, n: GraphNode): Graph => ({ ...g, nodes: g.nodes.map((x) => (x.id === n.id ? n : x)) })
export function freeId(g: Graph, base: string) {
    const stem = base.replace(/[^a-z0-9_]/g, "_").replace(/^[^a-z]+/, "") || "node"
    let id = stem.slice(0, 20)
    for (let k = 2; g.nodes.some((n) => n.id === id); k++) id = stem.slice(0, 20) + k
    return id
}
/** Remove every link to a node (and drop list entries). */
function dropLinksTo(n: GraphNode, target: string): GraphNode {
    if (!n.in) return n
    const out: NonNullable<GraphNode["in"]> = {}
    for (const [k, v] of Object.entries(n.in)) {
        if (isLink(v) && v.node === target) continue
        if (isLinkList(v)) {
            const kept = v.filter((l) => l.node !== target)
            if (kept.length) out[k] = kept
            continue
        }
        out[k] = v
    }
    return { ...n, in: out }
}

export function applyEdit(g: Graph, e: Edit): Graph {
    switch (e.op) {
        case "add": {
            const id = e.id ?? freeId(g, e.type.replace(/^.*_/, ""))
            if (g.nodes.some((n) => n.id === id)) throw new FormaError("CONFLICT", `Node ${id} exists`)
            const xy = e.xy ?? ([Math.max(0, ...g.nodes.map((n) => n.xy?.[0] ?? 0)) + 260, 40] as [number, number])
            return { ...g, nodes: [...g.nodes, { id, type: e.type, ...(e.in ? { in: e.in } : {}), xy, ...(e.label ? { label: e.label } : {}) }] }
        }
        case "remove": {
            need(g, e.node)
            if (g.output === e.node) throw new FormaError("INVALID", "Cannot remove the output node; set another output first")
            return { ...g, nodes: g.nodes.filter((n) => n.id !== e.node).map((n) => dropLinksTo(n, e.node)) }
        }
        case "set": {
            const n = need(g, e.node)
            const inputs = { ...(n.in ?? {}) }
            for (const [k, v] of Object.entries(e.in ?? {})) {
                if (v === null) delete inputs[k]
                else inputs[k] = v
            }
            const next: GraphNode = { ...n, in: inputs }
            if (e.label === null) delete next.label
            else if (e.label !== undefined) next.label = e.label
            if (e.mute !== undefined) {
                if (e.mute) next.mute = true
                else delete next.mute
            }
            return replaceNode(g, next)
        }
        case "link": {
            const from = parseEnd(e.from),
                to = parseEnd(e.to)
            need(g, from.node)
            const n = need(g, to.node)
            if (!to.port) throw new FormaError("INVALID", "link: to needs node.input")
            const l: Link = { node: from.node, ...(from.port ? { out: from.port } : {}) }
            const prev = n.in?.[to.port]
            let value: Link | Link[] = l
            if (e.append) value = [...(isLinkList(prev) ? prev : isLink(prev) ? [prev] : []), l]
            return replaceNode(g, { ...n, in: { ...(n.in ?? {}), [to.port]: value } })
        }
        case "unlink": {
            const to = parseEnd(e.to)
            const n = need(g, to.node)
            if (!to.port) throw new FormaError("INVALID", "unlink: to needs node.input")
            const prev = n.in?.[to.port]
            const inputs = { ...(n.in ?? {}) }
            if (e.from && isLinkList(prev)) {
                const kept = prev.filter((l) => l.node !== parseEnd(e.from!).node)
                if (kept.length) inputs[to.port] = kept
                else delete inputs[to.port]
            } else delete inputs[to.port]
            return replaceNode(g, { ...n, in: inputs })
        }
        case "rename": {
            need(g, e.node)
            if (g.nodes.some((n) => n.id === e.to)) throw new FormaError("CONFLICT", `Node ${e.to} exists`)
            const re = (v: unknown): unknown => (isLink(v) ? (v.node === e.node ? { ...v, node: e.to } : v) : isLinkList(v) ? v.map(re) : v)
            return {
                ...g,
                output: g.output === e.node ? e.to : g.output,
                nodes: g.nodes.map((n) => ({
                    ...n,
                    id: n.id === e.node ? e.to : n.id,
                    ...(n.in ? { in: Object.fromEntries(Object.entries(n.in).map(([k, v]) => [k, re(v)])) as GraphNode["in"] } : {}),
                })),
            }
        }
        case "move":
            return replaceNode(g, { ...need(g, e.node), xy: [Math.round(e.xy[0]), Math.round(e.xy[1])] })
        case "param": {
            const exists = g.params.some((p) => p.id === e.param.id)
            return { ...g, params: exists ? g.params.map((p) => (p.id === e.param.id ? e.param : p)) : [...g.params, e.param] }
        }
        case "unparam":
            if (!g.params.some((p) => p.id === e.id)) throw new FormaError("NOT_FOUND", `Unknown parameter ${e.id}`)
            return { ...g, params: g.params.filter((p) => p.id !== e.id) }
        case "rule": {
            const rules = [...g.rules]
            rules.splice(e.at ?? rules.length, 0, e.rule)
            return { ...g, rules }
        }
        case "unrule":
            if (e.index >= g.rules.length) throw new FormaError("NOT_FOUND", `No rule ${e.index}`)
            return { ...g, rules: g.rules.filter((_, k) => k !== e.index) }
        case "output":
            need(g, e.node)
            return { ...g, output: e.node }
        case "meta": {
            const { op: _op, ...rest } = e
            return graphSchema.parse({ ...g, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) })
        }
    }
}
export function applyEdits(g: Graph, edits: Edit[]): Graph {
    return edits.reduce((acc, e, k) => {
        try {
            return applyEdit(acc, e)
        } catch (err) {
            if (err instanceof FormaError) throw new FormaError(err.code, `Edit ${k + 1} (${e.op}): ${err.message}`, err.details)
            throw err
        }
    }, g)
}
