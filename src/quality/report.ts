/**
 * Quality report rendering (JSON is the data itself, HTML is a readable, self-contained page).
 * Works in Node and in the browser. Only measured values from auditAsset are printed.
 */
import type { Finding } from "./checks"

export type QualityReport = {
    format: string
    version: number
    assetId: string
    revision: number | null
    name: string
    source: string
    checkedAt: string
    assetType: string
    dimensions?: number[]
    lods: { triangles: number; vertices: number; size: number[]; reduction: number; geometryBytes: number }[]
    budget: { triangles: number[]; drawCalls: number; materials: number }
    usage: { lod: number; triangles: number; budget: number; ratio: number; within: boolean }[]
    summary: { errors: number; warnings: number; info: number; passed: number; status: string }
    findings: Finding[]
    roundTrip?: { ok: boolean; bytes: number; triangles: number; expected: number; sizeDelta: number; error?: string }
    manualReview: { revision: number; verdict: string; note?: string; at: string } | null
    approvedRevision: number | null
}
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)
const colors: Record<string, string> = { error: "#ff6b5e", warning: "#f5c04e", info: "#7fb2ff", passed: "#8fd16a" }

/** Self-contained HTML report. images: label → PNG data URL (optional). */
export function qualityReportHtml(r: QualityReport, images?: Record<string, string>) {
    const rows = (list: Finding[]) =>
        list
            .map(
                (f) =>
                    `<tr><td><b style="color:${colors[f.severity]}">${esc(f.severity)}</b></td><td>${esc(f.title)}${f.heuristic ? ' <i title="Heuristic check">heuristic</i>' : ""}</td><td>${esc(f.detail)}</td><td>${esc((f.parts ?? []).slice(0, 12).join(", "))}</td></tr>`
            )
            .join("")
    const order = ["error", "warning", "info", "passed"]
    const sorted = [...r.findings].sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity))
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Quality report · ${esc(r.name)}</title>
<style>
body{font:14px/1.5 Inter,system-ui,sans-serif;background:#16181c;color:#e6e9ee;margin:0;padding:32px;max-width:1100px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:28px 0 8px;color:#bbf572}
code,td.n{font-family:"IBM Plex Mono",ui-monospace,monospace}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #2c3037;padding:6px 8px;text-align:left;vertical-align:top}
th{color:#9aa1ad;font-weight:500}i{color:#9aa1ad;font-size:12px}
.meta{color:#9aa1ad}.badge{display:inline-block;padding:2px 8px;border-radius:4px;background:#25282f;margin-right:6px}
.imgs{display:flex;gap:8px;flex-wrap:wrap}.imgs figure{margin:0;background:#20232a;border-radius:6px;padding:6px}.imgs img{width:200px;height:200px;display:block}
figcaption{font-size:12px;color:#9aa1ad;text-align:center}
</style></head><body>
<h1>${esc(r.name)}</h1>
<div class="meta">Asset <code>${esc(r.assetId)}</code> · revision ${esc(r.revision ?? "preset")} · ${esc(r.source)} · ${esc(r.assetType)} · checked ${esc(r.checkedAt)}</div>
<p><span class="badge" style="color:${colors[r.summary.status] ?? "#fff"}">${esc(r.summary.status)}</span>
<span class="badge">${r.summary.errors} errors</span><span class="badge">${r.summary.warnings} warnings</span><span class="badge">${r.summary.info} info</span><span class="badge">${r.summary.passed} passed</span></p>
<h2>Technical quality (measured)</h2>
<table><tr><th>LOD</th><th>Triangles</th><th>Vertices</th><th>Reduction</th><th>Budget</th><th>Use</th><th>Size (m)</th></tr>
${r.lods
    .map(
        (l, i) =>
            `<tr><td>${i}</td><td class="n">${l.triangles}</td><td class="n">${l.vertices}</td><td class="n">${Math.round(l.reduction * 100)} %</td><td class="n">${r.usage[i]?.budget ?? "–"}</td><td class="n" style="color:${r.usage[i]?.within === false ? colors.warning : colors.passed}">${r.usage[i] ? Math.round(r.usage[i].ratio * 100) + " %" : "–"}</td><td class="n">${l.size.join(" × ")}</td></tr>`
    )
    .join("")}
</table>
<p class="meta">GLB round trip: ${r.roundTrip ? (r.roundTrip.ok ? "passed" : "failed") + " · " + r.roundTrip.triangles + "/" + r.roundTrip.expected + " triangles · " + (r.roundTrip.bytes / 1024).toFixed(1) + " KiB" : "not run"}</p>
<h2>Checks</h2>
<table><tr><th>Result</th><th>Check</th><th>Detail</th><th>Parts</th></tr>${rows(sorted)}</table>
<h2>Manual visual approval</h2>
<p>${r.manualReview ? esc(r.manualReview.verdict) + " for revision " + esc(r.manualReview.revision) + " on " + esc(r.manualReview.at) + (r.manualReview.note ? " · " + esc(r.manualReview.note) : "") : "No manual visual review recorded."} Approved revision: ${esc(r.approvedRevision ?? "none")}. Technical checks do not replace the visual review required by AGENTS.md.</p>
${images && Object.keys(images).length ? `<h2>Previews</h2><div class="imgs">${Object.entries(images).map(([k, v]) => `<figure><img alt="${esc(k)}" src="${v}"><figcaption>${esc(k)}</figcaption></figure>`).join("")}</div>` : ""}
</body></html>`
}
