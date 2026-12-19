/**
 * World operations (forma.world) for MCP, CLI and the editor. Merged into the op registry by ops.ts.
 *
 * Token-efficient by design: worlds are stored as rules (rooms, buildings, kit pieces), every write op answers with
 * the new revision, the IDs it created and a compact check (error/warning counts and the first findings), and reads
 * can be limited to a region. Writes accept expectedRevision (CONFLICT if another revision was saved since); without
 * it they build on the latest revision.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import type { Op } from "./ops"
import { list as libraryList } from "../../library"
import { readMeta } from "../library/store"
import { FormaError } from "../core/errors"
import { withRenderPage, dataUrlToBuffer } from "./browser"
import { resolveAll, assetMetrics, type AssetMetrics } from "../scenes/validate"
import {build as buildLibraryProp} from "../../model"
import { refString } from "../scenes/schema"
import * as store from "../worlds/store"
import {
    applyWorldEdits,
    worldEdit,
    parseWorld,
    sid,
    vec2,
    SIDES,
    ROOM_FUNCTIONS,
    BUILDING_TYPES,
    type World,
    type WorldEdit,
    type Prop,
    type Collection,
    COLLECTIONS,
    worldRefs,
} from "../worlds/schema"
import { addBuilding, addRoom, connect, createWorld, furnish, generate, GENERATE_TEMPLATES, type Created, type GenResult } from "../worlds/generate"
import { outline, regionKeys, slice, validateWorld, type Region } from "../worlds/analyze"
import { snapModule } from "../worlds/sockets"
import { worldPack, packZip } from "../worlds/export"
import { planBatches } from "../worlds/batch"
import { compile } from "../worlds/kit"
import { getTexture, listTextures } from "../textures/store"
import { analyzePerformance, measureGlbs } from "../worlds/performance"
import { nodeStore } from "../terrain/tiles-node"
import { settleWorld, terrainState } from "./terrain-session"
import { terrainHashes } from "../terrain/tiles"

export const outDir = () => process.env.FORMA_OUTPUT ?? "output"
export const stamp = () => new Date().toISOString().replace(/[:.]/g, "-")
const approvedOf = (id: string) => {
    try {
        return readMeta(id).approvedRevision
    } catch {
        return undefined
    }
}
/** Bounds and triangles of the library assets a world uses. */
export async function libraryProps(w: World, scope?: WorldLibrary) {
    const approval = scope ? scope.approved : approvedOf
    // Library props plus terrain vegetation and road props.
    const refs = worldRefs(w)
    const entries = refs.length ? (scope ? scope.entries : libraryList()) : []
    const resolved = resolveAll(refs, entries, approval)
    const metrics = new Map<string, AssetMetrics>()
    for (const r of resolved.values()) if (r.ok && !metrics.has(r.ref)) metrics.set(r.ref, await assetMetrics(scope ? JSON.stringify(r.asset) : r.key, r.asset))
    const ids = new Set(refs.map((r) => r.asset))
    const approvals: Record<string, number> = {}
    for (const id of ids) {
        const n = approval(id)
        if (n) approvals[id] = n
    }
    const byKey = new Map<string, AssetMetrics>()
    for (const r of resolved.values()) if (r.ok && metrics.has(r.ref)) byKey.set(r.key, metrics.get(r.ref)!)
    const missing = [...resolved.entries()].filter(([, r]) => !r.ok).map(([k, r]) => k + ": " + (r as { message: string }).message)
    return {
        entries: entries.filter((e) => ids.has(e.id)),
        approvals,
        missing,
        boundsOf: (p: Prop) => (p.ref ? metrics.get(refString(p.ref))?.bounds : undefined),
        geometryOf:(p:Prop)=>{
            const r=p.ref&&resolved.get(refString(p.ref))
            if(!r?.ok)return
            const mesh=buildLibraryProp(r.asset)
            mesh.material.dispose()
            // CPU attributes remain available after releasing GPU resources.
            mesh.geometry.dispose()
            return mesh.geometry
        },
        propTriangles: (p: Prop) => (p.ref ? metrics.get(refString(p.ref))?.triangles[0] : undefined),
        /** LOD0/1/2 triangles per resolved key (id@revision). */
        lodTriangles: (key: string) => byKey.get(key)?.triangles,
    }
}
/** The files of a forma.world.pack in memory (world_export, game_sync, live sync). */
export async function buildWorldPack(w: World, i: { preview?: boolean; base?: string; kern?: boolean; reproducible?: boolean; runtime?: boolean; target?: { project: string; map: string }; batching?: "auto" | "off" }, scope?: WorldLibrary, media?: {textures: typeof getTexture; terrain?: ReturnType<typeof terrainState>}) {
    // Scoped calls must never silently consult the global texture directory or terrain cache.
    if (scope && !media && (w.terrain || Object.values(w.materials).some(m => m.texture))) throw Error("Project media required")
    const textures = media ? media.textures : getTexture
    if (w.terrain && media && !media.terrain) throw Error("Missing project terrain")
    if (i.kern) i = { ...i, reproducible: true }
    let previousChunks: Record<string, string> | undefined
    if (i.base) {
        const mf = path.join(i.base, "terrain", "manifest.json")
        if (!fs.existsSync(mf)) throw new FormaError("NOT_FOUND", "No terrain/manifest.json in " + i.base)
        previousChunks = JSON.parse(fs.readFileSync(mf, "utf8")).chunks
    }
    const lib = await libraryProps(w, scope)
    const notes = [...lib.missing.map((m) => "Missing asset skipped: " + m)]
    for (const [n, m] of Object.entries(w.materials)) if (m.texture && !textures(m.texture.id)) notes.push("Material " + n + ": texture " + m.texture.id.slice(0, 12) + " missing, exported untextured")
    if (i.kern && notes.length) throw new FormaError("INVALID", notes.join(", "))
    let preview: string | undefined
    if (i.preview !== false && !i.reproducible)
        try {
            preview = await renderWorld(w, { views: ["iso_se"], cell: 1280, cols: 1 })
        } catch (e) {
            notes.push("preview.png omitted: " + String((e as Error).message ?? e))
        }
    const pack = await worldPack(w, { kern: i.kern, entries: lib.entries, approved: (id) => lib.approvals[id], boundsOf: lib.boundsOf, propTriangles: lib.propTriangles, lodTriangles: lib.lodTriangles, reproducible: i.reproducible, preview, terrain: media ? media.terrain : w.terrain ? terrainState(w) : undefined, previousChunks, target: i.target, batching: i.batching, textures, runtime: w.terrain || (i.runtime ?? !!(w.streaming||w.audioZones||w.bodies||w.atmosphere)) ? { "forma-terrain.js": fs.readFileSync(new URL("../../forma-terrain.js", import.meta.url), "utf8"), "forma-world.js": fs.readFileSync(new URL("../../forma-world.js", import.meta.url), "utf8") } : undefined })
    notes.push(...(pack.warnings ?? []))
    return { pack, notes, missing: lib.missing }
}
function load(id: string, revision?: number) {
    return store.get(id, revision)
}
export function base(id: string, expectedRevision?: number) {
    const latest = store.latestRevision(id)
    if (!latest) throw new FormaError("NOT_FOUND", "Unknown world " + id + ". Use world_create or world_list.")
    if (expectedRevision !== undefined && latest !== expectedRevision)
        throw new FormaError("CONFLICT", "World " + id + " is at revision " + latest + ", edit is based on " + expectedRevision + ". Reload with world_outline.", { current: latest })
    return store.get(id)
}
const compactCreated = (c: Created) => Object.fromEntries(Object.entries(c).filter(([, v]) => v.length).map(([k, v]) => [k, v.length > 24 ? [...v.slice(0, 24), "+" + (v.length - 24)] : v]))
/** Cheap structural check after a write (library props without bounds). */
export function quickCheck(w: World) {
    const v = validateWorld(w)
    const first = [...v.errors, ...v.warnings].slice(0, 5).map((x) => x.code + " " + x.message)
    return { errors: v.errors.length, warnings: v.warnings.length, ...(first.length ? { first } : {}), tris: v.stats.triangles }
}
export function commit(before: World, r: GenResult | World, dryRun?: boolean, extra: Record<string, unknown> = {}) {
    // Terrain-linked objects follow the terrain (no-op without terrain or links).
    const world = settleWorld("world" in r ? r.world : r)
    const saved = store.save(world, before.revision, dryRun)
    return {
        id: saved.id,
        revision: saved.revision,
        ...("created" in r ? { created: compactCreated(r.created) } : {}),
        ...("notes" in r && r.notes.length ? { notes: r.notes.slice(0, 8) } : {}),
        check: quickCheck(saved),
        ...extra,
        ...(dryRun ? { dryRun: true } : {}),
    }
}
const writeBase = { id: sid, expectedRevision: z.number().int().positive().optional().describe("CONFLICT if not the latest"), dryRun: z.boolean().optional() }
const side = z.enum(SIDES)
const regionInput = z
    .object({
        min: vec2.optional(),
        max: vec2.optional(),
        levels: z.tuple([z.number().int(), z.number().int()]).optional(),
        rooms: z.array(sid).max(200).optional(),
        buildings: z.array(sid).max(50).optional(),
        ids: z.array(sid).max(500).optional(),
    })
    .describe("{min:[x,z],max:[x,z]} and/or levels:[lo,hi], rooms, buildings, ids")
