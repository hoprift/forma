/**
 * Generators workspace: visual node editor for forma.graph documents.
 *
 *   left    generator list and node palette by category
 *   centre  node canvas (pan: drag background, zoom: wheel, link: drag from an output onto an input,
 *           unlink: Alt-click an input socket, delete: Del, undo/redo: Ctrl+Z / Ctrl+Y)
 *   right   3D preview in studio light, parameters, rules, notes, the selected node's inputs
 *
 * Edits use the same pure functions as the MCP tool graph_edit (src/nodes/edit.ts); evaluation runs on the
 * dev server through graph_run, so the editor and agents always see the same result.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import * as T from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { Dice5, Download, FilePlus2, FolderOpen, Plus, Save, Trash2, Upload, Boxes, Undo2, Redo2, Maximize, Link2Off, Sparkles, LayoutGrid } from "lucide-react"
import type { Asset } from "../../catalog"
import { build } from "../../model"
import { api, ApiError } from "../library/client"
import { Thumb } from "../library/Thumb"
import { studioLights } from "../quality/stage"
import type { WorkspaceProps } from "../editor/workspace"
import { applyEdit, freeId, type Edit } from "./edit"
import { graphSchema, isLink, isLinkList, linksOf, type Graph, type GraphNode, type InputValue, type Param } from "./schema"
import "./nodes.css"

type Socket = { t: string; d?: unknown; min?: number; max?: number; opts?: string[]; multi?: boolean; doc?: string }
type NodeType = { type: string; cat: string; label: string; doc: string; in: Record<string, Socket>; out: Record<string, string>; fresh?: boolean; open?: boolean }
type GraphInfo = { name: string; version: number; label?: string; category?: string; description?: string; source: string; versions: number[] }
type RunOut = {
    generator: string
    seed: number
    params: Record<string, number | string | boolean>
    rules: { index: number; param: string; from: unknown; to: unknown; note?: string }[]
    notes?: string[]
    parts: number
    byNode: Record<string, number>
    triangles: number
    size: number[]
    asset: Asset
}

const W = 214,
    HEAD = 30,
    ROW = 22
const CAT_COLORS: Record<string, string> = {
    input: "#8a93a3",
    math: "#8a93a3",
    primitive: "#6fa8dc",
    geometry: "#5bc0be",
    points: "#c39bd3",
    component: "#e5a65b",
    building: "#e07a5f",
    vehicle: "#f2cc5b",
    vegetation: "#81b29a",
    infrastructure: "#9fa8b8",
    detail: "#d4a5a5",
    output: "#bbf572",
}

const short = (v: unknown): string => {
    if (v === undefined) return ""
    if (isLink(v)) return "← " + v.node + (v.out && v.out !== "geo" ? "." + v.out : "")
    if (isLinkList(v)) return "← " + v.length + " Eingänge"
    if (Array.isArray(v)) return v.map((x) => +Number(x).toFixed(3)).join(", ")
    if (typeof v === "number") return String(+v.toFixed(3))
    return String(v)
}
const errText = (e: unknown) => (e instanceof ApiError ? e.message : (e as Error).message)

/** Rows of a node: outputs first, then visible inputs (geo/points always, others when set or expanded). */
function rowsOf(n: GraphNode, def: NodeType | undefined, expanded: boolean) {
    const outs = Object.keys(def?.out ?? {})
    const ins = Object.entries(def?.in ?? {})
        .filter(([k, s]) => expanded || s.t === "geo" || s.t === "pts" || n.in?.[k] !== undefined)
        .map(([k]) => k)
    if (def?.open) for (const k of Object.keys(n.in ?? {})) if (!(k in (def.in ?? {}))) ins.push(k)
    return { outs, ins }
}
function sockets(n: GraphNode, def: NodeType | undefined, expanded: boolean) {
    const { outs, ins } = rowsOf(n, def, expanded)
    const [x, y] = n.xy ?? [0, 0]
    const out: Record<string, [number, number]> = {}
    const inp: Record<string, [number, number]> = {}
    outs.forEach((o, k) => (out[o] = [x + W, y + HEAD + k * ROW + ROW / 2]))
    ins.forEach((o, k) => (inp[o] = [x, y + HEAD + (outs.length + k) * ROW + ROW / 2]))
    return { out, inp, height: HEAD + (outs.length + ins.length) * ROW + 8 }
}
/**
 * Layered layout: column = distance from the output (inputs to the left), nodes stacked by their real height.
 * Used when stored positions overlap (graphs written by agents usually have none or rough ones).
 */
function autoLayout(g: Graph, byType: Map<string, NodeType>, expanded: Set<string>): Graph {
    const depth = new Map<string, number>()
    const visit = (id: string, d: number, seen: Set<string>) => {
        if (seen.has(id) || (depth.get(id) ?? -1) >= d) return
        depth.set(id, d)
        const n = g.nodes.find((m) => m.id === id)
        for (const v of Object.values(n?.in ?? {})) for (const l of linksOf(v)) visit(l.node, d + 1, new Set([...seen, id]))
    }
    visit(g.output, 0, new Set())
    const max = Math.max(0, ...depth.values())
    const cols = new Map<number, GraphNode[]>()
    for (const n of g.nodes) {
        const c = max - (depth.get(n.id) ?? max + 1) + (depth.has(n.id) ? 0 : 0)
        cols.set(c, [...(cols.get(c) ?? []), n])
    }
    const pos = new Map<string, [number, number]>()
    for (const [c, nodes] of cols) {
        let y = 0
        for (const n of nodes.sort((a, b) => (a.xy?.[1] ?? 0) - (b.xy?.[1] ?? 0))) {
            pos.set(n.id, [c * (W + 70), y])
            y += sockets(n, byType.get(n.type), expanded.has(n.id)).height + 26
        }
    }
    return { ...g, nodes: g.nodes.map((n) => ({ ...n, xy: pos.get(n.id) ?? n.xy })) }
}
function overlaps(g: Graph, byType: Map<string, NodeType>) {
    const boxes = g.nodes.map((n) => ({ x: n.xy?.[0] ?? 0, y: n.xy?.[1] ?? 0, h: sockets(n, byType.get(n.type), false).height }))
    return boxes.some((a, i) => boxes.some((b, j) => j > i && Math.abs(a.x - b.x) < W && a.y < b.y + b.h && b.y < a.y + a.h))
}

