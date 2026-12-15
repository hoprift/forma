/**
 * Procedural generators (node graphs) for agents, CLI and the studio's node editor. The same forma.graph document
 * is edited visually and through these ops, so both share one format and one evaluator (src/nodes).
 *
 *   graph_nodes     node catalog (compact signatures, or full sockets for the editor)
 *   graph_list      built-in, local and shared generators
 *   graph_get       one generator (optionally written to a file for sharing)
 *   graph_edit      apply small edits to a graph and validate it (optionally run it)
 *   graph_run       evaluate with parameters/seed, return the recipe and what the rules changed; variants; save
 *   graph_save      store a new immutable version (from a graph or an exported file)
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import type { Op } from "./ops"
import { build, stats } from "../../model"
import { save as saveAsset, list } from "../../library"
import { writeMeta } from "../library/store"
import { FormaError } from "../core/errors"
import { catalog, compactCatalog, CATEGORY_LABELS } from "../nodes/registry"
import { run, validate, type RunResult } from "../nodes/evaluate"
import { applyEdits, editSchema } from "../nodes/edit"
import { listGraphs, readGraph, saveGraph, localVersion, isBuiltin } from "../nodes/store"
import { graphSchema, type Graph } from "../nodes/schema"

const graphRef = {
    name: z.string().max(64).optional().describe("Saved or built-in generator, e.g. building.townhouse"),
    version: z.number().int().positive().optional().describe("Version (default newest)"),
    graph: z.record(z.string(), z.unknown()).optional().describe("Inline forma.graph document instead of name"),
}
function resolveGraph(i: { name?: string; version?: number; graph?: Record<string, unknown> }): Graph {
    if (i.graph) return graphSchema.parse(i.graph)
    if (!i.name) throw new FormaError("INVALID", "Give name or graph")
    return readGraph(i.name, i.version)
}
function measureAsset(asset: RunResult["asset"]) {
    const m = build(asset)
    try {
        const s = stats(m)
        return { triangles: s.triangles, size: s.size.map((v: number) => +v.toFixed(3)) }
    } finally {
        m.geometry.dispose()
        m.material.dispose()
    }
}
const sourceLine = (g: Graph, r: RunResult) => {
    const ps = Object.entries(r.params)
        .filter(([k]) => !/^c[0-2]$/.test(k))
        .map(([k, v]) => k + "=" + v)
        .join(" ")
    return `generator:${g.name}@${g.version} seed=${r.seed} ${ps}`.slice(0, 160)
}

export const graphOps: Record<string, Op> = {
    graph_nodes: {
        description: "Node types for generator graphs. Default: one line per type 'type(input:type=default ...) -> outputs: doc'. detail=true returns full socket specs.",
        input: z.object({ cat: z.string().max(24).optional().describe("Only one category, e.g. building, vehicle, vegetation, infrastructure, detail"), detail: z.boolean().optional() }),
        mcp: true,
        browser: true,
        run(i: { cat?: string; detail?: boolean }) {
            if (i.detail) return { categories: CATEGORY_LABELS, nodes: catalog().filter((e) => !i.cat || e.cat === i.cat) }
            return {
                format: "Inputs take a literal, '=expr' over params (vectors: '=a, b, c'), {node,out?} or a list of links for multi inputs. Fresh nodes put their parts in a group named after the node.",
                nodes: compactCatalog(i.cat),
            }
        },
    },
    graph_list: {
        description: "List generators: built-in (read-only), local library and shared folders (FORMA_GENERATOR_PATH), newest version each with parameter and node counts.",
        input: z.object({ category: z.string().max(24).optional(), query: z.string().max(48).optional() }),
        mcp: true,
        browser: true,
        run(i: { category?: string; query?: string }) {
            const q = i.query?.toLowerCase()
            return listGraphs().filter(
                (g) => (!i.category || g.category === i.category) && (!q || [g.name, g.label, g.description, ...(g.tags ?? [])].some((s) => s?.toLowerCase().includes(q)))
            )
        },
    },
    graph_get: {
        description: "Read a generator graph (forma.graph JSON). out writes it to a file for sharing with other projects.",
        input: z.object({ ...graphRef, out: z.string().max(260).optional().describe("Write the graph to this .json file") }),
        mcp: true,
        browser: true,
        run(i: { name?: string; version?: number; graph?: Record<string, unknown>; out?: string }) {
            const g = resolveGraph(i)
            if (i.out) {
                if (!i.out.endsWith(".json")) throw new FormaError("INVALID", "out must end with .json")
                fs.mkdirSync(path.dirname(path.resolve(i.out)), { recursive: true })
                fs.writeFileSync(i.out, JSON.stringify(g, null, 2))
                return { file: i.out, name: g.name, version: g.version }
            }
            return g
        },
    },
    graph_edit: {
        description:
            "Edit a generator graph with small operations and validate it; returns the new graph unsaved (save with graph_save). Ops: add{type,id?,in?,xy?} remove{node} set{node,in:{k:v|null},label?,mute?} link{from:'a.out',to:'b.in',append?} unlink{to,from?} rename{node,to} move{node,xy} param{param} unparam{id} rule{rule,at?} unrule{index} output{node} meta{...}. new:{name,label?} starts an empty graph.",
        input: z.object({
            ...graphRef,
            new: z.object({ name: z.string(), label: z.string().optional(), category: z.string().optional() }).optional(),
            edits: z.array(editSchema).max(64).default([]),
            run: z.boolean().optional().describe("Also evaluate it and return parts, triangles, rules and notes"),
            params: z.record(z.string(), z.unknown()).optional(),
            full: z.boolean().optional().describe("Return the whole graph (default: summary and changed nodes)"),
        }),
        mcp: true,
        browser: true,
        run(i: { name?: string; version?: number; graph?: Record<string, unknown>; new?: { name: string; label?: string; category?: string }; edits: z.infer<typeof editSchema>[]; run?: boolean; params?: Record<string, unknown>; full?: boolean }) {
            const start: Graph = i.new
                ? graphSchema.parse({
                      format: "forma.graph",
                      name: i.new.name,
                      version: 0,
                      ...(i.new.label ? { label: i.new.label } : {}),
                      ...(i.new.category ? { category: i.new.category } : {}),
                      nodes: [{ id: "out", type: "output", xy: [600, 200] }],
                      output: "out",
                  })
                : resolveGraph(i)
            const before = new Map(start.nodes.map((n) => [n.id, JSON.stringify(n)]))
            const g = applyEdits(start, i.edits)
            const issues = validate(g)
            const changed = g.nodes.filter((n) => before.get(n.id) !== JSON.stringify(n)).map((n) => n.id)
            const removed = [...before.keys()].filter((id) => !g.nodes.some((n) => n.id === id))
            let result: Record<string, unknown> | undefined
            if (i.run && !issues.length) {
                try {
                    const r = run(g, { params: i.params, resolve: readGraph })
                    result = { parts: r.asset.parts!.length, ...measureAsset(r.asset), rules: r.rules, notes: r.notes }
                } catch (e) {
                    result = { error: (e as Error).message }
                }
            }
            return {
                graph: i.full || i.graph || i.new ? g : { name: g.name, version: g.version, nodes: g.nodes.length, output: g.output },
                ...(i.full || i.graph || i.new ? {} : { changed: g.nodes.filter((n) => changed.includes(n.id)), removed }),
                valid: !issues.length,
                ...(issues.length ? { issues } : {}),
                ...(result ? { result } : {}),
                ...(!i.full && !i.graph && !i.new ? { hint: "Pass graph back (full=true) to keep editing, or graph_save with the full graph" } : {}),
            }
        },
    },
    graph_run: {
        description:
            "Run a generator: parameters (unknown names are rejected) and seed → assembly recipe with parts in one group per node. Returns params after rules, applied rules and notes. variants=n returns n seeded variants (summary). save:{} stores the result as a new library asset (Draft) or a revision (id+base).",
        input: z.object({
            ...graphRef,
            params: z.record(z.string(), z.unknown()).optional(),
            seed: z.number().int().min(0).max(99999).optional(),
            variants: z.number().int().min(1).max(12).optional().describe("n seeds from seed: summaries plus the recipes when recipes=true"),
            recipes: z.boolean().optional().describe("Include recipes for variants"),
            recipe: z.boolean().optional().describe("Include the recipe (default true)"),
            save: z
                .object({ id: z.string().uuid().optional(), base: z.number().int().min(0).optional(), name: z.string().min(1).max(48).optional(), tags: z.array(z.string().max(32)).max(8).optional() })
                .optional(),
        }),
        mcp: true,
        browser: true,
        run(i: { name?: string; version?: number; graph?: Record<string, unknown>; params?: Record<string, unknown>; seed?: number; variants?: number; recipes?: boolean; recipe?: boolean; save?: { id?: string; base?: number; name?: string; tags?: string[] } }) {
            const g = resolveGraph(i)
            if (i.variants) {
                const seed0 = i.seed ?? 1
                return {
                    generator: g.name + "@" + g.version,
                    variants: Array.from({ length: i.variants }, (_, k) => {
                        const r = run(g, { params: i.params, seed: (seed0 + k * 7919) % 100000, resolve: readGraph })
                        return { seed: r.seed, parts: r.asset.parts!.length, ...measureAsset(r.asset), ...(i.recipes ? { asset: r.asset } : {}) }
                    }),
                }
            }
            const r = run(g, { params: i.params, seed: i.seed, resolve: readGraph })
            const m = measureAsset(r.asset)
            let saved: { id: string; revision: number } | undefined
            if (i.save) {
                const asset = { ...r.asset, ...(i.save.name ? { name: i.save.name } : {}) }
                const prev = i.save.id ? list().find((e) => e.id === i.save!.id) : undefined
                const entry = saveAsset(asset, i.save.id, i.save.base ?? prev?.revision ?? 0)
                writeMeta(entry.id, { source: sourceLine(g, r), ...(i.save.tags?.length ? { tags: i.save.tags } : {}) })
                saved = { id: entry.id, revision: entry.revision }
            }
            return {
                generator: g.name + "@" + g.version,
                seed: r.seed,
                params: r.params,
                rules: r.rules,
                ...(r.notes.length ? { notes: r.notes } : {}),
                parts: r.asset.parts!.length,
                byNode: r.parts,
                ...m,
                ...(i.recipe === false ? {} : { asset: r.asset }),
                ...(saved ? { saved } : {}),
            }
        },
    },
    graph_save: {
        description: "Save a generator as a new immutable version in the local library (library/generators/<name>.<version>.json). graph or file (import a shared .json). expectedVersion guards concurrent edits (0 = new). Built-in names are reserved.",
        input: z.object({
            graph: z.record(z.string(), z.unknown()).optional(),
            file: z.string().max(260).optional().describe("Import a forma.graph .json file"),
            name: z.string().max(64).optional().describe("Save under this name (fork)"),
            expectedVersion: z.number().int().min(0).optional(),
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run(i: { graph?: Record<string, unknown>; file?: string; name?: string; expectedVersion?: number; dryRun?: boolean }) {
            let raw: Record<string, unknown>
            if (i.graph) raw = i.graph
            else if (i.file) {
                try {
                    raw = JSON.parse(fs.readFileSync(i.file, "utf8"))
                } catch (e) {
                    throw new FormaError("NOT_FOUND", "Cannot read " + i.file + ": " + (e as Error).message)
                }
            } else throw new FormaError("INVALID", "Give graph or file")
            const from = raw.name as string | undefined
            const draft: Record<string, unknown> = { ...raw, ...(i.name ? { name: i.name } : {}) }
            if (i.name && from && from !== i.name && !draft.basedOn) (draft as Record<string, unknown>).basedOn = from + "@" + (raw.version ?? 1)
            if (i.file && !i.graph) (draft as Record<string, unknown>).source = "import:" + path.basename(i.file)
            if (i.dryRun) {
                const parsed = graphSchema.parse({ ...draft, version: 0 })
                const issues = validate(parsed)
                return { dryRun: true, name: parsed.name, next: isBuiltin(parsed.name) ? null : localVersion(parsed.name) + 1, valid: !issues.length, ...(issues.length ? { issues } : {}) }
            }
            const saved = saveGraph(draft, i.expectedVersion)
            return { name: saved.name, version: saved.version, file: "generators/" + saved.name + "." + saved.version + ".json", ...(saved.basedOn ? { basedOn: saved.basedOn } : {}) }
        },
    },
}
