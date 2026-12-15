/**
 * Shell dialogs: save, export, version history (with diff and approval), draft recovery, settings, shortcut overview
 * and the command palette. All of them act on real data; nothing here is simulated.
 */
import React, { useEffect, useMemo, useRef, useState } from "react"
import { Check, Download, RotateCcw, Search, Star } from "lucide-react"
import { zipSync, strToU8 } from "three/addons/libs/fflate.module.js"
import type { Asset, Entry } from "../../catalog"
import { glb } from "../../glb"
import { preview } from "../../render"
import runtimeText from "../../runtime.js?raw"
import { Modal, Segmented } from "../components/controls"
import { recipeDiff } from "../core/diff"
import type { AssetMeta } from "../core/meta"
import { GRID_STEPS, ANGLE_STEPS } from "../core/snap"
import { fuzzy, type Command } from "./commands"
import { settings, useSettings } from "./settings"
import type { Draft } from "./drafts"
import { Thumb } from "../library/Thumb"

export function SaveDialog(props: {
    asset: Asset
    entry?: Entry
    copy: boolean
    latest?: number
    close(): void
    save(name: string, asNew: boolean): Promise<void>
}) {
    const [name, setName] = useState((props.asset.name + (props.copy ? " Copy" : "")).slice(0, 48))
    const [busy, setBusy] = useState(false)
    const asNew = props.copy || !props.entry
    const stale = !asNew && props.latest !== undefined && props.entry && props.latest > props.entry.revision
    const submit = async () => {
        if (!name.trim() || busy) return
        setBusy(true)
        try {
            await props.save(name.trim(), asNew)
        } finally {
            setBusy(false)
        }
    }
    return (
        <Modal
            title={asNew ? (props.copy ? "Duplicate asset" : "Save to library") : "Save revision"}
            onClose={props.close}
            footer={
                <button className="primary" disabled={!name.trim() || busy} onClick={submit}>
                    <Check />
                    {asNew ? "Save to library" : "Save revision v" + ((props.entry?.revision ?? 0) + 1)}
                </button>
            }
        >
            <form
                onSubmit={(e) => {
                    e.preventDefault()
                    submit()
                }}
            >
                <label className="ui-field">
                    Name
                    <input aria-label="Save as name" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={48} />
                </label>
            </form>
            <p className="ui-note">
                {asNew
                    ? "Creates a new asset ID with revision 1."
                    : "Creates revision " +
                      ((props.entry?.revision ?? 0) + 1) +
                      " of " +
                      props.entry!.id +
                      ". Earlier revisions stay unchanged; the approved revision is not replaced."}
            </p>
            {stale && (
                <p className="ui-note warn">
                    The library already has v{props.latest}. This tab is based on v{props.entry!.revision}; saving reports a conflict instead of overwriting
                    newer work. Save as a copy or reopen the asset.
                </p>
            )}
        </Modal>
    )
}

export function ExportDialog(props: {
    asset: Asset
    view: string
    close(): void
    download(d: Blob | string, n: string): void
    notify(m: string, k?: "info" | "error"): void
}) {
    const a = props.asset
    const run = async (type: string) => {
        try {
            if (type === "ZIP") {
                const files: Record<string, Uint8Array> = { "runtime.js": strToU8(runtimeText), "recipe.json": strToU8(JSON.stringify(a, null, 2)) }
                for (let j = 0; j < 3; j++) files["lod" + j + ".glb"] = new Uint8Array(await glb(a, j))
                props.download(new Blob([new Uint8Array(zipSync(files))]), a.name + ".zip")
            } else if (type === "GLB") props.download(new Blob([await glb(a)]), a.name + ".glb")
            else if (type === "JSON") props.download(new Blob([JSON.stringify(a, null, 2)]), a.name + ".json")
            else props.download(preview(a, props.view, 1024), a.name + ".png")
            props.close()
        } catch (e) {
            props.notify(String(e), "error")
        }
    }
    return (
        <Modal title="Export asset" onClose={props.close}>
            {["GLB", "JSON", "PNG", "ZIP"].map((type, i) => (
                <button className="option" key={type} onClick={() => run(type)}>
                    <Download />
                    {type} · {["Three.js model", "Editable recipe", "Transparent preview", "All LODs + Three.js runtime"][i]}
                </button>
            ))}
            <p className="ui-note">Debug view modes never affect exports. Multiple assets: select them in the Library and use Batch export.</p>
        </Modal>
    )
}