const curve = (a: [number, number], b: [number, number]) => {
    const dx = Math.max(40, Math.abs(b[0] - a[0]) * 0.5)
    return `M${a[0]},${a[1]} C${a[0] + dx},${a[1]} ${b[0] - dx},${b[1]} ${b[0]},${b[1]}`
}

// ---------- 3D preview ----------

function Preview({ asset, highlight, active }: { asset?: Asset; highlight?: string; active: boolean }) {
    const host = useRef<HTMLDivElement>(null)
    const ctx = useRef<{ r: T.WebGLRenderer; scene: T.Scene; cam: T.PerspectiveCamera; orbit: OrbitControls; mesh?: T.Mesh; box?: T.Box3Helper; mat: T.MeshStandardMaterial; grid: T.GridHelper; fitted?: string }>(undefined)
    useEffect(() => {
        const el = host.current!
        const r = new T.WebGLRenderer({ antialias: true })
        r.setPixelRatio(Math.min(2, devicePixelRatio))
        r.setClearColor(0x15181d)
        el.append(r.domElement)
        const scene = new T.Scene()
        studioLights(scene)
        const cam = new T.PerspectiveCamera(35, 1, 0.05, 2000)
        cam.position.set(8, 6, 10)
        const orbit = new OrbitControls(cam, r.domElement)
        orbit.enableDamping = true
        const grid = new T.GridHelper(40, 40, 0x3a3e46, 0x2a2e35)
        scene.add(grid)
        const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, flatShading: true, side: T.DoubleSide })
        ctx.current = { r, scene, cam, orbit, mat, grid }
        const ro = new ResizeObserver(() => {
            const w = el.clientWidth,
                h = el.clientHeight
            if (!w || !h) return
            r.setSize(w, h)
            cam.aspect = w / h
            cam.updateProjectionMatrix()
        })
        ro.observe(el)
        return () => {
            ro.disconnect()
            r.setAnimationLoop(null)
            r.dispose()
            mat.dispose()
            ctx.current?.mesh?.geometry.dispose()
            r.domElement.remove()
        }
    }, [])
    useEffect(() => {
        const c = ctx.current
        if (!c) return
        c.r.setAnimationLoop(
            active
                ? () => {
                      c.orbit.update()
                      c.r.render(c.scene, c.cam)
                  }
                : null
        )
    }, [active])
    useEffect(() => {
        const c = ctx.current
        if (!c || !asset) return
        let m: T.Mesh
        try {
            m = build(asset)
        } catch {
            return
        }
        ;(m.material as T.Material).dispose()
        m.material = c.mat
        c.mat.roughness = asset.surface === "Polished" ? 0.2 : 0.88
        c.mat.metalness = asset.surface === "Metal" ? 0.56 : 0
        if (c.mesh) {
            c.scene.remove(c.mesh)
            c.mesh.geometry.dispose()
        }
        c.mesh = m
        c.scene.add(m)
        m.geometry.computeBoundingBox()
        const b = m.geometry.boundingBox!
        const size = b.getSize(new T.Vector3()).length()
        // Frame the model when the generator changes or the size changes a lot; keep the view while tweaking.
        const key = asset.name + ":" + Math.round(Math.log2(Math.max(0.1, size)))
        if (c.fitted !== key) {
            c.fitted = key
            const centre = b.getCenter(new T.Vector3())
            c.orbit.target.copy(centre)
            c.cam.position.copy(centre).add(new T.Vector3(0.75, 0.5, 1).normalize().multiplyScalar(size * 1.25 + 0.5))
            c.cam.near = Math.max(0.01, size / 500)
            c.cam.far = size * 50 + 50
            c.cam.updateProjectionMatrix()
            c.scene.remove(c.grid)
            c.grid.geometry.dispose()
            const span = Math.max(4, Math.ceil(size * 1.6))
            c.grid = new T.GridHelper(span, Math.min(80, span), 0x3a3e46, 0x2a2e35)
            c.scene.add(c.grid)
        }
    }, [asset])
    useEffect(() => {
        const c = ctx.current
        if (!c?.mesh) return
        if (c.box) {
            c.scene.remove(c.box)
            c.box.dispose()
            c.box = undefined
        }
        if (!highlight) return
        const ranges = (c.mesh.userData.ranges ?? []) as { part: string; start: number; count: number }[]
        const pos = c.mesh.geometry.attributes.position
        const box = new T.Box3(),
            v = new T.Vector3()
        for (const r of ranges)
            if (r.part === highlight || r.part.startsWith(highlight + "-"))
                for (let i = r.start * 3; i < (r.start + r.count) * 3; i++) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(c.mesh.matrixWorld))
        if (box.isEmpty()) return
        c.box = new T.Box3Helper(box, 0xbbf572)
        c.scene.add(c.box)
    }, [highlight, asset])
    return <div className="nd-preview" ref={host} />
}

// ---------- Input editor ----------

