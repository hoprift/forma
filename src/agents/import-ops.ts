/**
 * Three.js map importer and pipeline checks as ops (MCP incl. ultra, CLI, editor). Merged into the registry by ops.ts.
 *
 * Captures are data (forma.capture JSON from `npm run capture`): these ops never run game code. Answers are compact:
 * counts, the first findings and file paths; full reports stay on disk (worlds/imports/) and are read in sections with
 * world_import_report.
 */
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { z } from "zod"
import type { Op } from "./ops"
import { FormaError } from "../core/errors"
import * as store from "../worlds/store"
import { sid, parseWorld, COLLECTIONS, type World, type Collection } from "../worlds/schema"
import { checkPackage, safePackPath } from "../worlds/verify"
import { statsOf } from "../worlds/analyze"
import { compile } from "../worlds/kit"
import { TransformResolver, decompose } from "../worlds/transform"
import { list as libraryList } from "../../library"
import { readMeta } from "../library/store"
import { loadCapture, prepare, convert, saveReport, readReport, listReports, readMappings, writeMappings } from "../import/pipeline"
import { reimport } from "../import/reimport"
import { sourceKey } from "../import/capture"
import type { ImportReport } from "../import/convert"
import { libraryProps, quickCheck } from "./world-ops"
import { putTexture } from "../textures/store"
import type { Capture } from "../import/capture"

/** Canvas textures the conversion used become texture assets (deduplicated by content hash). */
function storeTextures(cap: Capture, report: ImportReport): number {
    let created = 0
    for (const t of report.textures ?? []) {
        const src = cap.textures.find((x) => x.sha256 === t.id)
        if (src) created += putTexture(Buffer.from(src.png, "base64"), { name: cap.source.map + "-canvas-" + src.canvas, source: sourceKey(cap) }).created ? 1 : 0
    }
    return created
}

const captureInput = z
    .union([z.string().max(400), z.record(z.string(), z.unknown())])
    .describe("Path of a forma.capture JSON (npm run capture) or the document itself")
const mappingInput = z.record(z.string().max(200), z.string().max(80)).optional().describe('GLB file -> "id@rev", "alias", "skip" or "auto"')
const first = <T>(a: T[], n = 8) => (a.length > n ? [...a.slice(0, n), "+" + (a.length - n)] : a)
const assetRow = (m: ImportReport["assets"][number]) => [
    m.file,
    m.status,
    m.id ? (m.alias ?? m.id) + "@" + m.revision : null,
    m.via ?? null,
    m.verified,
    m.instances,
]

/** Real stats (triangles, draw calls) of a converted world: library LOD0 triangles plus solids and meshes. */
async function measured(w: World) {
    const lib = await libraryProps(w)
    const c = compile(w, { boundsOf: lib.boundsOf, ground: false })
    return statsOf(w, c, { propTriangles: lib.propTriangles })
}
function summary(r: ImportReport, stats?: Awaited<ReturnType<typeof measured>>) {
    const a = r.assets
    return {
        source: r.source,
        counts: r.counts,
        assets: {
            matched: a.filter((x) => x.status === "matched").length,
            verified: a.filter((x) => x.verified).length,
            unresolved: a.filter((x) => x.status === "unresolved").length,
            ambiguous: a.filter((x) => x.status === "ambiguous").length,
            skipped: a.filter((x) => x.status === "skipped").length,
        },
        ...(r.unresolved.length ? { unresolved: first(r.unresolved.map((u) => u.file + " x" + u.instances)) } : {}),
        ...(r.dynamic.length
            ? {
                  dynamic: first(
                      r.dynamic.map((d) => (d.name ?? d.type ?? "object") + ": " + d.reason),
                      5
                  ),
              }
            : {}),
        ...(r.runtimeMaterials.length
            ? {
                  runtimeMaterials: first(
                      r.runtimeMaterials.map((x) => x.prop + " " + x.material),
                      5
                  ),
              }
            : {}),
        classified: r.classified,
        deviations: r.deviations.length,
        warnings: first(
            r.warnings.map((w) => w.code + " " + w.message),
            6
        ),
        performance: {
            original: r.performance.original,
            estimated: stats
                ? {
                      triangles: stats.triangles,
                      drawCalls: stats.drawCalls,
                      colliders: stats.colliders,
                      props: r.counts.props,
                      blocks: r.counts.blocks,
                      meshes: r.counts.meshes,
                  }
                : r.performance.estimated,
        },
    }
}
const approvedOf = (id: string) => {
    try {
        return readMeta(id).approvedRevision
    } catch {
        return undefined
    }
}

