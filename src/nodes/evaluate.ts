/**
 * Graph evaluation: parameters → rules → nodes (pull from the output, memoised, cycle-checked) → recipe.
 *
 *   validate()  static checks without running: unknown types, inputs, links, socket types, expression names,
 *               rule targets, cycles. Returns a list of issues (used by graph_edit and the editor).
 *   run()       evaluates and returns a schema-checked assembly recipe plus what the rules changed and notes
 *               from nodes (clamped values, dropped details). Throws FormaError on the first real problem.
 *
 * Fresh parts of a node get the ID "<node>-<part>" and live in a group named after the node, so semantic edits
 * ("scale wheels 1.1") and the outliner find them again.
 */
import { schema, workload, type Asset, type Group } from "../../catalog"
import { FormaError } from "../core/errors"
import { evaluate as evalExpr, references, type ExprValue, type Scope } from "./expr"
import { graphSchema, isLink, isLinkList, linksOf, type Graph, type GraphNode, type InputValue, type Param } from "./schema"
import { NODES } from "./registry"
import { type Geo, type Part, type Socket, type SocketType, rng, empty } from "./kit"

export const MAX_PARTS = 48
export const MAX_DEPTH = 4
export const DEFAULT_COLORS: [string, string, string] = ["#c8553d", "#f2e3c6", "#3d4a52"]
export type Issue = { node?: string; input?: string; message: string }
export type RuleTrace = { index: number; param: string; from: ExprValue; to: ExprValue; note?: string }
export type RunOptions = {
    params?: Record<string, unknown>
    seed?: number
    /** Resolves subgraph names; omitted = subgraphs unavailable. */
    resolve?(name: string, version?: number): Graph
    depth?: number
}
export type RunResult = {
    asset: Asset
    params: Record<string, ExprValue>
    seed: number
    rules: RuleTrace[]
    notes: string[]
    /** Parts contributed per node (fresh nodes only). */
    parts: Record<string, number>
}

const compatible = (from: SocketType, to: SocketType) =>
    from === to || ((from === "num" || from === "int") && (to === "num" || to === "int" || to === "bool")) || (from === "bool" && (to === "num" || to === "int")) || (from === "num" && to === "vec")
const firstOut = (type: string) => Object.keys(NODES[type]?.out ?? {})[0]

// ---------- Parameters & rules ----------

