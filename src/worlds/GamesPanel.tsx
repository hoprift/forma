/**
 * Game projects panel of the World workspace (Game Bridge): registered projects, their maps with Forma world,
 * newest / pinned / exported revision, asset state, pack state, last sync; actions call the same ops as MCP/CLI
 * (game_list, game_status, game_diff, game_sync, game_validate, game_rollback, game_watch, world_export).
 */
import { useEffect, useState } from "react"
import { ExternalLink, FolderOpen, Gamepad2, GitCompare, History as HistoryIcon, Package, RadioTower, RefreshCw, ShieldCheck, Undo2, UploadCloud } from "lucide-react"
import { api } from "../library/client"
import { Row, Section, Select } from "./controls"
import { Json } from "./ImportPanel"

type ProjectRow = { id: string; name?: string; connected: boolean; maps?: number; migrated?: number; error?: string }
type MapStatus = { map: string; status: string; world?: string; head?: number; pinned?: number; exported?: number | null; assets?: number; outdated?: number; missing?: number; pack?: string; lastSync?: string; state?: string }
type Status = { project: string; name?: string; root: string; connected: boolean; maps: MapStatus[]; dev?: string }

const STATE: Record<string, string> = { ok: "ok", "update-available": "update", "needs-sync": "sync", broken: "error" }