/** Terrain tile blobs a world references (base64), for the render page which has no API. */
export function terrainBlobs(w: World): Record<string, string> | undefined {
    const t = w.terrain
    if (!t) return undefined
    const s = nodeStore()
    const out: Record<string, string> = {}
    let bytes = 0
    for (const h of terrainHashes(t)) {
        if (!s.has(h)) throw new FormaError("NOT_FOUND", "Terrain tile blob " + h + " is missing")
        const b = s.bytes(h)
        bytes += b.length
        out[h] = Buffer.from(b).toString("base64")
    }
    if (bytes > 48 * 1024 * 1024) throw new FormaError("INVALID", "Terrain tiles too large for a preview (" + Math.round(bytes / 1048576) + " MB)")
    return out
}
export async function renderWorld(w: World, opts: Record<string, unknown>) {
    const lib = await libraryProps(w)
    if (w.terrain) opts = { ...opts, blobs: terrainBlobs(w) }
    return withRenderPage(async (page) => {
        await page.waitForFunction(() => typeof (window as unknown as { worldPreview?: unknown }).worldPreview === "function", undefined, { timeout: 30000 }).catch(() => {
            throw new FormaError("UNSUPPORTED", "The /render page does not expose window.worldPreview")
        })
        return page.evaluate(
            ([wd, e, a, o]) => (window as unknown as { worldPreview: (...x: unknown[]) => Promise<string> }).worldPreview(wd, e, a, o),
            [w, lib.entries, lib.approvals, opts] as const
        )
    })
}