export const importOps: Record<string, Op> = {
    world_import_preview: {
        description:
            "Dry run of a Three.js map import: asset mapping, counts (objects, reused assets, blocks, editable meshes, colliders, lights), unresolved assets, dynamic content, warnings and performance before and after. Saves nothing.",
        input: z.object({ capture: captureInput, mapping: mappingInput, name: z.string().max(64).optional() }),
        mcp: true,
        browser: true,
        run: async (i: { capture: unknown; mapping?: Record<string, string>; name?: string }) => {
            const cap = loadCapture(i.capture)
            const r = await convert(cap, { id: "preview", name: i.name ?? cap.source.map, mapping: i.mapping })
            return { dryRun: true, captureHash: r.hash, ...summary(r.report, await measured(r.world)) }
        },
    },
    world_import: {
        description:
            "Import a captured Three.js map as a new editable forma.world (props pinned to the matched Forma assets, primitives as blocks, rest as draft meshes, groups, lights, environment, colliders). Writes revision 1 and an import report. Existing worlds: use world_reimport.",
        input: z.object({
            capture: captureInput,
            id: sid,
            name: z.string().trim().min(1).max(64).optional(),
            mapping: mappingInput,
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run: async (i: { capture: unknown; id: string; name?: string; mapping?: Record<string, string>; dryRun?: boolean }) => {
            if (store.latestRevision(i.id)) throw new FormaError("CONFLICT", "World " + i.id + " exists. Use world_reimport to update it from the source.")
            const cap = loadCapture(i.capture)
            const r = await convert(cap, { id: i.id, name: i.name ?? cap.source.map, mapping: i.mapping })
            if (r.report.unresolved.some((u) => u.instances > 0) && !i.dryRun)
                throw new FormaError(
                    "INVALID",
                    "Unresolved assets: " +
                        r.report.unresolved.map((u) => u.file).join(", ") +
                        ". Decide with world_import_mapping (id@rev or skip) first; the importer creates no duplicates."
                )
            const w = parseWorld(r.world)
            const saved = store.save({ ...w, imports: w.imports.map((x) => (x.id === r.importId ? { ...x, revision: 1 } : x)) }, 0, i.dryRun)
            const file = i.dryRun ? undefined : saveReport(saved.id, r.report)
            if (!i.dryRun) storeTextures(cap, r.report)
            return {
                id: saved.id,
                revision: saved.revision,
                importId: r.importId,
                ...(file ? { report: file } : {}),
                ...summary(r.report, await measured(saved)),
                check: quickCheck(saved),
                ...(i.dryRun ? { dryRun: true } : {}),
            }
        },
    },
    world_import_report: {
        description:
            "Read an import report in sections: summary | assets | unresolved | dynamic | deviations | warnings | repeated | materials | lights | history. Default: latest import of the world.",
        input: z.object({
            id: sid,
            importId: z.string().max(40).optional(),
            section: z.enum(["summary", "assets", "unresolved", "dynamic", "deviations", "warnings", "repeated", "materials", "lights", "history"]).optional(),
            limit: z.number().int().min(1).max(500).optional(),
            offset: z.number().int().min(0).optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: { id: string; importId?: string; section?: string; limit?: number; offset?: number }) => {
            if (i.section === "history")
                return {
                    history: listReports(i.id).map((r) => ({
                        importId: r.importId,
                        at: r.at,
                        source: r.source,
                        captureHash: r.captureHash,
                        counts: r.counts,
                        warnings: r.warnings.length,
                    })),
                }
            const r = readReport(i.id, i.importId)
            const lim = i.limit ?? 40,
                off = i.offset ?? 0
            const page = <T>(a: T[]) => ({ total: a.length, items: a.slice(off, off + lim), ...(off + lim < a.length ? { next: off + lim } : {}) })
            switch (i.section ?? "summary") {
                case "assets":
                    return { importId: r.importId, ...page(r.assets.map(assetRow)), columns: ["file", "status", "asset", "via", "verified", "instances"] }
                case "unresolved":
                    return { importId: r.importId, ...page(r.unresolved) }
                case "dynamic":
                    return { importId: r.importId, ...page(r.dynamic), runtimeMaterials: r.runtimeMaterials }
                case "deviations":
                    return { importId: r.importId, ...page(r.deviations) }
                case "warnings":
                    return { importId: r.importId, ...page(r.warnings) }
                case "repeated":
                    return { importId: r.importId, classified: r.classified, ...page(r.repeated) }
                case "materials":
                    return { importId: r.importId, ...page(r.materials) }
                case "lights":
                    return { importId: r.importId, ...page(r.lights) }
            }
            return { importId: r.importId, at: r.at, commit: r.commit, captureHash: r.captureHash, ...summary(r) }
        },
    },
    world_import_mapping: {
        description:
            'Show and decide the asset mapping of a capture: rows [file, status, asset, via, verified, instances]. set: {file: "id@rev" | "alias" | "skip" | "auto"} stores decisions for the source (used by world_import and world_reimport).',
        input: z.object({ capture: captureInput, set: mappingInput, only: z.enum(["all", "open"]).optional() }),
        mcp: true,
        browser: true,
        run: async (i: { capture: unknown; set?: Record<string, string>; only?: "all" | "open" }) => {
            const cap = loadCapture(i.capture)
            const src = sourceKey(cap)
            if (i.set) {
                const files = new Set(cap.assets.map((a) => a.file))
                const cur = readMappings(src)
                for (const [file, v] of Object.entries(i.set)) {
                    if (!files.has(file)) throw new FormaError("NOT_FOUND", "The capture has no GLB " + file)
                    if (v === "auto") delete cur[file]
                    else cur[file] = v
                }
                writeMappings(src, cur)
            }
            const { matches } = await prepare(cap)
            const rows = matches.filter((m) => i.only !== "open" || m.status !== "matched").map(assetRow)
            return {
                source: src,
                columns: ["file", "status", "asset", "via", "verified", "instances"],
                rows,
                decisions: readMappings(src),
                open: matches
                    .filter((m) => m.status === "unresolved" || m.status === "ambiguous")
                    .map((m) => ({ file: m.file, note: m.note, candidates: m.candidates })),
            }
        },
    },
    world_reimport: {
        description:
            'Reimport the source of an imported world: unchanged objects stay, objects changed only in the source are updated, objects deleted in the source are removed, Forma edits are protected and both-sided changes are reported as conflicts. Saves a new immutable revision. policy "source" resolves conflicts in favour of the source (explicit legacy reimport only).',
        input: z.object({
            id: sid,
            capture: captureInput,
            expectedRevision: z.number().int().positive().optional(),
            policy: z.enum(["protect", "source"]).optional(),
            mapping: mappingInput,
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run: async (i: {
            id: string
            capture: unknown
            expectedRevision?: number
            policy?: "protect" | "source"
            mapping?: Record<string, string>
            dryRun?: boolean
        }) => {
            const latest = store.latestRevision(i.id)
            if (!latest) throw new FormaError("NOT_FOUND", "Unknown world " + i.id + ". Use world_import.")
            if (i.expectedRevision !== undefined && i.expectedRevision !== latest)
                throw new FormaError("CONFLICT", "World " + i.id + " is at revision " + latest + ", reimport is based on " + i.expectedRevision, {
                    current: latest,
                })
            const current = store.get(i.id)
            const cap = loadCapture(i.capture)
            const prev = listReports(i.id)
                .filter((r) => r.source === sourceKey(cap))
                .at(-1)
            if (!prev) throw new FormaError("INVALID", "World " + i.id + " was not imported from " + sourceKey(cap))
            const fresh = await convert(cap, { id: i.id, name: current.name, mapping: i.mapping })
            if (fresh.hash === prev.captureHash && i.policy !== "source")
                return { id: i.id, revision: latest, unchanged: true, note: "Capture is identical to import " + prev.importId + "; nothing to do" }
            const res = reimport(current, fresh.world, prev, i.policy ?? "protect")
            const report: ImportReport = { ...fresh.report, keys: fresh.report.keys }
            const w = {
                ...res.world,
                imports: [
                    ...current.imports,
                    {
                        id: fresh.importId,
                        at: report.at,
                        kind: "reimport" as const,
                        source: report.source,
                        captureHash: fresh.hash,
                        revision: latest + 1,
                        counts: { ...res.summary },
                        warnings: report.warnings.length,
                        note: res.conflicts.length ? res.conflicts.length + " conflicts kept Forma's version" : undefined,
                    },
                ].slice(-200),
            }
            const saved = store.save(w, latest, i.dryRun)
            if (!i.dryRun) storeTextures(cap, fresh.report)
            const file = i.dryRun
                ? undefined
                : saveReport(i.id, {
                      ...report,
                      counts: { ...report.counts, ...Object.fromEntries(Object.entries(res.summary).map(([k, v]) => ["reimport_" + k, v])) },
                  })
            return {
                id: saved.id,
                revision: saved.revision,
                importId: fresh.importId,
                summary: res.summary,
                ...(res.conflicts.length
                    ? {
                          conflicts: first(
                              res.conflicts.map((c) => c.coll + ":" + c.id + " " + c.reason),
                              20
                          ),
                      }
                    : {}),
                changes: first(
                    res.changes.map((c) => c.kind + " " + c.coll + ":" + c.id),
                    12
                ),
                ...(file ? { report: file } : {}),
                check: quickCheck(saved),
                ...(i.dryRun ? { dryRun: true } : {}),
            }
        },
    },
    world_compare: {
        description:
            "Compare a world revision with another revision (added/removed/changed per collection) or with a capture of its source (geometry deviations of imported elements: position, rotation, scale; missing and extra objects).",
        input: z.object({
            id: sid,
            revision: z.number().int().positive().optional(),
            otherRevision: z.number().int().positive().optional(),
            capture: captureInput.optional(),
            limit: z.number().int().min(1).max(200).optional(),
        }),
        mcp: true,
        browser: true,
        run: async (i: { id: string; revision?: number; otherRevision?: number; capture?: unknown; limit?: number }) => {
            const w = store.get(i.id, i.revision)
            const lim = i.limit ?? 12
            if (i.capture !== undefined) {
                const cap = loadCapture(i.capture)
                const fresh = await convert(cap, { id: w.id, name: w.name })
                const src = sourceKey(cap)
                const trA = new TransformResolver(w.groups),
                    trB = new TransformResolver(fresh.world.groups)
                let maxPos = 0,
                    maxRot = 0,
                    maxScale = 0
                const deviating: string[] = []
                let compared = 0
                const missing: string[] = [],
                    extra: string[] = []
                for (const c of ["props", "blocks", "meshes"] as const) {
                    const a = new Map(
                        (w[c] as { id: string; import?: { source: string; key: string } }[])
                            .filter((e) => e.import?.source === src)
                            .map((e) => [e.import!.key, e])
                    )
                    const b = new Map((fresh.world[c] as { id: string; import?: { key: string } }[]).map((e) => [e.import!.key, e]))
                    for (const [k, eb] of b) {
                        const ea = a.get(k)
                        if (!ea) {
                            missing.push(c + ":" + eb.id)
                            continue
                        }
                        compared++
                        const da = decompose(trA.world(ea as never)),
                            db = decompose(trB.world(eb as never))
                        const dp = Math.hypot(...da.position.map((v, j) => v - db.position[j]))
                        const dot = Math.min(1, Math.abs(da.quaternion.reduce((s, v, j) => s + v * db.quaternion[j], 0)))
                        const dr = (2 * Math.acos(dot) * 180) / Math.PI
                        const ds = Math.max(...da.scale.map((v, j) => Math.abs(v - db.scale[j]) / Math.max(1e-6, Math.abs(db.scale[j]))))
                        maxPos = Math.max(maxPos, dp)
                        maxRot = Math.max(maxRot, dr)
                        maxScale = Math.max(maxScale, ds)
                        if (dp > 0.001 || dr > 0.05 || ds > 0.001)
                            deviating.push(c + ":" + ea.id + " Δpos " + dp.toFixed(3) + " m Δrot " + dr.toFixed(2) + "° Δscale " + (ds * 100).toFixed(2) + " %")
                    }
                    for (const [k, ea] of a) if (!b.has(k)) extra.push(c + ":" + ea.id)
                }
                const colA = w.colliders.filter((c) => c.import?.source === src).length
                return {
                    id: w.id,
                    revision: w.revision,
                    against: src,
                    compared,
                    maxDeviation: { position: +maxPos.toFixed(4), rotationDeg: +maxRot.toFixed(3), scale: +maxScale.toFixed(5) },
                    deviating: first(deviating, lim),
                    missingInWorld: first(missing, lim),
                    extraInWorld: first(extra, lim),
                    colliders: { world: colA, source: cap.colliders.length },
                    lights: { world: w.lights.filter((l) => l.import?.source === src).length, source: cap.objects.filter((o) => o.light).length },
                }
            }
            const other = store.get(i.id, i.otherRevision ?? Math.max(1, w.revision - 1))
            const diff: Record<string, { added: number; removed: number; changed: number; ids?: string[] }> = {}
            for (const c of COLLECTIONS as Collection[]) {
                const a = new Map((other[c] as { id: string }[]).map((e) => [e.id, JSON.stringify(e)]))
                const b = new Map((w[c] as { id: string }[]).map((e) => [e.id, JSON.stringify(e)]))
                const added = [...b.keys()].filter((k) => !a.has(k)),
                    removed = [...a.keys()].filter((k) => !b.has(k)),
                    changed = [...b.keys()].filter((k) => a.has(k) && a.get(k) !== b.get(k))
                if (added.length + removed.length + changed.length)
                    diff[c] = {
                        added: added.length,
                        removed: removed.length,
                        changed: changed.length,
                        ids: first([...added.map((x) => "+" + x), ...removed.map((x) => "-" + x), ...changed.map((x) => "~" + x)], lim) as string[],
                    }
            }
            const env = JSON.stringify(other.environment) !== JSON.stringify(w.environment)
            return { id: w.id, revision: w.revision, against: other.revision, diff, ...(env ? { environment: "changed" } : {}) }
        },
    },
    world_dependencies: {
        description:
            "Library assets a world uses (asset, revision, mode, instances, exists, approved), draft meshes, groups and missing references. Compact rows.",
        input: z.object({ id: sid, revision: z.number().int().positive().optional() }),
        mcp: true,
        browser: true,
        run: (i: { id: string; revision?: number }) => {
            const w = store.get(i.id, i.revision)
            const entries = libraryList()
            const rows = new Map<
                string,
                { asset: string; alias?: string; revision?: number; mode: string; instances: number; exists: boolean; approved?: number }
            >()
            const refs = [
                ...w.props.flatMap((p) => (p.ref ? [p.ref] : [])),
                ...(w.terrain?.foliage.flatMap((l) => l.assets.map((a) => a.ref)) ?? []),
                ...(w.terrain?.roads.flatMap((r) => r.props.map((p) => p.ref)) ?? []),
            ]
            for (const r of refs) {
                const key = r.asset + "@" + (r.revision ?? r.mode)
                const row = rows.get(key) ?? {
                    asset: r.asset,
                    mode: r.mode,
                    ...(r.revision ? { revision: r.revision } : {}),
                    instances: 0,
                    exists: entries.some((e) => e.id === r.asset && (!r.revision || e.revision === r.revision)),
                    alias: (() => {
                        try {
                            return readMeta(r.asset).alias
                        } catch {
                            return undefined
                        }
                    })(),
                    approved: approvedOf(r.asset),
                }
                row.instances++
                rows.set(key, row)
            }
            const list = [...rows.values()].sort((a, b) => b.instances - a.instances)
            return {
                id: w.id,
                revision: w.revision,
                columns: ["asset", "revision", "mode", "instances", "exists", "approved"],
                assets: list.map((r) => [r.alias ?? r.asset, r.revision ?? null, r.mode, r.instances, r.exists, r.approved ?? null]),
                missing: list.filter((r) => !r.exists).map((r) => r.asset + "@" + (r.revision ?? r.mode)),
                unpinned: list.filter((r) => r.mode !== "pinned").length,
                draftMeshes: w.meshes.filter((m) => m.draft).length,
                groups: w.groups.length,
                imports: w.imports.map((x) => x.kind + " " + x.source + " r" + x.revision),
            }
        },
    },
    world_verify_export: {
        description:
            "Verify an exported forma.world.pack folder: Kern geometry, navigation, surfaces, terrain, manifest format and version, every listed file present, SHA-256 hashes (manipulated files), extra files, world.json equals the stored Forma revision, pinned asset revisions exist, collider count.",
        input: z.object({ dir: z.string().max(400) }),
        mcp: true,
        run: async (i: { dir: string }) => verifyPackDir(i.dir),
    },
}
/** Checks of an exported pack folder (world_verify_export, game_validate, game_sync before the swap). */
export function verifyPackDir(packDir: string) {
    try {
        return verifyDirectory(packDir)
    } catch (e) {
        return { ok:false, errors:[(e as Error).message], warnings:[], world:undefined, version:undefined, files:0 }
    }
}
function verifyDirectory(packDir: string) {
    const dir = path.resolve(packDir)
    const mf = path.join(dir, "manifest.json")
    if (!fs.existsSync(mf)) throw new FormaError("NOT_FOUND", "No manifest.json in " + packDir)
    const m = JSON.parse(fs.readFileSync(mf, "utf8")) as {
        format?: string
        version?: number
        files?: string[]
        hashes?: Record<string, string>
        world?: { id: string; revision: number }
        dependencies?: { assets?: { id: string; revision?: number }[] }
        colliders?: { count: number }
    }
    const errors: string[] = [],
        warnings: string[] = []
    if (m.format !== "forma.world.pack") errors.push("manifest.format is " + m.format)
    if ((m.version ?? 1) < 2) warnings.push("Pack version " + (m.version ?? 1) + " has no file hashes; export again with Forma 1.1")
    if (!Array.isArray(m.files)) throw new Error("Missing manifest.files")
    const listed = new Set(m.files)
    for (const f of listed) {
        if (!safePackPath(f)) throw new Error("Invalid manifest path")
        const file = path.join(dir, f)
        if (!fs.existsSync(file)) {
            errors.push("Missing file " + f)
            continue
        }
        if (!fs.realpathSync(file).startsWith(fs.realpathSync(dir) + path.sep)) throw new Error("File outside pack")
        const h = m.hashes?.[f]
        if (h && crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== h) errors.push("Hash mismatch " + f + " (modified after export)")
    }
    const walk = (d: string, pre = ""): string[] =>
        fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name), pre + e.name + "/") : [pre + e.name]))
    const extra = walk(dir).filter((f) => !listed.has(f) && !/^forma-(world|terrain)\.js$/.test(f))
    if (extra.length) warnings.push("Files not in the manifest: " + first(extra, 6).join(", "))
    let source: string | undefined
    if (m.world && sid.safeParse(m.world.id).success && listed.has("world.json")) {
        try {
            const stored = store.get(m.world.id, m.world.revision)
            const packed = parseWorld(JSON.parse(fs.readFileSync(path.join(dir, "world.json"), "utf8")))
            source =
                JSON.stringify(stored) === JSON.stringify(packed)
                    ? "matches " + m.world.id + "@" + m.world.revision
                    : "differs from " + m.world.id + "@" + m.world.revision
            if (source.startsWith("differs")) errors.push("world.json " + source)
        } catch (e) {
            warnings.push("Forma has no world " + m.world.id + "@" + m.world.revision + " (" + (e as Error).message + ")")
        }
    }
    const entries = libraryList()
    for (const a of m.dependencies?.assets ?? [])
        if (a.revision && !entries.some((e) => e.id === a.id && e.revision === a.revision))
            errors.push("Asset " + a.id + "@" + a.revision + " is not in the library")
    if (!errors.length) {
        try {
            warnings.push(...checkPackage(name => listed.has(name) ? fs.readFileSync(path.join(dir,name)) : undefined))
        } catch (e) {
            errors.push((e as Error).message)
        }
    }
    return { ok: !errors.length, world: m.world, version: m.version, files: listed.size, ...(source ? { source } : {}), errors: first(errors, 20), warnings }
}
