/**
 * Scene operations for MCP, CLI and the editor. Merged into the op registry by ops.ts.
 * Same conventions as the asset ops: Zod input, compact JSON, dryRun, expectedRevision for conflict detection.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import type { Op } from "./ops"
import type { Entry } from "../../catalog"
import { list as libraryList } from "../../library"
import { readMeta } from "../library/store"
import { FormaError } from "../core/errors"
import { withRenderPage, dataUrlToBuffer } from "./browser"
import * as store from "../scenes/store"
import { applyEdits, parseScene, sceneEdit, sid, templateScene, TEMPLATES, vec3, refString, type Scene, type SceneEdit, type Template } from "../scenes/schema"
import { bake, type BoundsOf } from "../scenes/placement"
import { validate, resolveAll, assetMetrics } from "../scenes/validate"
import { sceneGlb, sceneJson, sceneZip } from "../scenes/export"

const outDir = () => process.env.FORMA_OUTPUT ?? "output"
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-")
const approvedOf = (id: string) => {
    try {
        return readMeta(id).approvedRevision
    } catch {
        return undefined
    }
}
const refsOf = (s: Scene) => [...s.instances.map((i) => i.ref), ...s.paths.flatMap((p) => p.assets.map((a) => a.ref)), ...s.scatters.flatMap((x) => x.assets.map((a) => a.ref))]
/** Entries and approvals limited to what a scene references (keeps page.evaluate payloads small). */
function libraryFor(s: Scene, entries = libraryList()) {
    const ids = new Set(refsOf(s).map((r) => r.asset))
    const used = entries.filter((e) => ids.has(e.id))
    const approvals: Record<string, number> = {}
    for (const id of ids) {
        const n = used.some((e) => e.id === id) ? approvedOf(id) : undefined
        if (n) approvals[id] = n
    }
    return { entries: used, approvals }
}
async function boundsFor(s: Scene, entries: Entry[]): Promise<BoundsOf> {
    const resolved = resolveAll(refsOf(s), entries, approvedOf)
    const bounds = new Map<string, Awaited<ReturnType<typeof assetMetrics>>["bounds"]>()
    for (const r of resolved.values()) if (r.ok && !bounds.has(r.ref)) bounds.set(r.ref, (await assetMetrics(r.key, r.asset)).bounds)
    return (ref) => bounds.get(refString(ref))
}
function counts(s: Scene) {
    return { instances: s.instances.length, paths: s.paths.length, scatters: s.scatters.length, cameras: s.cameras.length, layers: s.layers.length }
}
const cameraInput = z.union([
    z.string().max(64).describe("Saved camera ID or name"),
    z.object({ position: vec3, target: vec3, fov: z.number().min(5).max(150).optional(), type: z.enum(["perspective", "orthographic"]).optional(), zoom: z.number().optional() }),
])
async function renderPreview(scene: Scene, camera: z.infer<typeof cameraInput> | undefined, width: number, height: number) {
    const { entries, approvals } = libraryFor(scene)
    return withRenderPage(async (page) => {
        await page.waitForFunction(() => typeof (window as unknown as { scenePreview?: unknown }).scenePreview === "function", undefined, { timeout: 30000 }).catch(() => {
            throw new FormaError("UNSUPPORTED", "The /render page does not expose window.scenePreview yet")
        })
        return page.evaluate(
            ([s, e, a, o]) => (window as unknown as { scenePreview: (...x: unknown[]) => Promise<string> }).scenePreview(s, e, a, o),
            [scene, entries, approvals, { camera, width, height }] as const
        )
    })
}
function load(id: string, revision?: number) {
    return store.get(id, revision)
}