export function GamesPanel(p: { notify(m: string, kind?: "info" | "error"): void; open(id: string, revision?: number): Promise<void> }) {
    const [projects, setProjects] = useState<{ active?: string; projects: ProjectRow[] }>()
    const [status, setStatus] = useState<Status>()
    const [selected, setSelected] = useState<string>()
    const [watch, setWatch] = useState<{ project: string; map: string }[]>([])
    const [busy, setBusy] = useState(false)
    const [result, setResult] = useState<unknown>()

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
    const refresh = async (project?: string) => {
        const list = await run<{ active?: string; projects: ProjectRow[] }>("game_list", {}, setProjects)
        const id = project ?? list?.active
        if (!id) return
        await run<Status>("game_status", { project: id }, (s) => {
            setStatus(s)
            setSelected((cur) => cur ?? s.maps.find((m) => m.world)?.map)
        })
        await run<{ watch: { project: string; map: string }[] }>("game_watch", {}, (r) => setWatch(r.watch))
    }
    useEffect(() => void refresh(), [])

    const map = status?.maps.find((m) => m.map === selected)
    const connected = !!map?.world
    const live = !!map && watch.some((w) => w.project === status?.project && w.map === map.map)
    const act = async (op: string, input: Record<string, unknown>, confirmText?: string) => {
        if (confirmText && !window.confirm(confirmText)) return
        const r = await run(op, { project: status!.project, ...input }, setResult)
        if (r !== undefined) await refresh(status!.project)
    }

    return (
        <>
            <h3 className="sc-insp-title">
                <Gamepad2 size={14} /> Game Projects
            </h3>
            <p className="sc-hint">
                Games list their maps in <code>forma.config.json</code>; Forma exports pinned world revisions into them. Register more with{" "}
                <code>{'{"op":"game_register","a":{"id":"…","path":"${GAME_HOME:-../game}"}}'}</code>.
            </p>
            <Section title="Project">
                <Row label="Project">
                    <Select
                        value={status?.project ?? projects?.active ?? ""}
                        options={(projects?.projects ?? []).map((x) => x.id)}
                        onChange={(id) => void run("game_register", { id }).then(() => (setSelected(undefined), refresh(id)))}
                        title="Active project (game_register {id})"
                    />
                </Row>
                {projects?.projects.find((x) => x.id === (status?.project ?? projects.active)) && (
                    <Row label="Connection">
                        <span className="sc-meta">{status?.connected ? "connected · " + status.root : (projects.projects.find((x) => x.id === projects.active)?.error ?? "–")}</span>
                    </Row>
                )}
                <div className="sc-actions">
                    <button type="button" className="sc-btn" disabled={busy} onClick={() => void refresh(status?.project)}>
                        <RefreshCw size={13} /> Refresh
                    </button>
                </div>
            </Section>
            {status && (
                <Section title={"Maps (" + status.maps.length + ")"}>
                    <table className="wd-table">
                        <thead>
                            <tr>
                                <th>Map</th>
                                <th title="Newest revision in Forma / pinned in the game / exported in the pack">Rev</th>
                                <th title="Assets · outdated · missing">Assets</th>
                                <th>Pack</th>
                                <th>State</th>
                            </tr>
                        </thead>
                        <tbody>
                            {status.maps.map((m) => (
                                <tr key={m.map} className={m.map === selected ? "is-selected" : undefined} onClick={() => setSelected(m.map)} style={{ cursor: "pointer" }}>
                                    <td title={m.world}>{m.map}</td>
                                    <td>{m.world ? m.head + " / " + m.pinned + " / " + (m.exported ?? "–") : "–"}</td>
                                    <td>{m.world ? m.assets + " · " + m.outdated + " · " + m.missing : "–"}</td>
                                    <td>{m.pack ?? m.status}</td>
                                    <td>{m.state ? STATE[m.state] : m.status}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Section>
            )}
            {map && (
                <Section title={"Map " + map.map}>
                    <Row label="World">
                        <span className="sc-meta">{map.world ? map.world + " · head r" + map.head + " · pinned r" + map.pinned + " · exported r" + (map.exported ?? "–") : map.status + " (not in Forma yet, see docs/IMPORT.md)"}</span>
                    </Row>
                    {connected && (
                        <>
                            <Row label="Assets">
                                <span className="sc-meta">{map.assets + " used · " + map.outdated + " outdated · " + map.missing + " missing"}</span>
                            </Row>
                            <Row label="Last sync">
                                <span className="sc-meta">{map.lastSync ? new Date(map.lastSync).toLocaleString() : "–"}</span>
                            </Row>
                            <Row label="Validation">
                                <span className="sc-meta">{map.pack === "ok" ? "pack matches the pinned revision" : "pack " + map.pack}</span>
                            </Row>
                            <div className="sc-actions">
                                <button type="button" className="sc-btn" disabled={busy} title="Open the newest revision in the editor" onClick={() => void p.open(map.world!, map.head)}>
                                    <FolderOpen size={13} /> Open World
                                </button>
                                <button type="button" className="sc-btn" disabled={busy} title="Element, asset and file differences pinned → newest (game_diff)" onClick={() => void act("game_diff", { map: map.map })}>
                                    <GitCompare size={13} /> Compare
                                </button>
                                <button
                                    type="button"
                                    className="sc-btn"
                                    disabled={busy || (map.head === map.pinned && map.pack === "ok")}
                                    title="Export the newest revision into the game (changed files only) and pin it"
                                    onClick={() => void act("game_sync", { map: map.map, revision: "head" }, "Export " + map.world + " r" + map.head + " into the game and pin it (currently r" + map.pinned + ")?")}
                                >
                                    <UploadCloud size={13} /> Sync Map
                                </button>
                                <button
                                    type="button"
                                    className="sc-btn"
                                    disabled={busy || !map.outdated}
                                    title="Move outdated asset pins to their approved revisions (new world revision), then sync"
                                    onClick={() => void act("game_sync", { map: map.map, assets: true }, "Update " + map.outdated + " outdated assets in " + map.world + " and sync?")}
                                >
                                    <RefreshCw size={13} /> Sync Changed Assets
                                </button>
                                <button type="button" className="sc-btn" disabled={busy} title="Hashes, pin, target, runtime exceptions and byte-identical re-export" onClick={() => void act("game_validate", { map: map.map, reexport: true })}>
                                    <ShieldCheck size={13} /> Validate
                                </button>
                                <button type="button" className="sc-btn" disabled={busy} title="ZIP of the pinned revision in output/" onClick={() => void act("world_export", { id: map.world, revision: map.pinned, zip: true, reproducible: true, runtime: true, target: { project: status!.project, map: map.map } })}>
                                    <Package size={13} /> Export
                                </button>
                                <button type="button" className="sc-btn" disabled={busy} title="Backups and sync log" onClick={() => void act("game_rollback", { map: map.map, list: true })}>
                                    <HistoryIcon size={13} /> History
                                </button>
                                <button type="button" className="sc-btn" disabled={busy || !map.lastSync} title="Restore the pack before the last sync and pin its revision" onClick={() => void act("game_rollback", { map: map.map }, "Restore the pack of " + map.map + " from before the last sync?")}>
                                    <Undo2 size={13} /> Rollback
                                </button>
                            </div>
                            <Row label="Live Sync">
                                <span className="sc-meta">{live ? "on: new revisions reach the game's dev preview (pins unchanged)" : "off"}</span>
                            </Row>
                            <div className="sc-actions">
                                <button type="button" className="sc-btn" disabled={busy} onClick={() => void run<{ watch: { project: string; map: string }[] }>("game_watch", { project: status!.project, map: map.map, on: !live }, (r) => setWatch(r.watch))}>
                                    <RadioTower size={13} /> {live ? "Stop Live Sync" : "Start Live Sync"}
                                </button>
                                <button
                                    type="button"
                                    className="sc-btn"
                                    disabled={!status!.dev}
                                    title={status!.dev ? "Game dev server with Live Sync from this Studio" : "forma.config.json has no dev.url"}
                                    onClick={() => window.open(status!.dev + "/?forma-live=" + encodeURIComponent(location.origin), "_blank")}
                                >
                                    <ExternalLink size={13} /> Open Preview
                                </button>
                            </div>
                        </>
                    )}
                </Section>
            )}
            {result !== undefined && (
                <Section title="Result">
                    <Json value={result} />
                </Section>
            )}
        </>
    )
}