function coerceParam(p: Param, v: unknown): ExprValue {
    switch (p.type) {
        case "number":
        case "int": {
            let x = typeof v === "boolean" ? (v ? 1 : 0) : Number(v)
            if (!Number.isFinite(x)) throw new FormaError("INVALID", `Parameter ${p.id} must be a number`)
            if (p.type === "int") x = Math.round(x)
            if (p.min !== undefined) x = Math.max(p.min, x)
            if (p.max !== undefined) x = Math.min(p.max, x)
            return +x.toFixed(6)
        }
        case "bool":
            return typeof v === "string" ? !["false", "0", "", "no", "nein"].includes(v.toLowerCase()) : !!v
        case "enum": {
            const s = String(v)
            if (!p.options?.includes(s)) throw new FormaError("INVALID", `Parameter ${p.id} must be one of ${(p.options ?? []).join("|")}`, { options: p.options })
            return s
        }
        case "color": {
            const s = String(v).toLowerCase()
            if (!/^#[0-9a-f]{6}$/.test(s)) throw new FormaError("INVALID", `Parameter ${p.id} must be #rrggbb`)
            return s
        }
    }
}
export function resolveParams(g: Graph, overrides: Record<string, unknown> = {}, seed?: number) {
    const values: Record<string, ExprValue> = {}
    const known = new Set(g.params.map((p) => p.id))
    for (const k of Object.keys(overrides)) if (k !== "seed" && !known.has(k)) throw new FormaError("INVALID", `Unknown parameter ${k}. Known: ${[...known].join(", ") || "none"}`)
    for (const p of g.params) values[p.id] = coerceParam(p, overrides[p.id] ?? p.default)
    const s = seed ?? (overrides.seed !== undefined ? Number(overrides.seed) : 42)
    if (!Number.isInteger(s) || s < 0 || s > 99999) throw new FormaError("INVALID", "seed must be an integer 0-99999")
    const rules: RuleTrace[] = []
    const scope = (): Scope => ({ ...values, seed: s })
    g.rules.forEach((r, index) => {
        const p = g.params.find((q) => q.id === ("set" in r ? r.set : r.clamp))
        if (!p) throw new FormaError("INVALID", `Rule ${index + 1} targets unknown parameter ${"set" in r ? r.set : r.clamp}`)
        const before = values[p.id]
        let after = before
        if ("set" in r) {
            if (r.if !== undefined && !truthy(evalExpr(r.if, scope()))) return
            after = coerceParam(p, evalExpr(r.to, scope()))
        } else {
            let x = Number(before)
            if (r.min !== undefined) x = Math.max(Number(evalExpr(r.min, scope())), x)
            if (r.max !== undefined) x = Math.min(Number(evalExpr(r.max, scope())), x)
            after = coerceParam(p, x)
        }
        if (after !== before) {
            values[p.id] = after
            rules.push({ index, param: p.id, from: before, to: after, ...(r.note ? { note: r.note } : {}) })
        }
    })
    return { values, seed: s, rules }
}
const truthy = (v: ExprValue) => (typeof v === "string" ? v.length > 0 : !!v)

// ---------- Static validation ----------

export function validate(input: unknown): Issue[] {
    const parsed = graphSchema.safeParse(input)
    if (!parsed.success) return parsed.error.issues.slice(0, 12).map((i) => ({ message: i.path.join(".") + ": " + i.message }))
    const g = parsed.data
    const issues: Issue[] = []
    const ids = new Set<string>()
    for (const n of g.nodes) {
        if (ids.has(n.id)) issues.push({ node: n.id, message: "Duplicate node id" })
        ids.add(n.id)
    }
    const byId = new Map(g.nodes.map((n) => [n.id, n]))
    if (!byId.has(g.output)) issues.push({ message: `Output node ${g.output} does not exist` })
    else if (!NODES[byId.get(g.output)!.type]?.out.geo) issues.push({ node: g.output, message: "Output node has no geo output" })
    const names = new Set([...g.params.map((p) => p.id), "seed"])
    if (g.params.some((p) => p.id === "seed")) issues.push({ message: "Parameter id seed is reserved" })
    const paramIds = new Set<string>()
    for (const p of g.params) {
        if (paramIds.has(p.id)) issues.push({ message: `Duplicate parameter ${p.id}` })
        paramIds.add(p.id)
        if (p.type === "enum" && !p.options?.length) issues.push({ message: `Parameter ${p.id}: enum needs options` })
        try {
            coerceParam(p, p.default)
        } catch (e) {
            issues.push({ message: (e as Error).message + " (default)" })
        }
    }
    const checkExpr = (src: string, where: Issue) => {
        try {
            for (const ref of references(src)) if (!names.has(ref)) issues.push({ ...where, message: `Unknown name ${ref} in ${src}` })
        } catch (e) {
            issues.push({ ...where, message: (e as Error).message })
        }
    }
    g.rules.forEach((r, k) => {
        const target = "set" in r ? r.set : r.clamp
        if (!paramIds.has(target)) issues.push({ message: `Rule ${k + 1}: unknown parameter ${target}` })
        for (const src of "set" in r ? [r.if, r.to] : [r.min, r.max]) if (src !== undefined) checkExpr(src, { message: "" })
    })
    for (const n of g.nodes) {
        const def = NODES[n.type]
        if (!def) {
            issues.push({ node: n.id, message: `Unknown node type ${n.type}` })
            continue
        }
        for (const [name, value] of Object.entries(n.in ?? {})) {
            const sock = Object.hasOwn(def.in, name) ? def.in[name] : undefined
            if (!sock && !def.open) {
                issues.push({ node: n.id, input: name, message: `Unknown input ${name}. Inputs: ${Object.keys(def.in).join(", ")}` })
                continue
            }
            const links = linksOf(value)
            if (isLinkList(value) && sock && !sock.multi) issues.push({ node: n.id, input: name, message: "Only multi inputs accept a list of links" })
            for (const l of links) {
                const src = byId.get(l.node)
                if (!src) {
                    issues.push({ node: n.id, input: name, message: `Link to unknown node ${l.node}` })
                    continue
                }
                const sdef = NODES[src.type]
                if (!sdef) continue
                const out = l.out ?? firstOut(src.type)
                const ot = Object.hasOwn(sdef.out, out) ? sdef.out[out] : undefined
                if (!ot) issues.push({ node: n.id, input: name, message: `${l.node} has no output ${out}. Outputs: ${Object.keys(sdef.out).join(", ")}` })
                else if (sock && !compatible(ot, sock.t)) issues.push({ node: n.id, input: name, message: `Type mismatch: ${l.node}.${out} is ${ot}, ${name} expects ${sock.t}` })
            }
            if (typeof value === "string" && value.startsWith("=")) for (const part of sock?.t === "vec" ? splitVec(value) : [value.slice(1)]) checkExpr(part, { node: n.id, input: name, message: "" })
            if (sock && !links.length && !(typeof value === "string" && value.startsWith("="))) {
                try {
                    coerce(sock, value, n.id + "." + name, () => undefined)
                } catch (e) {
                    issues.push({ node: n.id, input: name, message: (e as Error).message })
                }
            }
        }
    }
    // Cycles over all links.
    const state = new Map<string, 1 | 2>()
    const visit = (id: string, path: string[]): void => {
        if (state.get(id) === 2) return
        if (state.get(id) === 1) {
            issues.push({ node: id, message: "Cycle: " + [...path.slice(path.indexOf(id)), id].join(" → ") })
            return
        }
        state.set(id, 1)
        for (const v of Object.values(byId.get(id)?.in ?? {})) for (const l of linksOf(v)) if (byId.has(l.node)) visit(l.node, [...path, id])
        state.set(id, 2)
    }
    for (const n of g.nodes) visit(n.id, [])
    return issues
}

// ---------- Values ----------

/** "=a, b+1, -depth/2" → three expressions (commas inside parentheses are kept). */
function splitVec(src: string): string[] {
    const body = src.slice(1)
    const out: string[] = []
    let depth = 0,
        cur = ""
    for (const ch of body) {
        if (ch === "(") depth++
        if (ch === ")") depth--
        if (ch === "," && depth === 0) {
            out.push(cur)
            cur = ""
        } else cur += ch
    }
    out.push(cur)
    return out.map((s) => s.trim()).filter(Boolean)
}
function coerce(s: Socket, v: unknown, where: string, note: (m: string) => void): unknown {
    if (v === undefined) return s.t === "geo" ? (s.multi ? [] : undefined) : s.d
    switch (s.t) {
        case "num":
        case "int": {
            let x = typeof v === "boolean" ? (v ? 1 : 0) : Number(v)
            if (!Number.isFinite(x)) throw new FormaError("INVALID", `${where} must be a number`)
            if (s.t === "int") x = Math.round(x)
            const lo = s.min ?? -Infinity,
                hi = s.max ?? Infinity
            if (x < lo || x > hi) {
                const c = Math.max(lo, Math.min(hi, x))
                note(`${where}: ${+x.toFixed(4)} clamped to ${c}`)
                x = c
            }
            return x
        }
        case "bool":
            return typeof v === "string" ? !["false", "0", "", "no"].includes(v.toLowerCase()) : !!v
        case "enum": {
            const x = String(v)
            if (!s.opts?.includes(x)) throw new FormaError("INVALID", `${where} must be one of ${(s.opts ?? []).join("|")}`)
            return x
        }
        case "color": {
            if (v === "" && s.d === "") return ""
            if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 2) return v
            if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase()
            if (typeof v === "string" && /^[0-2]$/.test(v)) return Number(v)
            throw new FormaError("INVALID", `${where} must be a colour slot 0-2 or #rrggbb`)
        }
        case "vec": {
            if (typeof v === "number") return [v, v, v]
            if (!Array.isArray(v) || v.some((c) => typeof c !== "number" || !Number.isFinite(c))) throw new FormaError("INVALID", `${where} must be a list of numbers`)
            const fixed = Array.isArray(s.d) && s.d.length === 3
            if (fixed && v.length !== 3) throw new FormaError("INVALID", `${where} must have 3 numbers`)
            return v
        }
        case "str":
            return String(v)
        case "geo":
            if (s.multi) return v
            if (!v || typeof v !== "object" || !Array.isArray((v as Geo).parts)) throw new FormaError("INVALID", `${where} needs geometry (link a geo output)`)
            return v
        case "pts":
            if (!Array.isArray(v)) throw new FormaError("INVALID", `${where} needs points (link a points output)`)
            return v
    }
}

