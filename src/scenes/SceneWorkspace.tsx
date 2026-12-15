/**
 * Scene workspace: scene list, outliner and asset palette (left), viewport with toolbar (centre), inspector (right).
 * The document lives in a History<Scene> (one undo step per edit or drag). Unsaved changes survive workspace switches
 * (module memory) and reloads (localStorage draft "forma.sceneDraft", offered for restore).
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import {
    Boxes,
    Brush,
    Camera as CameraIcon,
    ChevronDown,
    ChevronRight,
    CircleX,
    Clapperboard,
    Copy,
    Download,
    Eraser,
    Eye,
    EyeOff,
    FilePlus,
    Focus,
    Gauge,
    Globe,
    Group as GroupIcon,
    Layers,
    Lock,
    LockOpen,
    Magnet,
    MousePointer2,
    Move,
    Orbit,
    Package,
    Pause,
    Play,
    Plus,
    Redo2,
    RefreshCw,
    RotateCw,
    Route,
    Save,
    Scale3d,
    Search,
    Spline,
    SprayCan,
    Square,
    Timer,
    Trash,
    TriangleExclamationPoint,
    Undo2,
    Ungroup,
    Video,
    X,
} from "lucide-react"
import { families, kinds, preset, type Entry, type Kind } from "../../catalog"
import { aliasProblem } from "../core/alias"
import type { WorkspaceProps } from "../editor/workspace"
import { api, ApiError } from "../library/client"
import { thumbnail, cachedThumbnail } from "../library/thumbs"
import { History } from "../core/history"
import { snapValue, ANGLE_STEPS } from "../core/snap"
import { createEngine, ENVIRONMENTS, type BenchRow, type EngineCallbacks, type PerfStats, type SceneEngine, type Tool, type TransformUpdate } from "./engine"
import {
    applyEdits,
    newId,
    parseScene,
    refString,
    templateScene,
    TEMPLATES,
    type AssetRef,
    type Camera,
    type Exclusion,
    type Instance,
    type PathRule,
    type ScatterRule,
    type Scene,
    type SceneEdit,
    type Template,
    type Vec2,
    type Vec3,
} from "./schema"
import { bake, derive } from "./placement"
import { resolveSceneRef, validate, type ValidationResult } from "./validate"
import { sceneGlb, sceneJson, sceneZip } from "./export"
import runtimeText from "../../runtime.js?raw"
import "./scenes.css"

type Sel = { instances: string[]; rule?: { kind: "path" | "scatter"; id: string }; point?: number }
type Saved = { id: string; revision: number; json: string }
type SceneSummary = { id: string; name: string; revision: number; revisions: number[]; savedAt?: string; instances: number; rules: number }
const DRAFT_KEY = "forma.sceneDraft"
const EMPTY_SEL: Sel = { instances: [] }
const GRID = [0.1, 0.25, 0.5, 1, 2, 5]
const BENCH_COUNTS = [100, 500, 1000, 5000]
const deg = (r: number) => (r * 180) / Math.PI
const rad = (d: number) => (d * Math.PI) / 180
const normal = (s: Scene) => JSON.stringify({ ...s, revision: 0 })
const isEmptyDoc = (s: Scene) => !s.instances.length && !s.paths.length && !s.scatters.length && !s.cameras.length

/** In-memory document while the workspace is unmounted (workspace switches). */
let memory: { scene: Scene; saved: Saved | null; sel: Sel } | undefined

function fmt(n: number, digits = 3) {
    if (!Number.isFinite(n)) return ""
    return String(+n.toFixed(digits))
}

// ---------- Small controls ----------

