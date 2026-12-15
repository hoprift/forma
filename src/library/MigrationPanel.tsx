/**
 * Racing migration dashboard inside the Library workspace: coverage per track, filters, unresolved mappings,
 * status changes and JSON/CSV reports. Uses the same ops as CLI and MCP (racing_mappings, racing_mapping_save,
 * racing_import, racing_readiness); nothing here writes asset revisions.
 */
import { useEffect, useMemo, useState } from "react"
import { ArrowLeft, Download, FileInput, RefreshCw, Search, X } from "lucide-react"
import { api, ApiError } from "./client"
import { IconButton, Modal } from "../components/controls"
import type { Item } from "./items"

const STATUSES = ["imported", "reviewed", "approved", "integrated", "verified", "legacy-removed"] as const
type Mapping = {
    id: string
    key: string
    track?: string
    sourceFile: string
    sourceFunction?: string
    asset?: string
    alias?: string
    cluster?: string
    revision?: number
    classes: string[]
    status: (typeof STATUSES)[number]
    confidence: "high" | "medium" | "low"
    notes?: string
    origin?: string
    problems: string[]
}
type Listing = { etag: number; stats: { total: number; resolved: number; byStatus: Record<string, number>; byTrack: Record<string, number> }; items: Mapping[] }
type TrackRow = { track: string; mappings: number; coverage: number; pending: number; errors: number; warnings: number; ready: boolean }
type Readiness = { tracks: TrackRow[]; ready: number; errors: number; warnings: number }
type ImportPreview = {
    rows: number
    candidates: number
    new: number
    existing: number
    confidence: Record<string, number>
    missingAssets: number
    noTrack: number
    racingFolder: boolean
}
const BLOCKING = new Set(["unresolved", "missing-reference", "invalid-revision", "duplicate-alias", "not-approved", "missing-glb"])

