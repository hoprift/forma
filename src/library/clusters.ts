/**
 * Prop clusters: reusable groups of existing props with relative transforms.
 *
 * Storage: <library>/clusters/<cluster-id>.<revision>.json. Revisions are immutable (flag wx), like asset revisions.
 * Members reference assets ({asset, mode, revision?} as in scenes) instead of copying geometry, so a cluster costs a
 * few hundred bytes and follows its assets according to the reference mode. Cluster IDs share the alias namespace:
 * spawn("plaza-corner") and spawn("sole-scooter") resolve through the same names.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import { libraryDir, list } from "../../library"
import { kinds } from "../../catalog"
import { aliasSchema, aliasProblem } from "../core/alias"
import { FormaError } from "../core/errors"
import { assetRef } from "../scenes/schema"
import { aliasOf, readMeta, setReservedNames } from "./store"
import { resolveRef } from "../agents/refs"

const vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()])
export const clusterMember = z.object({
    ref: assetRef,
    name: z.string().trim().max(48).optional(),
    position: vec3.default([0, 0, 0]),
    /** Euler XYZ in radians. */
    rotation: vec3.default([0, 0, 0]),
    scale: z.tuple([z.number().min(0.001).max(1000), z.number().min(0.001).max(1000), z.number().min(0.001).max(1000)]).default([1, 1, 1]),
})
export const clusterSchema = z.object({
    format: z.literal("forma.cluster").default("forma.cluster"),
    version: z.literal(1).default(1),
    id: aliasSchema,
    revision: z.number().int().positive(),
    name: z.string().trim().min(1).max(64),
    description: z.string().max(500).optional(),
    members: z.array(clusterMember).min(1).max(256),
    savedAt: z.string().optional(),
})
export type Cluster = z.infer<typeof clusterSchema>
export type ClusterMember = z.infer<typeof clusterMember>

const dir = () => path.join(libraryDir(), "clusters")
const FILE = /^([a-z][a-z0-9-]*)\.(\d+)\.json$/
function files() {
    try {
        return fs
            .readdirSync(dir())
            .map((f) => FILE.exec(f))
            .filter((m): m is RegExpExecArray => !!m)
    } catch {
        return []
    }
}
/** Cluster IDs in use (for the shared alias namespace). */
export const clusterIds = () => new Set(files().map((m) => m[1]))
setReservedNames(clusterIds)

export function clusterRevisions(id: string) {
    return files()
        .filter((m) => m[1] === id)
        .map((m) => Number(m[2]))
        .sort((a, b) => a - b)
}
export function getCluster(id: string, revision?: number): Cluster {
    const revs = clusterRevisions(id)
    if (!revs.length) throw new FormaError("NOT_FOUND", "Unknown cluster " + id + ". Use cluster_list.")
    const rev = revision ?? revs[revs.length - 1]
    if (!revs.includes(rev)) throw new FormaError("NOT_FOUND", "Cluster " + id + " has no revision " + rev)
    return clusterSchema.parse(JSON.parse(fs.readFileSync(path.join(dir(), id + "." + rev + ".json"), "utf8")))
}
export function listClusters() {
    return [...clusterIds()].sort().map((id) => {
        const c = getCluster(id)
        return { id, revision: c.revision, name: c.name, members: c.members.length }
    })
}

/** Reference string for resolveRef(). */
export const memberRef = (m: ClusterMember) => m.ref.asset + (m.ref.mode === "pinned" ? "@" + m.ref.revision : m.ref.mode === "approved" ? "@approved" : "")

/**
 * Save a cluster as a new revision. expectedRevision is the revision the edit is based on (0 for a new cluster);
 * a different latest revision is a CONFLICT. Member references must resolve (presets, UUIDs; aliases are expanded
 * to UUIDs before this point by ops.call).
 */
export function saveCluster(input: { id: string; name?: string; description?: string; members: unknown[] }, expectedRevision: number, dryRun = false): Cluster {
    const problem = aliasProblem(input.id, kinds)
    if (problem) throw new FormaError("INVALID", problem, { field: "id" })
    const owner = aliasOf(input.id)
    if (owner) throw new FormaError("CONFLICT", 'Name "' + input.id + '" is already the alias of asset ' + owner)
    const revs = clusterRevisions(input.id)
    const latest = revs[revs.length - 1] ?? 0
    if (latest !== expectedRevision)
        throw new FormaError("CONFLICT", "Cluster " + input.id + " is at revision " + latest + ", expected " + expectedRevision, { current: latest })
    const cluster = clusterSchema.parse({
        id: input.id,
        revision: latest + 1,
        name: input.name ?? (latest ? getCluster(input.id).name : input.id),
        description: input.description,
        members: input.members,
        savedAt: new Date().toISOString(),
    })
    const entries = list()
    const missing: string[] = []
    for (const m of cluster.members) {
        if (m.ref.mode === "pinned" && !m.ref.revision) throw new FormaError("INVALID", "Pinned member " + m.ref.asset + " needs a revision")
        try {
            resolveRef(memberRef(m), entries, (id) => readMeta(id).approvedRevision)
        } catch (e) {
            missing.push((e as Error).message)
        }
    }
    if (missing.length) throw new FormaError("NOT_FOUND", "Cluster members do not resolve: " + missing.join("; "), { missing })
    if (!dryRun) {
        fs.mkdirSync(dir(), { recursive: true })
        fs.writeFileSync(path.join(dir(), cluster.id + "." + cluster.revision + ".json"), JSON.stringify(cluster, null, 2), { flag: "wx" })
    }
    return cluster
}
