/**
 * Import panel of the World workspace: Three.js map import from a forma.capture (npm run capture), preview (dry run),
 * report, asset mapping and unresolved assets, import history, reimport and comparison with the original.
 * Every action calls the same ops as MCP/CLI (world_import_preview, world_import_mapping, world_import, world_reimport,
 * world_import_report, world_compare, world_dependencies). The capture is data only: no game code runs here.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { FileUp, GitCompare, History as HistoryIcon, Import, RefreshCw, ScanSearch } from "lucide-react"
import type { Entry } from "../../catalog"
import { api } from "../library/client"
import { Check, Row, Section, Select } from "./controls"
import type { World } from "./schema"

type Capture = { format: string; source: { project: string; map: string; commit?: string; capturedAt?: string }; stats?: Record<string, number>; assets: { file: string }[] }
type Summary = {
    source?: string
    counts?: Record<string, number>
    assets?: Record<string, number>
    unresolved?: string[]
    dynamic?: string[]
    runtimeMaterials?: string[]
    classified?: Record<string, number>
    deviations?: number
    warnings?: string[]
    performance?: { original: Record<string, number>; estimated: Record<string, number> }
}
type Mapping = { source: string; rows: [string, string, string | null, string | null, boolean, number][]; decisions: Record<string, string>; open: { file: string; note?: string; candidates?: { id: string; revision: number; name?: string; score?: number }[] }[] }
type HistoryRow = { importId: string; at: string; source: string; captureHash: string; counts: Record<string, number>; warnings: number }
const SECTIONS = ["summary", "assets", "unresolved", "dynamic", "deviations", "warnings", "repeated", "materials", "lights"] as const

export function ImportPanel(p: {
    world: World
    saved: { id: string; revision: number } | null
    dirty: boolean
    entries: Entry[]
    notify(m: string, kind?: "info" | "error"): void
    /** Open a stored world revision in the editor (after import or reimport). */
    open(id: string, revision?: number): Promise<void>
}) {
    const [capture, setCapture] = useState<Capture>()
    const [fileName, setFileName] = useState("")
    const [preview, setPreview] = useState<Summary & { captureHash?: string }>()
    const [mapping, setMapping] = useState<Mapping>()
    const [busy, setBusy] = useState(false)
    const [newId, setNewId] = useState("")
    const [newName, setNewName] = useState("")
    const [policy, setPolicy] = useState<"protect" | "source">("protect")
    const [dryRun, setDryRun] = useState(true)
    const [result, setResult] = useState<unknown>()
    const [history, setHistory] = useState<HistoryRow[]>()
    const [section, setSection] = useState<(typeof SECTIONS)[number]>("summary")
    const [report, setReport] = useState<unknown>()
    const [importId, setImportId] = useState<string>()
    const imported = p.world.imports.length > 0 && !!p.saved

    const run = async <T,>(op: string, input: unknown, then?: (r: T) => void) => {
        setBusy(true)
        try {
            const r = await api<T>(op, input)
            then?.(r)
            return r
        } catch (e) {
            p.notify(op + ": " + String((e as Error).message), "error")
            return undefined
        } finally {
            setBusy(false)
        }
    }
    const loadFile = async (f: File) => {
        try {
            const doc = JSON.parse(await f.text()) as Capture
            if (doc.format !== "forma.capture") throw Error("Not a forma.capture document (npm run capture -- --project <game> --map <id>)")
            setCapture(doc)
            setFileName(f.name)
            setPreview(undefined)
            setResult(undefined)
            setNewId(("sh-" + doc.source.map).toLowerCase().replace(/[^a-z0-9-]+/g, "-"))
            setNewName(doc.source.map[0].toUpperCase() + doc.source.map.slice(1))
            await refreshMapping(doc)
        } catch (e) {
            p.notify(String((e as Error).message), "error")
        }
    }
    const refreshMapping = (doc = capture, set?: Record<string, string>) => (doc ? run<Mapping>("world_import_mapping", { capture: doc, ...(set ? { set } : {}) }, setMapping) : Promise.resolve(undefined))

    // History and report of the open world.
    useEffect(() => {
        setHistory(undefined)
        setReport(undefined)
        setImportId(undefined)
        if (!imported) return
        void api<{ history: HistoryRow[] }>("world_import_report", { id: p.saved!.id, section: "history" })
            .then((r) => setHistory(r.history))
            .catch(() => setHistory([]))
    }, [p.saved?.id, p.saved?.revision, imported]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!imported || !history?.length) return
        void api("world_import_report", { id: p.saved!.id, importId, section, limit: 60 })
            .then(setReport)
            .catch((e) => setReport({ error: String((e as Error).message) }))
    }, [section, importId, history]) // eslint-disable-line react-hooks/exhaustive-deps

    const options = useMemo(() => p.entries.map((e) => ({ value: e.id + "@" + e.revision, label: e.asset.name + " r" + e.revision })), [p.entries])
    const sourceMatches = capture && p.world.imports.some((x) => x.source === capture.source.project + "/" + capture.source.map)
    const unresolvedOpen = mapping?.open.length ?? 0

    return (
        <>
            <h3 className="sc-insp-title">
                <Import size={14} /> Import World
            </h3>
            <p className="sc-hint">
                Record a Three.js map with <code>npm run capture -- --project &lt;game&gt; --map &lt;id&gt;</code> (isolated process, only modules listed in the game's
                forma.config.json), then load the forma.capture JSON here. Nothing is saved before Import.
            </p>
            <label className="sc-btn wd-file">
                <FileUp size={13} /> {fileName || "Load capture…"}
                <input type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && void loadFile(e.target.files[0])} />
            </label>
            {capture && (
                <>
                    <p className="sc-hint">
                        {capture.source.project}/{capture.source.map}
                        {capture.source.commit ? " @ " + capture.source.commit.slice(0, 10) : ""} · {Object.entries(capture.stats ?? {})
                            .map(([k, v]) => v + " " + k)
                            .join(" · ")}
                    </p>
                    <div className="sc-actions">
                        <button type="button" className="sc-btn" disabled={busy} onClick={() => void run<Summary>("world_import_preview", { capture, name: newName }, setPreview)}>
                            <ScanSearch size={13} /> Preview (dry run)
                        </button>
                    </div>
                    {preview && (
                        <Section title="Import Preview">
                            <Stats s={preview} />
                        </Section>
                    )}
                    {mapping && (
                        <Section title={"Asset Mapping (" + mapping.rows.length + ")"} open={unresolvedOpen > 0}>
                            <table className="wd-table">
                                <thead>
                                    <tr>
                                        <th>GLB</th>
                                        <th>Forma asset</th>
                                        <th>via</th>
                                        <th>n</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {mapping.rows.map(([file, status, asset, via, verified, n]) => (
                                        <tr key={file} className={status === "matched" ? "" : "sc-warn"}>
                                            <td title={file}>{file.split("/").pop()}</td>
                                            <td>
                                                <select
                                                    className="sc-input"
                                                    value={mapping.decisions[file] ?? "auto"}
                                                    onKeyDown={(e) => e.stopPropagation()}
                                                    onChange={(e) => void refreshMapping(capture, { [file]: e.target.value })}
                                                    title={asset ? asset + (verified ? " (geometry verified)" : "") : status}
                                                >
                                                    <option value="auto">{asset ? "auto: " + asset.slice(0, 18) + (verified ? " ✓" : "") : "auto: " + status}</option>
                                                    <option value="skip">skip (not imported)</option>
                                                    {options.map((o) => (
                                                        <option key={o.value} value={o.value}>
                                                            {o.label}
                                                        </option>
                                                    ))}
                                                </select>
                                            </td>
                                            <td>{via ?? "–"}</td>
                                            <td>{n}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            <p className="sc-hint">Decisions are stored per source and used by Import and Reimport. Known models stay pinned references; nothing is duplicated.</p>
                        </Section>
                    )}
                    {mapping && unresolvedOpen > 0 && (
                        <Section title={"Unresolved Assets (" + unresolvedOpen + ")"}>
                            <ul className="sc-issues">
                                {mapping.open.map((u) => (
                                    <li key={u.file} className="sc-warn">
                                        <strong>{u.file}</strong> {u.note}
                                        {u.candidates?.map((c) => (
                                            <button key={c.id + c.revision} type="button" className="sc-btn sc-btn-sm" onClick={() => void refreshMapping(capture, { [u.file]: c.id + "@" + c.revision })}>
                                                {c.name ?? c.id.slice(0, 8)} r{c.revision}
                                                {c.score !== undefined ? " · " + Math.round(c.score * 100) + "%" : ""}
                                            </button>
                                        ))}
                                    </li>
                                ))}
                            </ul>
                            <p className="sc-hint">Pick a candidate, map to any library asset above, or skip. Models that do not exist yet are made in Forma first.</p>
                        </Section>
                    )}
                    <Section title="Import as new world">
                        <Row label="World ID">
                            <input className="sc-input" value={newId} onChange={(e) => setNewId(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
                        </Row>
                        <Row label="Name">
                            <input className="sc-input" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
                        </Row>
                        <div className="sc-actions">
                            <button
                                type="button"
                                className="sc-btn"
                                disabled={busy || !newId || unresolvedOpen > 0}
                                title={unresolvedOpen ? "Resolve or skip the unresolved assets first" : "Writes revision 1 and an import report"}
                                onClick={() =>
                                    void run<{ id: string; revision: number }>("world_import", { capture, id: newId, name: newName }, (r) => {
                                        setResult(r)
                                        p.notify("Imported " + r.id + " r" + r.revision)
                                        void p.open(r.id, r.revision)
                                    })
                                }
                            >
                                <Import size={13} /> Import
                            </button>
                        </div>
                    </Section>
                </>
            )}
            {imported && (
                <>
                    <h3 className="sc-insp-title">
                        <HistoryIcon size={14} /> {p.world.name} <span className="sc-meta">r{p.saved!.revision}</span>
                    </h3>
                    <Section title={"Import History (" + (history?.length ?? 0) + ")"}>
                        <ul className="sc-issues">
                            {history?.map((h) => (
                                <li key={h.importId}>
                                    <button type="button" className={"wd-issue" + (importId === h.importId ? " is-selected" : "")} onClick={() => setImportId(h.importId)}>
                                        <strong>{h.importId}</strong> {h.at.slice(0, 16).replace("T", " ")} · {h.source} · {h.counts.props ?? 0} props · {h.counts.blocks ?? 0} blocks ·{" "}
                                        {h.warnings} warnings
                                    </button>
                                </li>
                            ))}
                        </ul>
                        <p className="sc-hint">World revisions with imports: {p.world.imports.map((x) => x.kind + " → r" + x.revision).join(", ")}</p>
                    </Section>
                    <Section title="Import Report" open={false}>
                        <Row label="Section">
                            <Select value={section} options={SECTIONS} onChange={setSection} />
                        </Row>
                        <Json value={report} />
                    </Section>
                    <Section title="Reimport">
                        {!capture && <p className="sc-hint">Load a new capture of the same source above.</p>}
                        {capture && !sourceMatches && <p className="sc-error">The loaded capture is from another source than this world.</p>}
                        <Row label="Conflicts">
                            <Select value={policy} options={["protect", "source"] as const} onChange={setPolicy} title="protect: Forma edits win; source: the game wins (explicit legacy reimport)" />
                            <Check label="Dry run" value={dryRun} onChange={setDryRun} />
                        </Row>
                        <div className="sc-actions">
                            <button
                                type="button"
                                className="sc-btn"
                                disabled={busy || !capture || !sourceMatches || p.dirty}
                                title={p.dirty ? "Save or discard the open edits first" : "Unchanged objects stay, source changes update, Forma edits are protected"}
                                onClick={() =>
                                    void run<{ revision: number; dryRun?: boolean; unchanged?: boolean }>(
                                        "world_reimport",
                                        { id: p.saved!.id, capture, expectedRevision: p.saved!.revision, policy, dryRun },
                                        (r) => {
                                            setResult(r)
                                            if (!r.dryRun && !r.unchanged) void p.open(p.saved!.id, r.revision)
                                        }
                                    )
                                }
                            >
                                <RefreshCw size={13} /> Reimport
                            </button>
                        </div>
                    </Section>
                    <Section title="Compare Original">
                        <div className="sc-actions">
                            <button
                                type="button"
                                className="sc-btn"
                                disabled={busy || !capture || !sourceMatches}
                                title="Deviations of position, rotation and scale against the loaded capture"
                                onClick={() => void run("world_compare", { id: p.saved!.id, revision: p.saved!.revision, capture }, setResult)}
                            >
                                <GitCompare size={13} /> With capture
                            </button>
                            <button
                                type="button"
                                className="sc-btn"
                                disabled={busy || p.saved!.revision < 2}
                                onClick={() => void run("world_compare", { id: p.saved!.id, revision: p.saved!.revision }, setResult)}
                            >
                                <GitCompare size={13} /> With r{Math.max(1, p.saved!.revision - 1)}
                            </button>
                            <button type="button" className="sc-btn" disabled={busy} onClick={() => void run("world_dependencies", { id: p.saved!.id, revision: p.saved!.revision }, setResult)}>
                                Dependencies
                            </button>
                        </div>
                    </Section>
                </>
            )}
            {result !== undefined && (
                <Section title="Result">
                    <Json value={result} />
                </Section>
            )}
        </>
    )
}
function Stats({ s }: { s: Summary }) {
    const rows: [string, ReactNode][] = [
        ["Objects", Object.entries(s.counts ?? {}).map(([k, v]) => v + " " + k).join(" · ")],
        ["Assets", Object.entries(s.assets ?? {}).map(([k, v]) => v + " " + k).join(" · ")],
        [
            "Before",
            s.performance
                ? s.performance.original.triangles?.toLocaleString() + " tris · " + ((s.performance.original.meshes ?? 0) + (s.performance.original.instancedMeshes ?? 0)) + " mesh objects (before runtime batching)"
                : "–",
        ],
        ["After", s.performance ? s.performance.estimated.triangles?.toLocaleString() + " tris · " + s.performance.estimated.drawCalls + " draws · " + s.performance.estimated.colliders + " colliders" : "–"],
        ["Classified", Object.entries(s.classified ?? {}).map(([k, v]) => v + " " + k).join(" · ") || "–"],
        ["Deviations", String(s.deviations ?? 0)],
    ]
    return (
        <>
            {rows.map(([k, v]) => (
                <Row key={k} label={k}>
                    <span className="sc-meta">{v}</span>
                </Row>
            ))}
            {[...(s.unresolved ?? []).map((x) => "Unresolved " + x), ...(s.dynamic ?? []).map((x) => "Dynamic " + x), ...(s.runtimeMaterials ?? []).map((x) => "Runtime material " + x), ...(s.warnings ?? [])].map((x, i) => (
                <p key={i} className="sc-warn">
                    {x}
                </p>
            ))}
        </>
    )
}
export function Json({ value }: { value: unknown }) {
    return <pre className="wd-json">{value === undefined ? "…" : JSON.stringify(value, null, 1)}</pre>
}
