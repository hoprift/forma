/**
 * Library workspace: virtualised grid/list for 1000+ assets, advanced search, combinable filters, sorting,
 * Ctrl/Shift multi-selection, context menu and batch operations (tags, collections, export, archive).
 */
import React, { useEffect, useMemo, useRef, useState } from "react"
import { LayoutGrid, List, Search, X, Star, Tag, FolderInput, Download, Archive, ArchiveRestore, Copy, SlidersHorizontal, Route } from "lucide-react"
import { MigrationPanel } from "./MigrationPanel"
import { zipSync, strToU8 } from "three/addons/libs/fflate.module.js"
import type { Asset, Entry } from "../../catalog"
import { families } from "../../catalog"
import { glb } from "../../glb"
import runtimeText from "../../runtime.js?raw"
import { Thumb } from "./Thumb"
import { filterItems, sortItems, type Item, type Filter, type Sort } from "./items"
import { api, type LibraryState } from "./client"
import { useSettings, settings, pushRecent } from "../editor/settings"
import { IconButton, Modal, useContextMenu, Segmented, type MenuItem } from "../components/controls"
import { STATUSES } from "../core/meta"
import { ASSET_TYPES } from "../core/budgets"

export type LibraryActions = {
    open(asset: Asset, entry?: Entry, newTab?: boolean): void
    refresh(): Promise<void>
    notify(m: string, kind?: "info" | "error"): void
    download(data: Blob | string, name: string): void
    history(id: string): void
}
export function useVirtual(count: number, itemHeight: number, cols: number, ref: React.RefObject<HTMLElement | null>) {
    const [range, setRange] = useState({ top: 0, height: 800 })
    useEffect(() => {
        const el = ref.current
        if (!el) return
        const update = () => setRange({ top: el.scrollTop, height: el.clientHeight })
        update()
        el.addEventListener("scroll", update, { passive: true })
        const ro = new ResizeObserver(update)
        ro.observe(el)
        return () => {
            el.removeEventListener("scroll", update)
            ro.disconnect()
        }
    }, [ref])
    const rows = Math.ceil(count / cols)
    const first = Math.max(0, Math.floor(range.top / itemHeight) - 2)
    const last = Math.min(rows, Math.ceil((range.top + range.height) / itemHeight) + 2)
    return { start: first * cols, end: Math.min(count, last * cols), offset: first * itemHeight, total: rows * itemHeight }
}

