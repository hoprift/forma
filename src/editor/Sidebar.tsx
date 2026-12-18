/**
 * Left sidebar panels: compact asset browser, collections tree (create, rename, nest, delete, drag & drop,
 * auto rules) and favourites. The Outliner panel comes from src/modeling/Outliner.tsx.
 */
import React, { useLayoutEffect, useMemo, useRef, useState } from "react"
import { ArrowDownAZ, Search, X, Plus, ChevronDown, ChevronRight, Folder, FolderCog, Star, SlidersHorizontal, LayoutGrid, List } from "lucide-react"
import { preset, type Asset, type Entry } from "../../catalog"
import { IconButton, Modal, useContextMenu } from "../components/controls"
import { Thumb } from "../library/Thumb"
import { filterItems, sortItems, type Item, type Filter } from "../library/items"
import { api, type LibraryState, type ResolvedCollection } from "../library/client"
import { useVirtual } from "../library/LibraryWorkspace"
import { pushRecent, settings, useSettings } from "./settings"

type Open = (asset: Asset, entry?: Entry, newTab?: boolean) => void
type Notify = (m: string, kind?: "info" | "error") => void

export function LibraryPanel(props: { items: Item[]; activeKey?: string; open: Open; scenes: boolean; showAll(): void }) {
    const s = useSettings()
    const [query, setQuery] = useState("")
    const [sorted, setSorted] = useState(false)
    const ref = useRef<HTMLDivElement>(null)
    const list = useMemo(() => {
        const f: Filter = {
            query,
            view: "all",
            showArchived: false,
        }
        const out = filterItems(props.items, f, { recent: s.recent }).filter((i) => (i.asset.kind === "promenade") === props.scenes)
        return sorted ? sortItems(out, "name", s.recent, "all") : out
    }, [props.items, query, s.recent, props.scenes, sorted])
    const gallery = s.sidebarGallery
    const rowHeight = gallery ? 124 : 56
    const columns = gallery ? 2 : 1
    const v = useVirtual(list.length, rowHeight, columns, ref)
    // Keep the first visible asset in view when changing the number of columns.
    const anchor = useRef(0)
    useLayoutEffect(() => {
        if (ref.current) ref.current.scrollTop = Math.floor(anchor.current / columns) * rowHeight
    }, [columns, rowHeight])
    return (
        <div className="sb-panel">
            <div className="sb-head">
                <h3>
                    {props.scenes ? "Scene" : "Asset"} Library <small>{list.length}</small>
                </h3>
                <IconButton
                    label={gallery ? "Show asset list" : "Show asset gallery"}
                    icon={gallery ? <List /> : <LayoutGrid />}
                    onClick={() => {
                        anchor.current = Math.floor((ref.current?.scrollTop ?? 0) / rowHeight) * columns
                        settings.set({ sidebarGallery: !gallery })
                    }}
                />
                <IconButton label="New custom model" icon={<Plus />} onClick={() => props.open(preset("assembly"), undefined, true)} />
                <IconButton label="Open library workspace" icon={<SlidersHorizontal />} onClick={props.showAll} />
            </div>
            <div className="ui-search">
                <Search />
                <input
                    placeholder={props.scenes ? "Search scenes…" : "Search assets…"}
                    aria-label="Search sidebar"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                />
                {query && <IconButton label="Clear" icon={<X />} onClick={() => setQuery("")} />}
                <IconButton label="Sort alphabetically" icon={<ArrowDownAZ />} active={sorted} onClick={() => setSorted(!sorted)} />
            </div>
            <div className="sb-scroll" ref={ref}>
                <div style={{ height: v.total, position: "relative" }}>
                    <div
                        className={gallery ? "sb-gallery" : undefined}
                        style={{ transform: "translateY(" + v.offset + "px)", gridAutoRows: rowHeight }}
                    >
                        {list.slice(v.start, v.end).map((it) => (
                            <button
                                key={it.key}
                                className={"tile sb-row" + (props.activeKey === it.key ? " selected" : "")}
                                draggable
                                onDragStart={(e) => {
                                    e.dataTransfer.setData("forma/assets", JSON.stringify([it.key]))
                                    e.dataTransfer.setData("text/plain", it.key)
                                }}
                                onClick={(e) => {
                                    pushRecent(it.key)
                                    props.open(it.asset, it.entry, e.ctrlKey || e.metaKey)
                                }}
                                title={it.asset.name + (it.entry ? " · v" + it.entry.revision : " · preset") + " (Ctrl+click: new tab)"}
                            >
                                <Thumb asset={it.asset} size={gallery ? 120 : 48} />
                                <span>
                                    <b>{it.asset.name}</b>
                                    <small>
                                        {it.entry ? "v" + it.entry.revision + " · " + it.status : "Preset"}
                                        {it.meta?.favorite ? " ★" : ""}
                                    </small>
                                </span>
                            </button>
                        ))}
                    </div>
                </div>
                {!list.length && <p className="lib-empty">No matches</p>}
            </div>
        </div>
    )
}