/**
 * Export target in a game project: it must be empty, missing, or an earlier forma.world.pack (manifest.json with
 * format forma.world.pack). Files the old manifest listed that the new pack no longer has are removed; nothing else.
 */
export function prepareOut(dir: string, next: string[]) {
    if (!fs.existsSync(dir)) return
    const entries = fs.readdirSync(dir)
    if (!entries.length) return
    const mf = path.join(dir, "manifest.json")
    if (!fs.existsSync(mf)) throw new FormaError("CONFLICT", "Target " + dir + " is not empty and holds no forma.world.pack (manifest.json)")
    const old = JSON.parse(fs.readFileSync(mf, "utf8")) as { format?: string; files?: string[] }
    if (old.format !== "forma.world.pack") throw new FormaError("CONFLICT", "Target " + dir + " holds a manifest.json that is not a forma.world.pack")
    const keep = new Set(next)
    for (const f of old.files ?? []) {
        if (keep.has(f) || f.includes("..")) continue
        const file = path.join(dir, f)
        if (fs.existsSync(file)) fs.rmSync(file)
    }
}
export type WorldLibrary = { entries: ReturnType<typeof libraryList>; approved: (id: string) => number | undefined }
export const worldReadOps = (scope?: WorldLibrary) => ({
    world_validate: {
        description: "Check collisions (rooms, props in walls, blocked markers), reachability from the spawn (doors, stairs), scale against the player reference (doors, headroom, risers, slopes), floating pieces, library references and the performance budget.",
        input: z.object({ id: sid, revision: z.number().int().positive().optional(), mode: z.enum(["summary", "detail"]).optional() }),
        mcp: true,
        browser: true,
        run: async (i: { id: string; revision?: number; mode?: "summary" | "detail" }) => {
            const w = load(i.id, i.revision)
            const lib = await libraryProps(w, scope)
            const v = validateWorld(w, { boundsOf: lib.boundsOf, propTriangles: lib.propTriangles })
            for (const m of lib.missing) v.errors.push({ code: "MISSING_ASSET", message: m })
            const limit = i.mode === "detail" ? 500 : 12
            const compact = (l: typeof v.errors) => l.slice(0, limit).map((x) => (x.id ? [x.code, x.message, x.id] : [x.code, x.message]))
            return {
                id: w.id,
                revision: w.revision,
                ok: !v.errors.length,
                errors: compact(v.errors),
                warnings: compact(v.warnings),
                ...(v.errors.length + v.warnings.length > 2 * limit ? { errorCount: v.errors.length, warningCount: v.warnings.length } : {}),
                stats: v.stats,
            }
        },
    },
    world_export: {
        description:
            "Game-ready package in output/world-<id>-r<rev>-<time>/: world.glb (geometry per level+material, lights, marker nodes), props.glb, colliders.json, markers.json, lights.json, nav.json, world.json, manifest.json, preview.png; with terrain also terrain/ (heights, materials, chunks, terrain.glb, vegetation, roads, water, heightfield colliders). base: earlier export folder for an incremental terrain export. zip:true adds a .zip.",
        input: z.object({
            id: sid,
            revision: z.number().int().positive().optional(),
            zip: z.boolean().optional(),
            preview: z.boolean().optional(),
            base: z.string().max(400).optional().describe("Earlier export folder: terrain chunks that did not change are skipped (incremental)"),
            out: z.string().max(400).optional().describe("Target folder (game project). Must be empty or hold an earlier forma.world.pack; files of the old pack that are gone are removed"),
            kern: z.boolean().optional().describe("Kern profile v1: reproducible full pack with one global heightfield and hole mask"),
            reproducible: z.boolean().optional().describe("No timestamp and no preview: the same revision gives identical bytes"),
            runtime: z.boolean().optional().describe("Ship the Three.js runtime (forma-world.js, forma-terrain.js) in the pack; always on for terrain worlds"),
            target: z.object({ project: z.string().max(80), map: z.string().max(80) }).optional().describe("Game map the pack is for (manifest.target), e.g. {project:'riptide-shooter', map:'momiji'}"),
            batching: z.enum(["auto", "off"]).optional().describe("Override settings.export.batching for this export (off = one node per block bucket and per mesh, for comparisons)"),
        }),
        mcp: true,
        run: async (i: { id: string; revision?: number; zip?: boolean; preview?: boolean; base?: string; out?: string; kern?: boolean; reproducible?: boolean; runtime?: boolean; target?: { project: string; map: string }; batching?: "auto" | "off" }) => {
            const w = load(i.id, i.revision)
            if (i.reproducible) i.preview = false
            const { pack, notes } = await buildWorldPack(w, scope ? { ...i, preview: false } : i, scope)
            const dir = i.out ? path.resolve(i.out) : path.join(outDir(), "world-" + w.id + "-r" + w.revision + "-" + stamp())
            if (i.out) prepareOut(dir, pack.files.map((f) => f.name).concat("manifest.json"))
            fs.mkdirSync(dir, { recursive: true })
            for (const f of pack.files) {
                fs.mkdirSync(path.dirname(path.join(dir, f.name)), { recursive: true })
                fs.writeFileSync(path.join(dir, f.name), f.data)
            }
            // Compact list: chunk and trimesh files are counted, not listed.
            const many = (re: RegExp, label: string) => {
                const n = pack.files.filter((f) => re.test(f.name)).length
                return n ? [label + " x" + n] : []
            }
            const files = [...pack.files.map((f) => f.name).filter((n) => !/^terrain\/(chunks\/|trimesh_)/.test(n)), ...many(/^terrain\/chunks\//, "terrain/chunks/*.bin"), ...many(/^terrain\/trimesh_/, "terrain/trimesh_*.bin")]
            let zip: string | undefined
            if (i.zip) {
                zip = dir + ".zip"
                fs.writeFileSync(zip, packZip(pack.files))
            }
            return { dir: dir.replaceAll("\\", "/"), files, ...(zip ? { zip: zip.replaceAll("\\", "/") } : {}), stats: pack.manifest.stats, ...(notes.length ? { notes } : {}) }
        },
    },
})

export const worldOps: Record<string, Op> = {
    world_create: {
        description:
            "Create a playable world (1 unit = 1 m, y up). template: empty | arena (blockout) | house | apartment | office | street | village | dungeon. params: seed, count, storeys, size [x,z], furnish, origin.",
        input: z.object({
            name: z.string().trim().min(1).max(64),
            id: sid.optional(),
            template: z.enum(["empty", ...GENERATE_TEMPLATES]).optional(),
            params: z.object({ seed: z.number().int().optional(), count: z.number().int().min(1).max(20).optional(), storeys: z.number().int().min(1).max(30).optional(), size: vec2.optional(), furnish: z.boolean().optional(), origin: vec2.optional() }).optional(),
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: { name: string; id?: string; template?: "empty" | (typeof GENERATE_TEMPLATES)[number]; params?: Record<string, never>; dryRun?: boolean }) => {
            if (i.id && store.latestRevision(i.id)) throw new FormaError("CONFLICT", "World " + i.id + " already exists")
            const r = createWorld(i.name, i.id, i.template ?? "empty", i.params)
            return commit({ ...r.world, revision: 0 }, r, i.dryRun)
        },
    },
    world_list: {
        description: "List saved worlds (id, name, revision, counts).",
        input: z.object({}),
        mcp: true,
        browser: true,
        run: () => ({ worlds: store.list() }),
    },
    world_get: {
        description: "Full forma.world document (editor). Agents should prefer world_outline and world_region.",
        input: z.object({ id: sid, revision: z.number().int().positive().optional() }),
        browser: true,
        run: (i: { id: string; revision?: number }) => ({ world: load(i.id, i.revision), revisions: store.revisions(i.id) }),
    },
    world_save: {
        description: "Save a whole forma.world document as a new revision (editor).",
        input: z.object({ world: z.unknown(), expectedRevision: z.number().int().nonnegative() }),
        browser: true,
        run: (i: { world: unknown; expectedRevision: number }) => {
            const w = parseWorld(i.world)
            const saved = store.save(w, i.expectedRevision)
            return { id: saved.id, revision: saved.revision, check: quickCheck(saved) }
        },
    },
    world_edit: {
        description:
            "Batch edits, saved as one revision. edits: add{coll,item} update{coll,id,patch} remove{coll,id} (coll: buildings rooms modules blocks props markers colliders connections), add_opening{room,opening} update_opening remove_opening, set_settings, set_ground, set_environment, set_material{name,material|null}, rename. set_settings supports navigation by source ID (walk/drive/both/obstacle/ignore) and surfaces by material ID (friction, rollingResistance). Markers: spawn, checkpoint (size adds zone), goal, trigger. Feet position, yaw radians, optional tags and scalar data. snap:true snaps added/updated modules to sockets (else grid).",
        input: z.object({
            ...writeBase,
            edits: z.array(z.object({ op: z.string() }).passthrough()).min(1).max(500),
            snap: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        refs: [],
        run: (i: { id: string; expectedRevision?: number; edits: unknown[]; snap?: boolean; dryRun?: boolean }) => {
            const before = base(i.id, i.expectedRevision)
            const edits: WorldEdit[] = z.array(worldEdit).parse(i.edits)
            let next = applyWorldEdits(before, edits)
            const snapped: Record<string, string> = {}
            if (i.snap) {
                const touched = new Set<string | undefined>()
                for (const e of edits) if (e.op === "add" && e.coll === "modules") touched.add(e.item.id as string | undefined)
                else if (e.op === "update" && e.coll === "modules") touched.add(e.id)
                // IDs of added modules without explicit id are the last ones in the list.
                const addedNoId = edits.filter((e) => e.op === "add" && e.coll === "modules" && !e.item.id).length
                const ids = [...[...touched].filter(Boolean), ...next.modules.slice(next.modules.length - addedNoId).map((m) => m.id)] as string[]
                for (const id of ids) {
                    const m = next.modules.find((x) => x.id === id)
                    if (!m) continue
                    const s = snapModule(next, m)
                    m.position = s.position
                    snapped[id] = s.socket ? s.socket.own + "->" + s.socket.element + ":" + s.socket.other : "grid"
                }
                next = parseWorld(next)
            }
            return commit(before, next, i.dryRun, Object.keys(snapped).length ? { snapped } : {})
        },
    },
    world_generate: {
        description: "Add a parametric environment to a world: arena | house | apartment | office | street | village | dungeon. params: seed, count, storeys, size [x,z], furnish, origin [x,z].",
        input: z.object({
            ...writeBase,
            template: z.enum(GENERATE_TEMPLATES),
            params: z.object({ seed: z.number().int().optional(), count: z.number().int().min(1).max(20).optional(), storeys: z.number().int().min(1).max(30).optional(), size: vec2.optional(), furnish: z.boolean().optional(), origin: vec2.optional() }).optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: { id: string; expectedRevision?: number; dryRun?: boolean; template: (typeof GENERATE_TEMPLATES)[number]; params?: Record<string, never> }) => {
            const before = base(i.id, i.expectedRevision)
            return commit(before, generate(before, i.template, i.params), i.dryRun)
        },
    },
    world_room: {
        description:
            "Add one room. Place it by min [x,z], center [x,z] or attach {to:roomId, side:n|e|s|w, align:start|center|end, door:true}. size [x,z] m, height, fn (living kitchen bedroom bathroom office hall corridor shop storage ...), materials floor/wall, doors [{side,at?,width?}], windows auto|none|[{side,count}], furnish.",
        input: z.object({
            ...writeBase,
            room: sid.optional().describe("New room ID"),
            name: z.string().max(48).optional(),
            fn: z.enum(ROOM_FUNCTIONS).optional(),
            min: vec2.optional(),
            center: vec2.optional(),
            size: vec2,
            height: z.number().min(1).max(60).optional(),
            y: z.number().optional(),
            level: z.number().int().optional(),
            building: sid.optional(),
            floor: z.string().max(32).optional(),
            wall: z.string().max(32).optional(),
            ceiling: z.boolean().optional(),
            open: z.array(side).max(4).optional(),
            attach: z.object({ to: sid, side, align: z.enum(["start", "center", "end"]).optional(), door: z.boolean().optional() }).optional(),
            doors: z.array(z.object({ side, at: z.number().optional(), width: z.number().min(0.5).max(6).optional(), kind: z.enum(["door", "arch"]).optional() })).max(16).optional(),
            windows: z.union([z.enum(["auto", "none"]), z.array(z.object({ side, count: z.number().int().min(1).max(12).optional(), width: z.number().optional(), height: z.number().optional(), sill: z.number().optional() })).max(8)]).optional(),
            furnish: z.boolean().optional(),
            seed: z.number().int().optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: { id: string; expectedRevision?: number; dryRun?: boolean; room?: string } & Parameters<typeof addRoom>[1]) => {
            const before = base(i.id, i.expectedRevision)
            const { id: _w, expectedRevision: _e, dryRun, room, ...spec } = i
            return commit(before, addRoom(before, { ...spec, id: room }), dryRun)
        },
    },
    world_building: {
        description:
            "Add a walkable building: hall/corridor per storey, rooms by program, stacked stairs with floor openings and railings, entrance door, interior doors, windows, roof. type: house apartment office shop warehouse tower school custom. size [x,z], storeys, storeyHeight, program [[fn,...] per storey; last repeats], roof {type flat|gable|shed|none, pitch, material}, facade, entrance n|e|s|w, furnish.",
        input: z.object({
            ...writeBase,
            building: sid.optional().describe("New building ID"),
            name: z.string().max(48).optional(),
            type: z.enum(BUILDING_TYPES).optional(),
            min: vec2.optional(),
            center: vec2.optional(),
            size: vec2.optional(),
            storeys: z.number().int().min(1).max(60).optional(),
            storeyHeight: z.number().min(2.4).max(20).optional(),
            y: z.number().optional(),
            program: z.array(z.array(z.enum(ROOM_FUNCTIONS)).min(1).max(12)).max(60).optional(),
            roof: z.object({ type: z.enum(["flat", "gable", "shed", "none"]).optional(), pitch: z.number().min(5).max(60).optional(), material: z.string().max(32).optional(), overhang: z.number().min(0).max(3).optional() }).optional(),
            facade: z.string().max(32).optional(),
            entrance: side.optional(),
            furnish: z.boolean().optional(),
            seed: z.number().int().optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: { id: string; expectedRevision?: number; dryRun?: boolean; building?: string } & Parameters<typeof addBuilding>[1]) => {
            const before = base(i.id, i.expectedRevision)
            const { id: _w, expectedRevision: _e, dryRun, building, ...spec } = i
            return commit(before, addBuilding(before, { ...spec, id: building } as Parameters<typeof addBuilding>[1]), dryRun)
        },
    },
    world_connect: {
        description:
            "Connect two places. a/b: room ID, building ID (its entrance), marker ID, 'x,z' or 'outside'. kind auto: door in a shared wall, else corridor (straight or L) on the same height, stairs inside a building, path (paving) outdoors. width = door width, corridorWidth.",
        input: z.object({
            ...writeBase,
            a: z.string().min(1).max(64),
            b: z.string().min(1).max(64),
            kind: z.enum(["auto", "door", "corridor", "path"]).optional(),
            width: z.number().min(0.6).max(6).optional(),
            corridorWidth: z.number().min(1).max(10).optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: { id: string; expectedRevision?: number; dryRun?: boolean; a: string; b: string; kind?: "auto" | "door" | "corridor" | "path"; width?: number; corridorWidth?: number }) => {
            const before = base(i.id, i.expectedRevision)
            return commit(before, connect(before, { a: i.a, b: i.b, kind: i.kind, width: i.width, corridorWidth: i.corridorWidth }), i.dryRun)
        },
    },
    world_furnish: {
        description: "Furnish rooms by function with kit furniture (beds, sofas, kitchens, bathrooms, desks, shelves ...), keeping doors, stairs and a walkway free. rooms: IDs (default all). density sparse|normal|full, replace removes existing room props.",
        input: z.object({ ...writeBase, rooms: z.array(sid).max(500).optional(), seed: z.number().int().optional(), density: z.enum(["sparse", "normal", "full"]).optional(), replace: z.boolean().optional() }),
        mcp: true,
        browser: true,
        run: (i: { id: string; expectedRevision?: number; dryRun?: boolean; rooms?: string[]; seed?: number; density?: "sparse" | "normal" | "full"; replace?: boolean }) => {
            const before = base(i.id, i.expectedRevision)
            return commit(before, furnish(before, i.rooms, { seed: i.seed, density: i.density, replace: i.replace }), i.dryRun)
        },
    },
    world_region: {
        description:
            "Read or edit only one area. region: {min:[x,z],max:[x,z]}, levels [lo,hi], rooms, buildings or ids. Without edits returns the elements inside (full JSON, compact). With edits (world_edit format) applies them only if every touched element lies in the region.",
        input: z.object({
            id: sid,
            revision: z.number().int().positive().optional(),
            region: regionInput,
            edits: z.array(z.object({ op: z.string() }).passthrough()).max(500).optional(),
            expectedRevision: z.number().int().positive().optional(),
            fields: z.array(z.enum(COLLECTIONS as [Collection, ...Collection[]])).optional().describe("Collections to return when reading"),
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run: async (i: { id: string; revision?: number; region: Region; edits?: unknown[]; expectedRevision?: number; fields?: Collection[]; dryRun?: boolean }) => {
            const w = i.edits?.length ? base(i.id, i.expectedRevision) : load(i.id, i.revision)
            const lib = w.props.some((p) => p.ref) ? await libraryProps(w) : undefined
            const keys = regionKeys(w, i.region, { boundsOf: lib?.boundsOf })
            if (!i.edits?.length) {
                const part = slice(w, keys)
                const fields = i.fields ?? COLLECTIONS
                const out: Record<string, unknown> = { id: w.id, revision: w.revision, count: keys.size }
                for (const f of fields) if ((part[f] as unknown[]).length) out[f] = part[f]
                return out
            }
            const edits: WorldEdit[] = z.array(worldEdit).parse(i.edits)
            const outside: string[] = []
            for (const e of edits) {
                if (e.op === "update" || e.op === "remove") {
                    if (!keys.has(e.coll + ":" + e.id)) outside.push(e.coll + ":" + e.id)
                } else if (e.op === "add_opening" || e.op === "update_opening" || e.op === "remove_opening") {
                    if (!keys.has("rooms:" + e.room)) outside.push("rooms:" + e.room)
                } else if (e.op !== "add") outside.push(e.op)
            }
            let next = applyWorldEdits(w, edits)
            // Added elements must land inside the region too.
            const after = regionKeys(next, i.region, { boundsOf: lib?.boundsOf })
            const before = new Set([...keys])
            for (const c of COLLECTIONS) for (const e of next[c] as { id: string }[]) if (!w[c].some((x: { id: string }) => x.id === e.id) && !after.has(c + ":" + e.id)) outside.push(c + ":" + e.id)
            void before
            if (outside.length) throw new FormaError("INVALID", "Edits leave the region: " + outside.slice(0, 10).join(", "), { outside })
            next = parseWorld(next)
            return commit(w, next, i.dryRun)
        },
    },
    world_outline: {
        description:
            "Compact overview: bounds, buildings, one line per room 'id fn L<level> @x,z WxD >neighbours(^ = stairs, out = outside) w<windows> p<props>', markers, unreachable rooms. region limits it; detail adds heights, modules, blocks and props.",
        input: z.object({ id: sid, revision: z.number().int().positive().optional(), region: regionInput.optional(), detail: z.boolean().optional(), limit: z.number().int().min(1).max(2000).optional() }),
        mcp: true,
        browser: true,
        run: async (i: { id: string; revision?: number; region?: Region; detail?: boolean; limit?: number }) => {
            const w = load(i.id, i.revision)
            const lib = w.props.some((p) => p.ref) ? await libraryProps(w) : undefined
            return outline(w, { region: i.region, detail: i.detail, limit: i.limit, boundsOf: lib?.boundsOf })
        },
    },
    ...worldReadOps(),
    world_performance: {
        description:
            "Export performance of a world: draw calls (world.glb after batching + props.glb), triangles, materials, instances, textures, estimated GPU memory, the biggest offenders and concrete suggestions. estimate = from the batch plan (no geometry built); measure:true adds measured = counts parsed from a real export in memory. detail:true lists everything.",
        input: z.object({
            id: sid,
            revision: z.number().int().positive().optional(),
            measure: z.boolean().optional().describe("Also export in memory and count the GLB contents (slower, exact)"),
            detail: z.boolean().optional().describe("All offenders, savings per suggestion and batch statistics"),
            batching: z.enum(["auto", "off"]).optional().describe("Analyse as if settings.export.batching were this"),
            max: z.number().int().min(1).max(200).optional().describe("Offenders and suggestions listed (default 5, detail 50)"),
        }),
        mcp: true,
        browser: true,
        run: async (i: { id: string; revision?: number; measure?: boolean; detail?: boolean; batching?: "auto" | "off"; max?: number }) => {
            const w = load(i.id, i.revision)
            const lib = await libraryProps(w)
            const c = compile(w)
            const plan = planBatches(w, c, { batching: i.batching })
            const texMeta = new Map(listTextures().map((t) => [t.id, t]))
            const r = analyzePerformance(w, c, { ...lib, textureInfo: (id) => texMeta.get(id), nameOf: (id) => (lib.entries.find((e) => e.id === id)?.asset as { name?: string } | undefined)?.name }, plan)
            const max = i.max ?? (i.detail ? 50 : 5)
            const e = r.estimate
            let measured: Record<string, unknown> | undefined
            if (i.measure) {
                const { pack } = await buildWorldPack(w, { reproducible: true, preview: false, batching: i.batching })
                // Full-res fallback and alternative streaming levels are mutually exclusive.
                const m=measureGlbs(pack.files.filter(f=>!f.name.startsWith("tiles/")&&f.name!=="resident.glb"&&!/^buildings-[12]\.glb$/.test(f.name)))
                measured = { ...(w.streaming?{basis:"full resolution, streaming disabled",tileFiles:pack.files.filter(f=>f.name.startsWith("tiles/")).length}:{}), drawCalls: m.drawCalls, triangles: m.triangles, materials: m.materials, instances: m.instances, textures: m.textures, gpuMB: m.gpuMB, ...(i.detail ? { files: m.files, textureMB: m.textureMB, instancedBatches: m.instancedBatches } : {}) }
            }
            return {
                id: w.id,
                revision: w.revision,
                estimate: { drawCalls: e.drawCalls, world: e.world, props: e.props, triangles: e.triangles, materials: e.materials, instances: e.instances, textures: e.textures, gpuMB: e.gpuMB, ...(i.detail ? { textureMB: e.textureMB, shadowCasters: e.shadowCasters, instancedBatches: e.instancedBatches } : {}) },
                ...(measured ? { measured } : {}),
                budget: [e.drawCalls + "/" + r.budget.drawCalls, e.triangles + "/" + r.budget.triangles],
                top: r.top.slice(0, max).map((o) => [o.kind, o.name, o.drawCalls, o.triangles, ...(o.instances ? [o.instances] : [])]),
                suggestions: r.suggestions.slice(0, max).map((s) => (i.detail && s.saves ? [s.code, s.message, s.saves] : [s.code, s.message])),
                ...(r.top.length > max || r.suggestions.length > max ? { more: { top: Math.max(0, r.top.length - max), suggestions: Math.max(0, r.suggestions.length - max) } } : {}),
                ...(i.detail ? { plan: r.plan } : {}),
            }
        },
    },
    world_preview: {
        description:
            "Render a contact sheet PNG into output/. views (default iso_se iso_nw top plan:0 eye): iso_ne iso_nw iso_se iso_sw top plan:<level> eye room:<id> collision. cell = tile width. Returns the file path.",
        input: z.object({
            id: sid.optional(),
            revision: z.number().int().positive().optional(),
            world: z.unknown().optional().describe("Inline forma.world instead of id"),
            views: z.array(z.string().max(80)).max(16).optional(),
            cell: z.number().int().min(128).max(1024).optional(),
            cols: z.number().int().min(1).max(8).optional(),
            markers: z.boolean().optional(),
            region: z.object({ min: vec2, max: vec2 }).optional(),
        }),
        mcp: true,
        run: async (i: { id?: string; revision?: number; world?: unknown; views?: string[]; cell?: number; cols?: number; markers?: boolean; region?: { min: [number, number]; max: [number, number] } }) => {
            if (!i.id && i.world === undefined) throw new FormaError("INVALID", "Pass id or world")
            const w = i.id ? load(i.id, i.revision) : parseWorld(i.world)
            const png = await renderWorld(w, { views: i.views, cell: i.cell, cols: i.cols, markers: i.markers, region: i.region })
            fs.mkdirSync(outDir(), { recursive: true })
            const file = path.join(outDir(), "world-" + w.id + "-r" + w.revision + "-" + stamp() + ".png")
            fs.writeFileSync(file, dataUrlToBuffer(png))
            return { file: file.replaceAll("\\", "/") }
        },
    },
}
