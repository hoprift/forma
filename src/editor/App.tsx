/**
 * Forma Studio shell: top bar, asset tabs, workspaces (Library, Model, Variants, Quality, Scene), collapsible and
 * resizable sidebars, status bar, command palette, shortcuts, dialogs and draft recovery.
 * Unsaved edits live in the document store (src/editor/docs.ts), so switching workspaces never loses them.
 */
import React, { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import {
    Boxes,
    Map as MapIcon,
    FlaskConical,
    Shuffle,
    Library,
    Undo2,
    Redo2,
    Save,
    Download,
    Settings as Gear,
    Command as CommandIcon,
    Keyboard,
    PanelLeft,
    PanelRight,
    X,
    Plus,
    Triangle,
    Layers,
    Box,
    Gauge,
    ShieldCheck,
    ShieldAlert,
    Circle,
    Workflow,
    Building2,
} from "lucide-react"
import { kinds, preset, families, workload, type Asset, type Entry } from "../../catalog"
import { build } from "../../model"
import { audit } from "../../quality"
import { measure } from "../quality/checks"
import { classify, budgetFor } from "../core/budgets"
import * as P from "../core/parts"
import { ApiError, api, loadLibrary, saveRevision, type LibraryState } from "../library/client"
import { buildItems, type Filter } from "../library/items"
import { LibraryWorkspace } from "../library/LibraryWorkspace"
import { ModelViewport } from "../modeling/ModelViewport"
import { Inspector } from "../modeling/Inspector"
import { Outliner } from "../modeling/Outliner"
import type { ModelCtx } from "../modeling/context"
import type { ModelEngine, Tool } from "../modeling/engine"
import { IconButton, Resizer, useContextMenu, type MenuItem } from "../components/controls"
import { docs, useDocs, isDirty, type Doc } from "./docs"
import { settings, useSettings, pushRecent } from "./settings"
import { findCommand, isTyping, type Command } from "./commands"
import { startHeartbeat, writeDraft, flushDraft, orphanedDrafts, discardDraft, type Draft } from "./drafts"
import type { WorkspaceId, WorkspaceProps } from "./workspace"
import { SaveDialog, ExportDialog, HistoryDialog, RecoveryDialog, SettingsDialog, ShortcutsDialog, CommandPalette, type PaletteItem } from "./dialogs"
import { LibraryPanel, CollectionsPanel, FavoritesPanel } from "./Sidebar"
import "../styles/editor.css"

const VariantsWorkspace = lazy(() => import("../variants/VariantsWorkspace").then((m) => ({ default: m.VariantsWorkspace })))
const QualityWorkspace = lazy(() => import("../quality/QualityWorkspace").then((m) => ({ default: m.QualityWorkspace })))
const SceneWorkspace = lazy(() => import("../scenes/SceneWorkspace").then((m) => ({ default: m.SceneWorkspace })))
const NodesWorkspace = lazy(() => import("../nodes/NodesWorkspace").then((m) => ({ default: m.NodesWorkspace })))
const WorldWorkspace = lazy(() => import("../worlds/WorldWorkspace").then((m) => ({ default: m.WorldWorkspace })))

export function download(data: Blob | string, name: string) {
    const link = document.createElement("a")
    link.download = name
    link.href = typeof data === "string" ? data : URL.createObjectURL(data)
    link.click()
    if (typeof data !== "string") setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}
const WORKSPACES: { id: WorkspaceId; label: string; icon: React.ReactNode; key: string }[] = [
    { id: "library", label: "Library", icon: <Library />, key: "Alt+1" },
    { id: "model", label: "Model", icon: <Boxes />, key: "Alt+2" },
    { id: "variants", label: "Variants", icon: <Shuffle />, key: "Alt+3" },
    { id: "quality", label: "Quality", icon: <FlaskConical />, key: "Alt+4" },
    { id: "scene", label: "Scene", icon: <MapIcon />, key: "Alt+5" },
    { id: "nodes", label: "Generators", icon: <Workflow />, key: "Alt+6" },
    { id: "world", label: "World", icon: <Building2 />, key: "Alt+7" },
]
const EMPTY: LibraryState = { entries: [], meta: {}, collections: [], summary: {} }
const firstAsset = () => preset(kinds.filter((k) => k !== "assembly")[0])
type Dialog =
    { kind: "save"; copy: boolean } | { kind: "export" } | { kind: "history"; id: string } | { kind: "settings" } | { kind: "shortcuts" } | { kind: "recovery" }

/** Hash routes: #lab (legacy Quality Lab link) and #<workspace>. */
function hashWorkspace(): WorkspaceId | undefined {
    const h = location.hash.slice(1)
    if (h === "lab") return "quality"
    return WORKSPACES.some((w) => w.id === h) ? (h as WorkspaceId) : undefined
}

export function App() {
    const s = useSettings()
    useDocs()
    const [library, setLibrary] = useState<LibraryState>(EMPTY)
    const [loaded, setLoaded] = useState(false)
    const [filter, setFilter] = useState<Filter>({ query: "", view: "all", showArchived: false })
    const [dialog, setDialog] = useState<Dialog>()
    const [palette, setPalette] = useState(false)
    const [toast, setToast] = useState<{ m: string; kind: "info" | "error"; n: number }>()
    const [tool, setTool] = useState<Tool>("select")
    const [isolate, setIsolate] = useState<string[]>()
    const [wide, setWide] = useState(false)
    const [fit, setFit] = useState(0)
    const [drafts, setDrafts] = useState<Draft[]>([])
    const [fps, setFps] = useState<{ fps: number; cpu: number; calls: number }>()
    const engine = useRef<ModelEngine | null>(null)
    const menu = useContextMenu()
    const [visited, setVisited] = useState<Set<WorkspaceId>>(() => new Set())

    if (!docs.tabs.length) docs.open(firstAsset())
    const doc = docs.current ?? docs.tabs[0]
    const asset = doc.history.current
    const entry = doc.entry
    const workspace: WorkspaceId = s.workspace
    const items = useMemo(() => buildItems(library), [library])
    const notify = useCallback((m: string, kind: "info" | "error" = "info") => setToast({ m, kind, n: Date.now() }), [])

    // ---------- Library ----------
    const refreshing = useRef<Promise<void> | undefined>(undefined)
    const refresh = useCallback(() => {
        refreshing.current ??= loadLibrary()
            .then((l) => {
                setLibrary(l)
                setLoaded(true)
            })
            .catch((e) => {
                setLoaded(true)
                notify(e instanceof ApiError && e.code !== "NETWORK" ? e.message : "Local library unavailable • run npm run dev", "error")
            })
            .finally(() => (refreshing.current = undefined))
        return refreshing.current
    }, [notify])
    useEffect(() => {
        refresh()
        const focus = () => refresh()
        window.addEventListener("focus", focus)
        return () => window.removeEventListener("focus", focus)
    }, [refresh])

    // ---------- Workspaces & routing ----------
    const go = useCallback((w: WorkspaceId) => {
        settings.set({ workspace: w })
        history.replaceState(null, "", location.pathname + location.search + (w === "model" ? "" : "#" + w))
    }, [])
    useEffect(() => {
        const h = hashWorkspace()
        if (h) settings.set({ workspace: h })
        const onHash = () => {
            const w = hashWorkspace()
            if (w) settings.set({ workspace: w })
        }
        window.addEventListener("hashchange", onHash)
        return () => window.removeEventListener("hashchange", onHash)
    }, [])
    useEffect(() => {
        setVisited((v) => (v.has(workspace) ? v : new Set([...v, workspace])))
    }, [workspace])

    // ---------- Drafts ----------
    useEffect(() => startHeartbeat(), [])
    useEffect(() => {
        if (loaded) setDrafts(orphanedDrafts())
    }, [loaded])
    useEffect(() => {
        if (drafts.length && !dialog) setDialog({ kind: "recovery" })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [drafts.length])
    const version = docs.snapshot()
    useEffect(() => {
        writeDraft({
            workspace,
            active: docs.tabs.findIndex((t) => t.key === docs.active),
            tabs: docs.tabs.map((t) => ({ asset: t.history.current, entryId: t.entry?.id, entryRevision: t.entry?.revision, dirty: isDirty(t) })),
        })
    }, [version, workspace])
    useEffect(() => {
        const leave = (e: BeforeUnloadEvent) => {
            flushDraft()
            if (settings.get().confirmClose && docs.tabs.some(isDirty)) e.preventDefault()
        }
        window.addEventListener("beforeunload", leave)
        return () => window.removeEventListener("beforeunload", leave)
    }, [])

    // ---------- Document editing ----------
    const change = useCallback(
        (next: Asset) => {
            const d = docs.current
            if (!d) return
            const cur = d.history.current
            if (next.parts && next.parts !== cur.parts) next = { ...next, componentIds: next.parts.flatMap((p) => (p.origin ? [p.origin] : [])) }
            if (next.parts && workload(next) > 256) return notify("Reduce component copies", "error")
            if (!d.history.inTransaction) {
                try {
                    const m = build(next)
                    m.geometry.dispose()
                    m.material.dispose()
                } catch {
                    return notify("Invalid geometry. Check points and sizes.", "error")
                }
            }
            d.history.set(next)
        },
        [notify]
    )
    const select = useCallback((ids: string[]) => docs.select(ids), [])
    const ctx: ModelCtx = {
        asset,
        entry,
        selection: doc.selection,
        change,
        begin: () => docs.current?.history.begin(),
        commit: () => docs.current?.history.commit(),
        cancel: () => docs.current?.history.cancel(),
        select,
        engine,
        notify,
        isolate,
        setIsolate,
    }
    useEffect(() => {
        setIsolate(undefined)
    }, [doc.key])
    const hidden = useMemo(() => {
        const all = P.ids(asset)
        const out = new Set(all.filter((id) => P.effective(asset, id).hidden))
        if (isolate) for (const id of all) if (!isolate.includes(id)) out.add(id)
        return out
    }, [asset, isolate])

    const openAsset = useCallback(
        (a: Asset, e?: Entry, opts?: { workspace?: WorkspaceId; newTab?: boolean }) => {
            if (opts?.newTab) docs.open(a, e, true)
            else docs.replaceActive(a, e)
            if (e) pushRecent(e.id)
            setFit((f) => f + 1)
            const target = opts?.workspace ?? (settings.get().workspace === "library" ? "model" : settings.get().workspace)
            if (target !== settings.get().workspace) go(target)
        },
        [go]
    )
    const latestRevision = (id: string) => library.entries.filter((x) => x.id === id).reduce((m, x) => Math.max(m, x.revision), 0) || undefined
    const metaOf = useCallback((id: string) => library.meta[id], [library.meta])

    // ---------- Metrics (deferred so drags stay smooth) ----------
    const shown = useDeferredValue(asset)
    const metrics = useMemo(() => {
        try {
            const m = build(shown)
            const st = measure(m)
            const q = audit(m, Number.MAX_SAFE_INTEGER)
            m.geometry.dispose()
            m.material.dispose()
            const type = classify({ kind: shown.kind, name: shown.name, size: st.size, explicit: entry ? library.meta[entry.id]?.assetType : undefined })
            const budget = budgetFor(type, entry ? library.meta[entry.id]?.budget : undefined)
            return {
                triangles: st.triangles,
                vertices: st.uniqueVertices,
                drawCalls: st.drawCalls,
                materials: st.materials,
                size: st.size.map((v) => +v.toFixed(2)),
                warnings: q.warnings,
                type,
                budget: budget.triangles[0],
            }
        } catch (e) {
            return { triangles: 0, vertices: 0, drawCalls: 0, materials: 0, size: [0, 0, 0], warnings: [String(e)], type: "—", budget: 0 }
        }
    }, [shown, entry, library.meta])
    useEffect(() => {
        if (workspace !== "model" || !s.perfOverlay) return setFps(undefined)
        let frames = 0,
            t0 = performance.now(),
            raf = 0
        const tick = () => {
            frames++
            const t = performance.now()
            if (t - t0 >= 1000) {
                const e = engine.current
                setFps({ fps: Math.round((frames * 1000) / (t - t0)), cpu: e?.perf.cpuMs ?? 0, calls: e?.perf.drawCalls ?? 0 })
                frames = 0
                t0 = t
            }
            raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
        return () => cancelAnimationFrame(raf)
    }, [workspace, s.perfOverlay])

    // ---------- Save / meta ----------
    const save = async (name: string, asNew: boolean) => {
        const d = docs.current!
        try {
            const e = await saveRevision({ ...d.history.current, name }, asNew ? undefined : d.entry?.id, asNew ? 0 : (d.entry?.revision ?? 0))
            docs.saved(d.key, e)
            setDialog(undefined)
            notify("Saved to library · v" + e.revision)
            await refresh()
        } catch (err) {
            const conflict = err instanceof ApiError && err.code === "CONFLICT"
            notify(conflict ? "Revision conflict: the library has a newer revision. Save as a copy or reopen the asset." : (err as Error).message, "error")
        }
    }
    const saveMeta = async (patch: Record<string, unknown>) => {
        if (!entry) return
        try {
            await api("assets_meta", { ids: [entry.id], patch, expectedEtag: library.meta[entry.id]?.etag })
            await refresh()
        } catch (e) {
            notify((e as Error).message, "error")
            refresh()
        }
    }
    const approve = async (revision: number) => {
        if (!entry) return
        try {
            await api("assets_approve", { id: entry.id, revision })
            await refresh()
            notify("Approved v" + revision)
        } catch (e) {
            notify((e as Error).message, "error")
        }
    }

    // ---------- Tabs ----------
    const closeTab = (d: Doc) => {
        if (isDirty(d) && settings.get().confirmClose && !confirm("Close “" + d.history.current.name + "” and discard unsaved changes?")) return
        docs.close(d.key)
    }

    // ---------- Selection helpers ----------
    const sel = doc.selection.filter((id) => P.findPart(asset, id))
    const editable = sel.filter((id) => !P.effective(asset, id).locked)
    const run = (fn: () => Asset | undefined, msg?: string) => {
        try {
            const next = fn()
            if (next) {
                change(next)
                if (msg) notify(msg)
            }
        } catch (e) {
            notify((e as Error).message, "error")
        }
    }
    const duplicate = () =>
        run(
            () => {
                if (!editable.length) return
                const r = P.duplicate(asset, editable)
                setTimeout(() => select(r.ids))
                return r.asset
            },
            "Duplicated " + editable.length + " part(s)"
        )
    const remove = () => run(() => (editable.length ? (select([]), P.remove(asset, editable)) : undefined), "Deleted " + editable.length + " part(s)")
    const group = () =>
        run(
            () => {
                if (sel.length < 1 || !asset.parts) return
                const r = P.createGroup(asset, sel)
                return r.asset
            },
            "Grouped " + sel.length + " part(s)"
        )
    const ungroup = () =>
        run(() => {
            const groups = [...new Set(sel.map((id) => P.findPart(asset, id)?.group).filter(Boolean))] as string[]
            if (!groups.length) return
            return groups.reduce((a, g) => P.ungroup(a, g), asset)
        }, "Ungrouped")
    const toggleFlag = (flag: "hidden" | "locked") =>
        run(() => {
            if (!sel.length) return
            const on = !sel.every((id) => P.findPart(asset, id)?.[flag])
            if (flag === "hidden" && on) select([])
            return P.updateParts(asset, sel, { [flag]: on })
        })
    const frame = () => {
        const e = engine.current
        if (!e) return
        if (doc.selection.length) e.focusSelection()
        else e.fit()
    }

    // ---------- Commands ----------
    const inModel = workspace === "model"
    const commands: Command[] = [
        ...WORKSPACES.map((w) => ({
            id: "ws." + w.id,
            title: "Go to " + w.label + " workspace",
            group: "Workspaces",
            shortcut: w.key,
            run: () => go(w.id),
            global: true,
        })),
        { id: "file.save", title: "Save", group: "File", shortcut: "Ctrl+S", global: true, run: () => setDialog({ kind: "save", copy: false }) },
        {
            id: "file.saveas",
            title: "Save as copy…",
            group: "File",
            shortcut: "Ctrl+Shift+S",
            global: true,
            run: () => setDialog({ kind: "save", copy: true }),
        },
        { id: "file.export", title: "Export…", group: "File", shortcut: "Ctrl+E", global: true, run: () => setDialog({ kind: "export" }) },
        {
            id: "file.new",
            title: "New custom model",
            group: "File",
            shortcut: "Alt+N",
            run: () => openAsset(preset("assembly"), undefined, { newTab: true, workspace: "model" }),
        },
        { id: "file.close", title: "Close tab", group: "File", shortcut: "Alt+W", run: () => closeTab(doc) },
        {
            id: "file.history",
            title: "Version history",
            group: "File",
            shortcut: "Alt+H",
            enabled: () => !!entry,
            run: () => entry && setDialog({ kind: "history", id: entry.id }),
        },
        {
            id: "file.nexttab",
            title: "Next tab",
            group: "File",
            shortcut: "Alt+ArrowRight",
            run: () => docs.tabs.length > 1 && docs.activate(docs.tabs[(docs.tabs.indexOf(doc) + 1) % docs.tabs.length].key),
        },
        {
            id: "file.prevtab",
            title: "Previous tab",
            group: "File",
            shortcut: "Alt+ArrowLeft",
            run: () => docs.tabs.length > 1 && docs.activate(docs.tabs[(docs.tabs.indexOf(doc) + docs.tabs.length - 1) % docs.tabs.length].key),
        },
        { id: "edit.undo", title: "Undo", group: "Edit", shortcut: "Ctrl+Z", enabled: () => doc.history.canUndo, run: () => doc.history.undo() },
        {
            id: "edit.redo",
            title: "Redo",
            group: "Edit",
            shortcut: "Ctrl+Shift+Z",
            alt: "Ctrl+Y",
            enabled: () => doc.history.canRedo,
            run: () => doc.history.redo(),
        },
        { id: "edit.dup", title: "Duplicate selection", group: "Edit", shortcut: "Ctrl+D", enabled: () => inModel && editable.length > 0, run: duplicate },
        {
            id: "edit.del",
            title: "Delete selection",
            group: "Edit",
            shortcut: "Delete",
            alt: "Backspace",
            enabled: () => inModel && editable.length > 0,
            run: remove,
        },
        {
            id: "edit.all",
            title: "Select all parts",
            group: "Edit",
            shortcut: "Ctrl+A",
            enabled: () => inModel,
            run: () => select(P.ids(asset).filter((id) => !P.effective(asset, id).hidden && !P.effective(asset, id).locked && id !== "base")),
        },
        {
            id: "edit.group",
            title: "Group selection",
            group: "Edit",
            shortcut: "Ctrl+G",
            enabled: () => inModel && sel.length > 0 && !!asset.parts,
            run: group,
        },
        { id: "edit.ungroup", title: "Ungroup", group: "Edit", shortcut: "Ctrl+Shift+G", enabled: () => inModel && sel.length > 0, run: ungroup },
        {
            id: "edit.hide",
            title: "Hide / show selection",
            group: "Edit",
            shortcut: "H",
            enabled: () => inModel && sel.length > 0,
            run: () => toggleFlag("hidden"),
        },
        {
            id: "edit.lock",
            title: "Lock / unlock selection",
            group: "Edit",
            shortcut: "Shift+L",
            enabled: () => inModel && sel.length > 0,
            run: () => toggleFlag("locked"),
        },
        {
            id: "edit.isolate",
            title: "Isolate selection",
            group: "Edit",
            shortcut: "/",
            enabled: () => inModel && (!!isolate || sel.length > 0),
            run: () => setIsolate(isolate ? undefined : sel),
        },
        { id: "tool.select", title: "Select tool", group: "Tools", shortcut: "Q", enabled: () => inModel, run: () => setTool("select") },
        { id: "tool.move", title: "Move tool", group: "Tools", shortcut: "W", enabled: () => inModel, run: () => setTool("move") },
        { id: "tool.rotate", title: "Rotate tool", group: "Tools", shortcut: "E", enabled: () => inModel, run: () => setTool("rotate") },
        { id: "tool.scale", title: "Scale tool", group: "Tools", shortcut: "R", enabled: () => inModel, run: () => setTool("scale") },
        { id: "tool.vertex", title: "Vertex tool", group: "Tools", shortcut: "V", enabled: () => inModel, run: () => setTool("vertex") },
        { id: "tool.edit", title: "Edit mesh (edit mode)", group: "Tools", shortcut: "Tab", enabled: () => inModel && tool !== "edit", run: () => setTool("edit") },
        {
            id: "view.quad",
            title: "Toggle quad view",
            group: "View",
            shortcut: "Ctrl+Alt+Q",
            enabled: () => inModel,
            run: () => settings.set({ viewLayout: s.viewLayout === "quad" ? "persp" : "quad" }),
        },
        {
            id: "tool.measure",
            title: "Measure tape",
            group: "Tools",
            shortcut: "M",
            enabled: () => inModel,
            run: () => setTool(tool === "measure" ? "select" : "measure"),
        },
        {
            id: "tool.eyedrop",
            title: "Material eyedropper",
            group: "Tools",
            shortcut: "I",
            enabled: () => inModel,
            run: () => setTool(tool === "eyedropper" ? "select" : "eyedropper"),
        },
        {
            id: "tool.space",
            title: "Toggle local / world space",
            group: "Tools",
            shortcut: "Shift+Space",
            enabled: () => inModel,
            run: () => settings.set({ space: s.space === "world" ? "local" : "world" }),
        },
        {
            id: "tool.snap",
            title: "Toggle snapping",
            group: "Tools",
            shortcut: "Shift+S",
            enabled: () => inModel,
            run: () => settings.set({ snap: { ...s.snap, enabled: !s.snap.enabled } }),
        },
        { id: "view.frame", title: "Frame selection / model", group: "View", shortcut: "F", enabled: () => inModel, run: frame },
        { id: "view.full", title: "Full viewport", group: "View", shortcut: "Ctrl+Shift+F", enabled: () => inModel, run: () => setWide(!wide) },
        { id: "view.zen", title: "Zen mode (hide all panels)", group: "View", shortcut: "Alt+Z", run: () => settings.set({ zen: !s.zen }) },
        {
            id: "view.left",
            title: "Toggle left sidebar",
            group: "View",
            shortcut: "Ctrl+B",
            run: () => settings.set({ left: { ...s.left, collapsed: !s.left.collapsed } }),
        },
        {
            id: "view.right",
            title: "Toggle inspector",
            group: "View",
            shortcut: "Ctrl+Alt+B",
            run: () => settings.set({ right: { ...s.right, collapsed: !s.right.collapsed } }),
        },
        {
            id: "view.wire",
            title: "Toggle wireframe overlay",
            group: "View",
            shortcut: "Shift+W",
            enabled: () => inModel,
            run: () => settings.set({ wireOverlay: !s.wireOverlay }),
        },
        { id: "view.grid", title: "Toggle grid", group: "View", shortcut: "Shift+G", enabled: () => inModel, run: () => settings.set({ grid: !s.grid }) },
        {
            id: "view.boxes",
            title: "Toggle bounding boxes",
            group: "View",
            shortcut: "Shift+B",
            enabled: () => inModel,
            run: () => settings.set({ boxes: !s.boxes }),
        },
        { id: "help.palette", title: "Command palette", group: "Help", shortcut: "Ctrl+K", global: true, run: () => setPalette(true) },
        { id: "help.keys", title: "Keyboard shortcuts", group: "Help", shortcut: "Shift+?", run: () => setDialog({ kind: "shortcuts" }) },
        { id: "help.settings", title: "Settings", group: "Help", shortcut: "Ctrl+,", global: true, run: () => setDialog({ kind: "settings" }) },
        { id: "help.perf", title: "Toggle FPS / render stats", group: "Help", run: () => settings.set({ perfOverlay: !s.perfOverlay }) },
    ]
    const latest = useRef(commands)
    latest.current = commands
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (e.defaultPrevented) return
            if (e.key === "Escape") {
                if (engine.current?.cancelDrag()) return
                if (document.querySelector(".ui-overlay, .ui-menu")) return
                if (wideRef.current) return setWide(false)
                if (settings.get().workspace === "model") {
                    if (toolRef.current !== "select" && toolRef.current !== "move" && toolRef.current !== "rotate" && toolRef.current !== "scale")
                        return setTool("select")
                    docs.select([])
                }
                return
            }
            if (document.querySelector(".ui-overlay")) return
            const typing = isTyping(e.target)
            const c = findCommand(latest.current, e)
            if (!c || (typing && !c.global)) return
            // Workspaces with their own undo stack (scene editor) handle Ctrl+Z themselves.
            if ((c.id === "edit.undo" || c.id === "edit.redo" || c.id === "file.save") && ["scene", "nodes", "world"].includes(settings.get().workspace)) return
            if (c.id.startsWith("edit.") && !["edit.undo", "edit.redo"].includes(c.id) && settings.get().workspace !== "model") return
            e.preventDefault()
            c.run()
        }
        window.addEventListener("keydown", key)
        return () => window.removeEventListener("keydown", key)
    }, [])
    const wideRef = useRef(wide)
    wideRef.current = wide
    const toolRef = useRef(tool)
    toolRef.current = tool

    const paletteItems: PaletteItem[] = useMemo(
        () => [
            ...commands.filter((c) => c.enabled?.() ?? true).map((c) => ({ id: c.id, title: c.title, group: c.group, shortcut: c.shortcut, run: c.run })),
            ...items
                .slice(0, 2000)
                .map((it) => ({
                    id: "open." + it.key,
                    title: "Open " + it.asset.name + (it.entry ? " v" + it.entry.revision : ""),
                    group: it.preset ? "Preset" : "Asset · " + it.status,
                    run: () => openAsset(it.asset, it.entry, { workspace: "model" }),
                })),
        ],
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [palette, items]
    )

    // ---------- Part context menu (viewport + shortcuts share commands) ----------
    const partMenu = (e: MouseEvent, id: string | undefined) => {
        if (id && !doc.selection.includes(id)) select([id])
        const has = !!id || sel.length > 0
        const items: MenuItem[] = [
            { label: "Frame", shortcut: "F", onClick: frame },
            { label: "Duplicate", shortcut: "Ctrl+D", disabled: !has, onClick: duplicate },
            { label: "Delete", shortcut: "Delete", disabled: !has, danger: true, onClick: remove },
            "separator",
            { label: "Group", shortcut: "Ctrl+G", disabled: !has || !asset.parts, onClick: group },
            { label: "Ungroup", shortcut: "Ctrl+Shift+G", disabled: !has, onClick: ungroup },
            { label: "Hide", shortcut: "H", disabled: !has, onClick: () => toggleFlag("hidden") },
            { label: "Lock / unlock", shortcut: "Shift+L", disabled: !has, onClick: () => toggleFlag("locked") },
            {
                label: isolate ? "Exit isolation" : "Isolate",
                shortcut: "/",
                disabled: !isolate && !has,
                onClick: () => setIsolate(isolate ? undefined : doc.selection),
            },
            "separator",
            { label: "Copy part ID", disabled: !id, onClick: () => id && navigator.clipboard?.writeText(id) },
            { label: "Select all", shortcut: "Ctrl+A", onClick: () => latest.current.find((c) => c.id === "edit.all")!.run() },
        ]
        menu.open(e, items)
    }

    const wsProps: WorkspaceProps = {
        asset,
        entry,
        library,
        metaOf,
        openAsset,
        applyToActive: (a) => change(a),
        // Selects in the document; the Quality workspace highlights and frames findings in its own view, the Model
        // viewport frames the selection when the user switches back. Generator geometry ("base") is not selectable.
        selectParts: (ids) => select(ids.filter((id) => id !== "base" && P.findPart(docs.current!.history.current, id))),
        refreshLibrary: refresh,
        notify,
        download,
        active: true,
    }
    const dirty = isDirty(doc)
    const leftOpen = !s.zen && !s.left.collapsed && !wide && workspace !== "nodes" && workspace !== "world"
    const rightOpen = !s.zen && !s.right.collapsed && !wide && workspace === "model"
    const status = metrics.warnings.length ? "Review" : "Valid"
    const over = metrics.budget > 0 && metrics.triangles > metrics.budget
    const meta = entry ? library.meta[entry.id] : undefined

    useEffect(() => {
        if (!toast) return
        const t = setTimeout(() => setToast(undefined), toast.kind === "error" ? 6000 : 3200)
        return () => clearTimeout(t)
    }, [toast])

    return (
        <div
            className={"studio" + (s.zen ? " zen" : "") + (wide ? " wide" : "")}
            style={{ "--left": leftOpen ? s.left.width + "px" : "0px", "--right": rightOpen ? s.right.width + "px" : "0px" } as React.CSSProperties}
        >
            <header className="topbar">
                <div className="brand">
                    <svg viewBox="0 0 32 32" width="22" fill="currentColor" aria-hidden>
                        <path d="M2 8 16 0l14 8-14 8zM2 11l12.5 7v14L2 25zm28 0v6l-12.5 7v-6zm0 9v5L17.5 32v-5z" />
                    </svg>
                    Forma <span>Studio</span>
                </div>
                <nav className="wsnav" aria-label="Workspaces">
                    {WORKSPACES.map((w) => (
                        <button
                            key={w.id}
                            className={workspace === w.id ? "on" : ""}
                            aria-current={workspace === w.id ? "page" : undefined}
                            title={w.label + " (" + w.key + ")"}
                            onClick={() => go(w.id)}
                        >
                            {w.icon}
                            {w.label}
                        </button>
                    ))}
                </nav>
                <div className="identity" title={entry ? entry.id : "Unsaved preset"}>
                    <strong>{asset.name}</strong>
                    <sub>
                        {families[asset.kind][1]} · {entry ? "v" + entry.revision : "Preset"}
                        {meta?.status ? " · " + meta.status : ""}
                        <span className={"savestate" + (dirty ? " dirty" : "")}>{dirty ? "● Unsaved changes" : entry ? "Saved" : "Not in library"}</span>
                    </sub>
                </div>
                <div className="actions">
                    <IconButton label="Undo" shortcut="Ctrl+Z" icon={<Undo2 />} disabled={!doc.history.canUndo} onClick={() => doc.history.undo()} />
                    <IconButton label="Redo" shortcut="Ctrl+Shift+Z" icon={<Redo2 />} disabled={!doc.history.canRedo} onClick={() => doc.history.redo()} />
                    <i className="sep" />
                    <button className="outlined" title="Save (Ctrl+S)" onClick={() => setDialog({ kind: "save", copy: false })}>
                        <Save />
                        Save{dirty ? " *" : ""}
                    </button>
                    <button className="primary" title="Export (Ctrl+E)" onClick={() => setDialog({ kind: "export" })}>
                        <Download />
                        Export
                    </button>
                    <i className="sep" />
                    <IconButton label="Command palette" shortcut="Ctrl+K" icon={<CommandIcon />} onClick={() => setPalette(true)} />
                    <IconButton label="Keyboard shortcuts" shortcut="Shift+?" icon={<Keyboard />} onClick={() => setDialog({ kind: "shortcuts" })} />
                    <IconButton label="Settings" shortcut="Ctrl+," icon={<Gear />} onClick={() => setDialog({ kind: "settings" })} />
                </div>
            </header>
            <div className="tabbar" role="tablist" aria-label="Open assets">
                <IconButton
                    label="Toggle left sidebar"
                    shortcut="Ctrl+B"
                    icon={<PanelLeft />}
                    active={leftOpen}
                    onClick={() => settings.set({ left: { ...s.left, collapsed: !s.left.collapsed } })}
                />
                {docs.tabs.map((t) => (
                    <div
                        key={t.key}
                        role="tab"
                        aria-selected={t.key === doc.key}
                        className={"doctab" + (t.key === doc.key ? " on" : "")}
                        onClick={() => docs.activate(t.key)}
                        onAuxClick={(e) => e.button === 1 && closeTab(t)}
                        title={t.history.current.name + (t.entry ? " · " + t.entry.id + " v" + t.entry.revision : " · preset")}
                    >
                        {isDirty(t) && <Circle className="dot" aria-label="Unsaved" />}
                        <span>{t.history.current.name}</span>
                        <small>{t.entry ? "v" + t.entry.revision : ""}</small>
                        <button aria-label={"Close " + t.history.current.name} onClick={(e) => (e.stopPropagation(), closeTab(t))}>
                            <X />
                        </button>
                    </div>
                ))}
                <IconButton
                    label="New tab (custom model)"
                    shortcut="Alt+N"
                    icon={<Plus />}
                    onClick={() => openAsset(preset("assembly"), undefined, { newTab: true, workspace: "model" })}
                />
                <div className="spacer" />
                {workspace === "model" && (
                    <IconButton
                        label="Toggle inspector"
                        shortcut="Ctrl+Alt+B"
                        icon={<PanelRight />}
                        active={rightOpen}
                        onClick={() => settings.set({ right: { ...s.right, collapsed: !s.right.collapsed } })}
                    />
                )}
            </div>
            <div className="body">
                {leftOpen && (
                    <aside className="left" aria-label="Sidebar">
                        <div className="sb-tabs" role="tablist">
                            {(
                                [
                                    ["library", "Library"],
                                    ["collections", "Collections"],
                                    ["outliner", "Outliner"],
                                    ["favorites", "Favourites"],
                                ] as const
                            ).map(([id, label]) => (
                                <button
                                    key={id}
                                    role="tab"
                                    aria-selected={s.left.tab === id}
                                    className={s.left.tab === id ? "on" : ""}
                                    onClick={() => settings.set({ left: { ...s.left, tab: id } })}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        {s.left.tab === "library" && (
                            <LibraryPanel
                                items={items}
                                activeKey={entry?.id ?? (entry ? undefined : asset.kind)}
                                open={(a, e, newTab) =>
                                    openAsset(a, e, { newTab, workspace: a.kind === "promenade" && workspace === "scene" ? "scene" : undefined })
                                }
                                scenes={workspace === "scene"}
                                showAll={() => go("library")}
                            />
                        )}
                        {s.left.tab === "collections" && (
                            <CollectionsPanel
                                library={library}
                                refresh={refresh}
                                notify={notify}
                                active={workspace === "library" ? filter.view : ""}
                                show={(view) => {
                                    setFilter({ ...filter, view })
                                    go("library")
                                }}
                            />
                        )}
                        {s.left.tab === "outliner" && (
                            <div className="sb-panel">
                                <Outliner ctx={ctx} />
                            </div>
                        )}
                        {s.left.tab === "favorites" && <FavoritesPanel items={items} activeKey={entry?.id} open={(a, e) => openAsset(a, e)} />}
                        <Resizer
                            label="Resize sidebar"
                            side="right"
                            value={s.left.width}
                            min={220}
                            max={520}
                            onChange={(width) => settings.set({ left: { ...s.left, width } })}
                        />
                    </aside>
                )}
                <main className="center">
                    <div className="ws" hidden={workspace !== "model"}>
                        <ModelViewport ctx={ctx} tool={tool} setTool={setTool} hidden={hidden} fit={fit} wide={wide} setWide={setWide} onContext={partMenu} />
                    </div>
                    {workspace === "library" && (
                        <div className="ws">
                            <LibraryWorkspace
                                library={library}
                                items={items}
                                filter={filter}
                                setFilter={setFilter}
                                activeKey={entry?.id}
                                actions={{
                                    open: (a, e, newTab) => openAsset(a, e, { newTab, workspace: "model" }),
                                    refresh,
                                    notify,
                                    download,
                                    history: (id) => setDialog({ kind: "history", id }),
                                }}
                            />
                        </div>
                    )}
                    <Suspense fallback={<div className="ws loading">Loading workspace…</div>}>
                        {(["variants", "quality", "scene", "nodes", "world"] as const).map((w) =>
                            visited.has(w) && workspace === w ? (
                                <div className="ws" key={w}>
                                    {w === "variants" ? (
                                        <VariantsWorkspace {...wsProps} />
                                    ) : w === "quality" ? (
                                        <QualityWorkspace {...wsProps} close={() => go("model")} />
                                    ) : w === "scene" ? (
                                        <SceneWorkspace {...wsProps} />
                                    ) : w === "world" ? (
                                        <WorldWorkspace {...wsProps} />
                                    ) : (
                                        <NodesWorkspace {...wsProps} />
                                    )}
                                </div>
                            ) : null
                        )}
                    </Suspense>
                </main>
                {rightOpen && (
                    <aside className="right" aria-label="Inspector">
                        <Resizer
                            label="Resize inspector"
                            side="left"
                            value={s.right.width}
                            min={260}
                            max={560}
                            onChange={(width) => settings.set({ right: { ...s.right, width } })}
                        />
                        <Inspector
                            ctx={ctx}
                            entries={library.entries}
                            meta={meta}
                            saveMeta={saveMeta}
                            approve={approve}
                            showHistory={() => entry && setDialog({ kind: "history", id: entry.id })}
                            metrics={metrics}
                            tool={tool}
                            setTool={(t) => setTool(t as Tool)}
                        />
                    </aside>
                )}
            </div>
            <footer className="statusbar" aria-label="Status">
                <span title="Triangles (LOD 0)">
                    <Triangle />
                    {metrics.triangles.toLocaleString("en-US")} tris
                </span>
                <span title="Unique vertices (welded)">{metrics.vertices.toLocaleString("en-US")} verts</span>
                <span title="Draw calls of the asset">
                    <Layers />
                    {metrics.drawCalls} draw call{metrics.drawCalls === 1 ? "" : "s"} · {metrics.materials} material
                </span>
                <span title="Bounding box width × height × depth">
                    <Box />
                    {metrics.size.join(" × ")} m
                </span>
                <span title={"Budget for " + metrics.type + " assets (LOD 0)"} className={over ? "bad" : ""}>
                    LOD 0 ·{" "}
                    {metrics.budget ? Math.round((metrics.triangles / metrics.budget) * 100) + "% of " + metrics.budget.toLocaleString("en-US") : "no budget"} ·{" "}
                    {metrics.type}
                </span>
                {sel.length > 0 && workspace === "model" && <span>{sel.length} selected</span>}
                <div className="spacer" />
                {fps ? (
                    <span title="Browser frame rate · last viewport render CPU time · viewport draw calls (incl. grid and gizmos)">
                        <Gauge />
                        {fps.fps} FPS · {fps.cpu.toFixed(1)} ms · {fps.calls} calls
                    </span>
                ) : (
                    <button className="linkish" onClick={() => settings.set({ perfOverlay: true })} title="Show measured FPS and render time">
                        <Gauge /> FPS
                    </button>
                )}
                <button
                    className={"quality " + (over || metrics.warnings.length ? "warn" : "ok")}
                    title={metrics.warnings.join(" · ") || "No warnings"}
                    onClick={() => go("quality")}
                >
                    {over || metrics.warnings.length ? <ShieldAlert /> : <ShieldCheck />}
                    {over ? "Over budget" : status}
                </button>
            </footer>
            {menu.node}
            {palette && <CommandPalette items={paletteItems} close={() => setPalette(false)} />}
            {dialog?.kind === "save" && (
                <SaveDialog
                    asset={asset}
                    entry={entry}
                    copy={dialog.copy}
                    latest={entry ? latestRevision(entry.id) : undefined}
                    close={() => setDialog(undefined)}
                    save={save}
                />
            )}
            {dialog?.kind === "export" && <ExportDialog asset={asset} view="angle" close={() => setDialog(undefined)} download={download} notify={notify} />}
            {dialog?.kind === "history" && (
                <HistoryDialog
                    id={dialog.id}
                    entries={library.entries}
                    current={
                        entry?.id === dialog.id
                            ? asset
                            : (library.entries.filter((x) => x.id === dialog.id).sort((a, b) => b.revision - a.revision)[0]?.asset ?? asset)
                    }
                    meta={library.meta[dialog.id]}
                    close={() => setDialog(undefined)}
                    restore={(e) => {
                        if (entry?.id !== e.id) {
                            const latestE = library.entries.filter((x) => x.id === e.id).sort((a, b) => b.revision - a.revision)[0]
                            openAsset(latestE.asset, latestE, { workspace: "model" })
                        }
                        change(e.asset)
                        setDialog(undefined)
                        notify("Restored v" + e.revision + " as unsaved change. Save to create a new revision.")
                    }}
                    open={(e) => {
                        openAsset(e.asset, undefined, { newTab: true, workspace: "model" })
                        setDialog(undefined)
                    }}
                    approve={async (rev) => {
                        try {
                            await api("assets_approve", { id: dialog.id, revision: rev })
                            await refresh()
                            notify("Approved v" + rev)
                        } catch (err) {
                            notify((err as Error).message, "error")
                        }
                    }}
                />
            )}
            {dialog?.kind === "recovery" && (
                <RecoveryDialog
                    drafts={drafts}
                    latestRevision={latestRevision}
                    close={() => setDialog(undefined)}
                    discard={(d) => {
                        discardDraft(d.session)
                        const rest = drafts.filter((x) => x !== d)
                        setDrafts(rest)
                        if (!rest.length) setDialog(undefined)
                    }}
                    restore={(d) => {
                        for (const t of d.tabs) {
                            const base = t.entryId ? library.entries.find((x) => x.id === t.entryId && x.revision === t.entryRevision) : undefined
                            const tab = docs.open(base?.asset ?? t.asset, base, true)
                            if (base) tab.history.set(t.asset)
                        }
                        discardDraft(d.session)
                        const rest = drafts.filter((x) => x !== d)
                        setDrafts(rest)
                        if (!rest.length) setDialog(undefined)
                        go("model")
                        notify("Restored " + d.tabs.length + " unsaved tab(s)")
                    }}
                />
            )}
            {dialog?.kind === "settings" && <SettingsDialog close={() => setDialog(undefined)} />}
            {dialog?.kind === "shortcuts" && <ShortcutsDialog commands={commands} close={() => setDialog(undefined)} />}
            {toast && (
                <div className={"toast" + (toast.kind === "error" ? " error" : "")} role="status" key={toast.n}>
                    {toast.m}
                </div>
            )}
        </div>
    )
}