export function FavoritesPanel(props: { items: Item[]; activeKey?: string; open: Open }) {
    const s = useSettings()
    const favs = props.items.filter((i) => i.meta?.favorite && i.status !== "Archived")
    const recent = s.recent
        .map((k) => props.items.find((i) => i.key === k))
        .filter(Boolean)
        .slice(0, 12) as Item[]
    const row = (it: Item) => (
        <button
            key={it.key}
            className={"tile sb-row" + (props.activeKey === it.key ? " selected" : "")}
            onClick={() => (pushRecent(it.key), props.open(it.asset, it.entry))}
        >
            <Thumb asset={it.asset} size={48} />
            <span>
                {it.asset.name}
                <small>{it.entry ? "v" + it.entry.revision : "Preset"}</small>
            </span>
        </button>
    )
    return (
        <div className="sb-panel">
            <div className="sb-scroll">
                <h4 className="sb-sub">
                    <Star /> Favourites <small>{favs.length}</small>
                </h4>
                {favs.map(row)}
                {!favs.length && <p className="lib-empty">Star assets in the library or inspector.</p>}
                <h4 className="sb-sub">Recent</h4>
                {recent.map(row)}
                {!recent.length && <p className="lib-empty">Nothing opened yet.</p>}
            </div>
        </div>
    )
}

