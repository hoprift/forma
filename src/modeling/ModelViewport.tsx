/**
 * Viewport of the Model workspace: engine lifecycle, tool strip, view menu, snapping popover, modeling tools
 * (align, distribute, ground, pivot), measurement and vertex editing.
 */
import React, { useEffect, useRef, useState } from "react"
import * as T from "three"
import {
    MousePointer2,
    Move3d,
    Rotate3d,
    Scaling,
    Ruler,
    Pipette,
    CircleDot,
    Scan,
    Grid3x3,
    Camera,
    Maximize2,
    Minimize2,
    Magnet,
    Box,
    ChevronDown,
    AlignStartVertical,
    AlignCenterVertical,
    AlignEndVertical,
    AlignStartHorizontal,
    AlignCenterHorizontal,
    AlignEndHorizontal,
    ArrowDownToLine,
    Crosshair,
    LocateFixed,
    Columns3,
    Orbit,
    Hand,
    ZoomIn,
    Expand,
    PenTool,
    LayoutGrid,
} from "lucide-react"
import { ModelEngine, type Tool, type DragResult, type Layout } from "./engine"
import { EditPanel, initialEditUi, type EditUi } from "./EditPanel"
import { togglePick, emptySelection } from "./meshEdit"
import { ekey } from "../geometry/mesh"
import type { ModelCtx } from "./context"
import * as P from "../core/parts"
import { useSettings, settings, type ViewMode } from "../editor/settings"
import { GRID_STEPS, ANGLE_STEPS, SCALE_STEPS, type SnapMode, type SnapHit } from "../core/snap"
import { IconButton, Segmented, NumberField } from "../components/controls"
import { BASE } from "../../model"

export const VIEW_MODES: { value: ViewMode; label: string }[] = [
    { value: "material", label: "Material" },
    { value: "solid", label: "Solid" },
    { value: "wireframe", label: "Wireframe" },
    { value: "flat", label: "Flat (unlit)" },
    { value: "normals", label: "Normals" },
    { value: "matcap", label: "Matcap" },
    { value: "xray", label: "X-Ray" },
    { value: "orientation", label: "Face orientation" },
]
const SNAP_MODES: { value: SnapMode; label: string }[] = [
    { value: "grid", label: "Grid" },
    { value: "vertex", label: "Vertex" },
    { value: "edge", label: "Edge" },
    { value: "surface", label: "Surface" },
    { value: "bbox", label: "Bounding box" },
    { value: "ground", label: "Ground" },
]