function InputField({ name, sock, value, params, onChange, onExpose }: { name: string; sock?: Socket; value: InputValue | undefined; params: Param[]; onChange(v: InputValue | null): void; onExpose(): void }) {
    const [text, setText] = useState(short(value))
    useEffect(() => setText(typeof value === "string" ? value : isLink(value) || isLinkList(value) ? short(value) : value === undefined ? "" : short(value)), [value])
    const linked = isLink(value) || isLinkList(value)
    const placeholder = sock?.d === undefined || sock.d === "" ? "" : short(sock.d)
    const commit = (raw: string) => {
        const s = raw.trim()
        if (!s) return onChange(null)
        if (s.startsWith("=")) return onChange(s)
        if (sock?.t === "num" || sock?.t === "int") return onChange(Number.isFinite(Number(s)) ? Number(s) : s)
        if (sock?.t === "vec") {
            const nums = s.split(/[\s,]+/).filter(Boolean).map(Number)
            return onChange(nums.every(Number.isFinite) ? nums : s)
        }
        if (sock?.t === "color" && /^[0-2]$/.test(s)) return onChange(Number(s))
        onChange(s)
    }
    let control: React.ReactNode
    if (linked) control = <span className="nd-chip">{short(value)}</span>
    else if (sock?.t === "enum" && !(typeof value === "string" && value.startsWith("=")))
        control = (
            <select value={(value as string) ?? String(sock.d)} onChange={(e) => onChange(e.target.value)}>
                {sock.opts?.map((o) => (
                    <option key={o}>{o}</option>
                ))}
            </select>
        )
    else if (sock?.t === "bool" && !(typeof value === "string" && value.startsWith("=")))
        control = <input type="checkbox" checked={value === undefined ? !!sock.d : !!value} onChange={(e) => onChange(e.target.checked)} />
    else if (sock?.t === "color" && typeof value === "string" && value.startsWith("#"))
        control = (
            <span className="nd-colorpair">
                <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
                <input value={text} onChange={(e) => setText(e.target.value)} onBlur={() => commit(text)} onKeyDown={(e) => e.key === "Enter" && commit(text)} />
            </span>
        )
    else
        control = (
            <input
                value={text}
                placeholder={placeholder}
                spellCheck={false}
                onChange={(e) => setText(e.target.value)}
                onBlur={() => commit(text)}
                onKeyDown={(e) => e.key === "Enter" && commit(text)}
                list={sock?.t === "num" || sock?.t === "int" ? "nd-params" : undefined}
            />
        )
    return (
        <label className="nd-field" title={sock?.doc ?? name}>
            <span className="nd-field-name">
                {name}
                <i>{sock?.t ?? "param"}</i>
            </span>
            {control}
            <span className="nd-field-actions">
                {linked ? (
                    <button title="Verbindung lösen" onClick={(e) => (e.preventDefault(), onChange(null))}>
                        <Link2Off size={12} />
                    </button>
                ) : sock && !["geo", "pts"].includes(sock.t) && !(typeof value === "string" && value.startsWith("=")) ? (
                    <button title="Als Generator-Parameter freigeben" onClick={(e) => (e.preventDefault(), onExpose())}>
                        <Sparkles size={12} />
                    </button>
                ) : value !== undefined ? (
                    <button title="Zurücksetzen" onClick={(e) => (e.preventDefault(), onChange(null))}>
                        ×
                    </button>
                ) : null}
            </span>
            {params.length > 0 && <datalist id="nd-params">{params.map((p) => <option key={p.id} value={"=" + p.id} />)}</datalist>}
        </label>
    )
}

function ParamControl({ p, value, ruled, onChange }: { p: Param; value: unknown; ruled?: unknown; onChange(v: unknown): void }) {
    const label = (
        <span className={"nd-param-label" + (ruled !== undefined ? " ruled" : "")} title={ruled !== undefined ? "Durch eine Regel auf " + short(ruled) + " gesetzt" : (p.doc ?? p.id)}>
            {p.label ?? p.id}
            {ruled !== undefined ? <b>→ {short(ruled)}</b> : <i>{p.id}</i>}
        </span>
    )
    if (p.type === "bool")
        return (
            <label className="nd-param check">
                <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
                {label}
            </label>
        )
    if (p.type === "enum")
        return (
            <label className="nd-param">
                {label}
                <select value={String(value)} onChange={(e) => onChange(e.target.value)}>
                    {p.options?.map((o) => (
                        <option key={o}>{o}</option>
                    ))}
                </select>
            </label>
        )
    if (p.type === "color")
        return (
            <label className="nd-param">
                {label}
                <input type="color" value={String(value)} onChange={(e) => onChange(e.target.value)} />
            </label>
        )
    const step = p.step ?? (p.type === "int" ? 1 : ((p.max ?? 10) - (p.min ?? 0)) / 100)
    return (
        <label className="nd-param">
            {label}
            <span className="nd-slider">
                <input type="range" min={p.min ?? 0} max={p.max ?? 10} step={step} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} />
                <output>{+Number(value).toFixed(p.type === "int" ? 0 : 2)}</output>
            </span>
        </label>
    )
}

// ---------- Workspace ----------