type Node = ResolvedCollection & { children: Node[] }
export function CollectionsPanel(props: { library: LibraryState; refresh(): Promise<void>; notify: Notify; active: string; show(view: Filter["view"]): void }) {
    const [closed, setClosed] = useState<string[]>(["tracks"])
    const [edit, setEdit] = useState<{ mode: "create" | "rename" | "rule"; parent?: string; c?: ResolvedCollection }>()
    const [over, setOver] = useState<string>()
    const menu = useContextMenu()
    const tree = useMemo(() => {
        const nodes = new Map<string, Node>(props.library.collections.map((c) => [c.id, { ...c, children: [] }]))
        const roots: Node[] = []
        for (const n of nodes.values()) (n.parent && nodes.get(n.parent) ? nodes.get(n.parent)!.children : roots).push(n)
        const sort = (l: Node[]) => (l.sort((a, b) => a.name.localeCompare(b.name)), l.forEach((n) => sort(n.children)), l)
        return sort(roots)
    }, [props.library.collections])
    const op = async (input: Record<string, unknown>, done?: string) => {
        try {
            await api("assets_collection", input)
            await props.refresh()
            if (done) props.notify(done)
        } catch (e) {
            props.notify((e as Error).message, "error")
        }
    }
    const drop = (e: React.DragEvent, target: string | undefined) => {
        e.preventDefault()
        setOver(undefined)
        const assets = e.dataTransfer.getData("forma/assets")
        const col = e.dataTransfer.getData("forma/collection")
        if (assets && target) {
            const ids = (JSON.parse(assets) as string[]).filter((k) => props.library.entries.some((en) => en.id === k))
            if (!ids.length) return props.notify("Presets cannot join collections. Save them first.", "error")
            op({ action: "assign", id: target, assets: ids }, "Added " + ids.length + " to " + props.library.collections.find((c) => c.id === target)?.name)
        } else if (col && col !== target) op({ action: "move", id: col, parent: target }, "Moved collection")
    }
    const row = (n: Node, depth: number): React.ReactNode => (
        <React.Fragment key={n.id}>
            <div
                className={"col-row" + (props.active === "collection:" + n.id ? " on" : "") + (over === n.id ? " over" : "")}
                style={{ paddingLeft: 6 + depth * 14 }}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("forma/collection", n.id)}
                onDragOver={(e) => (e.preventDefault(), setOver(n.id))}
                onDragLeave={() => setOver(undefined)}
                onDrop={(e) => (e.stopPropagation(), drop(e, n.id))}
                onClick={() => props.show(("collection:" + n.id) as Filter["view"])}
                onContextMenu={(e) =>
                    menu.open(e, [
                        { label: "Show assets", onClick: () => props.show(("collection:" + n.id) as Filter["view"]) },
                        { label: "New sub-collection…", onClick: () => setEdit({ mode: "create", parent: n.id }) },
                        { label: "Rename…", onClick: () => setEdit({ mode: "rename", c: n }) },
                        { label: "Auto rule…", onClick: () => setEdit({ mode: "rule", c: n }) },
                        ...(n.parent ? [{ label: "Move to top level", onClick: () => op({ action: "move", id: n.id }, "Moved collection") }] : []),
                        "separator",
                        {
                            label: "Delete collection",
                            danger: true,
                            onClick: () =>
                                confirm("Delete collection “" + n.name + "”? Assets stay in the library; sub-collections move up one level.") &&
                                op({ action: "delete", id: n.id }, "Deleted collection " + n.name),
                        },
                    ])
                }
                role="treeitem"
                aria-expanded={n.children.length ? !closed.includes(n.id) : undefined}
                aria-selected={props.active === "collection:" + n.id}
            >
                <button
                    className="col-twisty"
                    aria-label={closed.includes(n.id) ? "Expand " + n.name : "Collapse " + n.name}
                    style={{ visibility: n.children.length ? "visible" : "hidden" }}
                    onClick={(e) => (e.stopPropagation(), setClosed(closed.includes(n.id) ? closed.filter((x) => x !== n.id) : [...closed, n.id]))}
                >
                    {closed.includes(n.id) ? <ChevronRight /> : <ChevronDown />}
                </button>
                {n.auto ? <FolderCog /> : <Folder />}
                <span>{n.name}</span>
                <small title={n.direct + " direct, " + n.count + " incl. sub-collections" + (n.auto ? " · auto rule" : "")}>{n.count}</small>
            </div>
            {!closed.includes(n.id) && n.children.map((c) => row(c, depth + 1))}
        </React.Fragment>
    )
    return (
        <div className="sb-panel">
            <div className="sb-head">
                <h3>
                    Collections <small>{props.library.collections.length}</small>
                </h3>
                <IconButton label="New collection" icon={<Plus />} onClick={() => setEdit({ mode: "create" })} />
            </div>
            <div className="sb-scroll" role="tree" aria-label="Collections" onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, undefined)}>
                {(
                    [
                        ["all", "All assets"],
                        ["saved", "Saved assets"],
                        ["presets", "Generator presets"],
                        ["favorites", "Favourites"],
                        ["recent", "Recent"],
                        ["archived", "Archive"],
                    ] as const
                ).map(([v, l]) => (
                    <div
                        key={v}
                        className={"col-row" + (props.active === v ? " on" : "")}
                        onClick={() => props.show(v)}
                        role="treeitem"
                        aria-selected={props.active === v}
                    >
                        <span className="col-twisty" />
                        {v === "favorites" ? <Star /> : <Folder />}
                        <span>{l}</span>
                    </div>
                ))}
                <hr />
                {tree.map((n) => row(n, 0))}
                <p className="ui-note">Drag assets onto a collection. Drag collections to nest them; drop on empty space to move to the top level.</p>
            </div>
            {menu.node}
            {edit && <CollectionDialog edit={edit} collections={props.library.collections} close={() => setEdit(undefined)} run={op} />}
        </div>
    )
}
function CollectionDialog({
    edit,
    close,
    run,
    collections,
}: {
    edit: { mode: "create" | "rename" | "rule"; parent?: string; c?: ResolvedCollection }
    close(): void
    run(i: Record<string, unknown>, done?: string): Promise<void>
    collections: ResolvedCollection[]
}) {
    const c = edit.c
    const [name, setName] = useState(c?.name ?? "")
    const [rule, setRule] = useState({
        query: c?.rule?.query ?? "",
        track: c?.rule?.track ?? "",
        assetType: c?.rule?.assetType ?? "",
        tag: c?.rule?.tag ?? "",
        status: c?.rule?.status ?? "",
    })
    const go = async () => {
        if (edit.mode === "create") await run({ action: "create", name: name.trim(), parent: edit.parent }, "Created collection " + name.trim())
        else if (edit.mode === "rename") await run({ action: "rename", id: c!.id, name: name.trim() }, "Renamed collection")
        else {
            const r = Object.fromEntries(
                Object.entries({
                    query: rule.query.trim(),
                    track: rule.track.trim(),
                    assetType: rule.assetType,
                    tag: rule.tag.trim(),
                    status: rule.status || undefined,
                }).filter(([, v]) => v)
            )
            await run(
                { action: "rule", id: c!.id, rule: Object.keys(r).length ? r : undefined },
                Object.keys(r).length ? "Updated auto rule" : "Removed auto rule"
            )
        }
        close()
    }
    const parentName = edit.parent ? collections.find((x) => x.id === edit.parent)?.name : undefined
    return (
        <Modal
            title={
                edit.mode === "create"
                    ? "New collection" + (parentName ? " in " + parentName : "")
                    : edit.mode === "rename"
                      ? "Rename collection"
                      : "Auto rule · " + c!.name
            }
            onClose={close}
            footer={
                <button className="primary" disabled={edit.mode !== "rule" && !name.trim()} onClick={go}>
                    {edit.mode === "create" ? "Create" : "Apply"}
                </button>
            }
        >
            {edit.mode !== "rule" ? (
                <label className="ui-field">
                    Name
                    <input
                        autoFocus
                        aria-label="Collection name"
                        maxLength={48}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && name.trim() && go()}
                    />
                </label>
            ) : (
                <>
                    <p className="ui-note">
                        Assets matching all filled fields join automatically. Manual members stay. Leave everything empty to remove the rule.
                    </p>
                    {(
                        [
                            ["query", "Name words (any)"],
                            ["track", "Track"],
                            ["tag", "Tag"],
                        ] as const
                    ).map(([k, l]) => (
                        <label key={k} className="ui-field">
                            {l}
                            <input aria-label={l} value={rule[k]} onChange={(e) => setRule({ ...rule, [k]: e.target.value })} />
                        </label>
                    ))}
                    <label className="ui-field">
                        Asset type
                        <select aria-label="Rule asset type" value={rule.assetType} onChange={(e) => setRule({ ...rule, assetType: e.target.value })}>
                            <option value="">any</option>
                            {["Small", "Medium", "Large", "Vegetation", "Vehicles", "Architecture"].map((t) => (
                                <option key={t}>{t}</option>
                            ))}
                        </select>
                    </label>
                    <label className="ui-field">
                        Status
                        <select aria-label="Rule status" value={rule.status} onChange={(e) => setRule({ ...rule, status: e.target.value })}>
                            <option value="">any</option>
                            {["Draft", "In Review", "Approved", "Archived"].map((t) => (
                                <option key={t}>{t}</option>
                            ))}
                        </select>
                    </label>
                </>
            )}
        </Modal>
    )
}
