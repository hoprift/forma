/**
 * Quality workspace ("Advanced Quality Lab"): Audit, LOD Inspector, Compare, Monte Sole drive and Report.
 * One WebGLRenderer (Stage) is shared by all tabs, paused while the workspace is hidden and disposed on unmount.
 */
import { useEffect, useMemo, useRef, useState } from "react"
import { X, Camera, ClipboardCheck, Layers, Columns2, Route, FileText } from "lucide-react"
import type { WorkspaceProps } from "../editor/workspace"
import { ready } from "../../quality"
import { Stage } from "./stage"
import { AuditRunner } from "./auditClient"
import { RUNTIME_THRESHOLDS, type Thresholds } from "./lodMath"
import type { AuditState, BudgetDraft } from "./shared"
import { AuditTab } from "./AuditTab"
import { LodTab } from "./LodTab"
import { CompareTab } from "./CompareTab"
import { DriveTab } from "./DriveTab"
import { ReportTab } from "./ReportTab"
import "./quality.css"

export type QualityTab = "audit" | "lod" | "compare" | "drive" | "report"
const TABS: { id: QualityTab; label: string; icon: typeof X }[] = [
    { id: "audit", label: "Audit", icon: ClipboardCheck },
    { id: "lod", label: "LOD Inspector", icon: Layers },
    { id: "compare", label: "Compare", icon: Columns2 },
    { id: "drive", label: "Monte Sole", icon: Route },
    { id: "report", label: "Report", icon: FileText },
]

/** Budget draft from stored metadata (assetType + triangle override). */
function draftOf(props: WorkspaceProps): BudgetDraft {
    const meta = props.entry ? props.metaOf(props.entry.id) : undefined
    return { assetType: meta?.assetType ?? "", custom: meta?.budget?.triangles ? [...meta.budget.triangles] : null }
}

export function QualityWorkspace(props: WorkspaceProps & { close?: () => void }) {
    const { asset, entry, active } = props
    const host = useRef<HTMLDivElement>(null)
    const [stage, setStage] = useState<Stage>()
    const [failure, setFailure] = useState("")
    const [tab, setTab] = useState<QualityTab>("audit")
    const [thresholds, setThresholds] = useState<Thresholds>(RUNTIME_THRESHOLDS)
    const [draft, setDraft] = useState<BudgetDraft>(() => draftOf(props))
    const [audit, setAudit] = useState<AuditState>({ running: false, mode: "worker" })
    const runner = useRef<AuditRunner>(undefined)

    // Renderer: created once, disposed on unmount.
    useEffect(() => {
        let dead = false,
            s: Stage | undefined
        ready
            .then(() => {
                if (dead) return
                s = new Stage()
                s.attach(host.current!)
                setStage(s)
            })
            .catch((e) => setFailure(String(e)))
        return () => {
            dead = true
            s?.dispose()
            setStage(undefined)
        }
    }, [])
    useEffect(() => {
        stage?.setRunning(active && tab !== "report")
    }, [stage, active, tab])

    // Budget draft follows the opened asset.
    const entryKey = entry ? entry.id + "@" + entry.revision : "preset:" + asset.kind
    useEffect(() => {
        setDraft(draftOf(props))
    }, [entryKey])

    // Audit in a worker, debounced, only while visible.
    const opts = useMemo(() => ({ assetType: draft.assetType || undefined, budget: draft.custom ? { triangles: draft.custom } : undefined }), [draft])
    const key = useMemo(() => JSON.stringify(asset) + "|" + JSON.stringify(opts), [asset, opts])
    useEffect(() => {
        runner.current = new AuditRunner()
        return () => runner.current?.dispose()
    }, [])
    useEffect(() => {
        if (!active || audit.key === key) return
        setAudit((s) => ({ ...s, running: true }))
        const t = setTimeout(() => {
            const r = runner.current!
            r.run(asset, opts)
                .then((result) => setAudit({ audit: result, key, at: new Date().toISOString(), running: false, mode: r.mode }))
                .catch((e: Error) => {
                    if (e.message === "superseded" || e.message === "disposed") return
                    setAudit((s) => ({ ...s, running: false, error: e.message, key, mode: r.mode }))
                })
        }, 450)
        return () => clearTimeout(t)
    }, [key, active])
    const fresh = audit.key === key && !audit.error

    const ctx = stage && { stage, ws: props, thresholds }
    return (
        <div className="ql">
            <div className="ql-head">
                <strong>Quality</strong>
                <span className="ql-name" title={asset.name}>
                    {asset.name}
                    {entry ? <em> · r{entry.revision}</em> : <em> · preset</em>}
                </span>
                <div className="ql-tabs" role="tablist">
                    {TABS.map((t) => (
                        <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)}>
                            <t.icon />
                            {t.label}
                        </button>
                    ))}
                </div>
                <div className="ql-spacer" />
                <button
                    className="game"
                    title="Open the asset in the Apex Rush racing preview"
                    onClick={() => {
                        sessionStorage.setItem("forma.preview", JSON.stringify(asset))
                        window.open("/.racing/monte-sole.html", "_blank")
                    }}
                >
                    Apex Rush ↗
                </button>
                <button
                    aria-label="Capture view"
                    title="Download the viewport as PNG"
                    disabled={!stage || tab === "report"}
                    onClick={() => {
                        const url = stage?.capture()
                        if (url) props.download(url, asset.name.replace(/[^\w-]+/g, "_") + "-" + tab + ".png")
                    }}
                >
                    <Camera />
                </button>
                {props.close && (
                    <button aria-label="Close lab" title="Close" onClick={props.close}>
                        <X />
                    </button>
                )}
            </div>
            <div className={"ql-main" + (tab === "report" ? " ql-doc" : "")}>
                <div ref={host} className="ql-canvas labcanvas" />
                {failure && <p className="ql-failure">{failure}</p>}
                {ctx && tab === "audit" && <AuditTab {...ctx} state={audit} fresh={fresh} draft={draft} setDraft={setDraft} />}
                {ctx && tab === "lod" && <LodTab {...ctx} setThresholds={setThresholds} />}
                {ctx && tab === "compare" && <CompareTab {...ctx} />}
                {ctx && tab === "drive" && <DriveTab {...ctx} />}
                {ctx && tab === "report" && <ReportTab {...ctx} state={audit} fresh={fresh} />}
            </div>
        </div>
    )
}
