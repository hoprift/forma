import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import type { Op } from "./ops"
import { call } from "./ops"
import { base, commit, libraryProps, quickCheck } from "./world-ops"
import { terrainState } from "./terrain-session"
import { COLLECTIONS, sid, vec2, vec3, type World, DEFAULT_MATERIALS } from "../worlds/schema"
import { action, intersections, workshop } from "../worlds/workshop"
import { elementBounds } from "../worlds/analyze"
import * as store from "../worlds/store"
import { FormaError } from "../core/errors"
import { list } from "../../library"
import { readMeta } from "../library/store"

const rev = z.number().int().positive()
const take = z.number().int().min(1).max(50).default(12)
const query = z.object({
    id: sid,
    revision: rev.optional(),
    since: rev.optional(),
    q: z.string().max(120).optional(),
    center: vec2.optional(),
    radius: z.number().positive().default(20),
    limit: take,
    offset: z.number().int().min(0).default(0),
})
const concepts: Record<string, string> = {
    haus: "buildings house",
    häuser: "buildings",
    gebäude: "buildings",
    building: "buildings",
    zimmer: "rooms",
    raum: "rooms",
    licht: "lights",
    lampe: "lights lamp",
    spawnpunkt: "spawn",
    kollision: "colliders",
    wand: "wall",
    tür: "door",
    fenster: "window",
    treppe: "stairs",
    baum: "tree",
    bank: "bench",
    laterne: "lamp",
    kiste: "crate",
    deckung: "cover",
    felsen: "rock",
    hafen: "port harbor harbour",
    markt: "market",
}
const words = (s: string) =>
    s
        .toLowerCase()
        .split(/[^\p{L}\d]+/u)
        .filter((x) => x && !["zeige", "alle", "im", "der", "die", "das", "in", "the", "all", "show"].includes(x))
const round = (x: number) => Math.round(x * 100) / 100
export async function context(i: z.infer<typeof query>) {
    const w = store.get(i.id, i.revision)
    if (i.since && i.since > w.revision) throw Error("since exceeds revision")
    const prev = i.since ? store.get(i.id, i.since) : undefined
    const lib = await libraryProps(w)
    const names = new Map(list().map((e) => [e.id, e.asset.name]))
    const q = words(i.q ?? "").map((t) => [t, ...words(concepts[t] ?? "")])
    function index(world: World, boundsOf: typeof lib.boundsOf) {
        const bounds = elementBounds(world, { boundsOf })
        const out = new Map<string, { value: unknown; row: unknown[]; distance: number }>()
        const groups = new Map(world.groups.map((g) => [g.id, g.name ?? g.id]))
        for (const k of COLLECTIONS)
            for (const e of world[k]) {
                const key = k + ":" + e.id
                const b = bounds.get(key)
                const obj = e as unknown as Record<string, unknown>
                const ref = "ref" in e ? e.ref : undefined
                const label = [
                    obj.name,
                    obj.kind,
                    obj.kit,
                    obj.type,
                    obj.fn,
                    obj.shape,
                    ref && names.get(ref.asset),
                    obj.material,
                    groups.get(String(obj.parent)),
                    ...(Array.isArray(obj.tags) ? obj.tags : []),
                ]
                    .filter(Boolean)
                    .join(" ")
                const text = (key + " " + label + " " + (obj.building ?? "") + " " + (obj.room ?? "") + " " + (ref?.asset ?? "")).toLowerCase()
                if (!q.every((or) => or.some((t) => text.includes(t)))) continue
                const p = b ? b.min.map((x, j) => round((x + b.max[j]) / 2)) : "position" in e ? e.position : undefined
                let distance = 0
                if (i.center) {
                    if (!p) continue
                    const [x, z] = i.center
                    distance = b
                        ? Math.hypot(Math.max(0, b.min[0] - x, x - b.max[0]), Math.max(0, b.min[2] - z, z - b.max[2]))
                        : Math.hypot(p[0] - x, p[2] - z)
                    if (distance > i.radius) continue
                }
                out.set(key, { value: e, row: [key, label.slice(0, 72), p], distance })
            }
        return out
    }
    const now = index(w, lib.boundsOf)
    const before = prev ? index(prev, (await libraryProps(prev)).boundsOf) : undefined
    const rows: { distance: number; row: unknown[] }[] = []
    for (const [key, v] of now) {
        const old = before?.get(key)
        if (old && JSON.stringify(old.value) === JSON.stringify(v.value) && JSON.stringify(old.row) === JSON.stringify(v.row)) continue
        rows.push({ ...v, row: before ? [old ? "~" : "+", ...v.row] : v.row })
    }
    if (before) for (const [k, v] of before) if (!now.has(k)) rows.push({ distance: v.distance, row: ["-", k] })
    const changed = prev
        ? ["environment", "settings", "materials", "terrain", "paths", "recipes", "ground", "name"].filter(
              (k) => JSON.stringify(prev[k as keyof World]) !== JSON.stringify(w[k as keyof World])
          )
        : undefined
    return {
        revision: w.revision,
        changed,
        total: rows.length,
        next: i.offset + i.limit < rows.length ? i.offset + i.limit : undefined,
        rows: rows
            .sort((a, b) => a.distance - b.distance)
            .slice(i.offset, i.offset + i.limit)
            .map((x) => x.row),
    }
}
const autoMatch = z.object({ op: z.literal("match"), query: z.string().trim().min(1).max(80), position: vec3, yaw: z.number().default(0) })
async function resolveSteps(commands: Record<string, unknown>[]) {
    const resolved = []
    const matches: string[] = []
    for (const step of commands) {
        if (step.op !== "match") {
            resolved.push(step)
            continue
        }
        const { query, position, yaw } = autoMatch.parse(step)
        const candidates = (await call("asset_match", { query, limit: 8 })) as [string, number, string, number][]
        const exact = candidates.filter((c) => c[2].toLowerCase() === query.toLowerCase())
        if (exact.length !== 1) throw new FormaError("INVALID", "No unique exact library match. Choose an ID via asset_match: " + query)
        const [asset, revision] = exact[0]
        matches.push(asset + "@" + revision)
        resolved.push({ op: "edit", edits: [{ op: "add", coll: "props", item: { ref: { asset, revision, mode: "pinned" }, position, yaw } }] })
    }
    return { resolved, matches }
}
const steps = z
    .array(z.object({ op: z.string() }).passthrough())
    .min(1)
    .max(64)
