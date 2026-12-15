/**
 * Ops for prop clusters and the game runtime package. Registered in ops.ts like every other op.
 */
import path from "node:path"
import { z } from "zod"
import type { Op } from "./ops"
import { getCluster, listClusters, saveCluster, clusterRevisions } from "../library/clusters"
import { writeRuntimePackage, writePackage, trackPackPlan, type ExportReport } from "../runtime/export"
import { FormaError } from "../core/errors"
import { aliasSchema } from "../core/alias"
import { idsByTags } from "./efficiency-ops"

const outDir = () => process.env.FORMA_OUTPUT ?? "output"
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-")
const ref = z.string().min(1).max(80)
const counts = (r: ExportReport) => ({
    added: r.added.length,
    changed: r.changed.length,
    unchanged: r.unchanged.length,
    obsolete: r.obsolete.length,
    removed: r.removed.length,
})

export const runtimeOps: Record<string, Op> = {
    cluster_save: {
        description:
            "Save a prop cluster (existing assets with relative transforms) as a new revision. No geometry is copied. " +
            "expectedRevision: 0 for new, else the latest (CONFLICT otherwise).",
        input: z.object({
            id: aliasSchema.describe("Cluster name, shares the alias namespace, e.g. plaza-corner"),
            name: z.string().max(64).optional(),
            description: z.string().max(500).optional(),
            // Validated in full by saveCluster (clusterMember schema); kept opaque here to keep the tool list small.
            members: z
                .array(z.record(z.string(), z.unknown()))
                .min(1)
                .max(256)
                .describe("[{ref:{asset: preset|UUID|alias, mode?: latest|pinned|approved, revision?}, position?, rotation? [rad], scale?}]"),
            expectedRevision: z.number().int().nonnegative(),
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: { id: string; name?: string; description?: string; members: unknown[]; expectedRevision: number; dryRun?: boolean }) => {
            const c = saveCluster(i, i.expectedRevision, i.dryRun)
            return { id: c.id, revision: c.revision, members: c.members.length, ...(i.dryRun ? { dryRun: true } : {}) }
        },
    },
    cluster_get: {
        description: "Read a cluster (latest revision unless given) with its members.",
        input: z.object({ id: z.string().min(1).max(48), revision: z.number().int().positive().optional() }),
        mcp: true,
        browser: true,
        run: (i: { id: string; revision?: number }) => ({ cluster: getCluster(i.id, i.revision), revisions: clusterRevisions(i.id) }),
    },
    cluster_list: {
        description: "List clusters with latest revision and member count.",
        input: z.object({}),
        mcp: true,
        browser: true,
        run: () => ({ clusters: listClusters() }),
    },
    runtime_export: {
        description:
            "Write a self-contained Three.js runtime package (forma.json, GLB per asset revision and LOD, forma-runtime.js) to output/runtime-<time>/. " +
            "Games then call forma.spawn(nameOrAlias, position). Clusters pull in their member assets.",
        input: z.object({
            assets: z.array(ref).max(200).optional().describe("Preset kinds, UUIDs or aliases, optionally @revision or @approved"),
            clusters: z.array(ref).max(64).optional().describe("Cluster IDs, optionally @revision"),
            tags: z.array(z.string().max(32)).max(4).optional().describe("Also export every asset with all these tags"),
            lods: z.array(z.number().int().min(0).max(2)).min(1).max(3).optional(),
            lod: z
                .object({ near: z.number().positive().optional(), far: z.number().positive().optional(), cutoff: z.number().positive().optional() })
                .optional(),
            dir: z
                .string()
                .regex(/^[A-Za-z0-9_-]{1,64}$/)
                .optional()
                .describe("Folder name below output/"),
            prune: z.boolean().optional().describe("Delete files an earlier export wrote into dir that this one no longer needs"),
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run: async (i: {
            prune?: boolean
            assets?: string[]
            clusters?: string[]
            tags?: string[]
            lods?: number[]
            lod?: { near?: number; far?: number; cutoff?: number }
            dir?: string
            dryRun?: boolean
        }) => {
            const dir = path.join(outDir(), i.dir ?? "runtime-" + stamp())
            const assets = [...(i.assets ?? []), ...(i.tags?.length ? idsByTags(i.tags) : [])]
            const { manifest, files, report } = await writeRuntimePackage(dir, { ...i, assets }, i.dryRun)
            return {
                dir: dir.replaceAll("\\", "/"),
                assets: Object.keys(manifest.assets).length,
                clusters: Object.keys(manifest.clusters).length,
                names: Object.keys(manifest.names).filter((n) => !/^[0-9a-f-]{36}(@\d+)?$/.test(n)),
                files: files.length,
                changes: counts(report),
                ...(i.dryRun ? { dryRun: true } : {}),
            }
        },
    },
    runtime_track_pack: {
        description:
            "Export the assets of racing tracks from the mapping registry as one runtime package: shared GLBs, forma.json with a track index " +
            "and one track-<name>.json per track, deterministic. production pins approved revisions (errors otherwise). Incremental: " +
            "unchanged GLBs are skipped; obsolete files are reported and deleted only with prune.",
        input: z.object({
            tracks: z.array(z.string().max(48)).min(1).max(32),
            production: z.boolean().optional(),
            statuses: z
                .array(z.enum(["imported", "reviewed", "approved", "integrated", "verified"]))
                .max(5)
                .optional()
                .describe("Only mappings with these statuses"),
            lods: z.array(z.number().int().min(0).max(2)).min(1).max(3).optional(),
            dir: z
                .string()
                .regex(/^[A-Za-z0-9_-]{1,64}$/)
                .optional()
                .describe("Folder below output/, default tracks"),
            prune: z.boolean().optional(),
            dryRun: z.boolean().optional(),
            detail: z.boolean().optional().describe("List changed and obsolete files"),
        }),
        mcp: true,
        browser: true,
        run: async (i: {
            tracks: string[]
            production?: boolean
            statuses?: never[]
            lods?: number[]
            dir?: string
            prune?: boolean
            dryRun?: boolean
            detail?: boolean
        }) => {
            const plan = trackPackPlan({ tracks: i.tracks, production: i.production, statuses: i.statuses })
            if (plan.errors.length)
                throw new FormaError("INVALID", plan.errors.length + " mapping(s) cannot be packed" + (i.production ? " for production" : ""), {
                    errors: plan.errors.slice(0, 50),
                })
            if (!plan.assets.size) throw new FormaError("INVALID", "No mapped assets on " + i.tracks.join(", "), { skipped: plan.skipped.slice(0, 50) })
            const dir = path.join(outDir(), i.dir ?? "tracks")
            const t0 = performance.now()
            const { manifest, files, report } = await writePackage(dir, plan, { dryRun: i.dryRun, deterministic: true, lods: i.lods, prune: i.prune })
            return {
                dir: dir.replaceAll("\\", "/"),
                tracks: Object.fromEntries(
                    Object.entries(manifest.tracks ?? {}).map(([t, x]) => [
                        t,
                        { props: Object.keys(x.props).length, assets: x.assets.length, manifest: x.manifest },
                    ])
                ),
                assets: Object.keys(manifest.assets).length,
                files: files.length,
                changes: counts(report),
                ms: Math.round(performance.now() - t0),
                ...(plan.skipped.length ? { skipped: plan.skipped.length } : {}),
                ...(i.detail ? { report, skippedMappings: plan.skipped } : {}),
                ...(i.dryRun ? { dryRun: true } : {}),
            }
        },
    },
}
