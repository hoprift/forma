/**
 * Builds the quality report JSON in the same shape as the assets_audit op (src/agents/ops.ts), but for the active
 * editor asset, which may contain unsaved edits. Every value comes from auditAsset or the stored metadata.
 */
import type { Asset, Entry } from "../../catalog"
import type { AssetMeta } from "../core/meta"
import type { AssetAudit } from "./audit"
import type { QualityReport } from "./report"

export type BrowserQualityReport = QualityReport & {
    /** True when the audited recipe differs from the saved revision (or preset). */
    unsavedEdits: boolean
}

export function buildQualityReport(input: {
    audit: AssetAudit
    asset: Asset
    entry?: Entry
    meta?: AssetMeta
    unsaved: boolean
    checkedAt: string
}): BrowserQualityReport {
    const { audit, asset, entry, meta } = input
    return {
        format: "forma.quality-report",
        version: 1,
        assetId: entry?.id ?? asset.kind,
        revision: entry?.revision ?? null,
        name: asset.name,
        source: meta?.source ?? (entry ? "Forma library" : "Forma preset"),
        checkedAt: input.checkedAt,
        assetType: audit.assetType,
        dimensions: audit.lods[0]?.size,
        lods: audit.lods,
        budget: audit.budget,
        usage: audit.usage,
        summary: audit.summary,
        findings: audit.findings,
        roundTrip: audit.roundTrip,
        manualReview: meta?.visualReview ?? null,
        approvedRevision: meta?.approvedRevision ?? null,
        unsavedEdits: input.unsaved,
    }
}

/** File name stem used for report exports. */
export function reportName(name: string, checkedAt: string) {
    return "report-" + name.replace(/[^\w-]+/g, "_") + "-" + checkedAt.replace(/[:.]/g, "-").slice(0, 19)
}