const project = sid.default("default")
const memory = z.object({
    project,
    key: sid.optional(),
    expected: z.number().int().nonnegative().optional(),
    note: z.string().trim().min(1).max(1000).optional(),
    macro: steps.optional(),
    remove: z.boolean().optional(),
})
const memorySchema = z.object({ revision: z.number(), notes: z.record(sid, z.string()), macros: z.record(sid, steps) })
function read(project: string) {
    const dir = path.join(store.worldsDir(), "agent-memory", project)
    const revision = fs.existsSync(dir)
        ? Math.max(
              0,
              ...fs
                  .readdirSync(dir)
                  .filter((x) => /^\d+\.json$/.test(x))
                  .map((x) => parseInt(x))
          )
        : 0
    const data = revision
        ? memorySchema.parse(JSON.parse(fs.readFileSync(path.join(dir, revision + ".json"), "utf8")))
        : ({ revision, notes: {}, macros: {} } as z.infer<typeof memorySchema>)
    return { dir, data }
}
const run = z.object({ id: sid, expectedRevision: rev, steps: steps.optional(), project, macro: sid.optional(), dryRun: z.boolean().optional() })
const inspect = z.object({
    id: sid,
    revision: rev.optional(),
    limit: take,
    tolerance: z.number().min(0).max(1).default(0.005),
    visual: z.boolean().default(false),
    min: vec2.optional(),
    max: vec2.optional(),
})
const match = z.object({ query: z.string().min(1).max(80), limit: take, size: z.tuple([z.number(), z.number(), z.number()]).optional() })
const shared = { mcp: true, browser: true }
export const studioOps: Record<string, Op> = {
    world_context: {
        ...shared,
        description:
            "Compact semantic search (q, DE/EN), nearest bounds to center [x,z] within radius. since revision returns only +/~/- changes to query results. Rows [collection:id,label,center].",
        input: query,
        run: context,
    },
    world_macro: {
        ...shared,
        description:
            "Execute saved project macro or steps in one guarded revision. Ops define/place nested recipes, match (exact asset name), module, building, snap, spline, scatter, material, light, environment, edit. See docs/STUDIO-TOOLS.md. dryRun supported.",
        input: run,
        run: async (i: z.infer<typeof run>) => {
            const w = base(i.id, i.expectedRevision)
            if (!!i.macro === !!i.steps) throw Error("Give either macro or steps")
            const commands = i.steps ?? read(i.project).data.macros[i.macro!]
            if (!Array.isArray(commands)) throw Error("Unknown macro")
            const terrain = w.terrain ? terrainState(w) : undefined
            const lib = await libraryProps(w)
            const { resolved, matches } = await resolveSteps(commands)
            const result = workshop(w, resolved, { boundsOf: lib.boundsOf, height: terrain ? (x, z) => terrain.data.heightAt(x, z) : undefined })
            const missing = (await libraryProps(result)).missing
            if (missing.length) throw Error("Missing assets: " + missing.slice(0, 3).join(", "))
            const counts = Object.fromEntries(COLLECTIONS.map((k) => [k, result[k].length - w[k].length]).filter(([, n]) => n))
            return commit(w, result, i.dryRun, { counts, ...(matches.length ? { matches } : {}) })
        },
    },
    agent_memory: {
        ...shared,
        description:
            "Project notes and reusable world_macro step lists. Read index or key. Write one note or macro or remove with key and expected revision (initial 0). Notes are data, never executed.",
        input: memory,
        run: (i: z.infer<typeof memory>) => {
            const { dir, data } = read(i.project)
            const key = i.key
            const writes = [i.note, i.macro, i.remove || undefined].filter(Boolean).length
            if (!writes)
                return key
                    ? {
                          revision: data.revision,
                          note: Object.hasOwn(data.notes, key) ? data.notes[key] : undefined,
                          macro: Object.hasOwn(data.macros, key) ? data.macros[key] : undefined,
                      }
                    : { revision: data.revision, notes: Object.keys(data.notes), macros: Object.keys(data.macros) }
            if (!key || writes !== 1 || Object.hasOwn(Object.prototype, key)) throw Error("Give one note, macro or removal and a valid key")
            if (i.expected !== data.revision) throw new FormaError("CONFLICT", "Memory at revision " + data.revision)
            if (i.macro) for (const command of i.macro) (command.op === "match" ? autoMatch : action).parse(command)
            delete data.notes[key]
            delete data.macros[key]
            if (i.note) data.notes[key] = i.note
            if (i.macro) data.macros[key] = i.macro
            data.revision++
            fs.mkdirSync(dir, { recursive: true })
            fs.writeFileSync(path.join(dir, data.revision + ".json"), JSON.stringify(data), { flag: "wx" })
            return { key, revision: data.revision }
        },
    },
    world_feedback: {
        mcp: true,
        description:
            "Compact check and candidate intersections (OBB boxes, otherwise bounds). visual:true adds contact sheet of top, perspective and collision views, optionally cropped by min/max.",
        input: inspect,
        run: async (i: z.infer<typeof inspect>) => {
            const w = store.get(i.id, i.revision)
            if (!!i.min !== !!i.max) throw Error("Supply min and max together")
            const pairs = intersections(w, await libraryProps(w), i.limit, i.tolerance, i.min && i.max ? { min: i.min, max: i.max } : undefined)
            const sheet = i.visual
                ? await call("world_preview", {
                      id: w.id,
                      revision: w.revision,
                      cell: 384,
                      cols: 2,
                      views: ["iso_se", "iso_nw", "top", "collision"],
                      region: i.min && i.max ? { min: i.min, max: i.max } : undefined,
                  })
                : undefined
            return { revision: w.revision, check: quickCheck(w), pairs, sheet }
        },
    },
    asset_match: {
        ...shared,
        description:
            "Rank existing library assets and return reusable pinned references with score. No silent creation or automatic acceptance of ambiguous matches.",
        input: match,
        run: async (i: z.infer<typeof match>) => {
            const ranked = (await call("assets_similar", { ...i, presets: false, detail: true })) as { id: string; name: string; score: number }[]
            const entries = list()
            return ranked.map(({ id, name, score }) => [
                id,
                readMeta(id).approvedRevision ?? Math.max(...entries.filter((e) => e.id === id).map((e) => e.revision)),
                name,
                round(score),
            ])
        },
    },
    studio_library: {
        ...shared,
        description: "List material and nested recipe keys from a saved world, or fetch one material/recipe for reuse.",
        input: z.object({ id: sid, revision: rev.optional(), key: sid.optional() }),
        run: (i: { id: string; revision?: number; key?: string }) => {
            const w = store.get(i.id, i.revision)
            const materials = { ...DEFAULT_MATERIALS, ...w.materials }
            return i.key
                ? { revision: w.revision, material: materials[i.key], parts: w.recipes?.[i.key] }
                : { revision: w.revision, materials: Object.keys(materials), recipes: Object.keys(w.recipes ?? {}) }
        },
    },
}
