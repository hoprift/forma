/**
 * Racing mapping registry: which library asset replaces which procedural prop of the external racing game.
 *
 * Storage: <library>/racing/mappings.json, apart from the immutable asset recipes. One file with an etag for optimistic
 * concurrency (same scheme as collections.json). A mapping never changes an asset; it only points at one.
 *
 *   key           game prop key the game will spawn by (e.g. "rio-fruit-crate"); unique together with track
 *   sourceFile    file in the racing game that builds the procedural geometry today
 *   sourceFunction function, variant key or line range in that file
 *   track         racing track (Rio, Leipzig, ...). One asset may be mapped on several tracks.
 *   asset|cluster target (UUID or cluster ID); alias is a snapshot for readability, the UUID is authoritative
 *   revision      pinned asset revision (production packs use the approved revision)
 *   transform     correction from the library model frame to the game prop frame
 *   classes       static, animated, interactive, collision
 *   status        imported -> reviewed -> approved -> integrated -> verified, or legacy-removed
 *   confidence    high | medium | low. Low-confidence mappings can never be verified.
 */
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { z } from "zod"
import { libraryDir } from "../../library"
import { FormaError } from "../core/errors"

export const MAPPING_STATUSES = ["imported", "reviewed", "approved", "integrated", "verified", "legacy-removed"] as const
export const MAPPING_CLASSES = ["static", "animated", "interactive", "collision"] as const
export const CONFIDENCE = ["high", "medium", "low"] as const
export type MappingStatus = (typeof MAPPING_STATUSES)[number]

const vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()])
export const transformSchema = z.strictObject({
    position: vec3.default([0, 0, 0]),
    /** Euler XYZ in radians. */
    rotation: vec3.default([0, 0, 0]),
    scale: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]).default([1, 1, 1]),
})
export const mappingSchema = z.strictObject({
    id: z.string().regex(/^m-[a-z0-9]{6,24}$/),
    key: z.string().regex(/^[a-z0-9][a-z0-9._/-]{0,95}$/, "Prop key: lowercase letters, digits, . _ / -"),
    sourceFile: z.string().min(1).max(160),
    sourceFunction: z.string().max(160).optional(),
    sourceLines: z.tuple([z.number().int().positive(), z.number().int().positive()]).optional(),
    track: z.string().max(48).optional(),
    asset: z.string().uuid().optional(),
    cluster: z.string().max(48).optional(),
    alias: z.string().max(48).optional(),
    revision: z.number().int().positive().optional(),
    transform: transformSchema.optional(),
    classes: z.array(z.enum(MAPPING_CLASSES)).max(4).default([]),
    status: z.enum(MAPPING_STATUSES).default("imported"),
    confidence: z.enum(CONFIDENCE).default("low"),
    origin: z.string().max(160).optional(),
    notes: z.string().max(1000).optional(),
    updatedAt: z.string().optional(),
})
export type Mapping = z.infer<typeof mappingSchema>
export const mappingsFile = z.strictObject({
    format: z.literal("forma.racing-mappings").default("forma.racing-mappings"),
    version: z.literal(1).default(1),
    etag: z.number().int().nonnegative().default(0),
    mappings: z.array(mappingSchema).max(20000).default([]),
})
export type MappingsFile = z.infer<typeof mappingsFile>

const file = () => path.join(libraryDir(), "racing", "mappings.json")
export const mappingId = (key: string, track = "") =>
    "m-" +
    crypto
        .createHash("sha1")
        .update(key + "|" + track.toLowerCase())
        .digest("hex")
        .slice(0, 12)

export function readMappings(): MappingsFile {
    try {
        return mappingsFile.parse(JSON.parse(fs.readFileSync(file(), "utf8")))
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return mappingsFile.parse({})
        throw e
    }
}
function write(data: MappingsFile) {
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    const tmp = file() + "." + process.pid + "." + Date.now() + ".tmp"
    // Stable order: track, key. Keeps diffs of the registry small and exports deterministic.
    data.mappings.sort((a, b) => (a.track ?? "").localeCompare(b.track ?? "") || a.key.localeCompare(b.key))
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
    fs.renameSync(tmp, file())
}

/** Rules that hold for every stored mapping. Returns a problem or undefined. */
export function mappingProblem(m: Mapping): string | undefined {
    if (m.asset && m.cluster) return "Map to an asset or a cluster, not both"
    if (m.status === "verified") {
        if (m.confidence === "low") return "Low-confidence mappings cannot be verified. Review the match and raise confidence first."
        if (!m.asset && !m.cluster) return "A verified mapping needs a target asset or cluster"
        if (m.asset && !m.revision) return "A verified mapping needs a pinned revision"
    }
    if (["approved", "integrated", "verified"].includes(m.status) && !m.asset && !m.cluster) return "Status " + m.status + " needs a target"
    return undefined
}