// ---------- Run ----------

const idPart = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_")
function adopt(nodeId: string, label: string, g: Geo): Geo {
    const pre = (s: string) => (nodeId + "-" + idPart(s)).slice(0, 40)
    return {
        parts: g.parts.map((p, k) => ({ ...p, id: pre(p.id ?? "p" + k), group: p.group ? pre(p.group) : nodeId }) as Part),
        groups: [{ id: nodeId, name: label.slice(0, 48) }, ...g.groups.map((gr) => ({ ...gr, id: pre(gr.id), parent: gr.parent ? pre(gr.parent) : nodeId }) as Group)],
    }
}
/** Bake colour slots into hex colours (used when a subgraph is embedded with its own palette). */
function bakeColors(g: Geo, colors: string[]): Geo {
    return { parts: g.parts.map((p) => (typeof p.color === "number" || p.color === undefined ? { ...p, color: colors[(p.color as number | undefined) ?? 0] } : p)), groups: g.groups }
}

type Inner = { geo: Geo; values: Record<string, ExprValue>; seed: number; rules: RuleTrace[]; notes: string[]; colors: [string, string, string]; byNode: Record<string, number> }

function runInner(input: unknown, opts: RunOptions): Inner {
    const g = graphSchema.parse(input)
    const depth = opts.depth ?? 0
    if (depth > MAX_DEPTH) throw new FormaError("INVALID", `Subgraphs nested deeper than ${MAX_DEPTH}`)
    const issues = validate(g)
    if (issues.length) {
        const i = issues[0]
        throw new FormaError("INVALID", (i.node ? `Node ${i.node}${i.input ? "." + i.input : ""}: ` : "") + i.message, { issues: issues.slice(0, 8) })
    }
    const { values, seed, rules } = resolveParams(g, opts.params, opts.seed)
    const scope: Scope = { ...values, seed }
    const notes: string[] = []
    const byId = new Map(g.nodes.map((n) => [n.id, n]))
    const memo = new Map<string, Record<string, unknown>>()
    const byNode: Record<string, number> = {}
    const colors: [string, string, string] = [...(g.asset?.colors ?? DEFAULT_COLORS)] as [string, string, string]
    for (const [k, slot] of ["c0", "c1", "c2"].entries()) if (typeof values[slot] === "string" && /^#/.test(values[slot] as string)) colors[k] = values[slot] as string

    const evalNode = (n: GraphNode): Record<string, unknown> => {
        const hit = memo.get(n.id)
        if (hit) return hit
        const def = NODES[n.type]
        const where = (k: string) => n.id + "." + k
        const valueOf = (raw: InputValue | undefined, sock: Socket | undefined, name: string): unknown => {
            if (raw === undefined) return sock ? coerce(sock, undefined, where(name), (m) => notes.push(m)) : undefined
            if (isLinkList(raw)) return raw.map((l) => pull(l.node, l.out))
            if (isLink(raw)) return sock ? coerce(sock, pull(raw.node, raw.out), where(name), (m) => notes.push(m)) : pull(raw.node, raw.out)
            if (typeof raw === "string" && raw.startsWith("=")) {
                const v = sock?.t === "vec" ? splitVec(raw).map((e) => Number(evalExpr(e, scope))) : evalExpr(raw.slice(1), scope)
                return sock ? coerce(sock, v, where(name), (m) => notes.push(m)) : v
            }
            return sock ? coerce(sock, raw, where(name), (m) => notes.push(m)) : raw
        }
        const inputs: Record<string, unknown> = {}
        for (const [name, sock] of Object.entries(def.in)) inputs[name] = valueOf(n.in?.[name], sock, name)
        if (def.open) for (const [name, raw] of Object.entries(n.in ?? {})) if (!Object.hasOwn(def.in, name)) inputs[name] = valueOf(raw, undefined, name)
        let out: Record<string, unknown>
        if (n.mute) {
            const firstGeo = Object.entries(def.in).find(([, s]) => s.t === "geo")
            const pass = firstGeo ? inputs[firstGeo[0]] : undefined
            out = { geo: Array.isArray(pass) ? { parts: (pass as Geo[]).flatMap((x) => x.parts), groups: (pass as Geo[]).flatMap((x) => x.groups) } : (pass ?? empty()) }
        } else {
            const ctx = {
                id: n.id,
                seed,
                rand: (salt = 0) => rng(seed, n.id + ":" + salt),
                note: (m: string) => notes.push(n.id + ": " + m.replace(/^[a-z_]+: /, "")),
                subgraph: opts.resolve
                    ? (name: string, version: number | undefined, params: Record<string, unknown>) => {
                          const sub = opts.resolve!(name, version)
                          const { seed: s, ...rest } = params as { seed?: number }
                          const res = runInner(sub, { ...opts, params: rest, seed: s !== undefined ? Number(s) : seed, depth: depth + 1 })
                          for (const m of res.notes) notes.push(n.id + " › " + m)
                          return bakeColors(res.geo, res.colors)
                      }
                    : undefined,
            }
            try {
                out = def.run(inputs, ctx)
            } catch (e) {
                if (e instanceof FormaError) throw new FormaError(e.code, `Node ${n.id} (${n.type}): ${e.message}`, e.details)
                throw new FormaError("INVALID", `Node ${n.id} (${n.type}): ${(e as Error).message}`)
            }
            if (def.fresh && out.geo) {
                const adopted = adopt(n.id, n.label ?? def.label, out.geo as Geo)
                byNode[n.id] = adopted.parts.length
                out = { ...out, geo: adopted }
            }
        }
        memo.set(n.id, out)
        return out
    }
    const pull = (id: string, out?: string): unknown => {
        const n = byId.get(id)!
        const res = evalNode(n)
        return res[out ?? firstOut(n.type)]
    }
    const geo = (pull(g.output, "geo") as Geo | undefined) ?? empty()
    return { geo, values, seed, rules, notes, colors, byNode }
}

export function run(input: unknown, opts: RunOptions = {}): RunResult {
    const g = graphSchema.parse(input)
    const res = runInner(g, opts)
    const parts = dedupe(res.geo.parts)
    if (!parts.length) throw new FormaError("INVALID", "The generator produced no geometry. Link a geometry node to the output.")
    if (parts.length > MAX_PARTS) {
        const top = Object.entries(res.byNode)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([k, v]) => k + " " + v)
        throw new FormaError("BUDGET", `The generator produces ${parts.length} parts; a recipe allows ${MAX_PARTS}. Largest nodes: ${top.join(", ")}. Lower counts or switch off details.`, {
            parts: parts.length,
            byNode: res.byNode,
        })
    }
    const used = new Set(parts.map((p) => p.group).filter(Boolean) as string[])
    const groupsById = new Map<string, Group>()
    for (const gr of res.geo.groups) if (!groupsById.has(gr.id)) groupsById.set(gr.id, gr)
    // Keep groups that hold parts and their ancestors.
    for (const id of [...used]) for (let at = groupsById.get(id)?.parent; at && !used.has(at); at = groupsById.get(at)?.parent) used.add(at)
    const groups = [...groupsById.values()].filter((gr) => used.has(gr.id))
    const asset = {
        kind: "assembly" as const,
        name: (g.asset?.name ?? g.label ?? g.name).slice(0, 48),
        width: 1,
        height: 1,
        depth: 1,
        count: 4,
        seed: res.seed,
        colors: res.colors,
        ...(g.asset?.style ? { style: g.asset.style } : {}),
        ...(g.asset?.surface ? { surface: g.asset.surface } : {}),
        parts,
        ...(groups.length ? { groups } : {}),
    }
    const parsed = schema.safeParse(asset)
    if (!parsed.success) {
        const i = parsed.error.issues[0]
        const path = i.path.map(String)
        const part = path[0] === "parts" ? parts[Number(path[1])]?.id : undefined
        throw new FormaError("INVALID", `Generated recipe is invalid${part ? " at part " + part : ""}: ${path.slice(part ? 2 : 0).join(".")} ${i.message}`, { path: path.join(".") })
    }
    const w = workload(parsed.data)
    if (w > 256) throw new FormaError("BUDGET", `Generated recipe needs ${w} component copies (max 256). Lower repeat counts.`)
    return { asset: parsed.data, params: res.values, seed: res.seed, rules: res.rules, notes: res.notes, parts: res.byNode }
}
/** Unique part IDs: a node output used twice gets "-2", "-3" ... */
function dedupe(parts: Part[]): Part[] {
    const seen = new Set<string>()
    return parts.map((p) => {
        let id = p.id ?? "p"
        for (let k = 2; seen.has(id); k++) id = (p.id ?? "p").slice(0, 36) + "-" + k
        seen.add(id)
        return id === p.id ? p : { ...p, id }
    })
}
