/**
 * Generator graph format "forma.graph". One JSON document is both the visual node graph of the studio and the
 * input of the MCP tools, so agents and people edit the same thing.
 *
 *   params   exposed controls (number, int, bool, enum, color); every graph also has an implicit integer seed
 *   rules    ordered parameter rules that keep variants consistent: {if?, set, to} and {clamp, min?, max?}
 *   nodes    {id, type, in, xy?}; an input value is a literal, "=expr" over the params, or a link {node, out?}
 *            (a list of links for multi inputs such as join.items)
 *   output   id of the node whose geo becomes the recipe
 *
 * Pure module (no node: imports): shared by evaluator, editor and tests.
 */
import { z } from "zod"

export const GRAPH_FORMAT = "forma.graph"
export const MAX_NODES = 64
const ident = z.string().regex(/^[a-z][A-Za-z0-9_]{0,23}$/, "lower camelCase identifier, max 24 characters")
export const nodeIdSchema = z.string().regex(/^[a-z][a-z0-9_]{0,23}$/, "node id: lower case letters, digits, _")
export const graphNameSchema = z.string().regex(/^[a-z][a-z0-9_]{1,31}(\.[a-z][a-z0-9_]{1,31})?$/, "name like building.townhouse")
const hex = z.string().regex(/^#[0-9a-f]{6}$/i)

export const link = z.strictObject({ node: nodeIdSchema, out: z.string().max(24).optional() })
export type Link = z.infer<typeof link>
const literal = z.union([z.number(), z.string().max(400), z.boolean(), z.array(z.number()).max(96)])
export const inputValue = z.union([literal, link, z.array(link).min(1).max(32)])
export type InputValue = z.infer<typeof inputValue>

export const paramSchema = z.strictObject({
    id: ident,
    type: z.enum(["number", "int", "bool", "enum", "color"]),
    default: z.union([z.number(), z.string().max(64), z.boolean()]),
    min: z.number().optional(),
    max: z.number().optional(),
    step: z.number().positive().optional(),
    options: z.array(z.string().max(24)).min(2).max(16).optional(),
    label: z.string().max(40).optional(),
    /** Panel section in the studio, e.g. "Form", "Details", "Farben". */
    group: z.string().max(24).optional(),
    doc: z.string().max(160).optional(),
})
export type Param = z.infer<typeof paramSchema>

export const ruleSchema = z.union([
    z.strictObject({
        if: z.string().max(400).optional(),
        set: ident,
        to: z.string().max(400),
        note: z.string().max(120).optional(),
    }),
    z.strictObject({
        clamp: ident,
        min: z.string().max(400).optional(),
        max: z.string().max(400).optional(),
        note: z.string().max(120).optional(),
    }),
])
export type Rule = z.infer<typeof ruleSchema>

export const nodeSchema = z.strictObject({
    id: nodeIdSchema,
    type: z.string().regex(/^[a-z][a-z0-9_.]{1,48}$/),
    in: z.record(z.string().max(24), inputValue).optional(),
    /** Display name in the editor and name of the generated part group. */
    label: z.string().max(40).optional(),
    /** Editor position (canvas units). Ignored by the evaluator. */
    xy: z.tuple([z.number(), z.number()]).optional(),
    /** Muted nodes pass their first geo input through (or produce nothing). */
    mute: z.boolean().optional(),
})
export type GraphNode = z.infer<typeof nodeSchema>

export const graphSchema = z.strictObject({
    format: z.literal(GRAPH_FORMAT),
    name: graphNameSchema,
    version: z.number().int().min(0),
    label: z.string().max(48).optional(),
    description: z.string().max(400).optional(),
    category: z.enum(["building", "vehicle", "vegetation", "infrastructure", "detail", "prop", "custom"]).optional(),
    tags: z.array(z.string().max(32)).max(16).optional(),
    params: z.array(paramSchema).max(40).default([]),
    rules: z.array(ruleSchema).max(48).default([]),
    nodes: z.array(nodeSchema).min(1).max(MAX_NODES),
    output: nodeIdSchema,
    /** Recipe fields of the generated asset. */
    asset: z
        .strictObject({
            name: z.string().trim().min(1).max(48).optional(),
            colors: z.tuple([hex, hex, hex]).optional(),
            style: z.enum(["Riviera", "Alpine", "Safari", "Neon"]).optional(),
            surface: z.enum(["Matte", "Polished", "Metal", "Grain"]).optional(),
        })
        .optional(),
    /** Where the graph came from: "builtin", "user", a file or another project. */
    source: z.string().max(200).optional(),
    /** Builtin graph this one was derived from (name@version). */
    basedOn: z.string().max(80).optional(),
})
export type Graph = z.infer<typeof graphSchema>
export type GraphInput = z.input<typeof graphSchema>

export const isLink = (v: unknown): v is Link => !!v && typeof v === "object" && !Array.isArray(v) && typeof (v as Link).node === "string"
export const isLinkList = (v: unknown): v is Link[] => Array.isArray(v) && v.length > 0 && v.every(isLink)
export function linksOf(v: InputValue | undefined): Link[] {
    if (isLink(v)) return [v]
    if (isLinkList(v)) return v
    return []
}
