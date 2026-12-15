/**
 * Terrain operations (world.terrain) for MCP, CLI and the editor. Merged into the op registry by ops.ts.
 *
 * Token rules: no op returns heightmaps, vertices or splatmaps. Write ops answer with the new revision, the changed
 * rectangles (rounded, at most 4), the height range there and warnings; reads are summaries (terrain_outline),
 * point samples (terrain_sample, at most 256 points or a 32 x 32 grid) and statistics per region (terrain_region).
 * Pictures go to files (terrain_preview). terrain_batch applies many ops and saves once. Regions get short IDs (r1 ...)
 * that every area argument accepts. The heavy state (composited heights, materials) lives in a per-world cache and
 * is updated incrementally between ops.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import type { Op } from "./ops"
import { FormaError } from "../core/errors"
import * as store from "../worlds/store"
import { applyWorldEdits, sid, vec2, type World } from "../worlds/schema"
import { groundEdits } from "../terrain/placement"
import { applyPreset } from "../terrain/create"
import type { Rect } from "../terrain/shapes"
import { createWorld } from "../worlds/generate"
import { base, commit, outDir, renderWorld, stamp } from "./world-ops"
import { dataUrlToBuffer } from "./browser"
import { list as libraryList } from "../../library"
import { dropTerrainState, newTerrainState, terrainState } from "./terrain-session"
import { blobHash } from "../terrain/tiles"
import { nodeStore } from "../terrain/tiles-node"
import { contactSheet, exportHeightmap, exportSplats, importHeightmap, MAP_VIEWS, renderMap, type MapView } from "../terrain/maps"
import {
    importHeightmapEdit,
    area,
    areaOf,
    changeInfo,
    needTerrain,
    outlineOf,
    r1,
    r2,
    rectOut,
    regionInfo,
    setTerrainEnv,
    step,
    validateTerrain,
    writeOps,
    type Apply,
    type AreaIn,
    type Ctx,
    type PresetKind,
} from "../terrain/edits"

// ---------- Node environment of the shared edits (library, saved presets) ----------
const presetDir = (kind: PresetKind) => path.join(store.worldsDir(), "presets", kind)
setTerrainEnv({
    libIds: () => libraryList().map((e) => e.id),
    readPreset<T>(kind: PresetKind, id: string) {
        const f = path.join(presetDir(kind), id + ".json")
        return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as T) : undefined
    },
    writePreset(kind: PresetKind, id: string, data: unknown) {
        fs.mkdirSync(presetDir(kind), { recursive: true })
        fs.writeFileSync(path.join(presetDir(kind), id + ".json"), JSON.stringify(data, null, 1))
    },
    listPresets: (kind: PresetKind) =>
        fs.existsSync(presetDir(kind))
            ? fs
                  .readdirSync(presetDir(kind))
                  .filter((f) => f.endsWith(".json"))
                  .map((f) => f.slice(0, -5))
            : [],
})
export { terrainState, dropTerrainState }
const now = () => performance.now()

const writeIn = {
    world: sid.optional().describe("World ID"),
    id: sid.optional().describe("Alias of world"),
    expectedRevision: z.number().int().positive().optional(),
    dryRun: z.boolean().optional(),
}
type WriteIn = { world?: string; id?: string; expectedRevision?: number; dryRun?: boolean }
const worldId = (i: WriteIn) => {
    const id = i.world ?? i.id
    if (!id) throw new FormaError("INVALID", "Pass world (the world ID)")
    return id
}
function writeOp<S extends z.ZodRawShape>(description: string, shape: S, apply: Apply<z.infer<z.ZodObject<S>> & WriteIn>, opts: { create?: boolean } = {}): Op {
    return {
        description,
        input: z.object({ ...writeIn, ...shape }),
        mcp: true,
        browser: true,
        run: (i: z.infer<z.ZodObject<S>> & WriteIn) => {
            const t0 = now()
            const id = worldId(i)
            let before: World
            if (opts.create && !store.latestRevision(id)) before = { ...createWorld(((i as { name?: string }).name ?? id).slice(0, 64), id, "empty").world, revision: 0 }
            else before = base(id, i.expectedRevision)
            const ctx: Ctx = { st: before.terrain ? terrainState(before) : newTerrainState(id), notes: [] }
            const s = step(before, apply, i, ctx)
            if ("same" in s && before.revision > 0) return { id: before.id, revision: before.revision, ...s.info }
            const extra = {
                ...s.info,
                ...(s.world.terrain ? changeInfo(ctx.st, s.rects, s.all) : {}),
                ...(s.moved ? { grounded: s.moved } : {}),
                ...(ctx.notes.length ? { notes: ctx.notes.slice(0, 6) } : {}),
                ms: Math.round(now() - t0),
            }
            if (i.dryRun) dropTerrainState(id)
            return commit(before, s.world, i.dryRun, extra)
        },
    }
}

type ReadIn = { world?: string; id?: string; revision?: number }
const readIn = { world: sid.optional(), id: sid.optional(), revision: z.number().int().positive().optional() }
const loadRead = (i: ReadIn) => {
    const w = store.get(worldId(i), i.revision)
    needTerrain(w)
    return { w, st: terrainState(w) }
}
export const terrainOps: Record<string, Op> = {
    ...Object.fromEntries(Object.entries(writeOps).map(([k, o]) => [k, writeOp(o.description, o.shape, o.apply as never, { create: o.create })])),
    terrain_sample: {
        description: "Height, slope (deg) and material at up to 256 points [[x,z]] -> [[h,slope,material]]; or grid {region|at+size|min+max, n<=32} -> rows of heights.",
        input: z.object({ ...readIn, points: z.array(vec2).max(256).optional(), grid: z.object({ ...area, n: z.number().int().min(2).max(32).default(16) }).optional() }),
        mcp: true,
        browser: true,
        run: (i: ReadIn & { points?: [number, number][]; grid?: AreaIn & { n: number } }) => {
            const { w, st } = loadRead(i)
            const d = st.data
            if (i.grid) {
                const a = areaOf(w.terrain!, i.grid)!
                const n = i.grid.n
                const rows: number[][] = []
                for (let j = 0; j < n; j++) {
                    const row: number[] = []
                    for (let k = 0; k < n; k++) {
                        const x = a.rect.x0 + ((a.rect.x1 - a.rect.x0) * k) / (n - 1),
                            z = a.rect.z0 + ((a.rect.z1 - a.rect.z0) * j) / (n - 1)
                        row.push(d.inside(x, z) ? r1(d.heightAt(x, z)) : NaN)
                    }
                    rows.push(row)
                }
                return { rect: rectOut(a.rect), n, rows }
            }
            if (!i.points?.length) throw new FormaError("INVALID", "Pass points or grid")
            return {
                samples: i.points.map((p) => {
                    if (!d.inside(p[0], p[1])) return null
                    const n = d.normalAt(p[0], p[1])
                    return [r2(d.heightAt(p[0], p[1])), r1((Math.acos(Math.min(1, n[1])) * 180) / Math.PI), d.materialAt(p[0], p[1]).id, ...(d.isHole(p[0], p[1]) ? ["hole"] : [])]
                }),
            }
        },
    },
    terrain_outline: {
        description: "Compact terrain summary: grid, height range, walkable share, layers, material coverage, roads, water, vegetation counts, regions, objects.",
        input: z.object(readIn),
        mcp: true,
        browser: true,
        run: (i: ReadIn) => {
            const { w, st } = loadRead(i)
            return outlineOf(w, st)
        },
    },
    terrain_validate: {
        description:
            "Check terrain: missing blobs, budgets, steep or flooded roads, floating/sunken objects, spawns on slopes/water, buildings below sea level. fix:true grounds the reported objects (new revision).",
        input: z.object({ ...readIn, fix: z.boolean().optional(), expectedRevision: z.number().int().positive().optional() }),
        mcp: true,
        browser: true,
        run: (i: ReadIn & { fix?: boolean; expectedRevision?: number }) => {
            const { w, st } = loadRead(i)
            const v = validateTerrain(w, st)
            const out = { errors: v.errors, warnings: v.warnings, foliage: v.foliage }
            if (!i.fix || !v.issues.length) return out
            const targets = v.issues.filter((x) => x.issue !== "off-terrain").map((x) => ({ coll: x.coll, id: x.id }))
            const before = base(w.id, i.expectedRevision)
            const next = applyWorldEdits(before, groundEdits(before, st, targets))
            return { ...out, fixed: targets.length, ...commit(before, next) }
        },
    },
    terrain_preview: {
        description:
            "Pictures as files (never pixels in the answer): map views " +
            MAP_VIEWS.join(" ") +
            " (top-down rasters, fast, no browser) and 3D views iso_se iso_nw iso_ne iso_sw top eye (rendered with the studio lights). One contact sheet per kind.",
        input: z.object({
            ...readIn,
            views: z.array(z.string().max(40)).max(12).optional(),
            px: z.number().int().min(64).max(2048).optional(),
            ...area,
            cell: z.number().int().min(128).max(1024).optional(),
        }),
        mcp: true,
        run: async (i: ReadIn & AreaIn & { views?: string[]; px?: number; cell?: number }) => {
            const { w, st } = loadRead(i)
            const views = i.views ?? ["map", "height", "slope"]
            const maps = views.filter((v) => (MAP_VIEWS as readonly string[]).includes(v)) as MapView[]
            const three = views.filter((v) => !(MAP_VIEWS as readonly string[]).includes(v))
            const a = areaOf(w.terrain!, i, false)
            fs.mkdirSync(outDir(), { recursive: true })
            const files: string[] = []
            const base0 = path.join(outDir(), "terrain-" + w.id + "-r" + w.revision + "-" + stamp())
            if (maps.length) {
                const png = contactSheet(maps.map((v) => renderMap(st, w, v, { px: i.px ?? 512, region: a?.rect })))
                fs.writeFileSync(base0 + "-maps.png", png)
                files.push((base0 + "-maps.png").replaceAll("\\", "/"))
            }
            if (three.length) {
                const png = await renderWorld(w, { views: three, cell: i.cell, region: a ? { min: [a.rect.x0, a.rect.z0], max: [a.rect.x1, a.rect.z1] } : undefined })
                fs.writeFileSync(base0 + "-3d.png", dataUrlToBuffer(png))
                files.push((base0 + "-3d.png").replaceAll("\\", "/"))
            }
            return { files, views }
        },
    },
    terrain_batch: {
        description: "Run many terrain write ops on one world and save once: ops [{op:'terrain_flatten', a:{...}}, ...] (world/id inside a is ignored). Answers one compact line per op.",
        input: z.object({
            ...writeIn,
            ops: z
                .array(z.object({ op: z.string(), a: z.record(z.string(), z.unknown()).default({}) }))
                .min(1)
                .max(200),
            name: z.string().max(64).optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: WriteIn & { ops: { op: string; a: Record<string, unknown> }[]; name?: string }) => {
            const t0 = now()
            const id = worldId(i)
            const creates = i.ops.length && writeOps[i.ops[0].op]?.create
            const before = creates && !store.latestRevision(id) ? { ...createWorld((i.name ?? id).slice(0, 64), id, "empty").world, revision: 0 } : base(id, i.expectedRevision)
            const ctx: Ctx = { st: before.terrain ? terrainState(before) : newTerrainState(id), notes: [] }
            let w = before
            const results: unknown[] = []
            const rects: Rect[] = []
            let all = false,
                moved = 0,
                dirty = false
            for (const [k, o] of i.ops.entries()) {
                const def = writeOps[o.op]
                if (!def) throw new FormaError("INVALID", "ops[" + k + "]: " + o.op + " is not a terrain write op. Ops: " + Object.keys(writeOps).join(" "))
                const parsed = z.object(def.shape).safeParse(o.a)
                if (!parsed.success) throw new FormaError("INVALID", "ops[" + k + "] " + o.op + ": " + parsed.error.issues.map((x) => x.path.join(".") + " " + x.message).join("; "))
                try {
                    const s = step(w, def.apply as Apply<unknown>, parsed.data, ctx)
                    w = s.world
                    if (!("same" in s)) dirty = true
                    rects.push(...s.rects)
                    all ||= s.all
                    moved += s.moved
                    results.push(Object.keys(s.info).length ? s.info : 1)
                } catch (e) {
                    dropTerrainState(id)
                    throw new FormaError((e as FormaError).code ?? "INVALID", "ops[" + k + "] " + o.op + ": " + (e as Error).message)
                }
            }
            const extra = {
                results,
                ...(w.terrain ? changeInfo(ctx.st, rects, all) : {}),
                ...(moved ? { grounded: moved } : {}),
                ...(ctx.notes.length ? { notes: ctx.notes.slice(0, 6) } : {}),
                ms: Math.round(now() - t0),
            }
            if (!dirty && before.revision > 0) return { id, revision: before.revision, results }
            if (i.dryRun) dropTerrainState(id)
            return commit(before, w, i.dryRun, extra)
        },
    },
    terrain_import: {
        description:
            "Import a heightmap (16/8-bit PNG or little-endian RAW16) from a file (or base64 data) as base layer (preset image); min/max map black/white to metres; rawSize [w,h] for RAW. Resampled to the terrain grid.",
        input: z.object({
            ...writeIn,
            file: z.string().max(400).optional(),
            data: z.string().max(40_000_000).optional().describe("base64"),
            format: z.enum(["png", "raw"]).optional(),
            rawSize: vec2.optional(),
            min: z.number().default(0),
            max: z.number().default(100),
            layer: z.string().max(40).optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: WriteIn & { file?: string; data?: string; format?: "png" | "raw"; rawSize?: [number, number]; min: number; max: number; layer?: string }) => {
            const t0 = now()
            const before = base(worldId(i), i.expectedRevision)
            const t = needTerrain(before)
            const bytes = i.file ? new Uint8Array(fs.readFileSync(i.file)) : i.data ? new Uint8Array(Buffer.from(i.data, "base64")) : undefined
            if (!bytes) throw new FormaError("INVALID", "Pass file or data")
            void t
            const st = terrainState(before)
            const r = importHeightmapEdit(before, st, bytes, {
                format: i.format ?? (i.file?.toLowerCase().endsWith(".raw") || i.file?.toLowerCase().endsWith(".r16") ? "raw" : undefined),
                width: i.rawSize?.[0],
                height: i.rawSize?.[1],
                min: i.min,
                max: i.max,
                layer: i.layer,
            })
            return commit(before, r.world, i.dryRun, { image: r.image, layer: r.layer, ...r.info, ms: Math.round(now() - t0) })
        },
    },
    terrain_export: {
        description: "Write terrain files to output/: heights png (16-bit) | raw (RAW16 LE) | splat (RGBA splatmaps) | all. Answers files and the height mapping (black = min, white = max).",
        input: z.object({ ...readIn, format: z.enum(["png", "raw", "splat", "all"]).default("png") }),
        mcp: true,
        run: (i: ReadIn & { format: "png" | "raw" | "splat" | "all" }) => {
            const { w, st } = loadRead(i)
            const dir = path.join(outDir(), "terrain-" + w.id + "-r" + w.revision + "-" + stamp())
            fs.mkdirSync(dir, { recursive: true })
            const files: string[] = []
            let mapping: Record<string, unknown> = {}
            for (const f of i.format === "all" ? (["png", "raw"] as const) : i.format === "splat" ? [] : [i.format]) {
                const h = exportHeightmap(st, f)
                fs.writeFileSync(path.join(dir, "heights." + f), h.bytes)
                files.push("heights." + f)
                mapping = { min: r2(h.min), max: r2(h.max), size: [h.width, h.height], cell: st.grid.cell, origin: st.grid.origin }
            }
            if (i.format === "splat" || i.format === "all")
                for (const s of exportSplats(st)) {
                    fs.writeFileSync(path.join(dir, s.name), s.bytes)
                    files.push(s.name + "=" + s.materials.join(","))
                }
            return { dir: dir.replaceAll("\\", "/"), files, ...mapping }
        },
    },
    terrain_presets: {
        description: "Saved terrain generator and biome presets (worlds/presets): list all of a kind, save {id, data}, remove id.",
        input: z.object({ kind: z.enum(["terrain", "biomes"]), save: z.object({ id: z.string().max(40), data: z.record(z.string(), z.unknown()) }).optional(), remove: z.string().max(40).optional() }),
        browser: true,
        run: (i: { kind: PresetKind; save?: { id: string; data: Record<string, unknown> }; remove?: string }) => {
            if (i.save) {
                if (!/^[A-Za-z0-9_-]{1,40}$/.test(i.save.id)) throw new FormaError("INVALID", "Preset names use letters, digits, _ and -")
                fs.mkdirSync(presetDir(i.kind), { recursive: true })
                fs.writeFileSync(path.join(presetDir(i.kind), i.save.id + ".json"), JSON.stringify(i.save.data, null, 1))
            }
            if (i.remove) fs.rmSync(path.join(presetDir(i.kind), path.basename(i.remove) + ".json"), { force: true })
            const dir = presetDir(i.kind)
            const presets: Record<string, unknown> = {}
            if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith(".json")) presets[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"))
            return { presets }
        },
    },
    terrain_blobs: {
        description: "Editor transfer of terrain tile blobs (base64): get [hashes] and/or put {hash: base64}.",
        input: z.object({
            get: z
                .array(z.string().regex(/^[0-9a-z]{8,40}$/))
                .max(4096)
                .optional(),
            put: z.record(z.string().regex(/^[0-9a-z]{8,40}$/), z.string()).optional(),
        }),
        browser: true,
        run: (i: { get?: string[]; put?: Record<string, string> }) => {
            const s = nodeStore()
            let stored = 0
            for (const [h, b64] of Object.entries(i.put ?? {})) {
                const bytes = new Uint8Array(Buffer.from(b64, "base64"))
                if (blobHash(bytes) !== h) throw new FormaError("INVALID", "Terrain blob hash mismatch")
                s.backend!.write(h, bytes)
                s.putBytes(h, bytes)
                stored++
            }
            const blobs: Record<string, string> = {}
            const missing: string[] = []
            for (const h of i.get ?? []) {
                if (s.has(h)) blobs[h] = Buffer.from(s.bytes(h)).toString("base64")
                else missing.push(h)
            }
            return { blobs, stored, ...(missing.length ? { missing } : {}) }
        },
    },
}