export function HistoryDialog(props: {
    id: string
    entries: Entry[]
    current: Asset
    meta?: AssetMeta
    close(): void
    restore(e: Entry): void
    approve(rev: number): void
    open(e: Entry): void
}) {
    const revs = useMemo(() => props.entries.filter((e) => e.id === props.id).sort((a, b) => b.revision - a.revision), [props.entries, props.id])
    const [pick, setPick] = useState<number>(revs[0]?.revision ?? 1)
    const [against, setAgainst] = useState<"current" | number>("current")
    const sel = revs.find((e) => e.revision === pick)
    const other = against === "current" ? props.current : revs.find((e) => e.revision === against)?.asset
    const diff = useMemo(() => (sel && other ? recipeDiff(sel.asset, other) : undefined), [sel, other])
    return (
        <Modal title={"Version history · " + (revs[0]?.asset.name ?? props.id)} onClose={props.close} wide>
            <div className="hist">
                <div className="hist-list" role="listbox" aria-label="Revisions">
                    {revs.map((e) => (
                        <button
                            key={e.revision}
                            role="option"
                            aria-selected={pick === e.revision}
                            className={"hist-row" + (pick === e.revision ? " on" : "")}
                            onClick={() => setPick(e.revision)}
                        >
                            <Thumb asset={e.asset} size={64} />
                            <span>
                                <b>v{e.revision}</b> {e.asset.name}
                                {props.meta?.approvedRevision === e.revision && (
                                    <em className="ui-chip ok">
                                        <Star /> approved
                                    </em>
                                )}
                            </span>
                        </button>
                    ))}
                </div>
                {sel && (
                    <div className="hist-detail">
                        <div className="in-row">
                            <span>Compare v{sel.revision} with</span>
                            <select
                                aria-label="Compare with"
                                value={String(against)}
                                onChange={(e) => setAgainst(e.target.value === "current" ? "current" : +e.target.value)}
                            >
                                <option value="current">current editor state</option>
                                {revs
                                    .filter((e) => e.revision !== sel.revision)
                                    .map((e) => (
                                        <option key={e.revision} value={e.revision}>
                                            v{e.revision}
                                        </option>
                                    ))}
                            </select>
                        </div>
                        {diff && (
                            <div className="hist-diff">
                                {diff.identical ? (
                                    <p>Identical recipes.</p>
                                ) : (
                                    <ul>
                                        {diff.fields.map((f) => (
                                            <li key={f.field}>
                                                <code>{f.field}</code> {JSON.stringify(f.from)?.slice(0, 60)} → {JSON.stringify(f.to)?.slice(0, 60)}
                                            </li>
                                        ))}
                                        {diff.parts.added.length > 0 && <li>Parts added: {diff.parts.added.join(", ")}</li>}
                                        {diff.parts.removed.length > 0 && <li>Parts removed: {diff.parts.removed.join(", ")}</li>}
                                        {diff.parts.changed.length > 0 && (
                                            <li>Parts changed: {diff.parts.changed.map((c) => c.id + " (" + c.fields.join(", ") + ")").join("; ")}</li>
                                        )}
                                        {diff.parts.reordered && <li>Part order changed</li>}
                                        {diff.groups.added.length + diff.groups.removed.length > 0 && (
                                            <li>
                                                Groups: +{diff.groups.added.length} / −{diff.groups.removed.length}
                                            </li>
                                        )}
                                        {diff.edits.from !== diff.edits.to && (
                                            <li>
                                                Vertex edits {diff.edits.from} → {diff.edits.to}
                                            </li>
                                        )}
                                    </ul>
                                )}
                            </div>
                        )}
                        <div className="in-row">
                            <button
                                className="outlined"
                                onClick={() => props.restore(sel)}
                                title="Load this revision into the editor as an unsaved change (one undo step)"
                            >
                                <RotateCcw /> Restore v{sel.revision}
                            </button>
                            <button className="outlined" onClick={() => props.open(sel)}>
                                Open read-only copy in new tab
                            </button>
                            {props.meta?.approvedRevision !== sel.revision && (
                                <button className="primary" onClick={() => props.approve(sel.revision)}>
                                    <Check /> Approve v{sel.revision}
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    )
}

export function RecoveryDialog(props: {
    drafts: Draft[]
    latestRevision(id: string): number | undefined
    restore(d: Draft): void
    discard(d: Draft): void
    close(): void
}) {
    return (
        <Modal title="Recover unsaved work" onClose={props.close}>
            <p className="ui-note">
                Forma found unsaved changes from a window that was closed or crashed. Restoring opens them as unsaved tabs; nothing is written to the library
                until you save.
            </p>
            {props.drafts.map((d) => (
                <div key={d.session} className="rec">
                    <div>
                        <b>{new Date(d.savedAt).toLocaleString()}</b> · {d.tabs.length} unsaved tab{d.tabs.length > 1 ? "s" : ""}
                        <ul>
                            {d.tabs.map((t, i) => {
                                const latest = t.entryId ? props.latestRevision(t.entryId) : undefined
                                return (
                                    <li key={i}>
                                        {t.asset.name} {t.entryRevision ? "· based on v" + t.entryRevision : "· new"}
                                        {latest !== undefined && t.entryRevision !== undefined && latest > t.entryRevision && (
                                            <em className="warn"> · library has newer v{latest}</em>
                                        )}
                                    </li>
                                )
                            })}
                        </ul>
                    </div>
                    <div className="in-row">
                        <button className="primary" onClick={() => props.restore(d)}>
                            Restore
                        </button>
                        <button className="outlined" onClick={() => props.discard(d)}>
                            Discard
                        </button>
                    </div>
                </div>
            ))}
        </Modal>
    )
}

export function SettingsDialog(props: { close(): void }) {
    const s = useSettings()
    return (
        <Modal
            title="Settings"
            onClose={props.close}
            footer={
                <button className="outlined" onClick={() => settings.reset()}>
                    Reset layout & settings
                </button>
            }
        >
            <div className="set">
                <label className="lib-check">
                    <input type="checkbox" checked={s.confirmClose} onChange={(e) => settings.set({ confirmClose: e.target.checked })} /> Ask before closing
                    tabs with unsaved changes
                </label>
                <label className="lib-check">
                    <input type="checkbox" checked={s.perfOverlay} onChange={(e) => settings.set({ perfOverlay: e.target.checked })} /> Show FPS in the status
                    bar
                </label>
                <label className="lib-check">
                    <input type="checkbox" checked={s.grid} onChange={(e) => settings.set({ grid: e.target.checked })} /> Show grid
                </label>
                <div className="ui-field">
                    Default grid snap
                    <Segmented
                        label="Grid step"
                        value={s.snap.grid}
                        options={GRID_STEPS.map((g) => ({ value: g, label: g + " m" }))}
                        onChange={(grid) => settings.set({ snap: { ...s.snap, grid } })}
                    />
                </div>
                <div className="ui-field">
                    Rotation snap
                    <Segmented
                        label="Rotation step"
                        value={s.snap.angle}
                        options={ANGLE_STEPS.map((g) => ({ value: g, label: g + "°" }))}
                        onChange={(angle) => settings.set({ snap: { ...s.snap, angle } })}
                    />
                </div>
                <p className="ui-note">Layout, panel sizes, last workspace and snapping are stored in this browser (localStorage).</p>
            </div>
        </Modal>
    )
}

export function ShortcutsDialog(props: { commands: Command[]; close(): void }) {
    const groups = useMemo(() => {
        const g = new Map<string, Command[]>()
        for (const c of props.commands) if (c.shortcut) g.set(c.group, [...(g.get(c.group) ?? []), c])
        return [...g]
    }, [props.commands])
    return (
        <Modal title="Keyboard shortcuts" onClose={props.close} wide>
            <div className="keys">
                {groups.map(([group, list]) => (
                    <section key={group}>
                        <h4>{group}</h4>
                        {list.map((c) => (
                            <div key={c.id} className="keys-row">
                                <span>{c.title}</span>
                                <span>
                                    <kbd>{c.shortcut}</kbd>
                                    {c.alt && <kbd>{c.alt}</kbd>}
                                </span>
                            </div>
                        ))}
                    </section>
                ))}
                <section>
                    <h4>Viewport mouse</h4>
                    <div className="keys-row">
                        <span>Orbit</span>
                        <kbd>Right drag / Left drag (transform tools)</kbd>
                    </div>
                    <div className="keys-row">
                        <span>Pan</span>
                        <kbd>Middle drag</kbd>
                    </div>
                    <div className="keys-row">
                        <span>Box select</span>
                        <kbd>Left drag (Select) · Shift+drag</kbd>
                    </div>
                    <div className="keys-row">
                        <span>Add / toggle selection</span>
                        <kbd>Shift / Ctrl+click</kbd>
                    </div>
                    <div className="keys-row">
                        <span>Focus part</span>
                        <kbd>Double-click</kbd>
                    </div>
                </section>
            </div>
        </Modal>
    )
}

export type PaletteItem = { id: string; title: string; group: string; shortcut?: string; run(): void }
export function CommandPalette(props: { items: PaletteItem[]; close(): void }) {
    const [q, setQ] = useState("")
    const [i, setI] = useState(0)
    const list = useRef<HTMLDivElement>(null)
    const found = useMemo(
        () =>
            props.items
                .map((it) => ({ it, s: fuzzy(q, it.title + " " + it.group) }))
                .filter((x) => x.s >= 0)
                .sort((a, b) => a.s - b.s)
                .slice(0, 60)
                .map((x) => x.it),
        [q, props.items]
    )
    useEffect(() => {
        setI(0)
    }, [q])
    useEffect(() => {
        list.current?.children[i]?.scrollIntoView({ block: "nearest" })
    }, [i])
    const run = (it?: PaletteItem) => {
        if (!it) return
        props.close()
        it.run()
    }
    return (
        <div className="ui-overlay top" onMouseDown={props.close}>
            <div className="palette-box" role="dialog" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
                <div className="ui-search">
                    <Search />
                    <input
                        autoFocus
                        aria-label="Command"
                        placeholder="Type a command or asset name…"
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "ArrowDown") (e.preventDefault(), setI(Math.min(found.length - 1, i + 1)))
                            if (e.key === "ArrowUp") (e.preventDefault(), setI(Math.max(0, i - 1)))
                            if (e.key === "Enter") run(found[i])
                            if (e.key === "Escape") props.close()
                            e.stopPropagation()
                        }}
                    />
                </div>
                <div className="palette-list" ref={list} role="listbox">
                    {found.map((it, j) => (
                        <button
                            key={it.id}
                            role="option"
                            aria-selected={j === i}
                            className={j === i ? "on" : ""}
                            onMouseEnter={() => setI(j)}
                            onClick={() => run(it)}
                        >
                            <span>{it.title}</span>
                            <small>{it.group}</small>
                            {it.shortcut && <kbd>{it.shortcut}</kbd>}
                        </button>
                    ))}
                    {!found.length && <p className="lib-empty">No matching command</p>}
                </div>
            </div>
        </div>
    )
}
