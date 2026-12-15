/**
 * Library preparation for the racing game: alias backfill, mapping registry, import of the Racing-*.md notes,
 * migration readiness. Nothing here changes asset revisions or the racing game.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import type { Op } from "./ops"
import { backfillPlan, applyBackfill } from "../library/backfill"
import { readMappings, saveMappings, removeMappings, toCsv, MAPPING_STATUSES, MAPPING_CLASSES, CONFIDENCE, type Mapping } from "../racing/mappings"
import { importCandidates } from "../racing/import"
import { readiness, mappingProblems } from "../racing/readiness"
import { paginate } from "./shape"
import { FormaError } from "../core/errors"

const outDir = () => process.env.FORMA_OUTPUT ?? "output"
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-")
const fileName = z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/)
    .optional()
function writeOut(name: string, data: string) {
    fs.mkdirSync(outDir(), { recursive: true })
    const file = path.join(outDir(), name)
    fs.writeFileSync(file, data)
    return file.replaceAll("\\", "/")
}
type Filter = { track?: string; status?: string; source?: string; confidence?: string; missing?: boolean; asset?: string; query?: string }
function filterMappings(ms: Mapping[], f: Filter) {
    const problems = f.missing
        ? new Set(
              mappingProblems(ms)
                  .filter((p) => p.code === "unresolved" || p.code === "missing-reference")
                  .map((p) => p.mapping)
          )
        : undefined
    const q = f.query?.toLowerCase()
    return ms.filter(
        (m) =>
            (!f.track || (f.track === "(no track)" ? !m.track : m.track === f.track)) &&
            (!f.status || m.status === f.status) &&
            (!f.source || m.sourceFile === f.source || m.sourceFile.startsWith(f.source)) &&
            (!f.confidence || m.confidence === f.confidence) &&
            (!f.asset || m.asset === f.asset) &&
            (!problems || problems.has(m.id)) &&
            (!q || [m.key, m.sourceFile, m.sourceFunction ?? "", m.alias ?? "", m.notes ?? ""].join(" ").toLowerCase().includes(q))
    )
}
const filterShape = {
    track: z.string().max(48).optional(),
    status: z.enum(MAPPING_STATUSES).optional(),
    source: z.string().max(160).optional().describe("Source file or folder prefix"),
    confidence: z.enum(CONFIDENCE).optional(),
    missing: z.boolean().optional().describe("Only unresolved or missing targets"),
    asset: z.string().max(64).optional(),
    query: z.string().max(80).optional(),
}

export const racingOps: Record<string, Op> = {
    assets_alias_backfill: {
        description:
            "Propose aliases for assets without one (from the name, collisions numbered deterministically, manual aliases kept). " +
            "Dry run by default; apply=true with the planHash of the reviewed dry run writes metadata only (no new revisions).",
        input: z.object({
            ids: z.array(z.string().uuid()).max(2000).optional().describe("Limit to these assets"),
            apply: z.boolean().optional(),
            planHash: z.string().max(32).optional(),
            report: fileName.describe("Also write the full plan as JSON file to output/"),
            page: z.number().int().min(1).optional(),
            limit: z.number().int().min(1).max(500).optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: { ids?: string[]; apply?: boolean; planHash?: string; report?: string; page?: number; limit?: number }) => {
            if (i.apply) {
                if (!i.planHash) throw new FormaError("INVALID", "apply needs the planHash of a dry run")
                return applyBackfill(i.planHash, i.ids)
            }
            const plan = backfillPlan(i.ids)
            const file = i.report ? writeOut(i.report + ".json", JSON.stringify(plan, null, 2)) : undefined
            const { total: _total, ...page } = paginate(
                plan.items.map((x) => [x.id, x.alias, ...(x.numbered ? ["numbered"] : [])]),
                i.page,
                i.limit ?? 50
            )
            return {
                total: plan.total,
                kept: plan.existing,
                proposed: plan.items.length,
                numbered: plan.items.filter((x) => x.numbered).length,
                planHash: plan.planHash,
                ...page,
                ...(file ? { file } : {}),
                dryRun: true,
            }
        },
    },
    racing_mappings: {
        description:
            "Racing mapping registry: filter mappings and coverage counts. report=json|csv writes a machine-readable report " +
            "to output/ (inline=true returns its text instead).",
        input: z.object({
            ...filterShape,
            report: z.enum(["json", "csv"]).optional(),
            inline: z.boolean().optional(),
            file: fileName,
            page: z.number().int().min(1).optional(),
            limit: z.number().int().min(1).max(5000).optional().describe("Default 50"),
        }),
        mcp: true,
        browser: true,
        run: (i: Filter & { report?: "json" | "csv"; inline?: boolean; file?: string; page?: number; limit?: number }) => {
            const data = readMappings()
            const rows = filterMappings(data.mappings, i)
            const problems = mappingProblems(rows)
            const byId = new Map<string, string[]>()
            for (const p of problems) byId.set(p.mapping, [...(byId.get(p.mapping) ?? []), p.code])
            const count = (f: (m: Mapping) => string) => rows.reduce((o, m) => ((o[f(m)] = (o[f(m)] ?? 0) + 1), o), {} as Record<string, number>)
            const stats = {
                total: rows.length,
                resolved: rows.filter((m) => m.asset || m.cluster).length,
                byStatus: count((m) => m.status),
                byConfidence: count((m) => m.confidence),
                byTrack: count((m) => m.track ?? "(no track)"),
            }
            if (i.report) {
                const enriched = rows.map((m) => ({ ...m, problems: byId.get(m.id) ?? [] }))
                const text =
                    i.report === "csv"
                        ? toCsv(enriched)
                        : JSON.stringify(
                              { format: "forma.racing-report", version: 1, createdAt: new Date().toISOString(), filter: i, stats, mappings: enriched },
                              null,
                              2
                          )
                if (i.inline) return { stats, report: i.report, text }
                return { stats, file: writeOut((i.file ?? "racing-mappings-" + stamp()) + "." + i.report, text) }
            }
            const page = paginate(
                rows.map((m) => ({ ...m, problems: byId.get(m.id) ?? [] })),
                i.page,
                i.limit ?? 50
            )
            return { etag: data.etag, stats, ...page }
        },
    },
    racing_mapping_save: {
        description:
            "Create or patch racing mappings (by id, or key+track). Fields: key, sourceFile, sourceFunction, track, asset (UUID/alias), cluster, " +
            "revision, transform {position, rotation, scale}, classes, status, confidence, notes. null clears. Low-confidence " +
            "mappings cannot be verified. All-or-nothing. remove=[ids] deletes mistaken entries.",
        input: z.object({
            items: z.array(z.record(z.string(), z.unknown())).max(500).optional(),
            remove: z.array(z.string().max(32)).max(500).optional(),
            expectedEtag: z.number().int().nonnegative().optional(),
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        refs: ["items.*.asset"],
        run: (i: { items?: Record<string, unknown>[]; remove?: string[]; expectedEtag?: number; dryRun?: boolean }) => {
            if (!i.items?.length && !i.remove?.length) throw new FormaError("INVALID", "Give items or remove")
            if (i.items?.length && i.remove?.length) throw new FormaError("INVALID", "Save and remove in separate calls")
            if (i.remove?.length) return removeMappings(i.remove, i.expectedEtag, i.dryRun)
            const r = saveMappings(i.items!, i.expectedEtag, i.dryRun)
            return { saved: r.saved.map((m) => [m.id, m.key, m.track ?? null, m.status]), etag: r.etag, ...(i.dryRun ? { dryRun: true } : {}) }
        },
    },
    racing_import: {
        description:
            "Read the library's Racing-*.md notes as mapping candidates (status imported, confidence high/medium/low by what can be checked; " +
            "never verified). Dry run by default; apply=true adds new candidates and never overwrites existing mappings.",
        input: z.object({
            apply: z.boolean().optional(),
            expectedEtag: z.number().int().nonnegative().optional(),
            detail: z.boolean().optional().describe("List candidates"),
        }),
        mcp: true,
        browser: true,
        run: (i: { apply?: boolean; expectedEtag?: number; detail?: boolean }) => {
            const r = importCandidates()
            const conf = (list: typeof r.candidates) => list.reduce((o, c) => ((o[c.confidence] = (o[c.confidence] ?? 0) + 1), o), {} as Record<string, number>)
            const summary = {
                rows: r.rows,
                candidates: r.candidates.length,
                new: r.fresh.length,
                existing: r.candidates.length - r.fresh.length,
                confidence: conf(r.candidates),
                missingAssets: r.candidates.filter((c) => !c.exists).length,
                noTrack: r.candidates.filter((c) => !c.track).length,
                racingFolder: r.racingFolder,
                problems: r.problems.slice(0, 20),
            }
            if (!i.apply) return { ...summary, dryRun: true, ...(i.detail ? { items: r.fresh.map(({ exists: _e, ...c }) => c) } : {}) }
            if (!r.fresh.length) return { ...summary, added: 0 }
            const saved = saveMappings(
                r.fresh.map(({ exists: _e, id: _id, ...c }) => c),
                i.expectedEtag
            )
            return { ...summary, added: saved.saved.length, etag: saved.etag }
        },
    },
    racing_readiness: {
        description:
            "Migration readiness per track: coverage, statuses, missing references, invalid revisions, duplicate aliases, missing approvals " +
            "(production=true), missing GLBs (package=<folder below output/>). report=md|json writes a report file.",
        input: z.object({
            track: z.string().max(48).optional(),
            production: z.boolean().optional(),
            package: z
                .string()
                .regex(/^[A-Za-z0-9_-]{1,64}$/)
                .optional(),
            report: z.enum(["md", "json"]).optional(),
            file: fileName,
            detail: z.boolean().optional().describe("List every problem"),
        }),
        mcp: true,
        browser: true,
        run: (i: { track?: string; production?: boolean; package?: string; report?: "md" | "json"; file?: string; detail?: boolean }) => {
            const r = readiness({ track: i.track, production: i.production, packageDir: i.package ? path.join(outDir(), i.package) : undefined })
            let file: string | undefined
            if (i.report) {
                const name = (i.file ?? "readiness-" + stamp()) + "." + i.report
                file = writeOut(
                    name,
                    i.report === "json"
                        ? JSON.stringify({ format: "forma.readiness", version: 1, createdAt: new Date().toISOString(), ...r }, null, 2)
                        : readinessMarkdown(r)
                )
            }
            const totals = {
                tracks: r.tracks.length,
                ready: r.tracks.filter((t) => t.ready).length,
                mappings: r.tracks.reduce((n, t) => n + t.mappings, 0),
                errors: r.tracks.reduce((n, t) => n + t.errors, 0),
                warnings: r.tracks.reduce((n, t) => n + t.warnings, 0),
            }
            return {
                ...totals,
                tracks: r.tracks.map((t) =>
                    i.detail
                        ? t
                        : {
                              track: t.track,
                              mappings: t.mappings,
                              coverage: t.coverage,
                              pending: t.pendingReview,
                              errors: t.errors,
                              warnings: t.warnings,
                              ready: t.ready,
                          }
                ),
                ...(i.detail ? { problems: r.problems } : {}),
                ...(file ? { file } : {}),
            }
        },
    },
}

export function readinessMarkdown(r: ReturnType<typeof readiness>) {
    const lines = [
        "# Migration readiness" + (r.production ? " (production)" : ""),
        "",
        "Generated " + new Date().toISOString().slice(0, 10) + (r.packageDir ? ", package " + r.packageDir : "") + ".",
        "",
        "Coverage: share of active mappings with an existing target. Ready: no errors, every mapping approved or further, no low-confidence match.",
        "",
        "| Track | Mappings | Coverage | Pending review | Low confidence | Verified | Errors | Warnings | Ready | Problems |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |",
        ...r.tracks.map(
            (t) =>
                "| " +
                [
                    t.track,
                    t.mappings,
                    Math.round(t.coverage * 100) + " %",
                    t.pendingReview,
                    t.lowConfidence,
                    t.verified,
                    t.errors,
                    t.warnings,
                    t.ready ? "yes" : "no",
                    Object.entries(t.problems)
                        .map(([k, n]) => k + " " + n)
                        .join(", "),
                ].join(" | ") +
                " |"
        ),
        "",
    ]
    const errors = r.problems.filter((p) => p.severity === "error")
    if (errors.length) {
        lines.push("## Errors", "", "| Mapping | Code | Detail |", "| --- | --- | --- |")
        for (const p of errors.slice(0, 500)) lines.push("| " + p.key + " | " + p.code + " | " + p.detail.replaceAll("|", "/") + " |")
        if (errors.length > 500) lines.push("", "… " + (errors.length - 500) + " more in the JSON report.")
        lines.push("")
    }
    return lines.join("\n")
}
export { MAPPING_CLASSES }