export const sceneOps: Record<string, Op> = {
    scene_create: {
        description: "Create a scene (revision 1). Templates: empty, promenade (path rule), plaza (scatter rule). Returns id and revision.",
        input: z.object({
            name: z.string().trim().min(1).max(64),
            template: z.enum(TEMPLATES).optional(),
            id: sid.optional().describe("Optional stable ID, default generated"),
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: { name: string; template?: Template; id?: string; dryRun?: boolean }) => {
            const s = templateScene(i.template ?? "empty", i.name, i.id)
            const saved = store.save(s, 0, i.dryRun)
            return { id: saved.id, revision: saved.revision, name: saved.name, ...counts(saved), dryRun: !!i.dryRun }
        },
    },
    scene_edit: {
        description:
            "Apply a batch of edits to a scene and save a new revision. ops: add/update/remove_instance, _path, _scatter, _layer, _group, _camera, set_rules, set_environment, set_flythrough, set_render, rename. bake lists path/scatter IDs to turn into regular instances. CONFLICT if expectedRevision is not the latest.",
        input: z.object({
            id: sid,
            expectedRevision: z.number().int().positive(),
            // Opaque in the tool listing (keeps the MCP schema small); validated against sceneEdit inside run().
            edits: z
                .array(z.object({ op: z.string() }).passthrough())
                .max(500)
                .default([])
                .describe(
                    "Each {op, ...}. add_instance{instance}, update_instance{id,patch}, remove_instance{id}; add_path{path}, update_path{id,patch}, remove_path{id}; add_scatter{scatter}, update_scatter{id,patch}, remove_scatter{id}; add_layer/update_layer/remove_layer; add_group/update_group/remove_group; add_camera{camera}/update_camera/remove_camera; set_rules{rules}; set_environment{environment}; set_flythrough{flythrough}; set_render{render}; rename{name}. Instance: {ref:{asset,mode:approved|pinned|latest,revision?},position,rotation(rad),scale,layer?,group?}"
                ),
            bake: z.array(sid).max(128).optional(),
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run: async (i: { id: string; expectedRevision: number; edits: unknown[]; bake?: string[]; dryRun?: boolean }) => {
            const edits: SceneEdit[] = z.array(sceneEdit).parse(i.edits)
            const latest = store.latestRevision(i.id)
            if (!latest) throw new FormaError("NOT_FOUND", "Unknown scene " + i.id)
            if (latest !== i.expectedRevision)
                throw new FormaError("CONFLICT", "Scene " + i.id + " is at revision " + latest + ", edit is based on " + i.expectedRevision + ". Reload with scene_get/scene_validate.", {
                    current: latest,
                })
            let next = applyEdits(store.get(i.id), edits)
            if (i.bake?.length) {
                const known = new Set([...next.paths.map((p) => p.id), ...next.scatters.map((s) => s.id)])
                const unknown = i.bake.filter((b) => !known.has(b))
                if (unknown.length) throw new FormaError("NOT_FOUND", "Unknown path/scatter " + unknown.join(", "))
                const before = next.instances.length
                next = parseScene(bake(next, i.bake, { boundsOf: await boundsFor(next, libraryList()) }))
                if (next.instances.length > 20000) throw new FormaError("BUDGET", "Baking would create " + (next.instances.length - before) + " instances (limit 20000 in total)")
            }
            const saved = store.save(next, i.expectedRevision, i.dryRun)
            return { id: saved.id, revision: saved.revision, ...counts(saved), dryRun: !!i.dryRun }
        },
    },
    scene_validate: {
        description: "Check references (missing assets, pinned revisions, approvals), placement (overlaps, exclusion zones, below ground) and the performance budget.",
        input: z.object({ id: sid, revision: z.number().int().positive().optional(), mode: z.enum(["summary", "detail"]).optional() }),
        mcp: true,
        browser: true,
        run: async (i: { id: string; revision?: number; mode?: "summary" | "detail" }) => {
            const s = load(i.id, i.revision)
            const r = await validate(s, libraryList(), approvedOf)
            const limit = i.mode === "detail" ? 200 : 12
            const compact = (l: typeof r.errors) => l.slice(0, limit).map((x) => (x.instance ? { code: x.code, message: x.message, instance: x.instance } : { code: x.code, message: x.message }))
            return {
                id: s.id,
                revision: s.revision,
                ok: r.ok,
                errors: compact(r.errors),
                warnings: compact(r.warnings),
                ...(r.errors.length + r.warnings.length > 2 * limit ? { truncated: true, errorCount: r.errors.length, warningCount: r.warnings.length } : {}),
                stats: i.mode === "detail" ? r.stats : { ...r.stats, assets: r.stats.assets.slice(0, 5).map((a) => ({ name: a.name, count: a.count, lod0: a.triangles[0] })) },
            }
        },
    },
    scene_preview: {
        description: "Render a scene (saved id or inline scene JSON) to PNG in output/. camera: saved camera ID/name or {position,target,fov}. Returns the file path.",
        input: z.object({
            id: sid.optional(),
            revision: z.number().int().positive().optional(),
            scene: z.unknown().optional().describe("Inline forma.scene JSON instead of id"),
            camera: cameraInput.optional(),
            width: z.number().int().min(64).max(4096).optional(),
            height: z.number().int().min(64).max(4096).optional(),
        }),
        mcp: true,
        run: async (i: { id?: string; revision?: number; scene?: unknown; camera?: z.infer<typeof cameraInput>; width?: number; height?: number }) => {
            if (!i.id && i.scene === undefined) throw new FormaError("INVALID", "Pass id or scene")
            const s = i.id ? load(i.id, i.revision) : parseScene(i.scene)
            const png = await renderPreview(s, i.camera, i.width ?? 1280, i.height ?? 720)
            fs.mkdirSync(outDir(), { recursive: true })
            const file = path.join(outDir(), "scene-" + s.id + "-" + stamp() + ".png")
            fs.writeFileSync(file, dataUrlToBuffer(png))
            return { file: file.replaceAll("\\", "/") }
        },
    },
    scene_export: {
        description: "Export a scene as json (editable), glb (whole scene, GPU instancing) and/or zip (Three.js runtime package with LOD GLBs, instances, runtime.js, loader, preview.png) into output/scene-<time>/.",
        input: z.object({
            id: sid,
            revision: z.number().int().positive().optional(),
            formats: z.array(z.enum(["json", "glb", "zip"])).min(1).max(3).default(["json", "glb"]),
            preview: z.boolean().optional().describe("zip: render preview.png in a headless browser (default true)"),
        }),
        mcp: true,
        run: async (i: { id: string; revision?: number; formats: ("json" | "glb" | "zip")[]; preview?: boolean }) => {
            const s = load(i.id, i.revision)
            const dir = path.join(outDir(), "scene-" + stamp())
            fs.mkdirSync(dir, { recursive: true })
            const { entries, approvals } = libraryFor(s)
            const approved = (id: string) => approvals[id]
            const base = s.name.replace(/[^\w-]+/g, "_") + "-r" + s.revision
            const files: string[] = []
            const notes: string[] = []
            const write = (name: string, data: string | Uint8Array) => {
                const f = path.join(dir, name)
                fs.writeFileSync(f, data)
                files.push(f.replaceAll("\\", "/"))
            }
            if (i.formats.includes("json")) write(base + ".scene.json", sceneJson(s))
            if (i.formats.includes("glb")) write(base + ".glb", new Uint8Array(await sceneGlb(s, entries, approved)))
            if (i.formats.includes("zip")) {
                let preview: string | undefined
                if (i.preview !== false)
                    try {
                        preview = await renderPreview(s, s.cameras[0]?.id, 1280, 720)
                    } catch (e) {
                        notes.push("preview.png omitted: " + String((e as Error).message ?? e))
                    }
                const runtime = fs.readFileSync(path.resolve("runtime.js"), "utf8")
                const z = await sceneZip(s, entries, approved, { runtime, preview, source: "scene_export " + s.id + "@" + s.revision })
                write(base + ".zip", z.zip)
                if (z.manifest.skipped.length) notes.push(z.manifest.skipped.length + " instances with missing assets skipped")
            }
            return { files, ...(notes.length ? { notes } : {}) }
        },
    },
    // ---------- Editor only ----------
    scene_list: {
        description: "Saved scenes with latest revision.",
        input: z.object({}),
        browser: true,
        run: () => ({ scenes: store.list() }),
    },
    scene_get: {
        description: "Load a scene revision (latest by default).",
        input: z.object({ id: sid, revision: z.number().int().positive().optional() }),
        browser: true,
        run: (i: { id: string; revision?: number }) => ({ scene: load(i.id, i.revision), revisions: store.revisions(i.id) }),
    },
    scene_save: {
        description: "Save a scene as a new revision. expectedRevision = revision the edit is based on (0 for new scenes).",
        input: z.object({ scene: z.unknown(), expectedRevision: z.number().int().nonnegative(), dryRun: z.boolean().optional() }),
        browser: true,
        run: (i: { scene: unknown; expectedRevision: number; dryRun?: boolean }) => {
            const saved = store.save(i.scene, i.expectedRevision, i.dryRun)
            return { scene: saved, revisions: store.revisions(saved.id) }
        },
    },
}
