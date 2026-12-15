/**
 * Migration validation: is a track ready to replace its procedural props with Forma assets?
 *
 * Problems per mapping (severity error blocks production, warning needs a look):
 *   unresolved        no target asset or cluster                                   error
 *   missing-reference target UUID or cluster not in the library                     error
 *   invalid-revision  pinned revision does not exist                                error
 *   duplicate-alias   two assets claim the same alias (hand-edited metadata)         error
 *   not-approved      target has no approved revision (production packs need one)    error
 *   missing-glb       a runtime package was given and lacks the asset or a file      error
 *   stale-alias       alias snapshot in the mapping differs from the asset's alias   warning
 *   low-confidence    imported match not reviewed                                    warning
 *   unclassified      no static/animated/interactive/collision class                 warning
 * Mappings with status legacy-removed are done and only counted.
 * A track is ready when it has mappings, no errors, every active mapping is approved, integrated or verified and none
 * has low confidence. Imported candidates therefore never make a track ready on their own.
 */
import fs from "node:fs"
import path from "node:path"
import { list } from "../../library"
import { listMeta } from "../library/store"
import { clusterIds, clusterRevisions, getCluster, memberRef } from "../library/clusters"
import { readMappings, MAPPING_STATUSES, type Mapping } from "./mappings"

export type Problem = { mapping: string; key: string; code: string; severity: "error" | "warning"; detail: string }

export function mappingProblems(ms: Mapping[], opts: { packageDir?: string; production?: boolean } = {}) {
    const entries = list()
    const revs = new Map<string, Set<number>>()
    for (const e of entries) (revs.get(e.id) ?? revs.set(e.id, new Set()).get(e.id)!).add(e.revision)
    const metas = listMeta(entries)
    const aliasOwners = new Map<string, string[]>()
    for (const m of Object.values(metas)) if (m.alias) aliasOwners.set(m.alias, [...(aliasOwners.get(m.alias) ?? []), m.id])
    const clusters = clusterIds()
    let manifest: { assets: Record<string, { id: string; revision?: number; lods: string[] }>; clusters?: Record<string, unknown> } | undefined
    if (opts.packageDir) {
        try {
            manifest = JSON.parse(fs.readFileSync(path.join(opts.packageDir, "forma.json"), "utf8"))
        } catch {
            manifest = { assets: {} }
        }
    }
    const fileExists = new Map<string, boolean>()
    const has = (f: string) => {
        if (!fileExists.has(f)) fileExists.set(f, fs.existsSync(path.join(opts.packageDir!, f)))
        return fileExists.get(f)!
    }
    const out: Problem[] = []
    for (const m of ms) {
        if (m.status === "legacy-removed") continue
        const add = (code: string, severity: Problem["severity"], detail: string) => out.push({ mapping: m.id, key: m.key, code, severity, detail })
        const targets: { id: string; revision?: number }[] = []
        if (!m.asset && !m.cluster) add("unresolved", "error", "No target asset or cluster")
        if (m.asset) {
            if (!revs.has(m.asset)) add("missing-reference", "error", "Asset " + m.asset + " is not in the library")
            else {
                if (m.revision && !revs.get(m.asset)!.has(m.revision)) add("invalid-revision", "error", "Asset has no revision " + m.revision)
                targets.push({ id: m.asset, revision: m.revision })
                const alias = metas[m.asset]?.alias
                if (alias && (aliasOwners.get(alias)?.length ?? 0) > 1)
                    add("duplicate-alias", "error", 'Alias "' + alias + '" is claimed by ' + aliasOwners.get(alias)!.join(", "))
                if (m.alias && m.alias !== alias) add("stale-alias", "warning", "Mapping says " + m.alias + ", asset alias is " + (alias ?? "none"))
            }
        }
        if (m.cluster) {
            if (!clusters.has(m.cluster)) add("missing-reference", "error", "Cluster " + m.cluster + " does not exist")
            else {
                const c = getCluster(m.cluster, m.revision && clusterRevisions(m.cluster).includes(m.revision) ? m.revision : undefined)
                for (const mem of c.members) {
                    const [id] = memberRef(mem).split("@")
                    if (revs.has(id)) targets.push({ id, revision: mem.ref.mode === "pinned" ? mem.ref.revision : undefined })
                    else if (!/^[a-z]+$/.test(id)) add("missing-reference", "error", "Cluster member " + id + " is not in the library")
                }
            }
        }
        if (opts.production)
            for (const t of targets) if (!metas[t.id]?.approvedRevision) add("not-approved", "error", "Asset " + t.id + " has no approved revision")
        if (manifest)
            for (const t of targets) {
                const rev = opts.production ? metas[t.id]?.approvedRevision : t.revision
                const found = Object.values(manifest.assets).find((a) => a.id === t.id && (!rev || a.revision === rev))
                if (!found) add("missing-glb", "error", "Package has no files for " + t.id + (rev ? "@" + rev : ""))
                else for (const f of found.lods) if (!has(f)) add("missing-glb", "error", "Missing file " + f)
            }
        if (m.confidence === "low" && m.status === "imported") add("low-confidence", "warning", m.notes ?? "Imported match needs review")
        if (!m.classes.length) add("unclassified", "warning", "No class (static, animated, interactive, collision)")
    }
    return out
}

export function readiness(opts: { track?: string; packageDir?: string; production?: boolean } = {}) {
    const all = readMappings().mappings
    const tracks = [...new Set(all.map((m) => m.track ?? "(no track)"))].sort()
    const problems = mappingProblems(all, opts)
    const byMapping = new Map<string, Problem[]>()
    for (const p of problems) byMapping.set(p.mapping, [...(byMapping.get(p.mapping) ?? []), p])
    const report = tracks
        .filter((t) => !opts.track || t === opts.track)
        .map((track) => {
            const ms = all.filter((m) => (m.track ?? "(no track)") === track)
            const active = ms.filter((m) => m.status !== "legacy-removed")
            const ps = active.flatMap((m) => byMapping.get(m.id) ?? [])
            const errors = ps.filter((p) => p.severity === "error")
            const status = Object.fromEntries(MAPPING_STATUSES.map((s) => [s, ms.filter((m) => m.status === s).length]).filter(([, n]) => n))
            const resolved = active.filter((m) => (m.asset || m.cluster) && !(byMapping.get(m.id) ?? []).some((p) => p.code === "missing-reference")).length
            const codes: Record<string, number> = {}
            for (const p of ps) codes[p.code] = (codes[p.code] ?? 0) + 1
            return {
                track,
                mappings: ms.length,
                status,
                coverage: active.length ? +(resolved / active.length).toFixed(3) : 1,
                verified: ms.filter((m) => m.status === "verified" || m.status === "legacy-removed").length,
                errors: errors.length,
                warnings: ps.length - errors.length,
                problems: codes,
                // Mappings that still need a human decision before the game may use them.
                pendingReview: active.filter((m) => m.status === "imported" || m.status === "reviewed").length,
                lowConfidence: active.filter((m) => m.confidence === "low").length,
                // Ready = something to migrate, no errors, every mapping approved or further, no low-confidence match.
                ready:
                    active.length > 0 &&
                    errors.length === 0 &&
                    active.every((m) => ["approved", "integrated", "verified"].includes(m.status) && m.confidence !== "low"),
            }
        })
    return {
        production: !!opts.production,
        packageDir: opts.packageDir,
        tracks: report,
        problems: opts.track ? problems.filter((p) => all.find((m) => m.id === p.mapping)?.track === opts.track) : problems,
    }
}