export function MigrationPanel(props: {
    items: Item[]
    notify(m: string, kind?: "info" | "error"): void
    download(data: Blob | string, name: string): void
    back(): void
}) {
    const [data, setData] = useState<Listing>()
    const [ready, setReady] = useState<Readiness>()
    const [error, setError] = useState("")
    const [busy, setBusy] = useState("")
    const [f, setF] = useState({ track: "", source: "", status: "", missing: false, query: "" })
    const [preview, setPreview] = useState<ImportPreview>()
    const names = useMemo(() => new Map(props.items.map((i) => [i.key, i.asset.name])), [props.items])

    const load = async () => {
        setBusy("Loading")
        try {
            const [d, r] = await Promise.all([api<Listing>("racing_mappings", { limit: 5000 }), api<Readiness>("racing_readiness", {})])
            setData(d)
            setReady(r)
            setError("")
        } catch (e) {
            setError((e as Error).message)
        } finally {
            setBusy("")
        }
    }
    useEffect(() => {
        load()
    }, [])

    const sources = useMemo(() => [...new Set((data?.items ?? []).map((m) => m.sourceFile))].sort(), [data])
    const tracks = useMemo(() => Object.keys(data?.stats.byTrack ?? {}).sort(), [data])
    const rows = useMemo(() => {
        const q = f.query.trim().toLowerCase()
        return (data?.items ?? []).filter(
            (m) =>
                (!f.track || (m.track ?? "(no track)") === f.track) &&
                (!f.source || m.sourceFile === f.source) &&
                (!f.status || m.status === f.status) &&
                (!f.missing || m.problems.some((p) => p === "unresolved" || p === "missing-reference")) &&
                (!q || [m.key, m.sourceFile, m.sourceFunction, m.alias, m.notes, m.asset && names.get(m.asset)].join(" ").toLowerCase().includes(q))
        )
    }, [data, f, names])
    const LIMIT = 400

    const setStatus = async (m: Mapping, status: string) => {
        try {
            await api("racing_mapping_save", { items: [{ id: m.id, status }], expectedEtag: data?.etag })
            props.notify(m.key + " → " + status)
            await load()
        } catch (e) {
            props.notify(e instanceof ApiError && e.code === "CONFLICT" ? "Mappings changed elsewhere. Reloaded, try again." : (e as Error).message, "error")
            if (e instanceof ApiError && e.code === "CONFLICT") await load()
        }
    }
    const report = async (kind: "json" | "csv") => {
        try {
            const r = await api<{ text: string }>("racing_mappings", {
                report: kind,
                inline: true,
                ...(f.track ? { track: f.track } : {}),
                ...(f.status ? { status: f.status } : {}),
                ...(f.source ? { source: f.source } : {}),
                ...(f.missing ? { missing: true } : {}),
                ...(f.query ? { query: f.query } : {}),
            })
            props.download(new Blob([r.text], { type: kind === "csv" ? "text/csv" : "application/json" }), "racing-mappings." + kind)
        } catch (e) {
            props.notify((e as Error).message, "error")
        }
    }
    const startImport = async () => {
        try {
            setPreview(await api<ImportPreview>("racing_import", {}))
        } catch (e) {
            props.notify((e as Error).message, "error")
        }
    }
    const applyImport = async () => {
        setPreview(undefined)
        try {
            const r = await api<{ added: number }>("racing_import", { apply: true, expectedEtag: data?.etag })
            props.notify("Imported " + r.added + " mapping candidates (status imported)")
            await load()
        } catch (e) {
            props.notify((e as Error).message, "error")
        }
    }

    const total = data?.stats.total ?? 0
    const pct = (n: number) => (total ? Math.round((n / total) * 100) + " %" : "–")
    return (
        <div className="lib mig" aria-label="Racing migration">
            <div className="lib-bar">
                <IconButton label="Back to assets" icon={<ArrowLeft />} onClick={props.back} />
                <strong className="mig-title">Racing migration</strong>
                <div className="ui-search">
                    <Search />
                    <input
                        aria-label="Search mappings"
                        placeholder="Key, source, alias, note…"
                        value={f.query}
                        onChange={(e) => setF({ ...f, query: e.target.value })}
                    />
                    {f.query && <IconButton label="Clear" icon={<X />} onClick={() => setF({ ...f, query: "" })} />}
                </div>
                <select aria-label="Filter mapping track" value={f.track} onChange={(e) => setF({ ...f, track: e.target.value })}>
                    <option value="">Any track</option>
                    {tracks.map((t) => (
                        <option key={t}>{t}</option>
                    ))}
                </select>
                <select aria-label="Filter source" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>
                    <option value="">Any source</option>
                    {sources.map((s) => (
                        <option key={s}>{s}</option>
                    ))}
                </select>
                <select aria-label="Filter mapping status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
                    <option value="">Any status</option>
                    {STATUSES.map((s) => (
                        <option key={s}>{s}</option>
                    ))}
                </select>
                <label className="lib-check">
                    <input type="checkbox" checked={f.missing} onChange={(e) => setF({ ...f, missing: e.target.checked })} /> Missing references
                </label>
                <div className="spacer" />
                <IconButton label="Import Racing notes" icon={<FileInput />} onClick={startImport} />
                <IconButton label="Export JSON report" icon={<Download />} onClick={() => report("json")} />
                <button type="button" className="mig-csv" onClick={() => report("csv")}>
                    CSV
                </button>
                <IconButton label="Reload" icon={<RefreshCw />} onClick={load} />
            </div>
            {error && <p className="lib-empty">{error}</p>}
            {data && (
                <div className="mig-scroll">
                    <section className="mig-stats" aria-label="Coverage">
                        <div className="mig-kpi">
                            <b>{total}</b>
                            <span>mappings</span>
                        </div>
                        <div className="mig-kpi">
                            <b>{pct(data.stats.resolved)}</b>
                            <span>with target</span>
                        </div>
                        {STATUSES.map((s) => (
                            <button
                                type="button"
                                key={s}
                                className={"mig-kpi status-" + s + (f.status === s ? " on" : "")}
                                aria-pressed={f.status === s}
                                onClick={() => setF({ ...f, status: f.status === s ? "" : s })}
                            >
                                <b>{data.stats.byStatus[s] ?? 0}</b>
                                <span>{s}</span>
                            </button>
                        ))}
                        <div className="mig-kpi">
                            <b>
                                {ready?.ready ?? 0}/{ready?.tracks.length ?? 0}
                            </b>
                            <span>tracks ready</span>
                        </div>
                    </section>
                    {!total && (
                        <p className="lib-empty">No mappings yet. Import the Racing notes to get reviewable candidates; nothing is verified automatically.</p>
                    )}
                    {ready && ready.tracks.length > 0 && (
                        <table className="mig-table mig-tracks" aria-label="Tracks">
                            <thead>
                                <tr>
                                    <th>Track</th>
                                    <th>Mappings</th>
                                    <th>Coverage</th>
                                    <th>Pending review</th>
                                    <th>Errors</th>
                                    <th>Warnings</th>
                                    <th>Ready</th>
                                </tr>
                            </thead>
                            <tbody>
                                {ready.tracks.map((t) => (
                                    <tr
                                        key={t.track}
                                        className={f.track === t.track ? "on" : ""}
                                        onClick={() => setF({ ...f, track: f.track === t.track ? "" : t.track })}
                                    >
                                        <td>{t.track}</td>
                                        <td>{t.mappings}</td>
                                        <td>
                                            <span className="mig-bar" style={{ ["--v" as string]: t.coverage }} /> {Math.round(t.coverage * 100)} %
                                        </td>
                                        <td>{t.pending}</td>
                                        <td className={t.errors ? "bad" : ""}>{t.errors}</td>
                                        <td>{t.warnings}</td>
                                        <td>{t.ready ? "yes" : "no"}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                    {total > 0 && (
                        <table className="mig-table" aria-label="Mappings">
                            <thead>
                                <tr>
                                    <th>Prop key</th>
                                    <th>Track</th>
                                    <th>Source</th>
                                    <th>Asset</th>
                                    <th>Classes</th>
                                    <th>Confidence</th>
                                    <th>Status</th>
                                    <th>Problems</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.slice(0, LIMIT).map((m) => (
                                    <tr key={m.id}>
                                        <td className="mono">{m.key}</td>
                                        <td>{m.track ?? <i>none</i>}</td>
                                        <td className="mono" title={m.origin}>
                                            {m.sourceFile}
                                            {m.sourceFunction ? " · " + m.sourceFunction : ""}
                                        </td>
                                        <td title={m.asset}>
                                            {m.cluster ? "cluster " + m.cluster : m.asset ? (names.get(m.asset) ?? m.asset.slice(0, 8)) : <i>unresolved</i>}
                                            {m.revision ? " @" + m.revision : ""}
                                        </td>
                                        <td>{m.classes.join(", ") || "–"}</td>
                                        <td className={"conf-" + m.confidence} title={m.notes}>
                                            {m.confidence}
                                        </td>
                                        <td>
                                            <select aria-label={"Status of " + m.key} value={m.status} onChange={(e) => setStatus(m, e.target.value)}>
                                                {STATUSES.map((s) => (
                                                    <option key={s}>{s}</option>
                                                ))}
                                            </select>
                                        </td>
                                        <td>
                                            {m.problems.map((p) => (
                                                <span key={p} className={"ui-chip mig-p" + (BLOCKING.has(p) ? " bad" : "")}>
                                                    {p}
                                                </span>
                                            ))}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                    {rows.length > LIMIT && (
                        <p className="lib-empty">
                            Showing {LIMIT} of {rows.length}. Narrow the filters or export a report for the full list.
                        </p>
                    )}
                </div>
            )}
            <div className="lib-foot">
                {data ? rows.length + " of " + total + " mappings" : "Loading mappings"} {busy && "· " + busy + "…"}
            </div>
            {preview && (
                <Modal
                    title="Import Racing notes"
                    onClose={() => setPreview(undefined)}
                    footer={
                        <button className="primary" disabled={!preview.new} onClick={applyImport}>
                            Import {preview.new}
                        </button>
                    }
                >
                    <p>
                        {preview.rows} table rows, {preview.candidates} candidates, <b>{preview.new} new</b>, {preview.existing} already mapped (kept
                        unchanged).
                    </p>
                    <p>
                        Confidence: high {preview.confidence.high ?? 0}, medium {preview.confidence.medium ?? 0}, low {preview.confidence.low ?? 0}. Without
                        track: {preview.noTrack}. Missing assets: {preview.missingAssets}.
                        {!preview.racingFolder && " Racing game folder not found, sources unchecked."}
                    </p>
                    <p className="mig-hint">Candidates get status imported. Nothing is approved or verified automatically.</p>
                </Modal>
            )}
        </div>
    )
}