export function NodesWorkspace(props: WorkspaceProps) {
    const { notify, openAsset, refreshLibrary, download, active } = props
    const [types, setTypes] = useState<NodeType[]>([])
    const [cats, setCats] = useState<Record<string, string>>({})
    const [list, setList] = useState<GraphInfo[]>([])
    const [graph, setGraph] = useState<Graph>()
    const [base, setBase] = useState<{ name: string; version: number; source: string }>()
    const [undo, setUndo] = useState<Graph[]>([])
    const [redo, setRedo] = useState<Graph[]>([])
    const [dirty, setDirty] = useState(false)
    const [values, setValues] = useState<Record<string, unknown>>({})
    const [seed, setSeed] = useState(42)
    const [result, setResult] = useState<RunOut>()
    const [error, setError] = useState<string>()
    const [busy, setBusy] = useState(false)
    const [sel, setSel] = useState<string>()
    const [expanded, setExpanded] = useState<Set<string>>(new Set())
    const [view, setView] = useState({ x: 40, y: 30, k: 0.85 })
    const [drag, setDrag] = useState<{ from: string; out: string; x: number; y: number }>()
    const [variants, setVariants] = useState<{ seed: number; asset: Asset }[]>()
    const [paletteQuery, setPaletteQuery] = useState("")
    const canvas = useRef<HTMLDivElement>(null)
    const byType = useMemo(() => new Map(types.map((t) => [t.type, t])), [types])
    const byTypeRef = useRef(byType)
    byTypeRef.current = byType

    // Catalog and generator list.
    const refreshList = useCallback(() => api<GraphInfo[]>("graph_list").then(setList), [])
    useEffect(() => {
        api<{ categories: Record<string, string>; nodes: NodeType[] }>("graph_nodes", { detail: true })
            .then((r) => {
                setTypes(r.nodes)
                setCats(r.categories)
            })
            .catch((e) => notify(errText(e), "error"))
        refreshList().catch(() => undefined)
    }, [notify, refreshList])

    const fitView = useCallback((g: Graph) => {
        const geo = g.nodes.map((n) => ({ x: n.xy?.[0] ?? 0, y: n.xy?.[1] ?? 0, h: sockets(n, byTypeRef.current.get(n.type), false).height }))
        const x0 = Math.min(...geo.map((b) => b.x)),
            y0 = Math.min(...geo.map((b) => b.y))
        const x1 = Math.max(...geo.map((b) => b.x + W)),
            y1 = Math.max(...geo.map((b) => b.y + b.h))
        const box = canvas.current?.getBoundingClientRect()
        const k = box && box.width ? Math.max(0.3, Math.min(1, Math.min((box.width - 60) / (x1 - x0), (box.height - 70) / (y1 - y0)))) : 0.8
        const ox = box && box.width ? (box.width - (x1 - x0) * k) / 2 : 30
        setView({ x: ox - x0 * k, y: 24 - y0 * k, k })
    }, [])
    const load = useCallback(
        async (name: string, version?: number) => {
            try {
                let g = graphSchema.parse(await api("graph_get", { name, ...(version ? { version } : {}) }))
                if (byTypeRef.current.size && overlaps(g, byTypeRef.current)) g = autoLayout(g, byTypeRef.current, new Set())
                setGraph(g)
                setBase({ name: g.name, version: g.version, source: g.source ?? "local" })
                setUndo([])
                setRedo([])
                setDirty(false)
                setSel(undefined)
                setValues(Object.fromEntries(g.params.map((p) => [p.id, p.default])))
                setVariants(undefined)
                fitView(g)
            } catch (e) {
                notify(errText(e), "error")
            }
        },
        [notify]
    )
    useEffect(() => {
        if (!graph && list.length && types.length) void load(list[0].name)
    }, [graph, list, types, load])

    // Edits with undo.
    const edit = useCallback(
        (e: Edit | Edit[], opts: { silent?: boolean } = {}) => {
            if (!graph) return
            try {
                const next = (Array.isArray(e) ? e : [e]).reduce((g, x) => applyEdit(g, x), graph)
                setUndo((u) => [...u.slice(-80), graph])
                setRedo([])
                setGraph(next)
                setDirty(true)
            } catch (err) {
                if (!opts.silent) notify(errText(err), "error")
            }
        },
        [graph, notify]
    )
    const doUndo = useCallback(() => {
        if (!undo.length || !graph) return
        setRedo((r) => [...r, graph])
        setGraph(undo[undo.length - 1])
        setUndo((u) => u.slice(0, -1))
    }, [undo, graph])
    const doRedo = useCallback(() => {
        if (!redo.length || !graph) return
        setUndo((u) => [...u, graph])
        setGraph(redo[redo.length - 1])
        setRedo((r) => r.slice(0, -1))
    }, [redo, graph])

    // Live evaluation (debounced). Params not defined anymore are dropped.
    useEffect(() => {
        if (!graph || !active) return
        const params = Object.fromEntries(Object.entries(values).filter(([k]) => graph.params.some((p) => p.id === k)))
        const t = setTimeout(() => {
            setBusy(true)
            api<RunOut>("graph_run", { graph, params, seed })
                .then((r) => {
                    setResult(r)
                    setError(undefined)
                })
                .catch((e) => setError(errText(e)))
                .finally(() => setBusy(false))
        }, 180)
        return () => clearTimeout(t)
    }, [graph, values, seed, active])

    // Keyboard: delete, undo, redo (only while this workspace is visible and not typing).
    useEffect(() => {
        if (!active) return
        const key = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement
            if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA")) return
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
                e.preventDefault()
                e.stopImmediatePropagation()
                if (e.shiftKey) doRedo()
                else doUndo()
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
                e.preventDefault()
                e.stopImmediatePropagation()
                doRedo()
            } else if ((e.key === "Delete" || e.key === "Backspace") && sel) {
                e.preventDefault()
                edit({ op: "remove", node: sel })
                setSel(undefined)
            }
        }
        window.addEventListener("keydown", key, true)
        return () => window.removeEventListener("keydown", key, true)
    }, [active, sel, edit, doUndo, doRedo])

    // ---------- Canvas interaction ----------
    const toCanvas = useCallback(
        (cx: number, cy: number): [number, number] => {
            const r = canvas.current!.getBoundingClientRect()
            return [(cx - r.left - view.x) / view.k, (cy - r.top - view.y) / view.k]
        },
        [view]
    )
    const onBackgroundDown = (e: React.PointerEvent) => {
        if (e.button !== 0 && e.button !== 1) return
        if ((e.target as HTMLElement).closest(".nd-node")) return
        setSel(undefined)
        const start = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }
        const move = (ev: PointerEvent) => setView((v) => ({ ...v, x: start.vx + ev.clientX - start.x, y: start.vy + ev.clientY - start.y }))
        const up = () => {
            window.removeEventListener("pointermove", move)
            window.removeEventListener("pointerup", up)
        }
        window.addEventListener("pointermove", move)
        window.addEventListener("pointerup", up)
    }
    const onWheel = (e: React.WheelEvent) => {
        const r = canvas.current!.getBoundingClientRect()
        const px = e.clientX - r.left,
            py = e.clientY - r.top
        setView((v) => {
            const k = Math.max(0.25, Math.min(2, v.k * Math.exp(-e.deltaY * 0.0012)))
            return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k }
        })
    }
    const onNodeDown = (e: React.PointerEvent, n: GraphNode) => {
        if (e.button !== 0) return
        e.stopPropagation()
        setSel(n.id)
        const [x0, y0] = n.xy ?? [0, 0]
        const sx = e.clientX,
            sy = e.clientY
        let moved: [number, number] | undefined
        const before = graph!
        const move = (ev: PointerEvent) => {
            moved = [Math.round(x0 + (ev.clientX - sx) / view.k), Math.round(y0 + (ev.clientY - sy) / view.k)]
            const xy = moved
            setGraph((g) => (g ? { ...g, nodes: g.nodes.map((m) => (m.id === n.id ? { ...m, xy } : m)) } : g))
        }
        const up = () => {
            window.removeEventListener("pointermove", move)
            window.removeEventListener("pointerup", up)
            if (moved && (moved[0] !== x0 || moved[1] !== y0)) {
                setUndo((u) => [...u.slice(-80), before])
                setRedo([])
                setDirty(true)
            }
        }
        window.addEventListener("pointermove", move)
        window.addEventListener("pointerup", up)
    }
    const onOutDown = (e: React.PointerEvent, node: string, out: string) => {
        e.stopPropagation()
        e.preventDefault()
        const [x, y] = toCanvas(e.clientX, e.clientY)
        setDrag({ from: node, out, x, y })
        const move = (ev: PointerEvent) => {
            const [cx, cy] = toCanvas(ev.clientX, ev.clientY)
            setDrag((d) => (d ? { ...d, x: cx, y: cy } : d))
        }
        const up = (ev: PointerEvent) => {
            window.removeEventListener("pointermove", move)
            window.removeEventListener("pointerup", up)
            setDrag(undefined)
            const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-in]") as HTMLElement | null
            if (!el) return
            const target = el.dataset.node!,
                input = el.dataset.in!
            if (target === node) return
            const multi = byType.get(graph!.nodes.find((n) => n.id === target)!.type)?.in[input]?.multi
            edit({ op: "link", from: node + "." + out, to: target + "." + input, append: !!multi })
        }
        window.addEventListener("pointermove", move)
        window.addEventListener("pointerup", up)
    }
    const onInClick = (e: React.MouseEvent, node: string, input: string) => {
        e.stopPropagation()
        if (e.altKey) edit({ op: "unlink", to: node + "." + input })
        else setSel(node)
    }

    const addNode = (type: string) => {
        if (!graph) return
        const r = canvas.current?.getBoundingClientRect()
        const [cx, cy] = r ? toCanvas(r.left + r.width / 2 - 100, r.top + r.height / 2 - 60) : [100, 100]
        const id = freeId(graph, type.replace(/^[a-z]+_/, ""))
        const def = byType.get(type)
        const inputs: Record<string, InputValue> = {}
        // Pre-wire the selected node's geometry into the first geo input of a new geometry operation.
        const selNode = graph.nodes.find((n) => n.id === sel)
        const geoIn = Object.entries(def?.in ?? {}).find(([, s]) => s.t === "geo")
        if (selNode && geoIn && byType.get(selNode.type)?.out.geo) inputs[geoIn[0]] = geoIn[1].multi ? [{ node: selNode.id }] : { node: selNode.id }
        edit({ op: "add", type, id, xy: [Math.round(cx), Math.round(cy)], ...(Object.keys(inputs).length ? { in: inputs } : {}) })
        setSel(id)
    }
    const newGraph = () => {
        const name = prompt("Name des neuen Generators (z. B. my.kiosk)", "my.generator")
        if (!name) return
        try {
            const g = graphSchema.parse({ format: "forma.graph", name, version: 0, label: name, category: "custom", nodes: [{ id: "out", type: "output", xy: [520, 160] }], output: "out" })
            setGraph(g)
            setBase(undefined)
            setUndo([])
            setRedo([])
            setDirty(true)
            setValues({})
            setResult(undefined)
            setView({ x: 40, y: 30, k: 0.9 })
        } catch (e) {
            notify(errText(e), "error")
        }
    }
    const saveGraph = async () => {
        if (!graph) return
        let name = graph.name
        const builtin = base?.source === "builtin"
        if (builtin || !base) {
            const suggested = builtin ? "my." + graph.name.split(".").pop() : graph.name
            const answer = prompt(builtin ? "Eingebaute Generatoren sind schreibgeschützt. Als neuen Generator speichern unter:" : "Generator speichern als:", suggested)
            if (!answer) return
            name = answer
        }
        try {
            const sameLine = base && !builtin && base.name === name
            const r = await api<{ name: string; version: number }>("graph_save", {
                graph: { ...graph, name, ...(builtin ? { basedOn: graph.name + "@" + graph.version } : {}) },
                expectedVersion: sameLine ? base!.version : 0,
            })
            notify(`Generator ${r.name} v${r.version} gespeichert`)
            await refreshList()
            await load(r.name, r.version)
        } catch (e) {
            notify(errText(e), "error")
        }
    }
    const importFile = () => {
        const input = document.createElement("input")
        input.type = "file"
        input.accept = ".json,application/json"
        input.onchange = async () => {
            const f = input.files?.[0]
            if (!f) return
            try {
                const g = graphSchema.parse({ ...JSON.parse(await f.text()), version: 0, source: "import:" + f.name })
                setGraph(g)
                setBase(undefined)
                setDirty(true)
                setValues(Object.fromEntries(g.params.map((p) => [p.id, p.default])))
                notify("Importiert. Speichern legt eine neue Version in der Bibliothek an.")
            } catch (e) {
                notify("Keine gültige forma.graph-Datei: " + errText(e), "error")
            }
        }
        input.click()
    }
    const saveAsset = async () => {
        if (!graph) return
        try {
            const params = Object.fromEntries(Object.entries(values).filter(([k]) => graph.params.some((p) => p.id === k)))
            const r = await api<{ saved: { id: string; revision: number } }>("graph_run", { graph, params, seed, recipe: false, save: {} })
            notify("Als Entwurf in der Bibliothek gespeichert. Vor der Freigabe im Quality-Workspace prüfen.")
            await refreshLibrary()
            return r.saved
        } catch (e) {
            notify(errText(e), "error")
        }
    }
    const makeVariants = async () => {
        if (!graph) return
        try {
            const params = Object.fromEntries(Object.entries(values).filter(([k]) => graph.params.some((p) => p.id === k)))
            const r = await api<{ variants: { seed: number; asset: Asset }[] }>("graph_run", { graph, params, seed: Math.floor(Math.random() * 90000), variants: 6, recipes: true })
            setVariants(r.variants)
        } catch (e) {
            notify(errText(e), "error")
        }
    }
    const expose = (n: GraphNode, input: string) => {
        if (!graph) return
        const sock = byType.get(n.type)?.in[input]
        if (!sock) return
        const id = (input.length > 1 ? input : n.id + input.toUpperCase()).replace(/[^A-Za-z0-9_]/g, "")
        let pid = id
        for (let k = 2; graph.params.some((p) => p.id === pid) || pid === "seed"; k++) pid = id + k
        const current = n.in?.[input] ?? sock.d
        const param: Param =
            sock.t === "bool"
                ? { id: pid, type: "bool", default: !!current, label: input }
                : sock.t === "enum"
                  ? { id: pid, type: "enum", default: String(current), options: sock.opts ?? [], label: input }
                  : sock.t === "color" && typeof current === "string" && current.startsWith("#")
                    ? { id: pid, type: "color", default: current, label: input }
                    : {
                          id: pid,
                          type: sock.t === "int" ? "int" : "number",
                          default: Number(current) || 0,
                          ...(sock.min !== undefined ? { min: sock.min } : { min: 0 }),
                          ...(sock.max !== undefined ? { max: sock.max } : { max: Math.max(10, Number(current) * 4 || 10) }),
                          label: input,
                      }
        if (sock.t === "vec" || sock.t === "str" || (sock.t === "color" && param.type !== "color")) return notify("Dieser Eingang lässt sich nicht direkt freigeben; nutze einen Ausdruck wie =a, b, c", "error")
        edit([
            { op: "param", param },
            { op: "set", node: n.id, in: { [input]: "=" + pid } },
        ])
        setValues((v) => ({ ...v, [pid]: param.default }))
    }

    // ---------- Render ----------
    if (!graph)
        return (
            <div className="nd-root nd-empty">
                <p>Generatoren werden geladen… (benötigt npm run dev)</p>
            </div>
        )
    const selected = graph.nodes.find((n) => n.id === sel)
    const selDef = selected ? byType.get(selected.type) : undefined
    const ruled = new Set(result?.rules.map((r) => r.param))
    const paramGroups = new Map<string, Param[]>()
    for (const p of graph.params) paramGroups.set(p.group ?? "Parameter", [...(paramGroups.get(p.group ?? "Parameter") ?? []), p])
    const geom = new Map(graph.nodes.map((n) => [n.id, sockets(n, byType.get(n.type), expanded.has(n.id))]))
    const links: { d: string; key: string; t: string }[] = []
    for (const n of graph.nodes)
        for (const [k, v] of Object.entries(n.in ?? {}))
            for (const l of linksOf(v)) {
                const src = graph.nodes.find((m) => m.id === l.node)
                if (!src) continue
                const out = l.out ?? Object.keys(byType.get(src.type)?.out ?? {})[0]
                const a = geom.get(src.id)?.out[out],
                    b = geom.get(n.id)?.inp[k]
                if (a && b) links.push({ d: curve(a, b), key: n.id + k + l.node, t: byType.get(src.type)?.out[out] ?? "geo" })
            }
    const pq = paletteQuery.toLowerCase()
    const palette = types.filter((t) => !pq || t.type.includes(pq) || t.label.toLowerCase().includes(pq) || t.doc.toLowerCase().includes(pq))
    const usage = result ? result.parts : 0

    return (
        <div className="nd-root">
            <aside className="nd-left">
                <section>
                    <h4>
                        Generatoren
                        <span>
                            <button title="Neuer Generator" onClick={newGraph}>
                                <FilePlus2 size={14} />
                            </button>
                            <button title="forma.graph importieren" onClick={importFile}>
                                <FolderOpen size={14} />
                            </button>
                        </span>
                    </h4>
                    <ul className="nd-list">
                        {list.map((g) => (
                            <li key={g.name}>
                                <button className={g.name === graph.name ? "on" : ""} onClick={() => (!dirty || confirm("Ungespeicherte Änderungen verwerfen?")) && load(g.name)} title={g.description}>
                                    <span className="nd-dot" style={{ background: CAT_COLORS[g.category === "infrastructure" ? "infrastructure" : (g.category ?? "component")] ?? "#888" }} />
                                    <span className="nd-list-name">{g.label ?? g.name}</span>
                                    <span className="nd-list-meta">
                                        {g.source === "builtin" ? "eingebaut" : g.source === "shared" ? "geteilt" : "v" + g.version}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </section>
                <section className="nd-palette">
                    <h4>Nodes</h4>
                    <input className="nd-search" placeholder="Node suchen…" value={paletteQuery} onChange={(e) => setPaletteQuery(e.target.value)} />
                    {Object.entries(cats).map(([cat, label]) => {
                        const items = palette.filter((t) => t.cat === cat)
                        if (!items.length) return null
                        return (
                            <div key={cat} className="nd-cat">
                                <h5>
                                    <span className="nd-dot" style={{ background: CAT_COLORS[cat] }} />
                                    {label}
                                </h5>
                                {items.map((t) => (
                                    <button key={t.type} className="nd-add" title={t.doc} onClick={() => addNode(t.type)}>
                                        <Plus size={11} /> {t.label}
                                        <i>{t.type}</i>
                                    </button>
                                ))}
                            </div>
                        )
                    })}
                </section>
            </aside>
            <div className="nd-centre">
                <div className="nd-toolbar">
                    <strong>{graph.label ?? graph.name}</strong>
                    <span className="nd-mono">
                        {graph.name}
                        {base ? (base.source === "builtin" ? " · eingebaut" : " · v" + base.version) : " · neu"}
                        {dirty ? " · geändert" : ""}
                    </span>
                    <span className="nd-spacer" />
                    <button title="Rückgängig (Strg+Z)" disabled={!undo.length} onClick={doUndo}>
                        <Undo2 size={14} />
                    </button>
                    <button title="Wiederholen (Strg+Y)" disabled={!redo.length} onClick={doRedo}>
                        <Redo2 size={14} />
                    </button>
                    <button title="Nodes automatisch anordnen" onClick={() => edit(autoLayout(graph, byType, expanded).nodes.map((n) => ({ op: "move" as const, node: n.id, xy: n.xy! })))}>
                        <LayoutGrid size={14} />
                    </button>
                    <button title="Ansicht einpassen" onClick={() => fitView(graph)}>
                        <Maximize size={14} />
                    </button>
                    <button title="forma.graph herunterladen" onClick={() => download(new Blob([JSON.stringify(graph, null, 2)], { type: "application/json" }), graph.name + ".json")}>
                        <Download size={14} />
                    </button>
                    <button className="nd-primary" onClick={saveGraph} title="Neue Version des Generators speichern">
                        <Save size={14} /> Generator speichern
                    </button>
                </div>
                <div className="nd-canvas" ref={canvas} onPointerDown={onBackgroundDown} onWheel={onWheel}>
                    <div className="nd-plane" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
                        <svg className="nd-links" width="1" height="1">
                            {links.map((l) => (
                                <path key={l.key} d={l.d} className={"nd-link t-" + l.t} />
                            ))}
                            {drag && geom.get(drag.from)?.out[drag.out] && <path d={curve(geom.get(drag.from)!.out[drag.out], [drag.x, drag.y])} className="nd-link dragging" />}
                        </svg>
                        {graph.nodes.map((n) => {
                            const def = byType.get(n.type)
                            const { outs, ins } = rowsOf(n, def, expanded.has(n.id))
                            const [x, y] = n.xy ?? [0, 0]
                            const parts = result?.byNode[n.id]
                            return (
                                <div
                                    key={n.id}
                                    className={"nd-node" + (n.id === sel ? " sel" : "") + (n.mute ? " muted" : "") + (graph.output === n.id ? " is-output" : "") + (!def ? " unknown" : "")}
                                    style={{ left: x, top: y, width: W, ["--cat" as string]: CAT_COLORS[def?.cat ?? "input"] }}
                                    onPointerDown={(e) => onNodeDown(e, n)}
                                >
                                    <header title={def?.doc}>
                                        <span className="nd-title">{n.label ?? def?.label ?? n.type}</span>
                                        <span className="nd-id">{n.id}</span>
                                        {parts !== undefined && <span className="nd-badge">{parts}</span>}
                                        <button
                                            className="nd-expand"
                                            title={expanded.has(n.id) ? "Nur genutzte Eingänge" : "Alle Eingänge"}
                                            onPointerDown={(e) => e.stopPropagation()}
                                            onClick={() =>
                                                setExpanded((s) => {
                                                    const t = new Set(s)
                                                    if (t.has(n.id)) t.delete(n.id)
                                                    else t.add(n.id)
                                                    return t
                                                })
                                            }
                                        >
                                            {expanded.has(n.id) ? "−" : "+"}
                                        </button>
                                    </header>
                                    {outs.map((o) => (
                                        <div key={"o" + o} className="nd-row nd-r-out">
                                            <span>{o}</span>
                                            <i className={"nd-sock nd-s-out t-" + def?.out[o]} onPointerDown={(e) => onOutDown(e, n.id, o)} title={"Ausgang " + o + " (" + def?.out[o] + ") – ziehen zum Verbinden"} />
                                        </div>
                                    ))}
                                    {ins.map((k) => {
                                        const s = def?.in[k]
                                        const v = n.in?.[k]
                                        return (
                                            <div key={"i" + k} className={"nd-row nd-r-in" + (isLink(v) || isLinkList(v) ? " linked" : "")}>
                                                <i className={"nd-sock nd-s-in t-" + (s?.t ?? "num")} data-node={n.id} data-in={k} onClick={(e) => onInClick(e, n.id, k)} title={k + (s ? " (" + s.t + ")" : "") + " – Alt-Klick löst die Verbindung"} />
                                                <span className="nd-in-name">{k}</span>
                                                <span className="nd-in-value">{isLink(v) || isLinkList(v) ? "" : short(v ?? (s?.t === "geo" ? undefined : s?.d))}</span>
                                            </div>
                                        )
                                    })}
                                </div>
                            )
                        })}
                    </div>
                    <div className="nd-hint">Ziehen: verschieben · Ausgang auf Eingang ziehen: verbinden · Alt-Klick: lösen · Entf: löschen · Mausrad: zoomen</div>
                </div>
            </div>
            <aside className="nd-right">
                <div className="nd-preview-wrap">
                    <Preview asset={result?.asset} highlight={sel} active={active} />
                    <div className="nd-stats">
                        {busy ? <span>rechnet…</span> : null}
                        {result && (
                            <>
                                <span className={usage > 44 ? "warn" : ""}>{usage}/48 Bauteile</span>
                                <span>{result.triangles.toLocaleString("de-DE")} Dreiecke</span>
                                <span>{result.size.map((v) => v.toFixed(2)).join(" × ")} m</span>
                            </>
                        )}
                    </div>
                    {error && <div className="nd-error">{error}</div>}
                </div>
                <div className="nd-actions">
                    <button onClick={() => result && openAsset(result.asset, undefined, { workspace: "model", newTab: true })} disabled={!result}>
                        <Boxes size={14} /> Im Modell öffnen
                    </button>
                    <button onClick={saveAsset} disabled={!result} title="Speichert das Ergebnis als Entwurf (Draft) in der Bibliothek">
                        <Upload size={14} /> Als Asset
                    </button>
                    <button onClick={makeVariants} title="Sechs Varianten mit anderen Seeds">
                        <Dice5 size={14} /> Varianten
                    </button>
                </div>
                {variants && (
                    <div className="nd-variants">
                        {variants.map((v) => (
                            <button key={v.seed} title={"Seed " + v.seed} onClick={() => setSeed(v.seed)} className={v.seed === seed ? "on" : ""}>
                                <Thumb asset={v.asset} size={72} />
                            </button>
                        ))}
                    </div>
                )}
                <div className="nd-scroll">
                    <section>
                        <h4>
                            Parameter
                            <span className="nd-seed">
                                Seed
                                <input type="number" min={0} max={99999} value={seed} onChange={(e) => setSeed(Math.max(0, Math.min(99999, Math.round(Number(e.target.value) || 0))))} />
                                <button title="Zufälliger Seed" onClick={() => setSeed(Math.floor(Math.random() * 99999))}>
                                    <Dice5 size={13} />
                                </button>
                            </span>
                        </h4>
                        {[...paramGroups].map(([group, ps]) => (
                            <div key={group} className="nd-pgroup">
                                <h5>{group}</h5>
                                {ps.map((p) => (
                                    <ParamControl key={p.id} p={p} value={values[p.id] ?? p.default} ruled={ruled.has(p.id) ? result?.params[p.id] : undefined} onChange={(v) => setValues((s) => ({ ...s, [p.id]: v }))} />
                                ))}
                            </div>
                        ))}
                        {!graph.params.length && <p className="nd-muted">Noch keine Parameter. Wähle einen Node und gib einen Eingang mit ✦ frei.</p>}
                    </section>
                    {(graph.rules.length > 0 || (result?.notes?.length ?? 0) > 0) && (
                        <section>
                            <h4>Regeln</h4>
                            <ol className="nd-rules">
                                {graph.rules.map((r, k) => {
                                    const hit = result?.rules.find((x) => x.index === k)
                                    return (
                                        <li key={k} className={hit ? "hit" : ""}>
                                            <code>{"set" in r ? `${r.if ? "wenn " + r.if + ": " : ""}${r.set} = ${r.to}` : `${r.clamp} ∈ [${r.min ?? "…"}, ${r.max ?? "…"}]`}</code>
                                            {r.note && <span>{r.note}</span>}
                                            {hit && (
                                                <em>
                                                    {short(hit.from)} → {short(hit.to)}
                                                </em>
                                            )}
                                            <button title="Regel entfernen" onClick={() => edit({ op: "unrule", index: k })}>
                                                <Trash2 size={11} />
                                            </button>
                                        </li>
                                    )
                                })}
                            </ol>
                            {result?.notes?.length ? (
                                <ul className="nd-notes">
                                    {result.notes.map((m, k) => (
                                        <li key={k}>{m}</li>
                                    ))}
                                </ul>
                            ) : null}
                        </section>
                    )}
                    <RuleAdder params={graph.params} onAdd={(rule) => edit({ op: "rule", rule })} />
                    {selected && (
                        <section className="nd-inspector">
                            <h4>
                                {selDef?.label ?? selected.type}
                                <span>
                                    <button title={graph.output === selected.id ? "Ist Ausgabe" : "Als Ausgabe setzen"} disabled={graph.output === selected.id || !selDef?.out.geo} onClick={() => edit({ op: "output", node: selected.id })}>
                                        Ausgabe
                                    </button>
                                    <button title="Stummschalten (reicht Geometrie durch)" onClick={() => edit({ op: "set", node: selected.id, mute: !selected.mute })}>
                                        {selected.mute ? "an" : "stumm"}
                                    </button>
                                    <button title="Node löschen (Entf)" onClick={() => (edit({ op: "remove", node: selected.id }), setSel(undefined))}>
                                        <Trash2 size={12} />
                                    </button>
                                </span>
                            </h4>
                            <p className="nd-muted">{selDef?.doc}</p>
                            <label className="nd-field">
                                <span className="nd-field-name">
                                    Name<i>Gruppe</i>
                                </span>
                                <input defaultValue={selected.label ?? ""} key={selected.id} placeholder={selDef?.label} onBlur={(e) => edit({ op: "set", node: selected.id, label: e.target.value.trim() || null })} />
                            </label>
                            {Object.entries(selDef?.in ?? {}).map(([k, s]) => (
                                <InputField
                                    key={selected.id + k}
                                    name={k}
                                    sock={s}
                                    value={selected.in?.[k]}
                                    params={graph.params}
                                    onChange={(v) => edit({ op: "set", node: selected.id, in: { [k]: v } })}
                                    onExpose={() => expose(selected, k)}
                                />
                            ))}
                            {selDef?.open &&
                                Object.entries(selected.in ?? {})
                                    .filter(([k]) => !(k in selDef.in))
                                    .map(([k, v]) => <InputField key={selected.id + k} name={k} value={v} params={graph.params} onChange={(nv) => edit({ op: "set", node: selected.id, in: { [k]: nv } })} onExpose={() => undefined} />)}
                            {selDef?.open && (
                                <button
                                    className="nd-small"
                                    onClick={() => {
                                        const k = prompt("Parametername des aufgerufenen Generators")
                                        if (k && /^[a-z][A-Za-z0-9_]*$/.test(k)) edit({ op: "set", node: selected.id, in: { [k]: 0 } })
                                    }}
                                >
                                    <Plus size={11} /> Parameter übergeben
                                </button>
                            )}
                        </section>
                    )}
                    {!selected && graph.params.length > 0 && (
                        <section>
                            <h4>Parameterdefinitionen</h4>
                            {graph.params.map((p) => (
                                <div key={p.id} className="nd-pdef">
                                    <code>{p.id}</code>
                                    <span>
                                        {p.type}
                                        {p.min !== undefined ? ` ${p.min}…${p.max}` : ""}
                                        {p.options ? " " + p.options.join("|") : ""}
                                    </span>
                                    <button title="Parameter entfernen" onClick={() => edit({ op: "unparam", id: p.id })}>
                                        <Trash2 size={11} />
                                    </button>
                                </div>
                            ))}
                        </section>
                    )}
                </div>
            </aside>
        </div>
    )
}

function RuleAdder({ params, onAdd }: { params: Param[]; onAdd(rule: { if?: string; set: string; to: string } | { clamp: string; min?: string; max?: string }): void }) {
    const [open, setOpen] = useState(false)
    const [kind, setKind] = useState<"set" | "clamp">("set")
    const [target, setTarget] = useState("")
    const [cond, setCond] = useState("")
    const [a, setA] = useState("")
    const [b, setB] = useState("")
    if (!params.length) return null
    if (!open)
        return (
            <button className="nd-small nd-addrule" onClick={() => (setOpen(true), setTarget(params[0].id))}>
                <Plus size={11} /> Regel hinzufügen
            </button>
        )
    return (
        <section className="nd-ruleform">
            <h4>Neue Regel</h4>
            <select value={kind} onChange={(e) => setKind(e.target.value as "set" | "clamp")}>
                <option value="set">setzen (wenn … dann)</option>
                <option value="clamp">begrenzen (min/max)</option>
            </select>
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
                {params.map((p) => (
                    <option key={p.id}>{p.id}</option>
                ))}
            </select>
            {kind === "set" ? (
                <>
                    <input placeholder="wenn (optional), z. B. floors < 2" value={cond} onChange={(e) => setCond(e.target.value)} />
                    <input placeholder="Wert, z. B. 'none' oder width / 2" value={a} onChange={(e) => setA(e.target.value)} />
                </>
            ) : (
                <>
                    <input placeholder="min, z. B. length * 0.07" value={a} onChange={(e) => setA(e.target.value)} />
                    <input placeholder="max, z. B. floor(width / 1.8)" value={b} onChange={(e) => setB(e.target.value)} />
                </>
            )}
            <span className="nd-row-buttons">
                <button
                    className="nd-primary"
                    onClick={() => {
                        if (kind === "set" && a) onAdd({ ...(cond ? { if: cond } : {}), set: target, to: a })
                        else if (kind === "clamp" && (a || b)) onAdd({ clamp: target, ...(a ? { min: a } : {}), ...(b ? { max: b } : {}) })
                        setOpen(false)
                        setCond("")
                        setA("")
                        setB("")
                    }}
                >
                    Hinzufügen
                </button>
                <button onClick={() => setOpen(false)}>Abbrechen</button>
            </span>
        </section>
    )
}
