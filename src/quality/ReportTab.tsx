/**
 * Quality report for the active asset (unsaved edits included). JSON and self-contained HTML, both built only from
 * auditAsset results, stored metadata and preview renders.
 */
import { useEffect, useMemo, useState } from "react"
import { FileJson, FileCode, RefreshCw } from "lucide-react"
import { preview } from "../../render"
import { qualityReportHtml } from "./report"
import { buildQualityReport, reportName } from "./reportData"
import { type AuditState, type TabContext, fmt, pct, sameRecipe } from "./shared"

const SHOTS = [
    ["Angle LOD 0", "angle", 0],
    ["Front", "front", 0],
    ["Side", "side", 0],
    ["Top", "top", 0],
    ["Angle LOD 1", "angle", 1],
    ["Angle LOD 2", "angle", 2],
] as const

export function ReportTab({ ws, state, fresh }: TabContext & { state: AuditState; fresh: boolean }) {
    const { asset, entry } = ws
    const [images, setImages] = useState<Record<string, string>>()
    const [imageError, setImageError] = useState("")

    // Preview renders through the shared thumbnail renderer of render.ts.
    useEffect(() => {
        setImages(undefined)
        setImageError("")
        const t = setTimeout(() => {
            try {
                const out: Record<string, string> = {}
                for (const [label, view, lod] of SHOTS) out[label] = preview(asset, view, 400, lod)
                setImages(out)
            } catch (e) {
                setImageError(String(e))
            }
        }, 60)
        return () => clearTimeout(t)
    }, [asset])

    const meta = entry ? ws.metaOf(entry.id) : undefined
    const report = useMemo(
        () =>
            state.audit && state.at
                ? buildQualityReport({ audit: state.audit, asset, entry, meta, unsaved: !entry ? false : !sameRecipe(asset, entry.asset), checkedAt: state.at })
                : undefined,
        [state.audit, state.at, asset, entry, meta]
    )
    const html = useMemo(() => (report ? qualityReportHtml(report, images) : ""), [report, images])
    const ready = !!report && fresh && !!images

    return (
        <>
            <div className="ql-overlays ql-docview">
                {html ? <iframe title="Report preview" sandbox="allow-same-origin" srcDoc={html} /> : <p className="ql-note">Waiting for the audit…</p>}
            </div>
            <div className="ql-tools">
                <button
                    className="ql-btn"
                    disabled={!ready}
                    onClick={() => {
                        const data = { ...report!, images: images }
                        ws.download(
                            new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
                            reportName(asset.name, report!.checkedAt) + ".json"
                        )
                    }}
                >
                    <FileJson />
                    Export JSON
                </button>
                <button
                    className="ql-btn"
                    disabled={!ready}
                    onClick={() => ws.download(new Blob([html], { type: "text/html" }), reportName(asset.name, report!.checkedAt) + ".html")}
                >
                    <FileCode />
                    Export HTML
                </button>
                {!fresh && (
                    <span className="ql-run">
                        <RefreshCw /> {state.running ? "Audit running for the latest edit…" : state.error ? "Audit failed: " + state.error : "Audit outdated"}
                    </span>
                )}
                {!images && !imageError && <span className="ql-run">Rendering previews…</span>}
                {imageError && <span className="ql-err">Previews failed: {imageError}</span>}
            </div>
            <aside className="ql-side">
                {report ? (
                    <>
                        <section>
                            <h4>Identity</h4>
                            <div className="ql-kv">
                                <span>Asset ID</span>
                                <b className="ql-mono-sm">{report.assetId}</b>
                                <span>Revision</span>
                                <b>{report.revision === null ? "preset" : "r" + report.revision}</b>
                                <span>Unsaved edits</span>
                                <b className={report.unsavedEdits ? "warn" : ""}>
                                    {report.unsavedEdits ? "yes · audited recipe differs from r" + report.revision : "no"}
                                </b>
                                <span>Source</span>
                                <b>{report.source}</b>
                                <span>Type</span>
                                <b>{report.assetType}</b>
                                <span>Dimensions</span>
                                <b>{report.dimensions?.join(" × ")} m</b>
                                <span>Checked</span>
                                <b>{new Date(report.checkedAt).toLocaleString()}</b>
                            </div>
                        </section>
                        <section>
                            <h4>Technical quality</h4>
                            <div className="ql-summary">
                                <span className={"ql-pill " + report.summary.status}>{report.summary.status}</span>
                                <span className="ql-count error">{report.summary.errors} errors</span>
                                <span className="ql-count warning">{report.summary.warnings} warnings</span>
                            </div>
                            <table className="ql-table">
                                <thead>
                                    <tr>
                                        <th>Level</th>
                                        <th>Tris</th>
                                        <th>Budget</th>
                                        <th>Use</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {report.lods.map((l, i) => (
                                        <tr key={i}>
                                            <td>{i}</td>
                                            <td>{fmt(l.triangles)}</td>
                                            <td>{fmt(report.usage[i]?.budget)}</td>
                                            <td className={report.usage[i]?.within === false ? "warn" : "ok"}>{pct(report.usage[i]?.ratio)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            <div className="ql-kv">
                                <span>GLB round trip</span>
                                <b className={report.roundTrip?.ok ? "ok" : "bad"}>
                                    {report.roundTrip ? (report.roundTrip.ok ? "passed" : "failed") : "not run"}
                                </b>
                            </div>
                            {report.findings
                                .filter((f) => f.severity === "error" || f.severity === "warning")
                                .map((f) => (
                                    <div key={f.id} className={"ql-finding " + f.severity}>
                                        <div className="ql-ftitle">
                                            <span className={"ql-dot " + f.severity} />
                                            {f.title}
                                            {f.heuristic && <span className="ql-badge">heuristic</span>}
                                        </div>
                                        <div className="ql-detail">{f.detail}</div>
                                    </div>
                                ))}
                        </section>
                        <section>
                            <h4>Manual visual approval</h4>
                            <div className="ql-kv">
                                <span>Visual review</span>
                                <b>{report.manualReview ? report.manualReview.verdict + " · r" + report.manualReview.revision : "not recorded"}</b>
                                <span>Approved revision</span>
                                <b>{report.approvedRevision ? "r" + report.approvedRevision : "none"}</b>
                            </div>
                            <p className="ql-note">Recorded in the Audit tab. Not derived from technical checks.</p>
                        </section>
                    </>
                ) : (
                    <section>
                        <p className="ql-note">{state.error ? "Audit failed: " + state.error : "Waiting for the audit…"}</p>
                    </section>
                )}
            </aside>
        </>
    )
}