export type MappingInput = Partial<Omit<Mapping, "id" | "updatedAt">> & { id?: string }
/**
 * Create or patch mappings. Items with a known id (or key+track) are patched (null clears a field), others are created
 * (key and sourceFile required). Validates everything first; writes all or nothing.
 */
export function saveMappings(items: (MappingInput & Record<string, unknown>)[], expectedEtag?: number, dryRun = false) {
    const data = readMappings()
    if (expectedEtag !== undefined && expectedEtag !== data.etag)
        throw new FormaError("CONFLICT", "Mappings changed (etag " + data.etag + ", expected " + expectedEtag + "). Reload and retry.", { etag: data.etag })
    const byId = new Map(data.mappings.map((m) => [m.id, m]))
    const errors: { index: number; error: string }[] = []
    const out: Mapping[] = []
    const now = new Date().toISOString()
    items.forEach((it, index) => {
        try {
            const id = it.id ?? (it.key ? mappingId(it.key, it.track ?? undefined) : undefined)
            const prev = id ? byId.get(id) : undefined
            if (it.id && !prev) throw new FormaError("NOT_FOUND", "Unknown mapping " + it.id)
            const merged: Record<string, unknown> = { ...(prev ?? {}), id: prev?.id ?? id, updatedAt: now }
            for (const [k, v] of Object.entries(it)) {
                if (k === "id" || v === undefined) continue
                if (v === null) delete merged[k]
                else merged[k] = v
            }
            if (prev && (merged.key !== prev.key || (merged.track ?? "") !== (prev.track ?? "")))
                merged.id = mappingId(String(merged.key), merged.track as string | undefined)
            const m = mappingSchema.parse(merged)
            const problem = mappingProblem(m)
            if (problem) throw new FormaError("INVALID", problem)
            if (m.id !== prev?.id && byId.has(m.id)) throw new FormaError("CONFLICT", "Mapping " + m.key + " on " + (m.track ?? "no track") + " exists already")
            if (prev && m.id !== prev.id) byId.delete(prev.id)
            byId.set(m.id, m)
            out.push(m)
        } catch (e) {
            const msg = e instanceof z.ZodError ? e.issues.map((x) => x.path.join(".") + ": " + x.message).join("; ") : (e as Error).message
            errors.push({ index, error: msg })
        }
    })
    if (errors.length)
        throw new FormaError("INVALID", errors.length + " mapping(s) invalid, nothing was written. First: " + errors[0].index + ": " + errors[0].error, {
            errors,
        })
    if (!dryRun) write({ ...data, etag: data.etag + 1, mappings: [...byId.values()] })
    return { saved: out, etag: dryRun ? data.etag : data.etag + 1, dryRun }
}

/** Remove mappings by id. Removing is for mistakes; legacy game geometry is tracked with status legacy-removed. */
export function removeMappings(ids: string[], expectedEtag?: number, dryRun = false) {
    const data = readMappings()
    if (expectedEtag !== undefined && expectedEtag !== data.etag)
        throw new FormaError("CONFLICT", "Mappings changed (etag " + data.etag + ")", { etag: data.etag })
    const missing = ids.filter((id) => !data.mappings.some((m) => m.id === id))
    if (missing.length) throw new FormaError("NOT_FOUND", "Unknown mapping(s) " + missing.join(", "))
    if (!dryRun) write({ ...data, etag: data.etag + 1, mappings: data.mappings.filter((m) => !ids.includes(m.id)) })
    return { removed: ids.length, etag: dryRun ? data.etag : data.etag + 1, dryRun }
}

/** CSV with a fixed column order (RFC 4180 quoting). */
export const CSV_COLUMNS = [
    "id",
    "key",
    "track",
    "sourceFile",
    "sourceFunction",
    "asset",
    "alias",
    "cluster",
    "revision",
    "classes",
    "status",
    "confidence",
    "origin",
    "problems",
] as const
export function toCsv(rows: Record<string, unknown>[]) {
    const cell = (v: unknown) => {
        const s = Array.isArray(v) ? v.join(" ") : v === undefined || v === null ? "" : String(v)
        return /[",\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s
    }
    return [CSV_COLUMNS.join(","), ...rows.map((r) => CSV_COLUMNS.map((c) => cell(r[c])).join(","))].join("\n") + "\n"
}
