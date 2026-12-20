import { compositionGenerationOps } from "./composition-generation-ops"
import { visionOps } from "./world-vision"
import { wireGame, wiringRule } from "../worlds/wiring"
import { natureGenerationOps } from "./nature-generation-ops"
import { raceGenerationOps } from "./race-generation-ops"
import { generationOps } from "./generation-ops"
import { productionOps } from "./production-ops"
import { interactions } from "../worlds/interactions"
import { smartAsset } from "../worlds/schema"
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import type { Op } from "./ops"
import { call } from "./ops"
import { base, commit, libraryProps, quickCheck } from "./world-ops"
import { terrainState } from "./terrain-session"
import { COLLECTIONS, sid, vec2, vec3, type World, DEFAULT_MATERIALS } from "../worlds/schema"
import { inspectWorld } from "../worlds/inspection"
import { review } from "./visual-review"
import { action, workshop } from "../worlds/workshop"
import { contextOptions, indexedContext, spatialIndex, lookup } from "./context-index"
import * as store from "../worlds/store"
import { FormaError } from "../core/errors"
import { list } from "../../library"
import { prefabLibrary } from "./prefab-library"
import { readMeta } from "../library/store"

const rev = z.number().int().positive()
const take = z.number().int().min(1).max(50).default(12)
const query = z.object({
    ...contextOptions,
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
export const context = (i: z.infer<typeof query>) => indexedContext(i, words, concepts)
const pull = z.object({ op: z.literal("pull_prefab"), name: sid, revision: rev, replace: z.boolean().default(false) })
const autoMatch = z.object({ op: z.literal("match"), query: z.string().trim().min(1).max(80), position: vec3, yaw: z.number().default(0) })
async function resolveSteps(commands: Record<string, unknown>[]) {
    const resolved = []
    const matches: string[] = []
    for (const step of commands) {
        if (step.op === "pull_prefab") {
            const { name, revision, replace } = pull.parse(step)
            const item = (await call("prefab_library", { name, revision })) as { bundle: unknown }
            resolved.push({ op: "import_prefab", bundle: item.bundle, revision, replace })
            continue
        }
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
const run = z.object({
    id: sid,
    expectedRevision: rev,
    steps: steps.optional(),
    project,
    macro: sid.optional(),
    origin: vec3.optional(),
    seed: z.number().int().optional(),
    span: z.number().min(56).max(350).optional(),
    dryRun: z.boolean().optional(),
})
const inspect = z.object({
    id: sid,
    revision: rev.optional(),
    limit: take,
    tolerance: z.number().min(0).max(1).default(0.005),
    since: rev.optional(),
    changedOnly: z.boolean().optional(),
    maxDiff: z.number().min(0).max(1).optional(),
    visual: z.boolean().default(false),
    min: vec2.optional(),
    max: vec2.optional(),
})
const match = z.object({ query: z.string().min(1).max(80), limit: take, size: z.tuple([z.number(), z.number(), z.number()]).optional() })
const wiring = z.strictObject({ id: sid, expectedRevision: rev, dryRun: z.boolean().default(true), rules: z.array(wiringRule).min(1).max(64) })
const shared = { mcp: true, browser: true }
export const studioOps: Record<string, Op> = {
    ...visionOps,
    ...compositionGenerationOps,
    ...productionOps,
    ...generationOps,
    ...raceGenerationOps,
    ...natureGenerationOps,
    world_wire: {
        ...shared,
        description: "Wire pinned props by exact asset+revision or game:<profile> tag. Profiles orchard, spring, timber, quarry, chest and forge. Existing smart props stay intact. Preview by default.",
        input: wiring,
        run: async (i: z.infer<typeof wiring>) => {
            const before = base(i.id, i.expectedRevision)
            const lib = await libraryProps(before)
            const { world, wired } = wireGame(before, i.rules, lib.boundsOf)
            if (!wired.length) return { id: i.id, revision: before.revision, wired: 0 }
            return commit(before, world, i.dryRun, { wired: wired.length, examples: wired.slice(0, 8) })
        },
    },
    world_interactions: {
        ...shared,
        description: "Read world-space sockets and Kern entities for smart props. Without id, return the smart schema for pinned props and world_macro define asset parts.",
        input: z.object({ id: sid.optional(), revision: rev.optional(), prop: sid.optional() }),
        run: ({ id, revision, prop }: { id?: string; revision?: number; prop?: string }) => {
            if (!id) return z.toJSONSchema(smartAsset)
            const world = store.get(id, revision)
            return { revision: world.revision, instances: interactions(world).filter(item => !prop || item.id === prop) }
        },
    },
    prefab_library: prefabLibrary,
    world_context: {
        ...shared,
        description:
            "Indexed semantic search (q, DE/EN), task ranking, graph/related, short IDs, budget in o200k tokens, session + resume for incremental reads, nearest bounds to center [x,z] within radius. since revision returns only +/~/- changes to query results. Rows [collection:id,label,center].",
        input: query,
        run: context,
    },
    world_macro: {
        ...shared,
        description:
            "Execute saved project macro or steps in one guarded revision. District blueprints accept origin, seed, span. Ops remodel (building id, roof, pitch, part/material, steps, awnings, balconyDepth), district (theme mixed for mixed use), venue (use studio/cafe/inn/academy), interior (aisles:true for clear routes), grove, arrange, sky, particles (kind smoke/embers/fireflies/remove), decal, finish, audio, body, optimize, navmesh, define/place linked recipes, variant, reset/unlink, capture, pull_prefab (name, revision), import_prefab, match (exact asset name), module, building, snap, spline, scatter, material, light, environment, edit. See docs/STUDIO-TOOLS.md. dryRun supported.",
        input: run,
        run: async (i: z.infer<typeof run>) => {
            const w = base(i.id, i.expectedRevision)
            if (!!i.macro === !!i.steps) throw Error("Give either macro or steps")
            const commands = i.steps ?? read(i.project).data.macros[i.macro!]
            if (!Array.isArray(commands)) throw Error("Unknown macro")
            const terrain = w.terrain ? terrainState(w) : undefined
            const lib = await libraryProps(w)
            let cmds = commands
            if (JSON.stringify(commands).includes('"@')) {
                const index = await spatialIndex(w.id, w.revision)
                cmds = JSON.parse(JSON.stringify(commands), (k, v) =>
                    ["id", "parent", "root", "group", "target", "room", "building", "for"].includes(k) &&
                    typeof v === "string" &&
                    /^@[a-f0-9]{8}$/.test(v)
                        ? lookup(index, v).key.split(":")[1]
                        : v
                )
            }
            if (i.origin || i.seed !== undefined || i.span !== undefined)
                cmds = cmds.map((s, index) => {
                    const step = { ...s }
                    if (i.origin) {
                        const move = (p: number[]) => p.map((x, j) => x + i.origin![j])
                        if (Array.isArray(s.position) || ["district", "venue", "place", "building", "decal", "grove", "scatter", "module"].includes(s.op))
                            step.position = move((s.position ?? [0, 0, 0]) as number[])
                        else if (s.op === "spline") step.points = (s.points as number[][]).map(move)
                        else if (s.op === "audio" || s.op === "light") {
                            const item = s.item as { position: number[] }
                            step.item = { ...item, position: move(item.position) }
                        } else if (!["define", "variant", "pull_prefab", "material", "optimize", "sky", "finish"].includes(s.op))
                            throw Error("Unsupported blueprint translation: " + s.op)
                    }
                    if (i.seed !== undefined) step.seed = i.seed + index
                    if (i.span !== undefined && s.op === "district") step.span = i.span
                    return step
                })
            const { resolved, matches } = await resolveSteps(cmds)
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
            if (i.macro)
                for (const command of i.macro) (command.op === "match" ? autoMatch : command.op === "pull_prefab" ? pull : action).parse(command)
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
            "Geometry, support, clearance and collider issues. Preview proposed fixes before world_macro edit. visual:true renders numbered views. since compares revisions, changedOnly crops differences, maxDiff sets pixel ratio tolerance.",
        input: inspect,
        run: async (i: z.infer<typeof inspect>) => {
            const w = store.get(i.id, i.revision)
            if (!!i.min !== !!i.max) throw Error("Supply min and max together")
            if ((i.changedOnly || i.maxDiff !== undefined) && !i.since) throw Error("Comparison requires since")
            if (i.min && i.max && i.min.some((x, j) => x >= i.max![j])) throw Error("Invalid region")
            const terrain = w.terrain ? terrainState(w) : undefined
            const lib = await libraryProps(w)
            const { pairs, issues } = inspectWorld(
                w,
                { boundsOf: lib.boundsOf, geometryOf: lib.geometryOf, height: terrain ? (x, z) => terrain.data.heightAt(x, z) : undefined },
                i.limit,
                i.tolerance,
                i.min && i.max ? { min: i.min, max: i.max } : undefined
            )
            const sheet = i.visual || i.since ? await review(w, issues, i) : undefined
            return { revision: w.revision, check: quickCheck(w), pairs, issues, sheet }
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
