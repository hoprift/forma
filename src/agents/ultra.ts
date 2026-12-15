/**
 * FORMA_MCP_TOOLS=ultra: one dispatcher tool instead of one tool per op.
 *
 *   forma {op, a}               run op with arguments a
 *   forma {op: "help", a: {op}} the op's description and a one-line signature, fetched only when needed
 *
 * Discovery then costs one short schema instead of every op's schema. Answers are minified: floats rounded to three
 * digits, null/false/empty fields dropped, created-asset lists as [alias or id, revision, triangles] tuples.
 */
import { z } from "zod"
import type { Op } from "./ops"

type Json = {
    type?: string | string[]
    properties?: Record<string, Json>
    required?: string[]
    items?: Json
    enum?: unknown[]
    anyOf?: Json[]
    prefixItems?: Json[]
    additionalProperties?: unknown
    minimum?: number
    maximum?: number
}

function typeOf(s: Json, depth = 0): string {
    if (s.enum) return s.enum.map((e) => String(e)).join("|")
    if (s.anyOf) return [...new Set(s.anyOf.map((x) => typeOf(x, depth)))].join("|")
    const t = Array.isArray(s.type) ? s.type.find((x) => x !== "null") : s.type
    if (t === "array") return s.prefixItems ? "[" + s.prefixItems.map((x) => typeOf(x, depth)).join(",") + "]" : typeOf(s.items ?? {}, depth) + "[]"
    if (t === "object") {
        if (!s.properties || !Object.keys(s.properties).length) return "obj"
        if (depth > 1) return "obj"
        return "{" + fields(s, depth + 1) + "}"
    }
    if (t === "integer") return "int"
    if (t === "string" || t === "number" || t === "boolean") return t === "string" ? "str" : t === "number" ? "num" : "bool"
    return "any"
}
function fields(s: Json, depth: number) {
    const req = new Set(s.required ?? [])
    return Object.entries(s.properties ?? {})
        .map(([k, v]) => k + (req.has(k) ? "" : "?") + ":" + typeOf(v, depth))
        .join(",")
}
/** "{base:str,shared?:obj,variants:{name?:str,...}[]}" from the op's Zod input. */
export function signature(op: Op) {
    return "{" + fields(z.toJSONSchema(op.input, { io: "input", unrepresentable: "any" }) as Json, 1) + "}"
}

const TUPLE_KEYS = new Set(["id", "revision", "alias", "triangles"])
/** Shrink an answer without losing information an agent needs to continue. */
export function minify(v: unknown): unknown {
    if (typeof v === "number") return Number.isInteger(v) ? v : +v.toFixed(3)
    if (Array.isArray(v)) {
        if (v.length && v.every((x) => x && typeof x === "object" && !Array.isArray(x) && "id" in x && "revision" in x && Object.keys(x).every((k) => TUPLE_KEYS.has(k)))) {
            // With an alias the alias stands for the asset (it resolves everywhere); outline gives the UUID when needed.
            return v.map((x: Record<string, unknown>) => [x.alias ?? x.id, x.revision, x.triangles])
        }
        return v.map(minify)
    }
    if (v && typeof v === "object") {
        const out: Record<string, unknown> = {}
        for (const [k, x] of Object.entries(v)) {
            if (x === null || x === undefined || x === false) continue
            if (Array.isArray(x) && !x.length) continue
            if (x && typeof x === "object" && !Array.isArray(x) && !Object.keys(x).length) continue
            out[k] = minify(x)
        }
        return out
    }
    return v
}

/** Short tool description: op names grouped, so the agent knows what exists without any schema. */
export function ultraDescription(names: string[]) {
    const groups = new Map<string, string[]>()
    for (const name of names) {
        const split = name.indexOf("_") + 1
        const prefix = name.slice(0, split)
        if (!groups.has(prefix)) groups.set(prefix, [])
        groups.get(prefix)!.push(name.slice(split))
    }
    const catalog = Array.from(groups, ([prefix, items]) => (prefix && items.length > 1 ? prefix + "{" + items.join(",") + "}" : prefix + items.join(" ")))
    return "Forma 3D {op,a,max?}. help {op} or {ops:[...]}, help script for modelling. max tokens, more {h}. Refs: UUID/alias@rev. Expand prefix_{a,b} to prefix_a or prefix_b. " + catalog.join(" ")
}