export function ModelViewport(props: {
    ctx: ModelCtx
    tool: Tool
    setTool(t: Tool): void
    hidden: Set<string>
    fit: number
    wide: boolean
    setWide(v: boolean): void
    onContext(e: MouseEvent, id: string | undefined): void
}) {
    const { ctx, tool } = props
    const s = useSettings()
    const host = useRef<HTMLDivElement>(null)
    const axis = useRef<HTMLDivElement>(null)
    const [vertex, setVertex] = useState<[number, number, number]>()
    const [measure, setMeasure] = useState<T.Vector3[]>([])
    const [snapHit, setSnapHit] = useState<SnapHit>()
    const [menu, setMenu] = useState<"" | "view" | "snap" | "tools">("")
    const [explode, setExplode] = useState(0)
    const [nav, setNav] = useState<"orbit" | "pan" | "zoom">("orbit")
    const layout: Layout = s.viewLayout ?? "persp"
    const setLayout = (viewLayout: Layout) => settings.set({ viewLayout })
    const [editUi, setEditUi] = useState<EditUi>(initialEditUi)
    const editRef = useRef({ ui: editUi, set: setEditUi })
    editRef.current = { ui: editUi, set: setEditUi }
    const start = useRef<{ asset: typeof ctx.asset; ids: string[] } | undefined>(undefined)
    const latest = useRef(ctx)
    latest.current = ctx
    // The engine is created once; its callbacks must read the newest handlers, not the first render's.
    const onContext = useRef(props.onContext)
    onContext.current = props.onContext
    // Engine lives as long as the workspace; events read the latest context through a ref.
    useEffect(() => {
        const e = new ModelEngine(host.current!, axis.current, {
            pick(id, mode) {
                const c = latest.current
                if (!id) return mode === "replace" && c.select([])
                if (mode === "toggle") c.select(c.selection.includes(id) ? c.selection.filter((x) => x !== id) : [...c.selection, id])
                else if (mode === "add") c.select([...new Set([...c.selection, id])])
                else c.select([id])
            },
            boxSelect(ids, additive) {
                const c = latest.current
                c.select(additive ? [...new Set([...c.selection, ...ids])] : ids)
            },
            dragStart() {
                const c = latest.current
                start.current = { asset: P.ensureIds(c.asset), ids: c.selection.filter((id) => !P.effective(c.asset, id).locked) }
                c.begin()
            },
            drag(r: DragResult) {
                const st = start.current
                if (!st) return
                const c = latest.current
                const next =
                    r.kind === "translate"
                        ? P.translate(st.asset, st.ids, r.delta)
                        : r.kind === "rotate"
                          ? P.rotate(st.asset, st.ids, r.quaternion, r.center)
                          : P.scale(st.asset, st.ids, r.factor, r.center)
                c.change(next)
            },
            dragEnd(cancelled) {
                const c = latest.current
                if (cancelled) c.cancel()
                else c.commit()
                start.current = undefined
            },
            vertex: (p) => setVertex(p),
            measure: (pts) => setMeasure(pts),
            eyedrop(color, part) {
                const c = latest.current
                const targets = c.selection.filter((id) => {
                    const p = P.findPart(c.asset, id)
                    return p && !p.snapshot && ["box", "cone", "sphere", "cylinder", "bevel", "pipe", "link", "extrude", "lathe"].includes(p.type)
                })
                if (!targets.length) return c.notify("Picked " + color + (part ? " from " + part : "") + ". Select primitive parts to apply it.")
                c.change(P.updateParts(c.asset, targets, { color }))
                c.notify("Applied " + color + " to " + targets.length + " part(s)")
            },
            contextMenu: (ev, id) => onContext.current(ev, id),
            snapped: (hit) => setSnapHit(hit),
            editPick(picked, additive) {
                const { ui, set } = editRef.current
                if (!picked) return additive || set({ ...ui, selection: emptySelection() })
                set({ ...ui, selection: togglePick(ui.selection, picked, additive) })
            },
            editBox(sel, additive) {
                const { ui, set } = editRef.current
                if (!additive) return set({ ...ui, selection: sel })
                const edges = new Map([...ui.selection.edges, ...sel.edges].map((e) => [ekey(...e), e]))
                set({
                    ...ui,
                    selection: {
                        verts: [...new Set([...ui.selection.verts, ...sel.verts])],
                        faces: [...new Set([...ui.selection.faces, ...sel.faces])],
                        edges: [...edges.values()],
                    },
                })
            },
            meshDrag(mesh) {
                const c = latest.current
                const id = c.selection[0]
                if (id) c.change(P.updateParts(c.asset, [id], { mesh }))
            },
        })
        ctx.engine.current = e
        e.setAsset(ctx.asset, true)
        return () => {
            e.dispose()
            ctx.engine.current = null
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    const engine = ctx.engine.current
    const lastKind = useRef(ctx.asset)
    useEffect(() => {
        const e = ctx.engine.current
        if (!e) return
        e.setAsset(ctx.asset, false)
        lastKind.current = ctx.asset
        setVertex(undefined)
    }, [ctx.asset, ctx.engine])
    useEffect(() => {
        if (props.fit) ctx.engine.current?.fit()
    }, [props.fit, ctx.engine])
    useEffect(() => {
        const e = ctx.engine.current
        if (!e) return
        e.setSelectable((id) => id !== BASE && !P.effective(latest.current.asset, id).locked && !P.effective(latest.current.asset, id).hidden)
        e.setSelection(ctx.selection)
    }, [ctx.selection, ctx.asset, ctx.engine])
    useEffect(() => {
        ctx.engine.current?.setHidden(props.hidden)
    }, [props.hidden, ctx.engine])
    useEffect(() => {
        ctx.engine.current?.setView({ mode: s.viewMode, wireOverlay: s.wireOverlay, boxes: s.boxes, grid: s.grid, explode })
    }, [s.viewMode, s.wireOverlay, s.boxes, s.grid, explode, ctx.engine])
    useEffect(() => {
        ctx.engine.current?.setTool(tool, { space: s.space, snap: s.snap, pivot: s.pivot, uniform: s.uniformScale })
        ctx.engine.current?.setNavigation(nav)
    }, [tool, s.space, s.snap, s.pivot, s.uniformScale, nav, ctx.engine])
    useEffect(() => {
        ctx.engine.current?.markVertex(tool === "vertex" ? vertex : undefined)
    }, [vertex, tool, ctx.engine])
    useEffect(() => {
        if (tool !== "measure") setMeasure([])
    }, [tool])
    // Edit mode: hand the mesh of the single selected part and the element selection to the engine.
    const editId = tool === "edit" && ctx.selection.length === 1 ? ctx.selection[0] : undefined
    const editPart = editId ? P.findPart(ctx.asset, editId) : undefined
    const editMesh = editPart?.type === "mesh" ? editPart.mesh : undefined
    useEffect(() => {
        // Topology changes (undo, other edits) can leave stale indices behind: keep only valid ones.
        if (!editMesh) return
        const s = editUi.selection,
            nv = editMesh.v.length,
            nf = editMesh.f.length
        if (s.verts.some((v) => v >= nv) || s.faces.some((f) => f >= nf) || s.edges.some((e) => e[0] >= nv || e[1] >= nv))
            setEditUi({
                ...editUi,
                selection: { verts: s.verts.filter((v) => v < nv), faces: s.faces.filter((f) => f < nf), edges: s.edges.filter((e) => e[0] < nv && e[1] < nv) },
            })
    }, [editMesh, editUi])
    useEffect(() => {
        setEditUi((u) => ({ ...u, selection: emptySelection() }))
    }, [editId])
    useEffect(() => {
        ctx.engine.current?.setEdit(editId && editMesh ? { part: editId, mesh: editMesh, ...editUi } : undefined)
    }, [editId, editMesh, editUi, ctx.engine, ctx.asset])
    useEffect(() => {
        ctx.engine.current?.setLayout(layout)
    }, [layout, ctx.engine])

    const sel = ctx.selection.filter((id) => P.findPart(ctx.asset, id) && !P.effective(ctx.asset, id).locked)
    const run = (fn: () => typeof ctx.asset) => {
        try {
            ctx.change(fn())
        } catch (e) {
            ctx.notify((e as Error).message, "error")
        }
    }
    const bounds = () => ctx.engine.current!.recipeBounds()
    const align = (axisName: P.Axis, mode: "min" | "center" | "max") => run(() => P.align(ctx.asset, sel, axisName, mode, bounds()))
    const toolButton = (t: Tool, label: string, key: string, icon: React.ReactNode) => (
        <IconButton key={t} label={label} shortcut={key} icon={icon} active={tool === t} onClick={() => props.setTool(t)} />
    )
    const snap = s.snap
    const setSnap = (patch: Partial<typeof snap>) => settings.set({ snap: { ...snap, ...patch } })
    const dist = measure.length === 2 ? measure[0].distanceTo(measure[1]) : undefined
    const label = (p?: T.Vector3) => (p && engine ? engine.project(engine.toWorld(p)) : undefined)
    const mid = measure.length === 2 ? label(measure[0].clone().add(measure[1]).multiplyScalar(0.5)) : undefined
    return (
        <div className="mv">
            <div className="mv-canvas canvas" ref={host} />
            <div className="mv-tools" role="toolbar" aria-label="Tools" aria-orientation="vertical">
                {toolButton("select", "Select", "Q", <MousePointer2 />)}
                {toolButton("move", "Move", "W", <Move3d />)}
                {toolButton("rotate", "Rotate", "E", <Rotate3d />)}
                {toolButton("scale", "Scale", "R", <Scaling />)}
                <i />
                {toolButton("edit", "Edit mesh", "Tab", <PenTool />)}
                {toolButton("vertex", "Vertex", "V", <CircleDot />)}
                {toolButton("measure", "Measure", "M", <Ruler />)}
                {toolButton("eyedropper", "Material eyedropper", "I", <Pipette />)}
            </div>
            <div className="mv-bar top" role="toolbar" aria-label="View">
                <div className="mv-drop">
                    <button
                        className="mv-menu-btn"
                        aria-haspopup="menu"
                        aria-expanded={menu === "view"}
                        onClick={() => setMenu(menu === "view" ? "" : "view")}
                        title="Viewport shading and overlays"
                    >
                        <Box />
                        {VIEW_MODES.find((m) => m.value === s.viewMode)?.label}
                        <ChevronDown />
                    </button>
                    {menu === "view" && (
                        <div className="mv-pop" onMouseLeave={() => setMenu("")}>
                            <span className="mv-pop-title">Shading</span>
                            {VIEW_MODES.map((m) => (
                                <button
                                    key={m.value}
                                    className={s.viewMode === m.value ? "active" : ""}
                                    aria-label={"View mode " + m.label}
                                    onClick={() => settings.set({ viewMode: m.value })}
                                >
                                    {m.label}
                                </button>
                            ))}
                            <span className="mv-pop-title">Overlays</span>
                            <label>
                                <input type="checkbox" checked={s.wireOverlay} onChange={(e) => settings.set({ wireOverlay: e.target.checked })} /> Wireframe
                                overlay
                            </label>
                            <label>
                                <input type="checkbox" checked={s.boxes} onChange={(e) => settings.set({ boxes: e.target.checked })} /> Bounding boxes
                            </label>
                            <label>
                                <input type="checkbox" checked={s.grid} onChange={(e) => settings.set({ grid: e.target.checked })} /> Ground grid
                            </label>
                            <span className="mv-pop-title">Exploded view (display only)</span>
                            <input
                                type="range"
                                aria-label="Exploded view"
                                min={0}
                                max={1.5}
                                step={0.05}
                                value={explode}
                                onChange={(e) => setExplode(+e.target.value)}
                            />
                        </div>
                    )}
                </div>
                <i />
                {(
                    [
                        ["persp", "Persp", "Perspective view"],
                        ["front", "Front", "Orthographic front view"],
                        ["right", "Right", "Orthographic side view"],
                        ["top", "Top", "Orthographic top view"],
                    ] as const
                ).map(([v, text, title]) => (
                    <button
                        key={v}
                        className={"mv-text" + (layout === v ? " active" : "")}
                        aria-pressed={layout === v}
                        title={title}
                        onClick={() => setLayout(v)}
                    >
                        {text}
                    </button>
                ))}
                <IconButton
                    label="Quad view"
                    shortcut="Ctrl+Alt+Q"
                    icon={<LayoutGrid />}
                    active={layout === "quad"}
                    onClick={() => setLayout(layout === "quad" ? "persp" : "quad")}
                />
                <i />
                <IconButton
                    label="Wireframe"
                    icon={<Columns3 />}
                    active={s.viewMode === "wireframe"}
                    onClick={() => settings.set({ viewMode: s.viewMode === "wireframe" ? "material" : "wireframe" })}
                />
                <IconButton label="Grid" icon={<Grid3x3 />} active={s.grid} onClick={() => settings.set({ grid: !s.grid })} />
                <IconButton label="Exploded view" icon={<Expand />} active={explode > 0} onClick={() => setExplode(explode > 0 ? 0 : 0.6)} />
            </div>
            <div className="mv-bar right">
                <IconButton
                    label={props.wide ? "Exit full viewport" : "Full viewport"}
                    shortcut="Ctrl+Shift+F"
                    icon={props.wide ? <Minimize2 /> : <Maximize2 />}
                    onClick={() => props.setWide(!props.wide)}
                />
            </div>
            <div className="axis" ref={axis}>
                {["X", "Y", "Z"].map((l, i) => (
                    <button key={l} aria-label={"View along " + l} onClick={() => setLayout((["right", "top", "front"] as const)[i])}>
                        {l}
                    </button>
                ))}
            </div>
            <div className="mv-bar bottom" role="toolbar" aria-label="Transform options">
                {(["orbit", "pan", "zoom"] as const).map((n, i) => (
                    <IconButton
                        key={n}
                        label={n[0].toUpperCase() + n.slice(1)}
                        icon={[<Orbit />, <Hand />, <ZoomIn />][i]}
                        active={nav === n && tool !== "select"}
                        disabled={tool === "select"}
                        onClick={() => setNav(n)}
                    />
                ))}
                <IconButton
                    label="Frame model"
                    shortcut="F"
                    icon={<Scan />}
                    onClick={() => (ctx.selection.length ? ctx.engine.current?.focusSelection() : ctx.engine.current?.fit())}
                />
                <i />
                <Segmented
                    label="Transform space"
                    value={s.space}
                    options={[
                        { value: "world", label: "World", title: "World space" },
                        { value: "local", label: "Local", title: "Local space" },
                    ]}
                    onChange={(v) => settings.set({ space: v })}
                />
                <Segmented
                    label="Pivot"
                    value={s.pivot}
                    options={[
                        { value: "shared", label: "Shared", title: "Shared pivot (selection centre)" },
                        { value: "individual", label: "Each", title: "Individual pivots" },
                    ]}
                    onChange={(v) => settings.set({ pivot: v })}
                />
                <IconButton label="Uniform scale" icon={<Scaling />} active={s.uniformScale} onClick={() => settings.set({ uniformScale: !s.uniformScale })} />
                <i />
                <div className="mv-drop up">
                    <IconButton
                        label="Snapping"
                        shortcut="Shift+S"
                        icon={<Magnet />}
                        active={snap.enabled}
                        onClick={() => setSnap({ enabled: !snap.enabled })}
                    />
                    <button
                        className="mv-caret"
                        aria-label="Snapping options"
                        aria-expanded={menu === "snap"}
                        onClick={() => setMenu(menu === "snap" ? "" : "snap")}
                    >
                        <ChevronDown />
                    </button>
                    {menu === "snap" && (
                        <div className="mv-pop" onMouseLeave={() => setMenu("")}>
                            <span className="mv-pop-title">Snap to</span>
                            {SNAP_MODES.map((m) => (
                                <label key={m.value}>
                                    <input
                                        type="checkbox"
                                        checked={snap.modes.includes(m.value)}
                                        onChange={(e) =>
                                            setSnap({
                                                enabled: true,
                                                modes: e.target.checked ? [...snap.modes, m.value] : snap.modes.filter((x) => x !== m.value),
                                            })
                                        }
                                    />{" "}
                                    {m.label}
                                </label>
                            ))}
                            <span className="mv-pop-title">Grid (m)</span>
                            <Segmented
                                label="Grid step"
                                value={snap.grid}
                                options={GRID_STEPS.map((v) => ({ value: v, label: String(v) }))}
                                onChange={(v) => setSnap({ grid: v })}
                            />
                            <span className="mv-pop-title">Rotation (°)</span>
                            <Segmented
                                label="Rotation step"
                                value={snap.angle}
                                options={ANGLE_STEPS.map((v) => ({ value: v, label: String(v) }))}
                                onChange={(v) => setSnap({ angle: v })}
                            />
                            <span className="mv-pop-title">Scale</span>
                            <Segmented
                                label="Scale step"
                                value={snap.scale}
                                options={SCALE_STEPS.map((v) => ({ value: v, label: String(v) }))}
                                onChange={(v) => setSnap({ scale: v })}
                            />
                        </div>
                    )}
                </div>
                <i />
                <div className="mv-drop up">
                    <button
                        className="mv-menu-btn"
                        aria-haspopup="menu"
                        aria-expanded={menu === "tools"}
                        disabled={!sel.length}
                        onClick={() => setMenu(menu === "tools" ? "" : "tools")}
                        title="Align, distribute and pivot tools"
                    >
                        <AlignCenterHorizontal />
                        Arrange
                        <ChevronDown />
                    </button>
                    {menu === "tools" && (
                        <div className="mv-pop grid" onMouseLeave={() => setMenu("")}>
                            <span className="mv-pop-title">Align ({sel.length})</span>
                            <div className="mv-pop-row">
                                <IconButton label="Align left" icon={<AlignStartVertical />} disabled={sel.length < 2} onClick={() => align("x", "min")} />
                                <IconButton
                                    label="Align center"
                                    icon={<AlignCenterVertical />}
                                    disabled={sel.length < 2}
                                    onClick={() => align("x", "center")}
                                />
                                <IconButton label="Align right" icon={<AlignEndVertical />} disabled={sel.length < 2} onClick={() => align("x", "max")} />
                                <IconButton label="Align top" icon={<AlignStartHorizontal />} disabled={sel.length < 2} onClick={() => align("y", "max")} />
                                <IconButton
                                    label="Align middle"
                                    icon={<AlignCenterHorizontal />}
                                    disabled={sel.length < 2}
                                    onClick={() => align("y", "center")}
                                />
                                <IconButton label="Align bottom" icon={<AlignEndHorizontal />} disabled={sel.length < 2} onClick={() => align("y", "min")} />
                            </div>
                            <span className="mv-pop-title">Distribute evenly</span>
                            <div className="mv-pop-row">
                                {(["x", "y", "z"] as const).map((k) => (
                                    <button key={k} disabled={sel.length < 3} onClick={() => run(() => P.distribute(ctx.asset, sel, k, bounds()))}>
                                        {k.toUpperCase()}
                                    </button>
                                ))}
                            </div>
                            <span className="mv-pop-title">Placement</span>
                            <button onClick={() => run(() => P.dropToGround(ctx.asset, sel, bounds()))}>
                                <ArrowDownToLine /> Drop to ground
                            </button>
                            <button
                                disabled={sel.length !== 1}
                                onClick={() => {
                                    const b = bounds().get(sel[0])
                                    if (b) run(() => P.setPivot(ctx.asset, sel[0], b.getCenter(new T.Vector3())))
                                }}
                            >
                                <Crosshair /> Center pivot
                            </button>
                            <button
                                disabled={sel.length < 2}
                                title="Moves the pivot of the first selected part to the centre of the whole selection"
                                onClick={() => {
                                    const u = new T.Box3()
                                    for (const id of sel) if (bounds().get(id)) u.union(bounds().get(id)!)
                                    run(() => P.setPivot(ctx.asset, sel[0], u.getCenter(new T.Vector3())))
                                }}
                            >
                                <LocateFixed /> Set pivot to selection
                            </button>
                        </div>
                    )}
                </div>
                <IconButton
                    label="Save PNG"
                    icon={<Camera />}
                    onClick={() => {
                        const url = ctx.engine.current?.screenshot()
                        if (url) {
                            const a = document.createElement("a")
                            a.href = url
                            a.download = ctx.asset.name + ".png"
                            a.click()
                        }
                    }}
                />
            </div>
            {layout === "quad" && (
                <div className="mv-quad" aria-hidden>
                    <span style={{ left: 56, top: 48 }}>Top · Ortho</span>
                    <span style={{ left: "calc(50% + 8px)", top: 48 }}>Perspective</span>
                    <span style={{ left: 56, top: "calc(50% + 8px)" }}>Front · Ortho</span>
                    <span style={{ left: "calc(50% + 8px)", top: "calc(50% + 8px)" }}>Right · Ortho</span>
                </div>
            )}
            {layout !== "persp" && layout !== "quad" && (
                <div className="mv-quad" aria-hidden>
                    <span style={{ left: 56, top: 48 }}>{layout[0].toUpperCase() + layout.slice(1)} · Ortho</span>
                </div>
            )}
            {tool === "edit" && <EditPanel ctx={ctx} ui={editUi} setUi={setEditUi} exit={() => props.setTool("select")} />}
            {tool === "vertex" && (
                <div className="vertex mv-panel">
                    {vertex ? (
                        <form
                            key={vertex.join()}
                            onSubmit={(e) => {
                                e.preventDefault()
                                const to = Array.from(new FormData(e.currentTarget).values()).map(Number) as [number, number, number]
                                ctx.change({ ...ctx.asset, edits: [...(ctx.asset.edits ?? []), { from: vertex, to }] })
                            }}
                        >
                            {vertex.map((v, i) => (
                                <input
                                    key={i}
                                    name={"XYZ"[i]}
                                    aria-label={"Vertex " + "XYZ"[i]}
                                    required
                                    type="number"
                                    step="any"
                                    min="-500"
                                    max="500"
                                    defaultValue={v}
                                    onKeyDown={(e) => e.stopPropagation()}
                                />
                            ))}
                            <button className="primary" disabled={(ctx.asset.edits?.length ?? 0) >= 256}>
                                Move
                            </button>
                        </form>
                    ) : (
                        "Click a face near a vertex"
                    )}
                    {ctx.asset.edits?.length ? <button onClick={() => ctx.change({ ...ctx.asset, edits: [] })}>Reset</button> : null}
                </div>
            )}
            {tool === "measure" && (
                <div className="mv-panel">
                    {dist !== undefined ? (
                        <>
                            <code>{dist.toFixed(3)} m</code>
                            <small>
                                Δ{" "}
                                {measure[1]
                                    .clone()
                                    .sub(measure[0])
                                    .toArray()
                                    .map((v) => Math.abs(v).toFixed(3))
                                    .join(" / ")}
                            </small>
                        </>
                    ) : (
                        "Click two points (vertices snap)"
                    )}
                </div>
            )}
            {mid?.visible && dist !== undefined && (
                <div className="mv-label" style={{ left: mid.x, top: mid.y }}>
                    {dist.toFixed(3)} m
                </div>
            )}
            {snapHit && <div className="mv-snap">Snap · {snapHit.mode}</div>}
            {explode > 0 && (
                <div className="mv-panel right">
                    <NumberField label="Explode" value={explode} min={0} max={1.5} step={0.05} onChange={setExplode} reset={0} />
                </div>
            )}
        </div>
    )
}