function Num(p: {
    label?: string
    value: number
    onChange(v: number): void
    step?: number
    digits?: number
    min?: number
    max?: number
    title?: string
    disabled?: boolean
}) {
    const [text, setText] = useState(fmt(p.value, p.digits))
    const [editing, setEditing] = useState(false)
    useEffect(() => {
        if (!editing) setText(fmt(p.value, p.digits))
    }, [p.value, p.digits, editing])
    const clamp = (v: number) => Math.min(p.max ?? Infinity, Math.max(p.min ?? -Infinity, v))
    const commit = (raw = text) => {
        const v = Number(raw.replace(",", "."))
        if (Number.isFinite(v) && clamp(v) !== p.value) p.onChange(clamp(v))
        else setText(fmt(p.value, p.digits))
    }
    return (
        <label className="sc-num" title={p.title}>
            {p.label && <span>{p.label}</span>}
            <input
                value={text}
                disabled={p.disabled}
                inputMode="decimal"
                onFocus={(e) => {
                    setEditing(true)
                    e.currentTarget.select()
                }}
                onBlur={() => {
                    setEditing(false)
                    commit()
                }}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === "Enter") e.currentTarget.blur()
                    else if (e.key === "Escape") {
                        setText(fmt(p.value, p.digits))
                        setEditing(false)
                        e.currentTarget.blur()
                    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                        e.preventDefault()
                        const v = clamp(+(p.value + (e.key === "ArrowUp" ? 1 : -1) * (p.step ?? 0.1) * (e.shiftKey ? 10 : 1)).toFixed(6))
                        setText(fmt(v, p.digits))
                        p.onChange(v)
                    }
                }}
            />
        </label>
    )
}
function Vec({
    value,
    onChange,
    step,
    digits,
    map,
}: {
    value: number[]
    onChange(v: number[]): void
    step?: number
    digits?: number
    map?: [(v: number) => number, (v: number) => number]
}) {
    const [to, from] = map ?? [(v: number) => v, (v: number) => v]
    return (
        <div className="sc-vec">
            {value.map((v, i) => (
                <Num
                    key={i}
                    label={"XYZ"[i]}
                    value={to(v)}
                    step={step}
                    digits={digits}
                    onChange={(n) => {
                        const out = value.slice()
                        out[i] = from(n)
                        onChange(out)
                    }}
                />
            ))}
        </div>
    )
}
function Row({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="sc-row">
            <span className="sc-row-label">{label}</span>
            <div className="sc-row-body">{children}</div>
        </div>
    )
}
function Check({ label, value, onChange, title }: { label: string; value: boolean; onChange(v: boolean): void; title?: string }) {
    return (
        <label className="sc-check" title={title}>
            <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
            {label}
        </label>
    )
}
function IconButton(p: {
    icon: ReactNode
    label: string
    onClick(): void
    active?: boolean
    disabled?: boolean
    shortcut?: string
    danger?: boolean
    text?: string
}) {
    return (
        <button
            type="button"
            className={"sc-ib" + (p.active ? " is-active" : "") + (p.danger ? " is-danger" : "") + (p.text ? " has-text" : "")}
            title={p.label + (p.shortcut ? " (" + p.shortcut + ")" : "")}
            aria-label={p.label}
            aria-pressed={p.active}
            disabled={p.disabled}
            onClick={p.onClick}
        >
            {p.icon}
            {p.text && <span>{p.text}</span>}
        </button>
    )
}
function Section({ title, children, actions, open: initial = true }: { title: string; children: ReactNode; actions?: ReactNode; open?: boolean }) {
    const [open, setOpen] = useState(initial)
    return (
        <section className="sc-section">
            <header>
                <button type="button" className="sc-section-toggle" onClick={() => setOpen(!open)}>
                    {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    {title}
                </button>
                <div className="sc-section-actions">{actions}</div>
            </header>
            {open && <div className="sc-section-body">{children}</div>}
        </section>
    )
}
function Thumb({ asset, size = 40 }: { asset: Entry["asset"]; size?: number }) {
    const [url, setUrl] = useState(() => cachedThumbnail(asset, 96))
    useEffect(() => {
        let alive = true
        if (!url) thumbnail(asset, 96).then((u) => alive && setUrl(u))
        return () => {
            alive = false
        }
    }, [asset, url])
    return url ? (
        <img className="sc-thumb" src={url} width={size} height={size} alt="" />
    ) : (
        <span className="sc-thumb sc-thumb-empty" style={{ width: size, height: size }} />
    )
}

// ---------- Workspace ----------

export function SceneWorkspace(props: WorkspaceProps) {
    const { library, notify, download, active } = props
    const historyRef = useRef<History<Scene> | null>(null)
    historyRef.current ??= new History<Scene>(memory?.scene ?? templateScene("empty", "Untitled scene"))
    const h = historyRef.current
    const scene = useSyncExternalStore(
        useCallback((cb: () => void) => h.subscribe(cb), [h]),
        () => h.current
    )
    const [saved, setSaved] = useState<Saved | null>(memory?.saved ?? null)
    const [sel, setSel] = useState<Sel>(memory?.sel ?? EMPTY_SEL)
    const [scenes, setScenes] = useState<SceneSummary[] | null>(null)
    const [storeError, setStoreError] = useState<string>()
    const [revisions, setRevisions] = useState<number[]>([])
    const [tool, setTool] = useState<Tool>("select")
    const [space, setSpace] = useState<"local" | "world">("world")
    const [snap, setSnap] = useState({ enabled: false, grid: 0.5, angle: 15 })
    const [clusterName, setClusterName] = useState("")
    /** Save the selected instances as a reusable prop cluster (relative to their ground centre). */
    const saveCluster = async (items: Instance[]) => {
        const id = clusterName.trim()
        const problem = aliasProblem(id, kinds)
        if (problem) return notify("Cluster name: " + problem, "error")
        const cx = items.reduce((n, i) => n + i.position[0], 0) / items.length
        const cz = items.reduce((n, i) => n + i.position[2], 0) / items.length
        const y0 = Math.min(...items.map((i) => i.position[1]))
        const members = items.map((i) => ({
            ref: i.ref,
            position: [i.position[0] - cx, i.position[1] - y0, i.position[2] - cz].map((v) => +v.toFixed(4)),
            rotation: i.rotation,
            scale: i.scale,
            ...(i.name ? { name: i.name } : {}),
        }))
        try {
            const { clusters } = (await api("cluster_list", {})) as { clusters: { id: string; revision: number }[] }
            const expectedRevision = clusters.find((c) => c.id === id)?.revision ?? 0
            const r = (await api("cluster_save", { id, members, expectedRevision })) as { revision: number }
            notify("Saved cluster " + id + " revision " + r.revision + " (" + members.length + " props)")
            setClusterName("")
        } catch (e) {
            notify((e as Error).message, "error")
        }
    }
    const [brush, setBrush] = useState({ radius: 8, density: 4 })
    const [view, setView] = useState<{ projection: "perspective" | "orthographic"; navigation: "orbit" | "fly" }>({
        projection: "perspective",
        navigation: "orbit",
    })
    const [fov, setFov] = useState(50)
    const [perfOn, setPerfOn] = useState(false)
    const [perf, setPerf] = useState<PerfStats>()
    const [info, setInfo] = useState<SceneEngine["info"]>({ total: 0, generated: 0, missing: [] })
    const [engineReady, setEngineReady] = useState(false)
    const [engineError, setEngineError] = useState<string>()
    const [palette, setPalette] = useState<AssetRef>({ asset: "lamp", mode: "latest" })
    const [query, setQuery] = useState("")
    const [paletteQuery, setPaletteQuery] = useState("")
    const [activeLayer, setActiveLayer] = useState("default")
    const [pendingPoint, setPendingPoint] = useState<Vec3 | null>(null)
    const [draft, setDraft] = useState<{ scene: Scene; saved: Saved | null; at: number } | null>(null)
    const [validation, setValidation] = useState<ValidationResult | null>(null)
    const [bench, setBench] = useState<{ open: boolean; counts: number[]; frames: number; rows: BenchRow[]; running: string | null; asset?: string }>({
        open: false,
        counts: BENCH_COUNTS,
        frames: 240,
        rows: [],
        running: null,
    })
    const [fly, setFly] = useState<"stopped" | "playing" | "paused">("stopped")
    const [busy, setBusy] = useState<string | null>(null)
    const [newTemplate, setNewTemplate] = useState<Template>("empty")
    const hostRef = useRef<HTMLDivElement>(null)
    const engineRef = useRef<SceneEngine | null>(null)
    const anchorRef = useRef<string | null>(null)

    const approved = useCallback((id: string) => library.meta[id]?.approvedRevision, [library.meta])
    const ctx = useMemo(() => ({ entries: library.entries, approved }), [library.entries, approved])
    const latest = useMemo(() => {
        const m = new Map<string, Entry>()
        for (const e of library.entries) if ((m.get(e.id)?.revision ?? 0) < e.revision) m.set(e.id, e)
        return m
    }, [library.entries])
    const refName = useCallback(
        (r: AssetRef) => {
            if ((kinds as string[]).includes(r.asset)) return families[r.asset as Kind][0]
            return latest.get(r.asset)?.asset.name ?? "Missing " + r.asset.slice(0, 8)
        },
        [latest]
    )
    const dirty = useMemo(() => (saved ? normal(scene) !== saved.json : !isEmptyDoc(scene)), [scene, saved])
    const selectedSet = useMemo(() => new Set(sel.instances), [sel.instances])
    const rule =
        sel.rule?.kind === "path" ? scene.paths.find((p) => p.id === sel.rule!.id) : sel.rule ? scene.scatters.find((s) => s.id === sel.rule!.id) : undefined

    // ----- Document helpers -----
    const set = useCallback((next: Scene) => h.set(next), [h])
    const edit = useCallback(
        (edits: SceneEdit[]) => {
            try {
                h.set(applyEdits(h.current, edits))
            } catch (e) {
                notify(String((e as Error).message ?? e), "error")
            }
        },
        [h, notify]
    )
    const patchInstances = useCallback(
        (ids: string[], patch: Partial<Instance>) => edit(ids.map((id) => ({ op: "update_instance", id, patch }) as SceneEdit)),
        [edit]
    )
    const patchRule = useCallback(
        (kind: "path" | "scatter", id: string, patch: Partial<PathRule> | Partial<ScatterRule>) =>
            edit([{ op: kind === "path" ? "update_path" : "update_scatter", id, patch } as SceneEdit]),
        [edit]
    )
    const loadDoc = useCallback(
        (s: Scene, base: Saved | null) => {
            engineRef.current?.stopFlythrough()
            setFly("stopped")
            h.reset(s)
            setSaved(base)
            setSel(EMPTY_SEL)
            setValidation(null)
            setPendingPoint(null)
            setActiveLayer(s.layers[0]?.id ?? "default")
            requestAnimationFrame(() => engineRef.current?.frame())
        },
        [h]
    )

    // ----- Scene storage -----
    const refreshScenes = useCallback(async () => {
        try {
            const r = await api<{ scenes: SceneSummary[] }>("scene_list")
            setScenes(r.scenes)
            setStoreError(undefined)
        } catch (e) {
            setStoreError((e as Error).message)
        }
    }, [])
    useEffect(() => {
        refreshScenes()
    }, [refreshScenes])
    useEffect(() => {
        if (!saved) return setRevisions([])
        setRevisions(scenes?.find((s) => s.id === saved.id)?.revisions ?? [])
    }, [saved, scenes])
    const openScene = useCallback(
        async (id: string, revision?: number) => {
            if (dirty && !confirm("Discard unsaved changes to " + scene.name + "?")) return
            try {
                const r = await api<{ scene: Scene; revisions: number[] }>("scene_get", { id, revision })
                const s = parseScene(r.scene)
                const head = r.revisions.at(-1) ?? s.revision
                // An older revision opens as an edit on top of the latest one (saving creates head + 1).
                loadDoc(s, { id, revision: head, json: revision && revision !== head ? "" : normal(s) })
                setRevisions(r.revisions)
            } catch (e) {
                notify((e as Error).message, "error")
            }
        },
        [dirty, scene.name, loadDoc, notify]
    )
    const save = useCallback(
        async (asCopy = false) => {
            const doc = asCopy ? { ...scene, id: newId("scene"), name: scene.name + " copy" } : scene
            const expected = asCopy ? 0 : saved?.id === scene.id ? saved.revision : 0
            setBusy("Saving")
            try {
                const r = await api<{ scene: Scene; revisions: number[] }>("scene_save", { scene: doc, expectedRevision: expected })
                const s = parseScene(r.scene)
                if (asCopy) h.reset(s)
                setSaved({ id: s.id, revision: s.revision, json: normal(s) })
                localStorage.removeItem(DRAFT_KEY)
                notify("Saved " + s.name + " revision " + s.revision)
                refreshScenes()
            } catch (e) {
                const err = e as ApiError
                if (err.code === "CONFLICT") notify("Conflict: " + err.message + " Use Save as copy or reopen the scene.", "error")
                else notify(err.message, "error")
            } finally {
                setBusy(null)
            }
        },
        [scene, saved, h, notify, refreshScenes]
    )
    const newScene = useCallback(() => {
        if (dirty && !confirm("Discard unsaved changes to " + scene.name + "?")) return
        loadDoc(templateScene(newTemplate, newTemplate === "empty" ? "Untitled scene" : newTemplate[0].toUpperCase() + newTemplate.slice(1)), null)
    }, [dirty, scene.name, newTemplate, loadDoc])

    // ----- Drafts -----
    const savedRef = useRef(saved)
    savedRef.current = saved
    const selRef = useRef(sel)
    selRef.current = sel
    useEffect(() => {
        if (memory) return
        try {
            const raw = localStorage.getItem(DRAFT_KEY)
            if (!raw) return
            const d = JSON.parse(raw)
            setDraft({ scene: parseScene(d.scene), saved: d.saved ?? null, at: d.at })
        } catch {
            localStorage.removeItem(DRAFT_KEY)
        }
    }, [])
    useEffect(() => {
        const t = setTimeout(() => {
            if (draft) return // do not overwrite an offered draft before the user decides
            if (dirty) localStorage.setItem(DRAFT_KEY, JSON.stringify({ scene, saved, at: Date.now() }))
            else localStorage.removeItem(DRAFT_KEY)
        }, 700)
        return () => clearTimeout(t)
    }, [scene, saved, dirty, draft])
    useEffect(
        () => () => {
            memory = { scene: h.current, saved: savedRef.current, sel: selRef.current }
        },
        [h]
    )

    // ----- Engine -----
    const strokeRef = useRef<{ scatter?: string; last?: Vec2; kind: Tool } | null>(null)
    const handlers = useRef<EngineCallbacks>(null as unknown as EngineCallbacks)
    handlers.current = {
        onPick(pick, mod) {
            setPendingPoint(null)
            if (!pick) {
                if (!mod.shift && !mod.ctrl) setSel(EMPTY_SEL)
                return
            }
            if (pick.kind === "point") return setSel({ instances: [], rule: { kind: "path", id: pick.path }, point: pick.index })
            if (pick.kind === "rule") return setSel({ instances: [], rule: pick.rule })
            if (mod.shift || mod.ctrl)
                setSel((s) => ({ instances: s.instances.includes(pick.id) ? s.instances.filter((x) => x !== pick.id) : [...s.instances, pick.id] }))
            else setSel({ instances: [pick.id] })
            anchorRef.current = pick.id
        },
        onBoxSelect(ids, additive) {
            setSel((s) => ({ instances: additive ? [...new Set([...s.instances, ...ids])] : ids }))
        },
        onTransformStart() {
            h.begin()
        },
        onTransform(updates: TransformUpdate[]) {
            const byId = new Map(updates.map((u) => [u.id, u]))
            const cur = h.current
            set({ ...cur, instances: cur.instances.map((i) => (byId.has(i.id) ? { ...i, ...byId.get(i.id)!, id: i.id } : i)) })
        },
        onPathPoint(pathId, index, position) {
            const cur = h.current
            set({ ...cur, paths: cur.paths.map((p) => (p.id === pathId ? { ...p, points: p.points.map((q, i) => (i === index ? position : q)) } : p)) })
        },
        onTransformEnd(commit) {
            if (commit) h.commit()
            else h.cancel()
        },
        onStroke(phase, point) {
            const p: Vec3 = snap.enabled ? [snapValue(point[0], snap.grid), 0, snapValue(point[2], snap.grid)] : point
            if (tool === "path") {
                if (phase !== "start") return
                const current = sel.rule?.kind === "path" ? h.current.paths.find((x) => x.id === sel.rule!.id) : undefined
                if (current) {
                    if (current.locked) return notify("Path " + current.name + " is locked", "error")
                    const at = sel.point !== undefined ? sel.point + 1 : current.points.length
                    edit([{ op: "update_path", id: current.id, patch: { points: [...current.points.slice(0, at), p, ...current.points.slice(at)] } }])
                    setSel({ instances: [], rule: { kind: "path", id: current.id }, point: at })
                } else if (!pendingPoint) setPendingPoint(p)
                else {
                    const id = newId("path")
                    edit([
                        {
                            op: "add_path",
                            path: {
                                id,
                                name: "Path " + (h.current.paths.length + 1),
                                points: [pendingPoint, p],
                                closed: false,
                                tension: 0.5,
                                assets: [{ ref: palette, weight: 1 }],
                                spacing: 8,
                                start: 0,
                                offset: 0,
                                bothSides: false,
                                alignToTangent: true,
                                yaw: 0,
                                jitter: { position: 0, rotation: 0, scale: 0 },
                                seed: 1 + Math.floor(Math.random() * 99999),
                                layer: activeLayer,
                            },
                        },
                    ])
                    setPendingPoint(null)
                    setSel({ instances: [], rule: { kind: "path", id }, point: 1 })
                }
                return
            }
            const c: Vec2 = [p[0], p[2]]
            if (phase === "start") {
                h.begin()
                let scatter = sel.rule?.kind === "scatter" ? sel.rule.id : undefined
                if (!scatter && tool === "brush") {
                    scatter = newId("scatter")
                    h.set(
                        applyEdits(h.current, [
                            {
                                op: "add_scatter",
                                scatter: {
                                    id: scatter,
                                    name: "Scatter " + (h.current.scatters.length + 1),
                                    assets: [{ ref: palette, weight: 1 }],
                                    stamps: [],
                                    minDistance: 2,
                                    rotation: [0, Math.PI * 2],
                                    scale: [0.9, 1.1],
                                    seed: 1 + Math.floor(Math.random() * 99999),
                                    maxCount: 5000,
                                    layer: activeLayer,
                                },
                            },
                        ])
                    )
                    setSel({ instances: [], rule: { kind: "scatter", id: scatter } })
                }
                strokeRef.current = { scatter, kind: tool }
            }
            const st = strokeRef.current
            if (!st) return
            if (phase === "end") {
                strokeRef.current = null
                h.commit()
                return
            }
            if (st.last && Math.hypot(st.last[0] - c[0], st.last[1] - c[1]) < brush.radius * 0.6) return
            st.last = c
            const stamp = {
                center: c,
                radius: brush.radius,
                density: brush.density,
                seed: Math.floor(Math.random() * 2147483646),
                ...(st.kind === "erase" ? { erase: true } : {}),
            }
            const cur = h.current
            // Erasing without a selected scatter affects every unlocked scatter with stamps under the brush.
            const targets = st.scatter
                ? [st.scatter]
                : cur.scatters
                      .filter(
                          (s) => !s.locked && s.stamps.some((x) => !x.erase && Math.hypot(x.center[0] - c[0], x.center[1] - c[1]) < x.radius + brush.radius)
                      )
                      .map((s) => s.id)
            if (!targets.length) return
            set({ ...cur, scatters: cur.scatters.map((s) => (targets.includes(s.id) && !s.locked ? { ...s, stamps: [...s.stamps, stamp].slice(-512) } : s)) })
        },
        onFrame(stats) {
            setPerf(stats)
            const f = engineRef.current?.flythroughState
            if (f && !f.playing) setFly((x) => (x === "playing" ? "paused" : x))
        },
    }
    useEffect(() => {
        const host = hostRef.current!
        let dead = false
        const proxy: EngineCallbacks = {
            onPick: (...a) => handlers.current.onPick(...a),
            onBoxSelect: (...a) => handlers.current.onBoxSelect(...a),
            onTransformStart: () => handlers.current.onTransformStart(),
            onTransform: (u) => handlers.current.onTransform(u),
            onPathPoint: (...a) => handlers.current.onPathPoint(...a),
            onTransformEnd: (c) => handlers.current.onTransformEnd(c),
            onStroke: (...a) => handlers.current.onStroke(...a),
            onFrame: (s) => handlers.current.onFrame?.(s),
        }
        createEngine(host, proxy)
            .then((e) => {
                if (dead) return e.dispose()
                engineRef.current = e
                setEngineReady(true)
            })
            .catch((e) => setEngineError(String((e as Error).message ?? e)))
        return () => {
            dead = true
            engineRef.current?.dispose()
            engineRef.current = null
            setEngineReady(false)
        }
    }, [])
    const framed = useRef(false)
    useEffect(() => {
        const e = engineRef.current
        if (!e) return
        try {
            setInfo({ ...e.setScene(scene, ctx) })
        } catch (err) {
            notify("Scene update failed: " + String((err as Error).message ?? err), "error")
        }
        if (!framed.current) {
            framed.current = true
            e.frame()
        }
    }, [scene, ctx, engineReady, notify])
    useEffect(() => {
        engineRef.current?.setSelection(sel)
    }, [sel, engineReady])
    useEffect(() => {
        engineRef.current?.setTool(tool)
    }, [tool, engineReady])
    useEffect(() => {
        engineRef.current?.setSpace(space)
    }, [space, engineReady])
    useEffect(() => {
        engineRef.current?.setSnap(snap)
    }, [snap, engineReady])
    useEffect(() => {
        engineRef.current?.setBrush(brush.radius)
    }, [brush.radius, engineReady])
    useEffect(() => {
        engineRef.current?.setView(view)
    }, [view, engineReady])
    useEffect(() => {
        engineRef.current?.setFov(fov)
    }, [fov, engineReady])
    useEffect(() => {
        const e = engineRef.current
        if (!e) return
        e.active = active
        e.continuous = perfOn
        e.invalidate()
    }, [active, perfOn, engineReady])
    // Drop selection entries that no longer exist (undo, delete).
    useEffect(() => {
        const ids = new Set(scene.instances.map((i) => i.id))
        const ruleGone = sel.rule && !(sel.rule.kind === "path" ? scene.paths : scene.scatters).some((r) => r.id === sel.rule!.id)
        if (sel.instances.some((i) => !ids.has(i)) || ruleGone)
            setSel((s) => ({ instances: s.instances.filter((i) => ids.has(i)), ...(ruleGone ? {} : { rule: s.rule, point: s.point }) }))
    }, [scene, sel])

    // ----- Commands -----
    const deleteSelection = useCallback(() => {
        const cur = h.current
        if (sel.instances.length) {
            const locked = new Set(cur.instances.filter((i) => i.locked).map((i) => i.id))
            const ids = sel.instances.filter((i) => !locked.has(i))
            if (ids.length < sel.instances.length) notify(sel.instances.length - ids.length + " locked instances were kept")
            edit(ids.map((id) => ({ op: "remove_instance", id }) as SceneEdit))
            setSel(EMPTY_SEL)
        } else if (sel.rule?.kind === "path" && sel.point !== undefined) {
            const p = cur.paths.find((x) => x.id === sel.rule!.id)
            if (p && p.points.length > 2) {
                edit([{ op: "update_path", id: p.id, patch: { points: p.points.filter((_, i) => i !== sel.point) } }])
                setSel({ instances: [], rule: sel.rule, point: Math.max(0, sel.point - 1) })
            } else if (p) notify("A path needs at least two points. Delete the path in the inspector.", "error")
        } else if (sel.rule) {
            edit([{ op: sel.rule.kind === "path" ? "remove_path" : "remove_scatter", id: sel.rule.id }])
            setSel(EMPTY_SEL)
        }
    }, [h, sel, edit, notify])
    const duplicate = useCallback(() => {
        if (!sel.instances.length) return
        const cur = h.current
        const offset = snap.enabled ? Math.max(snap.grid, 1) : 1
        const copies = cur.instances
            .filter((i) => selectedSet.has(i.id))
            .map((i) => ({ ...i, id: newId("inst"), position: [i.position[0] + offset, i.position[1], i.position[2]] as Vec3, locked: undefined }))
        set({ ...cur, instances: [...cur.instances, ...copies] })
        setSel({ instances: copies.map((c) => c.id) })
    }, [h, sel, selectedSet, set, snap])
    const placeAsset = useCallback(
        (ref: AssetRef, at: Vec3) => {
            const layer = scene.layers.find((l) => l.id === activeLayer && !l.locked) ?? scene.layers.find((l) => !l.locked)
            if (!layer) return notify("All layers are locked", "error")
            const id = newId("inst")
            const p: Vec3 = snap.enabled ? [snapValue(at[0], snap.grid), 0, snapValue(at[2], snap.grid)] : at
            edit([{ op: "add_instance", instance: { id, ref, position: p, rotation: [0, 0, 0], scale: [1, 1, 1], layer: layer.id } }])
            setSel({ instances: [id] })
        },
        [scene.layers, activeLayer, snap, edit, notify]
    )
    const defaultRef = useCallback((asset: string): AssetRef => (approved(asset) ? { asset, mode: "approved" } : { asset, mode: "latest" }), [approved])
    const bakeRules = useCallback(
        (ids?: string[]) => {
            const e = engineRef.current
            const next = bake(h.current, ids, { boundsOf: e ? e.content.boundsOf : undefined })
            const added = next.instances.length - h.current.instances.length
            if (next.instances.length > 20000) return notify("Baking would exceed 20000 instances", "error")
            set(parseScene(next))
            setSel(EMPTY_SEL)
            notify("Baked " + added + " instances")
        },
        [h, set, notify]
    )
    const runValidation = useCallback(async () => {
        setBusy("Validating")
        try {
            setValidation(await validate(h.current, library.entries, approved))
        } catch (e) {
            notify(String((e as Error).message ?? e), "error")
        } finally {
            setBusy(null)
        }
    }, [h, library.entries, approved, notify])
    const exportAs = useCallback(
        async (format: "json" | "glb" | "zip") => {
            const base = scene.name.replace(/[^\w-]+/g, "_") + (saved ? "-r" + saved.revision : "")
            setBusy("Exporting " + format.toUpperCase())
            try {
                if (format === "json") download(sceneJson(scene), base + ".scene.json")
                else if (format === "glb") download(new Blob([await sceneGlb(scene, library.entries, approved)], { type: "model/gltf-binary" }), base + ".glb")
                else {
                    const preview = engineRef.current?.snapshot()
                    const z = await sceneZip(scene, library.entries, approved, { runtime: runtimeText, preview, source: "Forma Scene Editor" })
                    download(new Blob([z.zip as BlobPart], { type: "application/zip" }), base + ".zip")
                    if (z.manifest.skipped.length) notify(z.manifest.skipped.length + " instances with missing assets were skipped", "error")
                }
            } catch (e) {
                notify("Export failed: " + String((e as Error).message ?? e), "error")
            } finally {
                setBusy(null)
            }
        },
        [scene, saved, library.entries, approved, download, notify]
    )
    const saveCamera = useCallback(() => {
        const e = engineRef.current
        if (!e) return
        const id = newId("cam")
        edit([{ op: "add_camera", camera: { id, name: "Camera " + (h.current.cameras.length + 1), ...e.cameraState() } }])
    }, [edit, h])
    const playFly = useCallback(() => {
        const e = engineRef.current
        if (!e) return
        if (fly === "playing") {
            e.pauseFlythrough(true)
            return setFly("paused")
        }
        if (fly === "paused" && e.flythroughState) {
            e.pauseFlythrough(false)
            return setFly("playing")
        }
        const keyed = scene.flythrough.keys.map((k) => scene.cameras.find((c) => c.id === k)).filter((c): c is Camera => !!c)
        const cams = keyed.length >= 2 ? keyed : scene.cameras
        if (!e.playFlythrough(cams, scene.flythrough.speed, scene.flythrough.loop)) return notify("Save at least two cameras for a flythrough", "error")
        setFly("playing")
    }, [fly, scene, notify])
    const stopFly = useCallback(() => {
        engineRef.current?.stopFlythrough()
        setFly("stopped")
    }, [])
    const runBenchmark = useCallback(async () => {
        const e = engineRef.current
        if (!e) return
        const r = resolveSceneRef(palette, library.entries, approved)
        if (!r.ok) return notify(r.message, "error")
        stopFly()
        setBench((b) => ({ ...b, running: "Starting", rows: [], asset: r.asset.name }))
        try {
            const rows = await e.benchmark(
                r,
                [...bench.counts].sort((a, b) => a - b),
                bench.frames,
                (m) => setBench((b) => ({ ...b, running: m }))
            )
            setBench((b) => ({ ...b, rows, running: null }))
        } catch (err) {
            setBench((b) => ({ ...b, running: null }))
            notify(String((err as Error).message ?? err), "error")
        }
    }, [palette, library.entries, approved, bench.counts, bench.frames, notify, stopFly])

    const onKeyDown = (e: React.KeyboardEvent) => {
        const eng = engineRef.current
        if (eng?.flying) return
        const ctrl = e.ctrlKey || e.metaKey
        const k = e.key.toLowerCase()
        if (ctrl && k === "z") {
            e.preventDefault()
            if (e.shiftKey) h.redo()
            else h.undo()
        } else if (ctrl && k === "y") {
            e.preventDefault()
            h.redo()
        } else if (ctrl && k === "d") {
            e.preventDefault()
            duplicate()
        } else if (ctrl && k === "s") {
            e.preventDefault()
            save()
        } else if (ctrl) return
        else if (k === "escape") {
            if (eng?.cancelDrag()) return
            if (pendingPoint) setPendingPoint(null)
            else if (fly !== "stopped") stopFly()
            else setSel(EMPTY_SEL)
        } else if (k === "delete" || k === "backspace") {
            e.preventDefault()
            deleteSelection()
        } else if (k === "f") eng?.focusSelection(sel.instances)
        else if (k === "w") setTool("move")
        else if (k === "e") setTool("rotate")
        else if (k === "r") setTool("scale")
        else if (k === "q") setTool("select")
    }

    // ----- Outliner data -----
    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase()
        return scene.instances.filter(
            (i) => !q || (i.name ?? "").toLowerCase().includes(q) || refName(i.ref).toLowerCase().includes(q) || i.id.toLowerCase().includes(q)
        )
    }, [scene.instances, query, refName])
    const generatedCount = useMemo(() => {
        const m = new Map<string, number>()
        for (const g of derive(scene, { boundsOf: engineRef.current?.content.boundsOf })) m.set(g.source.id, (m.get(g.source.id) ?? 0) + 1)
        return m
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scene.paths, scene.scatters, scene.rules, info])
    const clickRow = (id: string, e: React.MouseEvent) => {
        if (e.shiftKey && anchorRef.current) {
            const ids = filtered.map((i) => i.id)
            const a = ids.indexOf(anchorRef.current),
                b = ids.indexOf(id)
            if (a >= 0 && b >= 0) return setSel({ instances: ids.slice(Math.min(a, b), Math.max(a, b) + 1) })
        }
        anchorRef.current = id
        if (e.ctrlKey || e.metaKey) setSel((s) => ({ instances: s.instances.includes(id) ? s.instances.filter((x) => x !== id) : [...s.instances, id] }))
        else setSel({ instances: [id] })
    }
    const paletteItems = useMemo(() => {
        const q = paletteQuery.trim().toLowerCase()
        const lib = [...latest.values()]
            .map((e) => ({ ref: e.id, name: e.asset.name, entry: e, status: library.meta[e.id]?.status ?? "Draft", preset: false }))
            .sort((a, b) => a.name.localeCompare(b.name))
        const presets = kinds
            .filter((k) => k !== "promenade" && k !== "assembly")
            .map((k) => ({ ref: k as string, name: families[k][0], entry: { id: k, revision: 0, asset: preset(k) } as Entry, status: "Preset", preset: true }))
        return [...lib, ...presets].filter((i) => !q || i.name.toLowerCase().includes(q) || i.ref.startsWith(q))
    }, [latest, library.meta, paletteQuery])

    // ----- Render -----
    const single = sel.instances.length === 1 ? scene.instances.find((i) => i.id === sel.instances[0]) : undefined
    const many = sel.instances.length > 1 ? scene.instances.filter((i) => selectedSet.has(i.id)) : []
    const missingOf = (id: string) => info.missing.find((m) => m.id === id)?.message
    const layerOptions = scene.layers.map((l) => (
        <option key={l.id} value={l.id}>
            {l.name}
        </option>
    ))
    const groupOptions = [
        <option key="" value="">
            No group
        </option>,
        ...scene.groups.map((g) => (
            <option key={g.id} value={g.id}>
                {g.name}
            </option>
        )),
    ]
    const refEditor = (ref: AssetRef, onChange: (r: AssetRef) => void) => {
        const isPreset = (kinds as string[]).includes(ref.asset)
        const revs = library.entries
            .filter((e) => e.id === ref.asset)
            .map((e) => e.revision)
            .sort((a, b) => b - a)
        const appr = approved(ref.asset)
        const res = resolveSceneRef(ref, library.entries, approved)
        return (
            <div className="sc-ref">
                <div className="sc-ref-name" title={ref.asset}>
                    {refName(ref)}
                    {!isPreset && <code>{ref.asset.slice(0, 8)}</code>}
                    {isPreset && <span className="sc-badge">Preset</span>}
                </div>
                {!isPreset && (
                    <div className="sc-ref-controls">
                        <select
                            value={ref.mode}
                            onChange={(e) =>
                                onChange({
                                    asset: ref.asset,
                                    mode: e.target.value as AssetRef["mode"],
                                    revision: e.target.value === "pinned" ? (ref.revision ?? revs[0]) : undefined,
                                })
                            }
                        >
                            <option value="approved">Approved{appr ? " (r" + appr + ")" : " (none)"}</option>
                            <option value="pinned">Pinned</option>
                            <option value="latest">Latest{revs[0] ? " (r" + revs[0] + ")" : ""}</option>
                        </select>
                        {ref.mode === "pinned" && (
                            <select value={ref.revision ?? ""} onChange={(e) => onChange({ ...ref, revision: Number(e.target.value) })}>
                                {ref.revision && !revs.includes(ref.revision) && <option value={ref.revision}>r{ref.revision} (missing)</option>}
                                {revs.map((r) => (
                                    <option key={r} value={r}>
                                        r{r}
                                        {r === appr ? " approved" : ""}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>
                )}
                {!res.ok && (
                    <p className="sc-error">
                        <CircleX size={13} /> {res.message}
                    </p>
                )}
                {res.ok && !isPreset && library.meta[ref.asset]?.status === "Archived" && <p className="sc-warn">Asset is archived</p>}
            </div>
        )
    }
    const weightedEditor = (assets: { ref: AssetRef; weight: number }[], onChange: (a: { ref: AssetRef; weight: number }[]) => void) => (
        <div className="sc-weighted">
            {assets.map((a, i) => (
                <div key={i} className="sc-weighted-row">
                    {refEditor(a.ref, (ref) => onChange(assets.map((x, k) => (k === i ? { ...x, ref } : x))))}
                    <div className="sc-weighted-tools">
                        <Num
                            label="Weight"
                            value={a.weight}
                            min={0}
                            max={1000}
                            step={0.5}
                            onChange={(w) => onChange(assets.map((x, k) => (k === i ? { ...x, weight: w } : x)))}
                        />
                        <IconButton
                            icon={<X size={14} />}
                            label="Remove asset"
                            disabled={assets.length < 2}
                            onClick={() => onChange(assets.filter((_, k) => k !== i))}
                        />
                    </div>
                </div>
            ))}
            <button type="button" className="sc-btn" onClick={() => onChange([...assets, { ref: palette, weight: 1 }])}>
                <Plus size={14} /> Add {refName(palette)}
            </button>
        </div>
    )
    const ruleCommon = (kind: "path" | "scatter", r: PathRule | ScatterRule) => (
        <>
            <Row label="Name">
                <input className="sc-input" value={r.name} onChange={(e) => e.target.value.trim() && patchRule(kind, r.id, { name: e.target.value })} />
            </Row>
            <Row label="Layer">
                <select value={r.layer} onChange={(e) => patchRule(kind, r.id, { layer: e.target.value })}>
                    {layerOptions}
                </select>
            </Row>
            <Row label="Group">
                <select value={r.group ?? ""} onChange={(e) => patchRule(kind, r.id, { group: e.target.value || undefined })}>
                    {groupOptions}
                </select>
            </Row>
            <Row label="State">
                <Check label="Hidden" value={!!r.hidden} onChange={(v) => patchRule(kind, r.id, { hidden: v })} />
                <Check label="Locked" value={!!r.locked} onChange={(v) => patchRule(kind, r.id, { locked: v })} />
            </Row>
            <Row label="Seed">
                <Num value={r.seed} step={1} digits={0} min={0} max={2147483646} onChange={(v) => patchRule(kind, r.id, { seed: Math.round(v) })} />
                <IconButton
                    icon={<RefreshCw size={14} />}
                    label="New random seed"
                    onClick={() => patchRule(kind, r.id, { seed: 1 + Math.floor(Math.random() * 99999) })}
                />
            </Row>
            <p className="sc-hint">{generatedCount.get(r.id) ?? 0} instances generated from this rule. They stay editable through the rule until baked.</p>
            <div className="sc-actions">
                <button type="button" className="sc-btn" onClick={() => engineRef.current?.focusSelection([])}>
                    <Focus size={14} /> Focus
                </button>
                <button type="button" className="sc-btn" onClick={() => bakeRules([r.id])}>
                    <Package size={14} /> Bake to instances
                </button>
                <button
                    type="button"
                    className="sc-btn is-danger"
                    onClick={() => (edit([{ op: kind === "path" ? "remove_path" : "remove_scatter", id: r.id }]), setSel(EMPTY_SEL))}
                >
                    <Trash size={14} /> Delete
                </button>
            </div>
        </>
    )

    const inspector = (() => {
        if (single) {
            const miss = missingOf(single.id)
            return (
                <>
                    <h3 className="sc-insp-title">
                        <Boxes size={15} /> {single.name ?? refName(single.ref)}
                    </h3>
                    {miss && (
                        <p className="sc-error">
                            <TriangleExclamationPoint size={13} /> Shown as a red placeholder box. {miss}
                        </p>
                    )}
                    <Row label="Name">
                        <input
                            className="sc-input"
                            value={single.name ?? ""}
                            placeholder={refName(single.ref)}
                            onChange={(e) => patchInstances([single.id], { name: e.target.value || undefined })}
                        />
                    </Row>
                    <Row label="Asset">{refEditor(single.ref, (ref) => patchInstances([single.id], { ref }))}</Row>
                    <Row label="Position">
                        <Vec
                            value={single.position}
                            step={snap.enabled ? snap.grid : 0.1}
                            onChange={(v) => patchInstances([single.id], { position: v as Vec3 })}
                        />
                    </Row>
                    <Row label="Rotation °">
                        <Vec
                            value={single.rotation}
                            step={snap.enabled ? snap.angle : 5}
                            digits={2}
                            map={[deg, rad]}
                            onChange={(v) => patchInstances([single.id], { rotation: v as Vec3 })}
                        />
                    </Row>
                    <Row label="Scale">
                        <Vec
                            value={single.scale}
                            step={0.05}
                            onChange={(v) => patchInstances([single.id], { scale: v.map((x) => Math.max(0.001, x)) as Vec3 })}
                        />
                    </Row>
                    <Row label="Layer">
                        <select value={single.layer} onChange={(e) => patchInstances([single.id], { layer: e.target.value })}>
                            {layerOptions}
                        </select>
                    </Row>
                    <Row label="Group">
                        <select value={single.group ?? ""} onChange={(e) => patchInstances([single.id], { group: e.target.value || undefined })}>
                            {groupOptions}
                        </select>
                    </Row>
                    <Row label="State">
                        <Check label="Hidden" value={!!single.hidden} onChange={(v) => patchInstances([single.id], { hidden: v || undefined })} />
                        <Check label="Locked" value={!!single.locked} onChange={(v) => patchInstances([single.id], { locked: v || undefined })} />
                    </Row>
                    <p className="sc-hint">
                        <code>{single.id}</code>
                    </p>
                    <div className="sc-actions">
                        <button type="button" className="sc-btn" onClick={duplicate}>
                            <Copy size={14} /> Duplicate
                        </button>
                        <button type="button" className="sc-btn is-danger" onClick={deleteSelection}>
                            <Trash size={14} /> Delete
                        </button>
                    </div>
                </>
            )
        }
        if (many.length) {
            const same = <K extends keyof Instance>(k: K) => (many.every((i) => JSON.stringify(i[k]) === JSON.stringify(many[0][k])) ? many[0][k] : undefined)
            const ids = many.map((i) => i.id)
            const refs = new Set(many.map((i) => i.ref.asset))
            return (
                <>
                    <h3 className="sc-insp-title">
                        <Boxes size={15} /> {many.length} instances
                    </h3>
                    <Row label="Layer">
                        <select value={(same("layer") as string) ?? ""} onChange={(e) => patchInstances(ids, { layer: e.target.value })}>
                            {same("layer") === undefined && <option value="">Mixed</option>}
                            {layerOptions}
                        </select>
                    </Row>
                    <Row label="Group">
                        <select value={(same("group") as string) ?? ""} onChange={(e) => patchInstances(ids, { group: e.target.value || undefined })}>
                            {groupOptions}
                        </select>
                    </Row>
                    {refs.size === 1 && <Row label="Asset">{refEditor(many[0].ref, (ref) => patchInstances(ids, { ref }))}</Row>}
                    <Row label="Scale">
                        <Num
                            label="Uniform"
                            value={(same("scale") as Vec3 | undefined)?.[0] ?? 1}
                            step={0.05}
                            min={0.001}
                            onChange={(v) => patchInstances(ids, { scale: [v, v, v] })}
                        />
                    </Row>
                    <Row label="State">
                        <Check label="Hidden" value={many.every((i) => i.hidden)} onChange={(v) => patchInstances(ids, { hidden: v || undefined })} />
                        <Check label="Locked" value={many.every((i) => i.locked)} onChange={(v) => patchInstances(ids, { locked: v || undefined })} />
                    </Row>
                    <div className="sc-actions">
                        <button
                            type="button"
                            className="sc-btn"
                            onClick={() => {
                                const gid = newId("group")
                                edit([
                                    { op: "add_group", group: { id: gid, name: "Group " + (scene.groups.length + 1) } },
                                    ...ids.map((id) => ({ op: "update_instance", id, patch: { group: gid } }) as SceneEdit),
                                ])
                            }}
                        >
                            <GroupIcon size={14} /> Group
                        </button>
                        <button type="button" className="sc-btn" onClick={duplicate}>
                            <Copy size={14} /> Duplicate
                        </button>
                        <button type="button" className="sc-btn is-danger" onClick={deleteSelection}>
                            <Trash size={14} /> Delete
                        </button>
                    </div>
                    <Section title="Prop cluster">
                        <Row label="Name">
                            <input
                                className="sc-input"
                                aria-label="Cluster name"
                                value={clusterName}
                                placeholder="e.g. cafe-corner"
                                maxLength={48}
                                spellCheck={false}
                                onChange={(e) => setClusterName(e.target.value.toLowerCase())}
                                onKeyDown={(e) => e.key === "Enter" && clusterName && saveCluster(many)}
                            />
                        </Row>
                        <div className="sc-actions">
                            <button type="button" className="sc-btn" disabled={!clusterName.trim()} onClick={() => saveCluster(many)}>
                                <Package size={14} /> Save as cluster
                            </button>
                        </div>
                        <p className="sc-hint">Stores asset references with positions relative to the selection centre. An existing name gets a new revision. Spawn it in games with forma.spawn(name, position).</p>
                    </Section>
                </>
            )
        }
        if (rule && sel.rule?.kind === "path") {
            const p = rule as PathRule
            const set = (patch: Partial<PathRule>) => patchRule("path", p.id, patch)
            return (
                <>
                    <h3 className="sc-insp-title">
                        <Route size={15} /> {p.name}
                    </h3>
                    {ruleCommon("path", p)}
                    <Section title="Assets">{weightedEditor(p.assets, (assets) => set({ assets }))}</Section>
                    <Section title="Placement">
                        <Row label="Spacing m">
                            <Num value={p.spacing} min={0.1} max={500} step={0.5} onChange={(v) => set({ spacing: v })} />
                        </Row>
                        <Row label="Start m">
                            <Num value={p.start} min={0} max={10000} step={0.5} onChange={(v) => set({ start: v })} />
                        </Row>
                        <Row label="Offset m">
                            <Num value={p.offset} min={-500} max={500} step={0.25} onChange={(v) => set({ offset: v })} />
                        </Row>
                        <Row label="Sides">
                            <Check label="Both sides" value={p.bothSides} onChange={(v) => set({ bothSides: v })} />
                            <Check label="Align to tangent" value={p.alignToTangent} onChange={(v) => set({ alignToTangent: v })} />
                        </Row>
                        <Row label="Yaw °">
                            <Num value={deg(p.yaw)} step={5} digits={1} onChange={(v) => set({ yaw: rad(v) })} />
                        </Row>
                    </Section>
                    <Section title="Random variation">
                        <Row label="Position m">
                            <Num value={p.jitter.position} min={0} max={50} step={0.1} onChange={(v) => set({ jitter: { ...p.jitter, position: v } })} />
                        </Row>
                        <Row label="Rotation °">
                            <Num
                                value={deg(p.jitter.rotation)}
                                min={0}
                                max={180}
                                step={5}
                                digits={1}
                                onChange={(v) => set({ jitter: { ...p.jitter, rotation: rad(v) } })}
                            />
                        </Row>
                        <Row label="Scale ±">
                            <Num value={p.jitter.scale} min={0} max={0.9} step={0.02} onChange={(v) => set({ jitter: { ...p.jitter, scale: v } })} />
                        </Row>
                    </Section>
                    <Section title={"Spline · " + p.points.length + " points"}>
                        <Row label="Shape">
                            <Check label="Closed" value={p.closed} onChange={(v) => set({ closed: v })} />
                            <Num label="Tension" value={p.tension} min={0} max={1} step={0.05} onChange={(v) => set({ tension: v })} />
                        </Row>
                        <div className="sc-points">
                            {p.points.map((q, i) => (
                                <div key={i} className={"sc-point" + (sel.point === i ? " is-selected" : "")}>
                                    <button type="button" className="sc-point-index" onClick={() => setSel({ instances: [], rule: sel.rule, point: i })}>
                                        {i + 1}
                                    </button>
                                    <Vec
                                        value={q}
                                        step={snap.enabled ? snap.grid : 0.5}
                                        onChange={(v) => set({ points: p.points.map((x, k) => (k === i ? (v as Vec3) : x)) })}
                                    />
                                    <IconButton
                                        icon={<X size={13} />}
                                        label="Remove point"
                                        disabled={p.points.length <= 2}
                                        onClick={() => set({ points: p.points.filter((_, k) => k !== i) })}
                                    />
                                </div>
                            ))}
                        </div>
                        <p className="sc-hint">Path tool: click the ground to insert a point after the selected one. Select a point and press W to move it.</p>
                    </Section>
                </>
            )
        }
        if (rule && sel.rule?.kind === "scatter") {
            const s = rule as ScatterRule
            const set = (patch: Partial<ScatterRule>) => patchRule("scatter", s.id, patch)
            return (
                <>
                    <h3 className="sc-insp-title">
                        <SprayCan size={15} /> {s.name}
                    </h3>
                    {ruleCommon("scatter", s)}
                    <Section title="Assets">{weightedEditor(s.assets, (assets) => set({ assets }))}</Section>
                    <Section title="Distribution">
                        <Row label="Min distance">
                            <Num value={s.minDistance} min={0} max={500} step={0.25} onChange={(v) => set({ minDistance: v })} />
                        </Row>
                        <Row label="Rotation °">
                            <Num label="Min" value={deg(s.rotation[0])} step={5} digits={1} onChange={(v) => set({ rotation: [rad(v), s.rotation[1]] })} />
                            <Num label="Max" value={deg(s.rotation[1])} step={5} digits={1} onChange={(v) => set({ rotation: [s.rotation[0], rad(v)] })} />
                        </Row>
                        <Row label="Scale">
                            <Num label="Min" value={s.scale[0]} min={0.01} max={100} step={0.05} onChange={(v) => set({ scale: [v, s.scale[1]] })} />
                            <Num label="Max" value={s.scale[1]} min={0.01} max={100} step={0.05} onChange={(v) => set({ scale: [s.scale[0], v] })} />
                        </Row>
                        <Row label="Max count">
                            <Num value={s.maxCount} min={1} max={50000} step={100} digits={0} onChange={(v) => set({ maxCount: Math.round(v) })} />
                        </Row>
                    </Section>
                    <Section
                        title={"Stamps · " + s.stamps.length}
                        actions={
                            <IconButton icon={<Trash size={13} />} label="Clear all stamps" disabled={!s.stamps.length} onClick={() => set({ stamps: [] })} />
                        }
                    >
                        <div className="sc-stamps">
                            {s.stamps.map((st, i) => (
                                <div key={i} className={"sc-stamp" + (st.erase ? " is-erase" : "")}>
                                    <span className="sc-stamp-kind" title={st.erase ? "Erase stamp" : "Brush stamp"}>
                                        {st.erase ? <Eraser size={12} /> : <Brush size={12} />}
                                    </span>
                                    <Num
                                        label="X"
                                        value={st.center[0]}
                                        step={0.5}
                                        onChange={(v) => set({ stamps: s.stamps.map((x, k) => (k === i ? { ...x, center: [v, x.center[1]] } : x)) })}
                                    />
                                    <Num
                                        label="Z"
                                        value={st.center[1]}
                                        step={0.5}
                                        onChange={(v) => set({ stamps: s.stamps.map((x, k) => (k === i ? { ...x, center: [x.center[0], v] } : x)) })}
                                    />
                                    <Num
                                        label="R"
                                        value={st.radius}
                                        min={0.1}
                                        max={1000}
                                        step={0.5}
                                        onChange={(v) => set({ stamps: s.stamps.map((x, k) => (k === i ? { ...x, radius: v } : x)) })}
                                    />
                                    {!st.erase && (
                                        <Num
                                            label="D"
                                            title="Instances per 100 m²"
                                            value={st.density}
                                            min={0}
                                            max={500}
                                            step={0.5}
                                            onChange={(v) => set({ stamps: s.stamps.map((x, k) => (k === i ? { ...x, density: v } : x)) })}
                                        />
                                    )}
                                    <IconButton
                                        icon={<X size={13} />}
                                        label="Remove stamp"
                                        onClick={() => set({ stamps: s.stamps.filter((_, k) => k !== i) })}
                                    />
                                </div>
                            ))}
                        </div>
                        <p className="sc-hint">Brush tool adds stamps to this scatter, erase brush adds erase stamps. Density is instances per 100 m².</p>
                    </Section>
                </>
            )
        }
        // Scene settings
        const env = scene.environment
        return (
            <>
                <h3 className="sc-insp-title">
                    <Globe size={15} /> Scene
                </h3>
                <Row label="Name">
                    <input className="sc-input" value={scene.name} onChange={(e) => e.target.value.trim() && edit([{ op: "rename", name: e.target.value }])} />
                </Row>
                <Section title="Environment">
                    <Row label="Preset">
                        <select
                            value={env.preset}
                            onChange={(e) => edit([{ op: "set_environment", environment: { preset: e.target.value as typeof env.preset } }])}
                        >
                            {Object.keys(ENVIRONMENTS).map((k) => (
                                <option key={k} value={k}>
                                    {k[0].toUpperCase() + k.slice(1)}
                                </option>
                            ))}
                        </select>
                    </Row>
                    <Row label="Shadows">
                        <select
                            value={env.shadows}
                            onChange={(e) => edit([{ op: "set_environment", environment: { shadows: e.target.value as typeof env.shadows } }])}
                        >
                            <option value="off">Off</option>
                            <option value="low">Low (1024)</option>
                            <option value="high">High (4096, soft)</option>
                        </select>
                    </Row>
                    <Row label="Fog">
                        <Check
                            label="Enabled"
                            value={env.fog.enabled}
                            onChange={(v) => edit([{ op: "set_environment", environment: { fog: { ...env.fog, enabled: v } } }])}
                        />
                        <Num
                            value={env.fog.density}
                            min={0}
                            max={0.2}
                            step={0.001}
                            digits={4}
                            onChange={(v) => edit([{ op: "set_environment", environment: { fog: { ...env.fog, density: v } } }])}
                        />
                    </Row>
                </Section>
                <Section title="Rendering">
                    <Row label="LOD m">
                        {scene.render.lodDistances.map((d, i) => (
                            <Num
                                key={i}
                                label={["L1", "L2", "Cut"][i]}
                                value={d}
                                min={0}
                                max={5000}
                                step={5}
                                digits={1}
                                onChange={(v) => {
                                    const next = scene.render.lodDistances.slice() as [number, number, number]
                                    next[i] = v
                                    if (next[0] <= next[1] && next[1] <= next[2]) edit([{ op: "set_render", render: { lodDistances: next } }])
                                    else notify("LOD distances must be ascending", "error")
                                }}
                            />
                        ))}
                    </Row>
                    <Row label="Batching">
                        <Check
                            label="GPU instancing"
                            value={scene.render.instancing}
                            onChange={(v) => edit([{ op: "set_render", render: { instancing: v } }])}
                        />
                    </Row>
                </Section>
                <Section title="Placement rules">
                    <Row label="Generated">
                        <Check label="Avoid collisions" value={scene.rules.collision} onChange={(v) => edit([{ op: "set_rules", rules: { collision: v } }])} />
                        <Check label="Ground align" value={scene.rules.groundAlign} onChange={(v) => edit([{ op: "set_rules", rules: { groundAlign: v } }])} />
                    </Row>
                    <Row label="Min distance">
                        <Num
                            value={scene.rules.minDistance}
                            min={0}
                            max={500}
                            step={0.25}
                            onChange={(v) => edit([{ op: "set_rules", rules: { minDistance: v } }])}
                        />
                    </Row>
                    <div className="sc-zones">
                        {scene.rules.exclusions.map((z, i) => {
                            const put = (nz: Exclusion) =>
                                edit([{ op: "set_rules", rules: { exclusions: scene.rules.exclusions.map((x, k) => (k === i ? nz : x)) } }])
                            return (
                                <div key={i} className="sc-zone">
                                    {"radius" in z ? (
                                        <>
                                            <span className="sc-zone-kind">Circle</span>
                                            <Num label="X" value={z.center[0]} step={0.5} onChange={(v) => put({ ...z, center: [v, z.center[1]] })} />
                                            <Num label="Z" value={z.center[1]} step={0.5} onChange={(v) => put({ ...z, center: [z.center[0], v] })} />
                                            <Num label="R" value={z.radius} min={0} step={0.5} onChange={(v) => put({ ...z, radius: v })} />
                                        </>
                                    ) : (
                                        <>
                                            <span className="sc-zone-kind">Rect</span>
                                            <Num label="X0" value={z.min[0]} step={0.5} onChange={(v) => put({ ...z, min: [v, z.min[1]] })} />
                                            <Num label="Z0" value={z.min[1]} step={0.5} onChange={(v) => put({ ...z, min: [z.min[0], v] })} />
                                            <Num label="X1" value={z.max[0]} step={0.5} onChange={(v) => put({ ...z, max: [v, z.max[1]] })} />
                                            <Num label="Z1" value={z.max[1]} step={0.5} onChange={(v) => put({ ...z, max: [z.max[0], v] })} />
                                        </>
                                    )}
                                    <IconButton
                                        icon={<X size={13} />}
                                        label="Remove exclusion zone"
                                        onClick={() => edit([{ op: "set_rules", rules: { exclusions: scene.rules.exclusions.filter((_, k) => k !== i) } }])}
                                    />
                                </div>
                            )
                        })}
                        <div className="sc-actions">
                            <button
                                type="button"
                                className="sc-btn"
                                onClick={() => {
                                    const c = engineRef.current?.cameraState().target ?? [0, 0, 0]
                                    edit([
                                        {
                                            op: "set_rules",
                                            rules: { exclusions: [...scene.rules.exclusions, { center: [+c[0].toFixed(2), +c[2].toFixed(2)], radius: 5 }] },
                                        },
                                    ])
                                }}
                            >
                                <Plus size={14} /> Circle zone
                            </button>
                            <button
                                type="button"
                                className="sc-btn"
                                onClick={() => {
                                    const c = engineRef.current?.cameraState().target ?? [0, 0, 0]
                                    edit([
                                        {
                                            op: "set_rules",
                                            rules: {
                                                exclusions: [
                                                    ...scene.rules.exclusions,
                                                    {
                                                        min: [+(c[0] - 5).toFixed(2), +(c[2] - 5).toFixed(2)],
                                                        max: [+(c[0] + 5).toFixed(2), +(c[2] + 5).toFixed(2)],
                                                    },
                                                ],
                                            },
                                        },
                                    ])
                                }}
                            >
                                <Plus size={14} /> Rect zone
                            </button>
                        </div>
                    </div>
                </Section>
                <Section
                    title={"Cameras · " + scene.cameras.length}
                    actions={<IconButton icon={<Plus size={14} />} label="Save current view as camera" onClick={saveCamera} />}
                >
                    {scene.cameras.map((c) => {
                        const keyed = scene.flythrough.keys.includes(c.id)
                        return (
                            <div key={c.id} className="sc-camera">
                                <input
                                    className="sc-input"
                                    value={c.name}
                                    onChange={(e) => e.target.value.trim() && edit([{ op: "update_camera", id: c.id, patch: { name: e.target.value } }])}
                                />
                                <span className="sc-badge">{c.type === "orthographic" ? "Ortho" : Math.round(c.fov) + "°"}</span>
                                <IconButton icon={<Video size={14} />} label="View through camera" onClick={() => engineRef.current?.goTo(c)} />
                                <IconButton
                                    icon={<RefreshCw size={14} />}
                                    label="Update camera from current view"
                                    onClick={() => engineRef.current && edit([{ op: "update_camera", id: c.id, patch: engineRef.current.cameraState() }])}
                                />
                                <IconButton
                                    icon={<Clapperboard size={14} />}
                                    label={keyed ? "Remove from flythrough" : "Add to flythrough"}
                                    active={keyed}
                                    onClick={() =>
                                        edit([
                                            {
                                                op: "set_flythrough",
                                                flythrough: {
                                                    keys: keyed ? scene.flythrough.keys.filter((k) => k !== c.id) : [...scene.flythrough.keys, c.id],
                                                },
                                            },
                                        ])
                                    }
                                />
                                <IconButton icon={<Trash size={14} />} label="Delete camera" onClick={() => edit([{ op: "remove_camera", id: c.id }])} />
                            </div>
                        )
                    })}
                    {!scene.cameras.length && <p className="sc-hint">No saved cameras. Frame a view and press + to save it.</p>}
                </Section>
                <Section title="Flythrough">
                    <p className="sc-hint">
                        {scene.flythrough.keys.length >= 2
                            ? "Keys: " + scene.flythrough.keys.map((k) => scene.cameras.find((c) => c.id === k)?.name ?? k).join(" → ")
                            : "Uses all saved cameras in order. Mark cameras with the clapperboard to choose keys."}
                    </p>
                    <Row label="Speed m/s">
                        <Num
                            value={scene.flythrough.speed}
                            min={0.1}
                            max={500}
                            step={1}
                            onChange={(v) => {
                                edit([{ op: "set_flythrough", flythrough: { speed: v } }])
                                engineRef.current?.setFlySpeed(v)
                            }}
                        />
                        <Check label="Loop" value={scene.flythrough.loop} onChange={(v) => edit([{ op: "set_flythrough", flythrough: { loop: v } }])} />
                    </Row>
                    <div className="sc-actions">
                        <button type="button" className="sc-btn" onClick={playFly}>
                            {fly === "playing" ? <Pause size={14} /> : <Play size={14} />} {fly === "playing" ? "Pause" : fly === "paused" ? "Resume" : "Play"}
                        </button>
                        <button type="button" className="sc-btn" disabled={fly === "stopped"} onClick={stopFly}>
                            <Square size={14} /> Stop
                        </button>
                    </div>
                </Section>
                <Section
                    title="Validation"
                    actions={
                        <button type="button" className="sc-btn sc-btn-sm" onClick={runValidation}>
                            Run
                        </button>
                    }
                >
                    {!validation && <p className="sc-hint">Checks references, overlaps, exclusion zones, ground contact and the scene budget.</p>}
                    {validation && (
                        <div className="sc-validation">
                            <p className={validation.ok ? "sc-ok" : "sc-error"}>
                                {validation.ok ? "No errors" : validation.errors.length + " errors"} · {validation.warnings.length} warnings
                            </p>
                            <dl className="sc-stats">
                                <dt>Instances</dt>
                                <dd>
                                    {validation.stats.instances.regular} + {validation.stats.instances.generated} generated
                                </dd>
                                <dt>Unique assets</dt>
                                <dd>{validation.stats.uniqueAssets}</dd>
                                <dt>Draw calls (est.)</dt>
                                <dd>{validation.stats.drawCalls}</dd>
                                <dt>Triangles LOD0</dt>
                                <dd>{validation.stats.triangles.lod0.toLocaleString("en")}</dd>
                                <dt>Triangles LOD2</dt>
                                <dd>{validation.stats.triangles.lod2.toLocaleString("en")}</dd>
                            </dl>
                            <ul className="sc-issues">
                                {[...validation.errors.map((x) => ({ ...x, level: "error" })), ...validation.warnings.map((x) => ({ ...x, level: "warn" }))]
                                    .slice(0, 40)
                                    .map((x, i) => (
                                        <li key={i} className={"is-" + x.level}>
                                            <button
                                                type="button"
                                                disabled={!x.instance && !x.source}
                                                onClick={() => (x.instance ? setSel({ instances: [x.instance] }) : x.source && selectRule(x.source))}
                                            >
                                                <b>{x.code}</b> {x.message}
                                            </button>
                                        </li>
                                    ))}
                            </ul>
                        </div>
                    )}
                </Section>
            </>
        )
    })()
    function selectRule(id: string) {
        if (scene.paths.some((p) => p.id === id)) setSel({ instances: [], rule: { kind: "path", id } })
        else if (scene.scatters.some((s) => s.id === id)) setSel({ instances: [], rule: { kind: "scatter", id } })
    }

    const MAX_ROWS = 400
    const groupedRows = (list: Instance[]) =>
        list.slice(0, MAX_ROWS).map((i) => {
            const miss = missingOf(i.id)
            return (
                <li key={i.id}>
                    <button
                        type="button"
                        className={"sc-tree-row" + (selectedSet.has(i.id) ? " is-selected" : "") + (i.hidden ? " is-hidden" : "") + (miss ? " is-missing" : "")}
                        onClick={(e) => clickRow(i.id, e)}
                        onDoubleClick={() => engineRef.current?.focusSelection([i.id])}
                        title={miss ?? i.id}
                    >
                        {miss ? <TriangleExclamationPoint size={13} /> : <Boxes size={13} />}
                        <span className="sc-tree-name">{i.name ?? refName(i.ref)}</span>
                        {i.ref.mode !== "latest" && <span className="sc-badge">{i.ref.mode === "approved" ? "A" : "r" + i.ref.revision}</span>}
                        {i.locked && <Lock size={12} />}
                    </button>
                </li>
            )
        })

    return (
        <div className="sc-root" onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && (e.preventDefault(), save())}>
            <aside className="sc-left">
                <div className="sc-panel sc-scenes">
                    <div className="sc-panel-head">
                        <span>Scenes</span>
                        <div className="sc-panel-actions">
                            <select value={newTemplate} onChange={(e) => setNewTemplate(e.target.value as Template)} title="Template for new scenes">
                                {TEMPLATES.map((t) => (
                                    <option key={t} value={t}>
                                        {t[0].toUpperCase() + t.slice(1)}
                                    </option>
                                ))}
                            </select>
                            <IconButton icon={<FilePlus size={15} />} label="New scene" onClick={newScene} />
                            <IconButton icon={<Save size={15} />} label="Save scene" shortcut="Ctrl+S" disabled={!dirty || !!busy} onClick={() => save()} />
                            <IconButton icon={<Copy size={15} />} label="Save as copy" disabled={!!busy} onClick={() => save(true)} />
                        </div>
                    </div>
                    {draft && (
                        <div className="sc-draft">
                            <span>
                                Unsaved draft “{draft.scene.name}” from {new Date(draft.at).toLocaleString()}
                            </span>
                            <button
                                type="button"
                                className="sc-btn sc-btn-sm"
                                onClick={() => {
                                    loadDoc(draft.scene, draft.saved)
                                    setDraft(null)
                                }}
                            >
                                Restore
                            </button>
                            <button
                                type="button"
                                className="sc-btn sc-btn-sm"
                                onClick={() => {
                                    localStorage.removeItem(DRAFT_KEY)
                                    setDraft(null)
                                }}
                            >
                                Discard
                            </button>
                        </div>
                    )}
                    <div className="sc-current">
                        <strong>{scene.name}</strong>
                        <span className="sc-meta">
                            {saved ? "r" + saved.revision : "not saved"}
                            {dirty && <span className="sc-dirty"> · modified</span>}
                        </span>
                        {saved && revisions.length > 1 && (
                            <select
                                value=""
                                onChange={(e) => e.target.value && openScene(saved.id, Number(e.target.value))}
                                title="Open an older revision as a new edit"
                            >
                                <option value="">Revisions…</option>
                                {[...revisions].reverse().map((r) => (
                                    <option key={r} value={r}>
                                        Revision {r}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>
                    <ul className="sc-scene-list">
                        {storeError && <li className="sc-error">Scene storage unavailable: {storeError}</li>}
                        {scenes?.map((s) => (
                            <li key={s.id}>
                                <button
                                    type="button"
                                    className={"sc-tree-row" + (saved?.id === s.id ? " is-selected" : "")}
                                    onClick={() => openScene(s.id)}
                                    title={s.id}
                                >
                                    <Layers size={13} />
                                    <span className="sc-tree-name">{s.name}</span>
                                    <span className="sc-meta">r{s.revision}</span>
                                </button>
                            </li>
                        ))}
                        {scenes && !scenes.length && <li className="sc-hint">No saved scenes yet.</li>}
                    </ul>
                    <button type="button" className="sc-btn sc-legacy" onClick={() => props.openAsset(preset("promenade"))}>
                        <Route size={14} /> Open Promenade generator
                    </button>
                </div>
                <div className="sc-panel sc-outliner">
                    <div className="sc-panel-head">
                        <span>Outliner</span>
                        <div className="sc-panel-actions">
                            <IconButton
                                icon={<Plus size={15} />}
                                label="New layer"
                                onClick={() => {
                                    const id = newId("layer")
                                    edit([{ op: "add_layer", layer: { id, name: "Layer " + (scene.layers.length + 1), visible: true, locked: false } }])
                                    setActiveLayer(id)
                                }}
                            />
                        </div>
                    </div>
                    <label className="sc-search">
                        <Search size={13} />
                        <input
                            placeholder="Search instances…"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            onKeyDown={(e) => e.stopPropagation()}
                        />
                    </label>
                    <div className="sc-tree">
                        {scene.layers.map((l) => {
                            const inLayer = filtered.filter((i) => i.layer === l.id)
                            const rules = [
                                ...scene.paths.map((p) => ({ kind: "path" as const, r: p as PathRule | ScatterRule })),
                                ...scene.scatters.map((s) => ({ kind: "scatter" as const, r: s })),
                            ].filter((x) => x.r.layer === l.id)
                            const groups = scene.groups.filter((g) => inLayer.some((i) => i.group === g.id))
                            return (
                                <div key={l.id} className="sc-layer">
                                    <div className={"sc-layer-head" + (activeLayer === l.id ? " is-active" : "")}>
                                        <button
                                            type="button"
                                            className="sc-layer-name"
                                            onClick={() => setActiveLayer(l.id)}
                                            title="Set as active layer for new instances"
                                        >
                                            <Layers size={13} />
                                            <input
                                                className="sc-inline"
                                                value={l.name}
                                                onChange={(e) =>
                                                    e.target.value.trim() && edit([{ op: "update_layer", id: l.id, patch: { name: e.target.value } }])
                                                }
                                                onKeyDown={(e) => e.stopPropagation()}
                                            />
                                        </button>
                                        <span className="sc-meta">{inLayer.length}</span>
                                        <IconButton
                                            icon={l.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                                            label={l.visible ? "Hide layer" : "Show layer"}
                                            onClick={() => edit([{ op: "update_layer", id: l.id, patch: { visible: !l.visible } }])}
                                        />
                                        <IconButton
                                            icon={l.locked ? <Lock size={13} /> : <LockOpen size={13} />}
                                            label={l.locked ? "Unlock layer" : "Lock layer"}
                                            onClick={() => edit([{ op: "update_layer", id: l.id, patch: { locked: !l.locked } }])}
                                        />
                                        {scene.layers.length > 1 && (
                                            <IconButton
                                                icon={<X size={13} />}
                                                label="Delete layer (contents move to the first layer)"
                                                onClick={() => edit([{ op: "remove_layer", id: l.id }])}
                                            />
                                        )}
                                    </div>
                                    <ul>
                                        {rules.map(({ kind, r }) => (
                                            <li key={r.id}>
                                                <button
                                                    type="button"
                                                    className={
                                                        "sc-tree-row is-rule" + (sel.rule?.id === r.id ? " is-selected" : "") + (r.hidden ? " is-hidden" : "")
                                                    }
                                                    onClick={() => setSel({ instances: [], rule: { kind, id: r.id } })}
                                                    onDoubleClick={() => {
                                                        setSel({ instances: [], rule: { kind, id: r.id } })
                                                        requestAnimationFrame(() => engineRef.current?.focusSelection([]))
                                                    }}
                                                >
                                                    {kind === "path" ? <Spline size={13} /> : <SprayCan size={13} />}
                                                    <span className="sc-tree-name">{r.name}</span>
                                                    <span className="sc-meta">{generatedCount.get(r.id) ?? 0}</span>
                                                </button>
                                            </li>
                                        ))}
                                        {groups.map((g) => (
                                            <li key={g.id} className="sc-group">
                                                <div className="sc-group-head">
                                                    <button
                                                        type="button"
                                                        className="sc-tree-row"
                                                        onClick={() => setSel({ instances: scene.instances.filter((i) => i.group === g.id).map((i) => i.id) })}
                                                    >
                                                        <GroupIcon size={13} />
                                                        <span className="sc-tree-name">{g.name}</span>
                                                    </button>
                                                    <IconButton
                                                        icon={g.visible === false ? <EyeOff size={13} /> : <Eye size={13} />}
                                                        label="Toggle group visibility"
                                                        onClick={() => edit([{ op: "update_group", id: g.id, patch: { visible: g.visible === false } }])}
                                                    />
                                                    <IconButton
                                                        icon={g.locked ? <Lock size={13} /> : <LockOpen size={13} />}
                                                        label="Toggle group lock"
                                                        onClick={() => edit([{ op: "update_group", id: g.id, patch: { locked: !g.locked } }])}
                                                    />
                                                    <IconButton
                                                        icon={<Ungroup size={13} />}
                                                        label="Ungroup"
                                                        onClick={() => edit([{ op: "remove_group", id: g.id }])}
                                                    />
                                                </div>
                                                <ul>{groupedRows(inLayer.filter((i) => i.group === g.id))}</ul>
                                            </li>
                                        ))}
                                        {groupedRows(inLayer.filter((i) => !i.group || !scene.groups.some((g) => g.id === i.group)))}
                                    </ul>
                                </div>
                            )
                        })}
                        {filtered.length > MAX_ROWS && (
                            <p className="sc-hint">
                                Showing {MAX_ROWS} of {filtered.length}. Refine the search.
                            </p>
                        )}
                    </div>
                </div>
                <div className="sc-panel sc-palette">
                    <div className="sc-panel-head">
                        <span>Assets</span>
                        <span className="sc-meta">drag into the viewport</span>
                    </div>
                    <label className="sc-search">
                        <Search size={13} />
                        <input
                            placeholder="Search assets…"
                            value={paletteQuery}
                            onChange={(e) => setPaletteQuery(e.target.value)}
                            onKeyDown={(e) => e.stopPropagation()}
                        />
                    </label>
                    <ul className="sc-palette-list">
                        {paletteItems.map((it) => {
                            const ref = it.preset ? ({ asset: it.ref, mode: "latest" } as AssetRef) : defaultRef(it.ref)
                            const archived = it.status === "Archived"
                            return (
                                <li key={it.ref}>
                                    <button
                                        type="button"
                                        draggable
                                        className={"sc-palette-item" + (palette.asset === it.ref ? " is-selected" : "") + (archived ? " is-archived" : "")}
                                        onDragStart={(e) => {
                                            e.dataTransfer.setData("application/x-forma-ref", JSON.stringify(ref))
                                            e.dataTransfer.effectAllowed = "copy"
                                        }}
                                        onClick={() => setPalette(ref)}
                                        onDoubleClick={() => placeAsset(ref, engineRef.current?.cameraState().target ?? [0, 0, 0])}
                                        title={
                                            (archived ? "Archived asset. " : "") +
                                            "Click to use for paths, scatters and the benchmark. Double-click to place at the view centre."
                                        }
                                    >
                                        <Thumb asset={it.entry.asset} />
                                        <span className="sc-palette-text">
                                            <span className="sc-tree-name">{it.name}</span>
                                            <span className="sc-meta">
                                                {it.preset ? "Preset" : "r" + it.entry.revision}
                                                {!it.preset && approved(it.ref) ? " · approved r" + approved(it.ref) : ""}
                                            </span>
                                        </span>
                                        {!it.preset && <span className={"sc-astatus sc-astatus-" + it.status.toLowerCase()}>{it.status}</span>}
                                    </button>
                                </li>
                            )
                        })}
                    </ul>
                </div>
            </aside>

            <main className="sc-center">
                <div className="sc-toolbar" role="toolbar">
                    <div className="sc-tb-group">
                        <IconButton
                            icon={<MousePointer2 size={16} />}
                            label="Select"
                            shortcut="Q"
                            active={tool === "select"}
                            onClick={() => setTool("select")}
                        />
                        <IconButton icon={<Move size={16} />} label="Move" shortcut="W" active={tool === "move"} onClick={() => setTool("move")} />
                        <IconButton icon={<RotateCw size={16} />} label="Rotate" shortcut="E" active={tool === "rotate"} onClick={() => setTool("rotate")} />
                        <IconButton icon={<Scale3d size={16} />} label="Scale" shortcut="R" active={tool === "scale"} onClick={() => setTool("scale")} />
                        <button type="button" className="sc-toggle" title="Transform space" onClick={() => setSpace(space === "world" ? "local" : "world")}>
                            {space === "world" ? "World" : "Local"}
                        </button>
                    </div>
                    <div className="sc-tb-group">
                        <IconButton
                            icon={<Magnet size={16} />}
                            label="Snapping"
                            active={snap.enabled}
                            onClick={() => setSnap({ ...snap, enabled: !snap.enabled })}
                        />
                        <select value={snap.grid} title="Grid step (m)" onChange={(e) => setSnap({ ...snap, grid: Number(e.target.value) })}>
                            {GRID.map((g) => (
                                <option key={g} value={g}>
                                    {g} m
                                </option>
                            ))}
                        </select>
                        <select value={snap.angle} title="Angle step" onChange={(e) => setSnap({ ...snap, angle: Number(e.target.value) })}>
                            {ANGLE_STEPS.map((a) => (
                                <option key={a} value={a}>
                                    {a}°
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="sc-tb-group">
                        <IconButton
                            icon={<Spline size={16} />}
                            label="Path tool: click the ground to add points"
                            active={tool === "path"}
                            onClick={() => setTool(tool === "path" ? "select" : "path")}
                        />
                        <IconButton
                            icon={<Brush size={16} />}
                            label="Scatter brush"
                            active={tool === "brush"}
                            onClick={() => setTool(tool === "brush" ? "select" : "brush")}
                        />
                        <IconButton
                            icon={<Eraser size={16} />}
                            label="Erase brush"
                            active={tool === "erase"}
                            onClick={() => setTool(tool === "erase" ? "select" : "erase")}
                        />
                        {(tool === "brush" || tool === "erase") && (
                            <>
                                <Num
                                    label="R"
                                    title="Brush radius (m)"
                                    value={brush.radius}
                                    min={0.5}
                                    max={200}
                                    step={1}
                                    onChange={(v) => setBrush({ ...brush, radius: v })}
                                />
                                {tool === "brush" && (
                                    <Num
                                        label="D"
                                        title="Density: instances per 100 m²"
                                        value={brush.density}
                                        min={0.1}
                                        max={100}
                                        step={0.5}
                                        onChange={(v) => setBrush({ ...brush, density: v })}
                                    />
                                )}
                            </>
                        )}
                    </div>
                    <div className="sc-tb-group">
                        <button
                            type="button"
                            className="sc-toggle"
                            title="Projection"
                            onClick={() => setView({ ...view, projection: view.projection === "perspective" ? "orthographic" : "perspective" })}
                        >
                            {view.projection === "perspective" ? "Persp" : "Ortho"}
                        </button>
                        <IconButton
                            icon={view.navigation === "orbit" ? <Orbit size={16} /> : <CameraIcon size={16} />}
                            label={
                                view.navigation === "orbit"
                                    ? "Orbit navigation (switch to fly: hold right mouse + WASD/QE)"
                                    : "Fly navigation (hold right mouse to look, WASD/QE to move, Shift faster)"
                            }
                            active={view.navigation === "fly"}
                            onClick={() => setView({ ...view, navigation: view.navigation === "orbit" ? "fly" : "orbit" })}
                        />
                        <Num label="FOV" value={fov} min={10} max={120} step={5} digits={0} onChange={setFov} />
                        <IconButton icon={<Focus size={16} />} label="Frame all" onClick={() => engineRef.current?.frame()} />
                        <IconButton
                            icon={fly === "playing" ? <Pause size={16} /> : <Play size={16} />}
                            label="Play flythrough"
                            active={fly === "playing"}
                            onClick={playFly}
                        />
                        <select
                            value={scene.environment.preset}
                            title="Environment"
                            onChange={(e) => edit([{ op: "set_environment", environment: { preset: e.target.value as Scene["environment"]["preset"] } }])}
                        >
                            {Object.keys(ENVIRONMENTS).map((k) => (
                                <option key={k} value={k}>
                                    {k[0].toUpperCase() + k.slice(1)}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="sc-tb-group sc-tb-right">
                        <IconButton icon={<Undo2 size={16} />} label="Undo" shortcut="Ctrl+Z" disabled={!h.canUndo} onClick={() => h.undo()} />
                        <IconButton icon={<Redo2 size={16} />} label="Redo" shortcut="Ctrl+Shift+Z" disabled={!h.canRedo} onClick={() => h.redo()} />
                        <IconButton icon={<Gauge size={16} />} label="Performance overlay" active={perfOn} onClick={() => setPerfOn(!perfOn)} />
                        <IconButton
                            icon={<Timer size={16} />}
                            label="Benchmark"
                            active={bench.open}
                            onClick={() => setBench({ ...bench, open: !bench.open })}
                        />
                        <IconButton icon={<Download size={16} />} label="Export scene JSON" text="JSON" disabled={!!busy} onClick={() => exportAs("json")} />
                        <IconButton
                            icon={<Download size={16} />}
                            label="Export scene GLB (GPU instancing)"
                            text="GLB"
                            disabled={!!busy}
                            onClick={() => exportAs("glb")}
                        />
                        <IconButton
                            icon={<Download size={16} />}
                            label="Export Three.js runtime package (ZIP)"
                            text="ZIP"
                            disabled={!!busy}
                            onClick={() => exportAs("zip")}
                        />
                    </div>
                </div>
                <div
                    className={"sc-viewport tool-" + tool}
                    ref={hostRef}
                    tabIndex={0}
                    onKeyDown={onKeyDown}
                    onDragOver={(e) => {
                        if (e.dataTransfer.types.includes("application/x-forma-ref")) {
                            e.preventDefault()
                            e.dataTransfer.dropEffect = "copy"
                        }
                    }}
                    onDrop={(e) => {
                        const raw = e.dataTransfer.getData("application/x-forma-ref")
                        if (!raw) return
                        e.preventDefault()
                        const at = engineRef.current?.groundPoint(e.clientX, e.clientY)
                        if (!at) return notify("Drop the asset onto the ground", "error")
                        placeAsset(JSON.parse(raw) as AssetRef, at)
                        hostRef.current?.focus()
                    }}
                >
                    {!engineReady && !engineError && <div className="sc-loading">Preparing viewport…</div>}
                    {engineError && <div className="sc-loading sc-error">Viewport failed: {engineError}</div>}
                    {perfOn && perf && (
                        <dl className="sc-perf" aria-label="Performance">
                            <dt>FPS</dt>
                            <dd>{perf.fps === null ? "–" : perf.fps.toFixed(0)}</dd>
                            <dt>CPU</dt>
                            <dd>{perf.cpuMs.toFixed(2)} ms</dd>
                            <dt>GPU</dt>
                            <dd>{perf.gpuMs === null ? (perf.gpuTimer ? "…" : "n/a") : perf.gpuMs.toFixed(2) + " ms"}</dd>
                            <dt>Draw calls</dt>
                            <dd>{perf.calls}</dd>
                            <dt>Triangles</dt>
                            <dd>{perf.triangles.toLocaleString("en")}</dd>
                            <dt>Instances</dt>
                            <dd>
                                {perf.visible} / {perf.total}
                            </dd>
                            <dt>Batches</dt>
                            <dd>{perf.batches}</dd>
                            <dt>Geometry</dt>
                            <dd>{(perf.geometryBytes / 1048576).toFixed(2)} MB</dd>
                        </dl>
                    )}
                    {pendingPoint && <div className="sc-hint-float">Click a second point to create the path · Esc cancels</div>}
                    {tool === "path" && !pendingPoint && sel.rule?.kind !== "path" && (
                        <div className="sc-hint-float">Path tool: click two points on the ground to start a path</div>
                    )}
                    {(tool === "brush" || tool === "erase") && (
                        <div className="sc-hint-float">
                            {tool === "brush" ? "Paint to add scatter stamps" : "Paint to erase from scatters"} · uses {refName(palette)}
                        </div>
                    )}
                    {fly !== "stopped" && (
                        <div className="sc-fly">
                            <Clapperboard size={14} /> Flythrough {fly}
                            <button type="button" className="sc-btn sc-btn-sm" onClick={playFly}>
                                {fly === "playing" ? "Pause" : "Resume"}
                            </button>
                            <button type="button" className="sc-btn sc-btn-sm" onClick={stopFly}>
                                Stop
                            </button>
                        </div>
                    )}
                    {info.missing.length > 0 && (
                        <button
                            type="button"
                            className="sc-missing"
                            onClick={() => setSel({ instances: info.missing.map((m) => m.id).filter((id) => scene.instances.some((i) => i.id === id)) })}
                        >
                            <TriangleExclamationPoint size={14} /> {info.missing.length} instance{info.missing.length > 1 ? "s" : ""} with missing assets (red
                            boxes): {info.missing[0].message}
                        </button>
                    )}
                    {bench.open && (
                        <div className="sc-bench" onKeyDown={(e) => e.stopPropagation()}>
                            <div className="sc-panel-head">
                                <span>Benchmark · {refName(palette)}</span>
                                <IconButton icon={<X size={14} />} label="Close benchmark" onClick={() => setBench({ ...bench, open: false })} />
                            </div>
                            <div className="sc-bench-controls">
                                {BENCH_COUNTS.map((c) => (
                                    <Check
                                        key={c}
                                        label={String(c)}
                                        value={bench.counts.includes(c)}
                                        onChange={(v) => setBench({ ...bench, counts: v ? [...bench.counts, c] : bench.counts.filter((x) => x !== c) })}
                                    />
                                ))}
                                <Num
                                    label="Frames"
                                    value={bench.frames}
                                    min={30}
                                    max={2000}
                                    step={30}
                                    digits={0}
                                    onChange={(v) => setBench({ ...bench, frames: Math.round(v) })}
                                />
                                <button
                                    type="button"
                                    className="sc-btn"
                                    disabled={!!bench.running || !bench.counts.length || !engineReady}
                                    onClick={runBenchmark}
                                >
                                    <Play size={14} /> Run
                                </button>
                            </div>
                            <p className="sc-hint">
                                {bench.running ??
                                    "Grid of the selected palette asset, camera orbit, " +
                                        (scene.render.instancing ? "instanced" : "one mesh per instance") +
                                        ". GPU: " +
                                        (engineRef.current?.gpuTimerAvailable ? "timer queries" : "n/a (EXT_disjoint_timer_query_webgl2 unavailable)") +
                                        ". FPS is limited by the display refresh rate."}
                            </p>
                            {bench.rows.length > 0 && (
                                <table className="sc-bench-table">
                                    <thead>
                                        <tr>
                                            <th>Instances</th>
                                            <th>CPU mean</th>
                                            <th>CPU p95</th>
                                            <th>GPU mean</th>
                                            <th>GPU p95</th>
                                            <th>FPS</th>
                                            <th>Calls</th>
                                            <th>Triangles</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {bench.rows.map((r) => (
                                            <tr key={r.count}>
                                                <td>{r.count}</td>
                                                <td>{r.cpuMean.toFixed(2)} ms</td>
                                                <td>{r.cpuP95.toFixed(2)} ms</td>
                                                <td>{r.gpuMean === null ? "n/a" : r.gpuMean.toFixed(2) + " ms"}</td>
                                                <td>{r.gpuP95 === null ? "n/a" : r.gpuP95.toFixed(2) + " ms"}</td>
                                                <td>{r.fps.toFixed(1)}</td>
                                                <td>{r.calls}</td>
                                                <td>{r.triangles.toLocaleString("en")}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    )}
                </div>
                <div className="sc-status">
                    <span>
                        {scene.instances.length} instances · {info.generated} generated · {scene.paths.length} paths · {scene.scatters.length} scatters
                    </span>
                    <span>{busy ?? (sel.instances.length ? sel.instances.length + " selected" : sel.rule ? "Rule selected" : "")}</span>
                    <span className="sc-meta">Shift+drag box select · F focus · Ctrl+D duplicate · Del delete</span>
                </div>
            </main>

            <aside className="sc-right">{inspector}</aside>
        </div>
    )
}
