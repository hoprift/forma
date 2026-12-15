/**
 * Hierarchical scene outliner for the parts of one asset: groups (nested), naming, visibility, locking,
 * isolation, duplicate, search, multi-selection, drag-and-drop ordering and re-parenting.
 */
import React, { useMemo, useState } from "react"
import { ChevronDown, ChevronRight, Eye, EyeOff, Lock, Unlock, Folder, Box, Search, X, FolderPlus, Focus, ChevronsDownUp, ChevronsUpDown } from "lucide-react"
import * as P from "../core/parts"
import { partId, BASE } from "../../model"
import type { ModelCtx } from "./context"
import { useContextMenu, IconButton, type MenuItem } from "../components/controls"

type Row =
    | { kind: "group"; id: string; depth: number; name: string; hidden: boolean; locked: boolean; open: boolean; count: number }
    | { kind: "part"; id: string; depth: number; name: string; hidden: boolean; locked: boolean; type: string }

export function Outliner({ ctx }: { ctx: ModelCtx }) {
    const { asset: a, selection } = ctx
    const [query, setQuery] = useState("")
    const [rename, setRename] = useState<string>()
    const [anchor, setAnchor] = useState<string>()
    const [drop, setDrop] = useState<{ id: string; where: "before" | "into" } | undefined>()
    // Expand/collapse is view state only, so it never marks the recipe as changed.
    const [closed, setClosed] = useState<Set<string>>(() => new Set())
    const menu = useContextMenu()
    const rows = useMemo(() => {
        const out: Row[] = []
        const q = query.trim().toLowerCase()
        const visit = (nodes: P.TreeNode[], depth: number, parentHidden: boolean, parentLocked: boolean) => {
            for (const n of nodes) {
                if (n.kind === "group") {
                    const g = n.group
                    const count = P.partsInGroup(a, g.id).length
                    const start = out.length
                    const open = !closed.has(g.id) || !!q
                    out.push({
                        kind: "group",
                        id: g.id,
                        depth,
                        name: g.name,
                        hidden: !!g.hidden || parentHidden,
                        locked: !!g.locked || parentLocked,
                        open,
                        count,
                    })
                    if (open) visit(n.children, depth + 1, !!g.hidden || parentHidden, !!g.locked || parentLocked)
                    // Hide empty groups while searching
                    if (q && out.length === start + 1 && !g.name.toLowerCase().includes(q)) out.pop()
                } else {
                    const name = n.part.name ?? n.part.snapshot?.name ?? n.part.type
                    if (q && !(name.toLowerCase().includes(q) || n.part.type.includes(q) || n.id.toLowerCase().includes(q))) continue
                    out.push({
                        kind: "part",
                        id: n.id,
                        depth,
                        name,
                        hidden: !!n.part.hidden || parentHidden,
                        locked: !!n.part.locked || parentLocked,
                        type: n.part.type,
                    })
                }
            }
        }
        visit(P.tree(a), 0, false, false)
        return out
    }, [a, query, closed])
    if (!a.parts)
        return (
            <div className="ol-empty">
                <p>
                    <b>{a.name}</b> is a generator preset. Its geometry is one parametric piece ({BASE}).
                </p>
                <p>Use Parameters in the inspector, or start a Custom Model to edit individual parts.</p>
            </div>
        )
    const partRows = rows.filter((r) => r.kind === "part").map((r) => r.id)
    const sel = new Set(selection)
    const click = (e: React.MouseEvent, r: Row) => {
        const ids = r.kind === "group" ? P.partsInGroup(a, r.id) : [r.id]
        if (e.shiftKey && anchor && r.kind === "part") {
            const i = partRows.indexOf(anchor),
                j = partRows.indexOf(r.id)
            if (i >= 0 && j >= 0) return ctx.select([...new Set([...selection, ...partRows.slice(Math.min(i, j), Math.max(i, j) + 1)])])
        }
        if (e.ctrlKey || e.metaKey) {
            const all = ids.every((id) => sel.has(id))
            ctx.select(all ? selection.filter((id) => !ids.includes(id)) : [...new Set([...selection, ...ids])])
        } else ctx.select(ids)
        if (r.kind === "part") setAnchor(r.id)
    }
    const toggle = (r: Row, field: "hidden" | "locked") => {
        if (r.kind === "group") ctx.change(P.updateGroup(a, r.id, { [field]: !r[field] || undefined }))
        else {
            const p = P.findPart(a, r.id)!
            ctx.change(P.updateParts(a, [r.id], { [field]: !p[field] || undefined }))
        }
    }
    const group = () => {
        if (!selection.length) return ctx.notify("Select parts to group")
        try {
            const g = P.createGroup(a, selection, "Group " + ((a.groups?.length ?? 0) + 1))
            ctx.change(g.asset)
            setRename(g.id)
        } catch (e) {
            ctx.notify((e as Error).message, "error")
        }
    }
    const setCollapsed = (open: boolean) => setClosed(open ? new Set() : new Set((a.groups ?? []).map((g) => g.id)))
    const items = (r: Row): MenuItem[] => {
        const ids = r.kind === "group" ? P.partsInGroup(a, r.id) : sel.has(r.id) ? selection : [r.id]
        return [
            { label: "Rename", shortcut: "F2", onClick: () => setRename(r.id) },
            { label: "Duplicate", shortcut: "Ctrl+D", onClick: () => dup(ids), disabled: !ids.length },
            { label: "Group selection", shortcut: "Ctrl+G", onClick: group, disabled: !selection.length },
            ...(r.kind === "group" ? [{ label: "Ungroup", shortcut: "Ctrl+Shift+G", onClick: () => ctx.change(P.ungroup(a, r.id)) }] : []),
            "separator",
            { label: r.hidden ? "Show" : "Hide", shortcut: "H", onClick: () => toggle(r, "hidden") },
            { label: r.locked ? "Unlock" : "Lock", onClick: () => toggle(r, "locked") },
            { label: "Isolate", shortcut: "/", onClick: () => ctx.setIsolate(ids) },
            "separator",
            { label: "Delete", shortcut: "Del", danger: true, onClick: () => del(ids), disabled: !ids.length || ids.length >= (a.parts?.length ?? 0) },
        ]
    }
    const dup = (ids: string[]) => {
        try {
            const d = P.duplicate(a, ids)
            ctx.change(d.asset)
            ctx.select(d.ids)
        } catch (e) {
            ctx.notify((e as Error).message, "error")
        }
    }
    const del = (ids: string[]) => {
        try {
            ctx.change(P.remove(a, ids))
            ctx.select([])
        } catch (e) {
            ctx.notify((e as Error).message, "error")
        }
    }
    const onDrop = (target: Row, where: "before" | "into", dragged: string) => {
        const [kind, id] = dragged.split(":")
        try {
            if (kind === "group") {
                if (target.kind !== "group" || id === target.id) return
                ctx.change(P.setGroupParent(a, id, where === "into" ? target.id : P.groupAncestors(a, target.id)[1]?.id))
                return
            }
            const moving = sel.has(id) ? selection : [id]
            if (target.kind === "group")
                ctx.change(P.reorder(a, moving, undefined, where === "into" ? target.id : (a.groups?.find((g) => g.id === target.id)?.parent ?? null)))
            else ctx.change(P.reorder(a, moving, target.id, P.findPart(a, target.id)?.group ?? null))
        } catch (e) {
            ctx.notify((e as Error).message, "error")
        }
    }
    return (
        <div
            className="ol"
            onKeyDown={(e) => {
                if (e.key === "F2" && selection.length === 1) setRename(selection[0])
            }}
        >
            <div className="ol-head">
                <div className="ui-search">
                    <Search />
                    <input aria-label="Search parts" placeholder="Search parts…" value={query} onChange={(e) => setQuery(e.target.value)} />
                    {query && <IconButton label="Clear part search" icon={<X />} onClick={() => setQuery("")} />}
                </div>
                <IconButton label="Group selection" shortcut="Ctrl+G" icon={<FolderPlus />} onClick={group} disabled={!selection.length} />
                <IconButton label="Expand all" icon={<ChevronsUpDown />} onClick={() => setCollapsed(true)} disabled={!a.groups?.length} />
                <IconButton label="Collapse all" icon={<ChevronsDownUp />} onClick={() => setCollapsed(false)} disabled={!a.groups?.length} />
                <IconButton
                    label={ctx.isolate ? "Exit isolation" : "Isolate selection"}
                    shortcut="/"
                    icon={<Focus />}
                    active={!!ctx.isolate}
                    onClick={() => ctx.setIsolate(ctx.isolate ? undefined : selection.length ? selection : undefined)}
                    disabled={!ctx.isolate && !selection.length}
                />
            </div>
            <div className="ol-list" role="tree" aria-label="Outliner" aria-multiselectable>
                {rows.map((r) => {
                    const selected =
                        r.kind === "part" ? sel.has(r.id) : P.partsInGroup(a, r.id).length > 0 && P.partsInGroup(a, r.id).every((id) => sel.has(id))
                    return (
                        <div
                            key={r.kind + r.id}
                            role="treeitem"
                            aria-selected={selected}
                            aria-expanded={r.kind === "group" ? r.open : undefined}
                            className={"ol-row" + (selected ? " selected" : "") + (r.hidden ? " dim" : "") + (drop?.id === r.id ? " drop-" + drop.where : "")}
                            style={{ paddingLeft: 6 + r.depth * 14 }}
                            draggable={rename !== r.id}
                            onDragStart={(e) => e.dataTransfer.setData("forma/outliner", r.kind + ":" + r.id)}
                            onDragOver={(e) => {
                                if (!e.dataTransfer.types.includes("forma/outliner")) return
                                e.preventDefault()
                                const rect = e.currentTarget.getBoundingClientRect()
                                setDrop({ id: r.id, where: r.kind === "group" && e.clientY > rect.top + rect.height * 0.3 ? "into" : "before" })
                            }}
                            onDragLeave={() => setDrop(undefined)}
                            onDrop={(e) => {
                                e.preventDefault()
                                const data = e.dataTransfer.getData("forma/outliner")
                                const where = drop?.where ?? "before"
                                setDrop(undefined)
                                if (data) onDrop(r, where, data)
                            }}
                            onClick={(e) => click(e, r)}
                            onDoubleClick={() => setRename(r.id)}
                            onContextMenu={(e) => {
                                if (r.kind === "part" && !sel.has(r.id)) ctx.select([r.id])
                                menu.open(e, items(r))
                            }}
                        >
                            {r.kind === "group" ? (
                                <button
                                    className="ol-twisty"
                                    aria-label={r.open ? "Collapse " + r.name : "Expand " + r.name}
                                    onClick={(e) => {
                                        e.stopPropagation()
                                        const next = new Set(closed)
                                        if (r.open) next.add(r.id)
                                        else next.delete(r.id)
                                        setClosed(next)
                                    }}
                                >
                                    {r.open ? <ChevronDown /> : <ChevronRight />}
                                </button>
                            ) : (
                                <span className="ol-twisty" />
                            )}
                            {r.kind === "group" ? <Folder className="ol-icon" /> : <Box className="ol-icon" />}
                            {rename === r.id ? (
                                <input
                                    className="ol-rename"
                                    autoFocus
                                    aria-label="Name"
                                    defaultValue={r.name}
                                    maxLength={48}
                                    onClick={(e) => e.stopPropagation()}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") e.currentTarget.blur()
                                        if (e.key === "Escape") setRename(undefined)
                                        e.stopPropagation()
                                    }}
                                    onBlur={(e) => {
                                        const name = e.target.value.trim()
                                        setRename(undefined)
                                        if (!name || name === r.name) return
                                        ctx.change(r.kind === "group" ? P.updateGroup(a, r.id, { name }) : P.updateParts(a, [r.id], { name }))
                                    }}
                                />
                            ) : (
                                <span className="ol-name" title={r.kind === "part" ? r.type + " · " + r.id : r.count + " parts"}>
                                    {r.name}
                                    {r.kind === "group" && <small>{r.count}</small>}
                                </span>
                            )}
                            <button
                                className={"ol-flag" + (r.locked ? " on" : "")}
                                aria-label={(r.locked ? "Unlock " : "Lock ") + r.name}
                                title={r.locked ? "Unlock" : "Lock"}
                                onClick={(e) => {
                                    e.stopPropagation()
                                    toggle(r, "locked")
                                }}
                            >
                                {r.locked ? <Lock /> : <Unlock />}
                            </button>
                            <button
                                className={"ol-flag" + (r.hidden ? " on" : "")}
                                aria-label={(r.hidden ? "Show " : "Hide ") + r.name}
                                title={r.hidden ? "Show" : "Hide"}
                                onClick={(e) => {
                                    e.stopPropagation()
                                    toggle(r, "hidden")
                                }}
                            >
                                {r.hidden ? <EyeOff /> : <Eye />}
                            </button>
                        </div>
                    )
                })}
                {!rows.length && <p className="ol-none">No parts match “{query}”</p>}
                <div
                    className={"ol-tail" + (drop?.id === "__end" ? " drop-before" : "")}
                    onDragOver={(e) => {
                        if (!e.dataTransfer.types.includes("forma/outliner")) return
                        e.preventDefault()
                        setDrop({ id: "__end", where: "before" })
                    }}
                    onDragLeave={() => setDrop(undefined)}
                    onDrop={(e) => {
                        e.preventDefault()
                        setDrop(undefined)
                        const [kind, id] = e.dataTransfer.getData("forma/outliner").split(":")
                        if (kind === "part") ctx.change(P.reorder(a, sel.has(id) ? selection : [id], undefined, null))
                        if (kind === "group") ctx.change(P.setGroupParent(a, id, undefined))
                    }}
                >
                    {selection.length ? selection.length + " selected" : (a.parts?.length ?? 0) + " parts"}
                </div>
            </div>
            {menu.node}
        </div>
    )
}
export { partId }