export function LibraryWorkspace(props: {
    library: LibraryState
    items: Item[]
    filter: Filter
    setFilter(f: Filter): void
    actions: LibraryActions
    activeKey?: string
}) {
    const s = useSettings()
    const { library, filter, setFilter, actions } = props
    const [selected, setSelected] = useState<string[]>([])
    const [anchor, setAnchor] = useState<string>()
    const [dialog, setDialog] = useState<"" | "tags" | "collection" | "export">("")
    const [migration, setMigration] = useState(() => location.hash === "#library/migration")
    const [busy, setBusy] = useState("")
    const scroller = useRef<HTMLDivElement>(null)
    const [width, setWidth] = useState(800)
    const menu = useContextMenu()
    useEffect(() => {
        const el = scroller.current
        if (!el) return
        const ro = new ResizeObserver(() => setWidth(el.clientWidth))
        ro.observe(el)
        return () => ro.disconnect()
    }, [])
    const members = useMemo(() => {
        if (!filter.view.startsWith("collection:")) return undefined
        return new Set(library.collections.find((c) => c.id === filter.view.slice(11))?.members ?? [])
    }, [filter.view, library.collections])
    const visible = useMemo(
        () => sortItems(filterItems(props.items, filter, { recent: s.recent, members }), s.library.sort, s.recent, filter.view),
        [props.items, filter, s.recent, members, s.library.sort]
    )
    const grid = s.library.view === "grid"
    const thumb = s.library.thumb
    const cell = grid ? thumb + 16 : 0
    const cols = grid ? Math.max(1, Math.floor((width - 16) / (cell + 8))) : 1
    const rowH = grid ? thumb + 52 : 40
    const v = useVirtual(visible.length, rowH, cols, scroller)
    const sel = new Set(selected)
    const saved = selected.filter((k) => visible.find((i) => i.key === k && !i.preset))
    const tracks = useMemo(() => [...new Set(props.items.map((i) => i.track).filter(Boolean))].sort() as string[], [props.items])
    const tags = useMemo(() => [...new Set(props.items.flatMap((i) => i.meta?.tags ?? []))].sort(), [props.items])
    const click = (e: React.MouseEvent, it: Item) => {
        if (e.shiftKey && anchor) {
            const keys = visible.map((i) => i.key)
            const a = keys.indexOf(anchor),
                b = keys.indexOf(it.key)
            if (a >= 0 && b >= 0) return setSelected([...new Set([...selected, ...keys.slice(Math.min(a, b), Math.max(a, b) + 1)])])
        }
        if (e.ctrlKey || e.metaKey) setSelected(sel.has(it.key) ? selected.filter((k) => k !== it.key) : [...selected, it.key])
        else setSelected([it.key])
        setAnchor(it.key)
    }
    const open = (it: Item, newTab = false) => {
        pushRecent(it.key)
        actions.open(it.asset, it.entry, newTab)
    }
    const meta = async (input: Record<string, unknown>, done: string) => {
        try {
            setBusy(done)
            const r = await api<{ failed?: { id: string; error: string }[] }>("assets_meta", input)
            await actions.refresh()
            actions.notify(done + (r.failed?.length ? " · " + r.failed.length + " failed" : ""))
        } catch (e) {
            actions.notify((e as Error).message, "error")
        } finally {
            setBusy("")
        }
    }
    const copyIds = (keys: string[]) => {
        void navigator.clipboard?.writeText(keys.join("\n"))
        actions.notify(keys.length === 1 ? "Copied asset ID " + keys[0] : "Copied " + keys.length + " asset IDs")
    }
    const itemMenu = (it: Item): MenuItem[] => {
        const keys = sel.has(it.key) ? selected : [it.key]
        const ids = keys.filter((k) => !props.items.find((i) => i.key === k)?.preset)
        const archived = it.status === "Archived"
        return [
            { label: "Open", shortcut: "Enter", onClick: () => open(it) },
            { label: "Open in new tab", onClick: () => open(it, true) },
            { label: "Copy asset ID", shortcut: "Ctrl+C", onClick: () => copyIds(keys) },
            "separator",
            {
                label: it.meta?.favorite ? "Remove from favourites" : "Add to favourites",
                disabled: it.preset,
                onClick: () => meta({ ids, patch: { favorite: !it.meta?.favorite } }, it.meta?.favorite ? "Removed favourite" : "Added favourite"),
            },
            { label: "Add tags…", disabled: !ids.length, onClick: () => setDialog("tags") },
            { label: "Add to collection…", disabled: !ids.length, onClick: () => setDialog("collection") },
            ...(filter.view.startsWith("collection:")
                ? [{ label: "Remove from this collection", disabled: !ids.length, onClick: () => collection(filter.view.slice(11), ids, false) }]
                : []),
            ...STATUSES.filter((st) => st !== "Archived" && st !== it.status && !it.preset).map((st) => ({
                label: "Set status: " + st,
                onClick: () => meta({ ids, patch: { status: st } }, "Status " + st),
            })),
            "separator",
            { label: "Export…", onClick: () => setDialog("export") },
            { label: "Version history", disabled: it.preset, onClick: () => actions.history(it.key) },
            {
                label: archived ? "Restore" : "Archive",
                disabled: !ids.length,
                onClick: () => meta({ ids, archive: !archived }, archived ? "Restored " + ids.length : "Archived " + ids.length),
            },
        ]
    }
    const collection = async (id: string, ids: string[], add = true) => {
        try {
            await api("assets_collection", { action: add ? "assign" : "unassign", id, assets: ids })
            await actions.refresh()
            actions.notify((add ? "Added " : "Removed ") + ids.length + (add ? " to " : " from ") + (library.collections.find((c) => c.id === id)?.name ?? id))
        } catch (e) {
            actions.notify((e as Error).message, "error")
        }
    }
    const setF = (patch: Partial<Filter>) => setFilter({ ...filter, ...patch })
    const chips = [
        filter.status && ["status", filter.status],
        filter.assetType && ["assetType", filter.assetType],
        filter.track && ["track", filter.track],
        filter.tag && ["tag", "#" + filter.tag],
        filter.category && ["category", filter.category],
    ].filter(Boolean) as [keyof Filter, string][]
    if (migration)
        return (
            <MigrationPanel
                items={props.items}
                notify={actions.notify}
                download={actions.download}
                back={() => {
                    setMigration(false)
                    if (location.hash === "#library/migration") history.replaceState(null, "", "#library")
                }}
            />
        )
    return (
        <div
            className="lib"
            onKeyDown={(e) => {
                if ((e.target as HTMLElement).tagName === "INPUT") return
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
                    e.preventDefault()
                    setSelected(visible.map((i) => i.key))
                }
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && selected.length) copyIds(selected)
                if (e.key === "Enter" && selected.length === 1) {
                    const it = visible.find((i) => i.key === selected[0])
                    if (it) open(it)
                }
                if (e.key === "Escape") setSelected([])
            }}
        >
            <div className="lib-bar">
                <div className="ui-search wide">
                    <Search />
                    <input
                        aria-label="Search library"
                        placeholder="Search assets… (tag:wood status:approved track:rio type:vehicles tris:<800 id:97b4)"
                        value={filter.query}
                        onChange={(e) => setF({ query: e.target.value })}
                    />
                    {filter.query && <IconButton label="Clear" icon={<X />} onClick={() => setF({ query: "" })} />}
                </div>
                <select
                    aria-label="Filter status"
                    value={filter.status ?? ""}
                    onChange={(e) => setF({ status: (e.target.value || undefined) as Filter["status"] })}
                >
                    <option value="">Any status</option>
                    {STATUSES.map((st) => (
                        <option key={st}>{st}</option>
                    ))}
                </select>
                <select aria-label="Filter type" value={filter.assetType ?? ""} onChange={(e) => setF({ assetType: e.target.value || undefined })}>
                    <option value="">Any type</option>
                    {ASSET_TYPES.map((t) => (
                        <option key={t}>{t}</option>
                    ))}
                </select>
                <select aria-label="Filter track" value={filter.track ?? ""} onChange={(e) => setF({ track: e.target.value || undefined })}>
                    <option value="">Any track</option>
                    {tracks.map((t) => (
                        <option key={t}>{t}</option>
                    ))}
                </select>
                <select aria-label="Filter tag" value={filter.tag ?? ""} onChange={(e) => setF({ tag: e.target.value || undefined })}>
                    <option value="">Any tag</option>
                    {tags.map((t) => (
                        <option key={t}>{t}</option>
                    ))}
                </select>
                <select aria-label="Category" value={filter.category ?? ""} onChange={(e) => setF({ category: e.target.value || undefined })}>
                    <option value="">Any category</option>
                    {["Architecture", "Nature", "Outdoor", "Urban", "Scenes"].map((c) => (
                        <option key={c}>{c}</option>
                    ))}
                </select>
                <div className="spacer" />
                <label className="lib-sort">
                    <SlidersHorizontal />
                    <select
                        aria-label="Sort"
                        value={s.library.sort}
                        onChange={(e) => settings.set({ library: { ...s.library, sort: e.target.value as Sort } })}
                    >
                        <option value="name">Name</option>
                        <option value="updated">Date</option>
                        <option value="status">Status</option>
                        <option value="triangles">Triangles</option>
                    </select>
                </label>
                <label className="lib-check">
                    <input type="checkbox" checked={filter.showArchived} onChange={(e) => setF({ showArchived: e.target.checked })} /> Archived
                </label>
                {grid && (
                    <input
                        className="lib-size"
                        type="range"
                        aria-label="Thumbnail size"
                        min={72}
                        max={240}
                        step={8}
                        value={thumb}
                        onChange={(e) => settings.set({ library: { ...s.library, thumb: +e.target.value } })}
                    />
                )}
                <IconButton label="Racing migration" icon={<Route />} onClick={() => setMigration(true)} />
                <Segmented
                    label="Library view"
                    value={s.library.view}
                    options={[
                        { value: "grid", label: <LayoutGrid />, title: "Grid view" },
                        { value: "list", label: <List />, title: "List view" },
                    ]}
                    onChange={(view) => settings.set({ library: { ...s.library, view } })}
                />
            </div>
            {(chips.length > 0 || selected.length > 0) && (
                <div className="lib-sub">
                    {chips.map(([k, label]) => (
                        <span className="ui-chip" key={k}>
                            {label}
                            <button aria-label={"Remove filter " + label} onClick={() => setF({ [k]: undefined })}>
                                ×
                            </button>
                        </span>
                    ))}
                    <div className="spacer" />
                    {selected.length > 0 && (
                        <div className="lib-batch" role="toolbar" aria-label="Batch actions">
                            <span>
                                <b>{selected.length}</b> selected{saved.length !== selected.length ? " · " + saved.length + " saved" : ""}
                            </span>
                            <IconButton label="Copy asset IDs" icon={<Copy />} onClick={() => copyIds(selected)} />
                            <IconButton label="Batch tagging" icon={<Tag />} disabled={!saved.length} onClick={() => setDialog("tags")} />
                            <IconButton label="Add to collection" icon={<FolderInput />} disabled={!saved.length} onClick={() => setDialog("collection")} />
                            <IconButton label="Batch export" icon={<Download />} onClick={() => setDialog("export")} />
                            <IconButton
                                label="Archive"
                                icon={<Archive />}
                                disabled={!saved.length}
                                onClick={() => meta({ ids: saved, archive: true }, "Archived " + saved.length)}
                            />
                            <IconButton
                                label="Restore"
                                icon={<ArchiveRestore />}
                                disabled={!saved.length}
                                onClick={() => meta({ ids: saved, archive: false }, "Restored " + saved.length)}
                            />
                            <IconButton label="Clear selection" icon={<X />} onClick={() => setSelected([])} />
                        </div>
                    )}
                </div>
            )}
            <div
                className="lib-scroll"
                ref={scroller}
                tabIndex={0}
                aria-label={visible.length + " assets"}
                onClick={(e) => e.target === e.currentTarget && setSelected([])}
            >
                <div style={{ height: v.total, position: "relative" }}>
                    <div
                        className={grid ? "lib-grid" : "lib-list"}
                        style={{ transform: "translateY(" + v.offset + "px)", gridTemplateColumns: grid ? "repeat(" + cols + ", " + cell + "px)" : undefined }}
                    >
                        {!grid && v.start === 0 && null}
                        {visible.slice(v.start, v.end).map((it) => (
                            <div
                                key={it.key}
                                role="option"
                                aria-selected={sel.has(it.key)}
                                className={
                                    "lib-item tile" +
                                    (sel.has(it.key) ? " selected" : "") +
                                    (props.activeKey === it.key ? " current" : "") +
                                    (it.status === "Archived" ? " archived" : "")
                                }
                                style={grid ? { height: rowH - 8 } : undefined}
                                draggable
                                onDragStart={(e) => {
                                    const keys = sel.has(it.key) ? selected : [it.key]
                                    e.dataTransfer.setData("forma/assets", JSON.stringify(keys))
                                    e.dataTransfer.setData("text/plain", keys.join("\n"))
                                }}
                                onClick={(e) => click(e, it)}
                                onDoubleClick={() => open(it)}
                                onContextMenu={(e) => {
                                    if (!sel.has(it.key)) setSelected([it.key])
                                    menu.open(e, itemMenu(it))
                                }}
                                title={it.asset.name + (it.entry ? " · v" + it.entry.revision : " · preset") + "\n" + it.key}
                            >
                                <div className="lib-thumb" style={grid ? { width: thumb, height: thumb } : undefined}>
                                    <Thumb asset={it.asset} size={grid ? thumb : 64} />
                                </div>
                                <div className="lib-text">
                                    <span className="lib-name">{it.asset.name}</span>
                                    <span className="lib-info">
                                        <i className={"st st-" + it.status.replace(" ", "").toLowerCase()} title={it.status} />
                                        {it.entry ? "v" + it.entry.revision : "preset"}
                                        {it.meta?.approvedRevision ? " · ✓v" + it.meta.approvedRevision : ""}
                                        {!grid && (
                                            <>
                                                {" "}
                                                · {families[it.asset.kind][1]} · {it.assetType}
                                                {it.track ? " · " + it.track : ""}
                                            </>
                                        )}
                                    </span>
                                </div>
                                {!grid && (
                                    <>
                                        <code className="lib-tris">{it.triangles?.toLocaleString("en-US") ?? "–"}</code>
                                        <span className="lib-date">{it.updatedAt?.slice(0, 10) ?? ""}</span>
                                        <span className="lib-tags">{it.meta?.tags.slice(0, 3).join(", ")}</span>
                                    </>
                                )}
                                {!it.preset && (
                                    <button
                                        className={"lib-fav" + (it.meta?.favorite ? " on" : "")}
                                        aria-label={it.meta?.favorite ? "Remove favourite " + it.asset.name : "Add favourite " + it.asset.name}
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            meta(
                                                { ids: [it.key], patch: { favorite: !it.meta?.favorite } },
                                                it.meta?.favorite ? "Removed favourite" : "Added favourite"
                                            )
                                        }}
                                    >
                                        <Star fill={it.meta?.favorite ? "currentColor" : "none"} />
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
                {!visible.length && <p className="lib-empty">No assets match. {filter.query || chips.length ? "Clear the search or filters." : ""}</p>}
            </div>
            <div className="lib-foot">
                {visible.length} of {props.items.length} assets {busy && "· " + busy + "…"}
            </div>
            {menu.node}
            {dialog === "tags" && (
                <TagDialog
                    ids={saved.length ? saved : selected}
                    close={() => setDialog("")}
                    run={(add, remove) =>
                        meta(
                            { ids: saved, ...(add.length ? { addTags: add } : {}), ...(remove.length ? { removeTags: remove } : {}) },
                            "Updated tags on " + saved.length
                        )
                    }
                    known={tags}
                />
            )}
            {dialog === "collection" && (
                <Modal title={"Add " + saved.length + " assets to collection"} onClose={() => setDialog("")}>
                    <div className="ui-list">
                        {library.collections.map((c) => (
                            <button
                                key={c.id}
                                className="ui-option"
                                onClick={() => {
                                    setDialog("")
                                    collection(c.id, saved)
                                }}
                            >
                                {c.name}
                                <small>
                                    {c.count}
                                    {c.auto ? " · auto" : ""}
                                </small>
                            </button>
                        ))}
                    </div>
                </Modal>
            )}
            {dialog === "export" && (
                <ExportDialog
                    items={props.items.filter((i) => sel.has(i.key))}
                    close={() => setDialog("")}
                    download={actions.download}
                    notify={actions.notify}
                />
            )}
        </div>
    )
}
function TagDialog({ ids, close, run, known }: { ids: string[]; close(): void; run(add: string[], remove: string[]): void; known: string[] }) {
    const [add, setAdd] = useState("")
    const [remove, setRemove] = useState<string[]>([])
    const list = add
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    return (
        <Modal
            title={"Tag " + ids.length + " assets"}
            onClose={close}
            footer={
                <button className="primary" disabled={!list.length && !remove.length} onClick={() => (close(), run(list, remove))}>
                    Apply
                </button>
            }
        >
            <label className="ui-field">
                Add tags (comma separated)
                <input
                    autoFocus
                    value={add}
                    onChange={(e) => setAdd(e.target.value)}
                    list="known-tags"
                    onKeyDown={(e) => e.key === "Enter" && (list.length || remove.length) && (close(), run(list, remove))}
                />
                <datalist id="known-tags">
                    {known.map((t) => (
                        <option key={t} value={t} />
                    ))}
                </datalist>
            </label>
            {known.length > 0 && (
                <div className="ui-field">
                    Remove tags
                    <div className="in-tags">
                        {known.map((t) => (
                            <label key={t} className={"ui-chip" + (remove.includes(t) ? " on" : "")}>
                                <input
                                    type="checkbox"
                                    checked={remove.includes(t)}
                                    onChange={(e) => setRemove(e.target.checked ? [...remove, t] : remove.filter((x) => x !== t))}
                                />
                                {t}
                            </label>
                        ))}
                    </div>
                </div>
            )}
        </Modal>
    )
}
/** Batch export runs locally in the browser: GLB per chosen LOD, recipe JSON or ZIP packages, bundled in one ZIP. */
function ExportDialog({
    items,
    close,
    download,
    notify,
}: {
    items: Item[]
    close(): void
    download(d: Blob | string, n: string): void
    notify(m: string, k?: "info" | "error"): void
}) {
    const [lods, setLods] = useState([0])
    const [formats, setFormats] = useState<string[]>(["glb"])
    const [progress, setProgress] = useState<string>()
    const go = async () => {
        try {
            const files: Record<string, Uint8Array> = {}
            let n = 0
            for (const it of items) {
                setProgress(++n + " / " + items.length + " · " + it.asset.name)
                const base = (it.asset.name.replace(/[^\w-]+/g, "_") + "-" + (it.entry ? "v" + it.entry.revision : it.key)).slice(0, 80)
                if (formats.includes("json")) files[base + ".json"] = strToU8(JSON.stringify(it.asset, null, 2))
                if (formats.includes("glb")) for (const l of lods) files[base + "-lod" + l + ".glb"] = new Uint8Array(await glb(it.asset, l))
                if (formats.includes("zip")) {
                    const pkg: Record<string, Uint8Array> = { "runtime.js": strToU8(runtimeText), "recipe.json": strToU8(JSON.stringify(it.asset, null, 2)) }
                    for (let l = 0; l < 3; l++) pkg["lod" + l + ".glb"] = new Uint8Array(await glb(it.asset, l))
                    files[base + ".zip"] = zipSync(pkg)
                }
                await new Promise((r) => setTimeout(r))
            }
            download(new Blob([new Uint8Array(zipSync(files))]), "forma-export-" + items.length + ".zip")
            notify("Exported " + Object.keys(files).length + " files")
            close()
        } catch (e) {
            notify(String(e), "error")
            setProgress(undefined)
        }
    }
    const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
    return (
        <Modal
            title={"Export " + items.length + " assets"}
            onClose={close}
            footer={
                <button className="primary" disabled={!!progress || !formats.length || (formats.includes("glb") && !lods.length) || !items.length} onClick={go}>
                    {progress ?? "Export ZIP"}
                </button>
            }
        >
            <div className="ui-field">
                Formats
                <div className="in-row">
                    {[
                        ["glb", "GLB"],
                        ["json", "Recipe JSON"],
                        ["zip", "Runtime package (3 LODs + runtime.js)"],
                    ].map(([f, l]) => (
                        <label key={f} className="lib-check">
                            <input type="checkbox" checked={formats.includes(f)} onChange={() => setFormats(toggle(formats, f))} /> {l}
                        </label>
                    ))}
                </div>
            </div>
            <div className="ui-field">
                GLB detail levels
                <div className="in-row">
                    {[0, 1, 2].map((l) => (
                        <label key={l} className="lib-check">
                            <input type="checkbox" checked={lods.includes(l)} onChange={() => setLods(toggle(lods, l).sort())} /> LOD {l}
                        </label>
                    ))}
                </div>
            </div>
        </Modal>
    )
}
