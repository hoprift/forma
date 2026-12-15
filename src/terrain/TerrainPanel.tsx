import { PRESET_DEFS } from "./generate"
import { ROAD_DEFAULTS } from "./roads"
/**
 * Terrain mode of the World workspace (T): tabs Sculpt, Paint, Generate, Layers, Roads, Foliage, Water, Biomes,
 * Settings, plus the minimap, the coordinate/height readout and the performance overlay (rendered by the workspace).
 *
 * Every edit goes through the same functions as the terrain_* ops (runTerrainEdit / Stroke), so the editor and
 * MCP/CLI produce identical documents. A brush stroke is one undo step; generator heights are computed in a Web
 * Worker before composing. Viewport: left drag paints in brush tabs (right drag orbits, middle pans), clicks add
 * points in point tools (Enter or double click finishes, Backspace removes the last point, Esc cancels).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Camera, Copy, Dice5, Eye, EyeOff, FileDown, FileUp, Lock, LockOpen, Merge, MoveDown, MoveUp, Plus, RotateCcw, Ruler, Trash, Wand2 } from "lucide-react"
import type { Entry } from "../../catalog"
import { Check, IB, Num, Row, Section, Select } from "../worlds/controls"
import { parseWorld, type Vec3, type World } from "../worlds/schema"
import type { Hover, WorldView } from "../worlds/view"
import { BRUSH_SHAPES, BRUSH_TOOLS, DEFAULT_BRUSH, FALLOFFS, Stroke, type BrushSettings, type BrushTool } from "./brush"
import { foliageCounts, importHeightmapEdit, runTerrainEditAsync, settle } from "./edits"
import { readTexture } from "./textures"
import { blobHash } from "./tiles"
import { editorStore, loadPresets, primeGenerators } from "./client"
import { BUILTIN_BIOMES } from "./foliage"
import { renderMap, exportHeightmap, exportSplats } from "./maps"
import { OVERLAYS, type TerrainView } from "./scene"
import { LAYER_KINDS, PRESETS, ROAD_KINDS, SHAPE_KINDS, SIZE_PRESETS, STAMPS, defaultCell, type Layer, type Terrain } from "./schema"

export const TERRAIN_TABS = ["sculpt", "paint", "generate", "layers", "roads", "foliage", "water", "biomes", "settings"] as const
export type TerrainTab = (typeof TERRAIN_TABS)[number]
type Mods = { shift: boolean; ctrl: boolean; alt: boolean }
export type TerrainHandlers = {
    stroke?(phase: "start" | "move" | "end", p: Vec3 | undefined, mods: Mods): void
    point?(p: Vec3, mods: Mods & { double: boolean }): void
    wheel?(dir: number, shift: boolean): void
    key?(e: KeyboardEvent): boolean
}
type PointTool = { kind: "road" | "lake" | "river" | "flatten" | "ramp" | "region" | "measure" | "stamp" | "rampBrush"; pts: Vec3[] }
const SCULPT_TOOLS = BRUSH_TOOLS.filter((t) => t !== "paint" && t !== "pick")
const GEN_KEYS = ["seed", "relief", "base", "scale", "octaves", "persistence", "ridged", "warp", "island", "valley", "curve"] as const
const r1 = (v: number) => Math.round(v * 10) / 10
const dist = (a: Vec3, b: Vec3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])

export function TerrainPanel(p: {
    world: World
    view: WorldView | null
    ready: boolean
    commit(w: World): void
    notify(m: string, kind?: "info" | "error"): void
    entries: Entry[]
    download(data: Blob, name: string): void
    handlers: { current: TerrainHandlers }
    hover?: Hover
    tvView: TerrainView
    setTvView(v: TerrainView): void
    perf: boolean
    setPerf(v: boolean): void
}) {
    const { world, view, notify } = p
    const t = world.terrain
    const [tab, setTab] = useState<TerrainTab>(t ? "sculpt" : "generate")
    const [brush, setBrush] = useState<BrushSettings>({ ...DEFAULT_BRUSH })
    const [paintBrush, setPaintBrush] = useState<BrushSettings>({ ...DEFAULT_BRUSH, tool: "paint", material: "dirt", strength: 0.7, radius: 6 })
    const [layerId, setLayerId] = useState<string>()
    const [points, setPoints] = useState<PointTool>()
    const [busy, setBusy] = useState(false)
    const [presets, setPresets] = useState<{ terrain: string[]; biomes: string[] }>({ terrain: [], biomes: [] })
    const stroke = useRef<{ s?: Stroke; foliage?: [number, number][]; start?: Vec3; tool: BrushTool }>(undefined)
    const st = view?.terrain.state
    async function setTexture(id: string, file?: File) {
        if (!t) return
        try {
            let texture: string | undefined
            if (file) {
                const bytes = new Uint8Array(await file.arrayBuffer())
                readTexture(bytes).dispose()
                texture = blobHash(bytes)
                editorStore.putBytes(texture, bytes)
            }
            p.commit({ ...world, terrain: { ...t, style: file ? "smooth" : t.style, materials: t.materials.map((m) => (m.id === id ? { ...m, texture } : m)) } })
        } catch (e) {
            notify(String(e), "error")
        }
    }

    useEffect(() => {
        loadPresets()
            .then(setPresets)
            .catch(() => undefined)
    }, [])
    useEffect(() => {
        if (!t && tab !== "generate" && tab !== "settings") setTab("generate")
    }, [t, tab])

    // ---------- Edits ----------
    /** Run a terrain op on the current document (same code path as MCP/CLI). */
    const run = useCallback(
        async (op: string, args: Record<string, unknown>, quiet = false) => {
            if (!view) return undefined
            if (t && !p.ready) return notify("Terrain data is still loading", "error")
            setBusy(true)
            try {
                const r = await runTerrainEditAsync(world, op, args, view.terrain.state, primeGenerators)
                if (!r.same) p.commit(r.world)
                if (r.notes.length) notify(r.notes.slice(0, 2).join(" · "))
                else if (!quiet && "changed" in r.info && r.info.changed)
                    notify(
                        op.replace("terrain_", "") +
                            ": " +
                            (r.info.changed === "all" ? "whole terrain" : (r.info.changed as unknown[]).length + " area(s)") +
                            (r.info.grounded ? " · " + r.info.grounded + " objects grounded" : "")
                    )
                return r
            } catch (e) {
                notify(String((e as Error).message), "error")
                return undefined
            } finally {
                setBusy(false)
            }
        },
        [view, world, t, p, notify]
    )
    /** Commit a world produced by a stroke: compose, settle linked objects, one undo step. */
    const commitStroke = useCallback(
        (w: World) => {
            if (!st) return
            const next = parseWorld(w)
            st.update(next)
            p.commit(settle(next, st).world)
        },
        [st, p]
    )

    // ---------- Viewport interaction ----------
    const brushTab = tab === "sculpt" || tab === "paint" || (tab === "foliage" && !!layerId)
    const activeBrush = tab === "paint" ? paintBrush : brush
    const setActiveBrush = (b: BrushSettings) => (tab === "paint" ? setPaintBrush(b) : setBrush(b))
    const mode = !t || !p.ready ? "off" : points ? "points" : brushTab && !(tab === "sculpt" && brush.tool === "ramp") ? "brush" : tab === "sculpt" && brush.tool === "ramp" ? "points" : "off"
    useEffect(() => {
        view?.setTerrainMode(mode, { radius: activeBrush.radius, hardness: activeBrush.hardness })
    }, [view, mode, activeBrush.radius, activeBrush.hardness])
    useEffect(() => () => view?.setTerrainMode("off"), [view])
    useEffect(() => {
        if (!points) return view?.setMeasure([], "path")
        view?.setMeasure(points.pts, points.kind === "measure" ? "measure" : "path")
    }, [view, points])
    useEffect(() => () => (view?.setMeasure([], "path"), view?.setMeasure([], "measure")), [view])

    const finishPoints = useCallback(
        async (pt: PointTool) => {
            const xz = pt.pts.map((q) => [r1(q[0]), r1(q[2])] as [number, number])
            setPoints(undefined)
            if (pt.kind === "road" && xz.length >= 2)
                await run("terrain_road", { action: "add", kind: roadKind, points: xz, width: roadWidth, edges: roadEdges.length ? roadEdges : undefined, connect: true })
            else if (pt.kind === "river" && xz.length >= 2) await run("terrain_water", { river: { points: xz, width: roadWidth } })
            else if (pt.kind === "lake" && xz.length >= 3) await run("terrain_water", { body: { points: xz, kind: lakeKind } })
            else if (pt.kind === "region" && xz.length >= 2)
                await run("terrain_region", { action: "set", min: [Math.min(xz[0][0], xz[1][0]), Math.min(xz[0][1], xz[1][1])], max: [Math.max(xz[0][0], xz[1][0]), Math.max(xz[0][1], xz[1][1])] })
            else if (pt.kind === "ramp" && xz.length >= 2) await run("terrain_flatten", { kind: "ramp", at: xz[0], to: xz[1], width: shapeSize[0], blend: shapeBlend })
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [run]
    )
    const [roadKind, setRoadKind] = useState<(typeof ROAD_KINDS)[number]>("asphalt")
    const [roadWidth, setRoadWidth] = useState(6)
    const [roadEdges, setRoadEdges] = useState<("curb" | "guardrail" | "fence")[]>([])
    const [lakeKind, setLakeKind] = useState<"lake" | "pond">("lake")
    const [shapeKind, setShapeKind] = useState<(typeof SHAPE_KINDS)[number]>("flatten")
    const [shapeSize, setShapeSize] = useState<[number, number]>([24, 18])
    const [shapeBlend, setShapeBlend] = useState(5)
    const [shapeHeight, setShapeHeight] = useState<number | undefined>(undefined)
    const [stampKind, setStampKind] = useState<(typeof STAMPS)[number]>("hill")
    const [stampRadius, setStampRadius] = useState(40)
    const [stampHeight, setStampHeight] = useState(20)

    p.handlers.current = {
        wheel: (dir, shift) => {
            const b = activeBrush
            if (shift) setActiveBrush({ ...b, strength: Math.min(1, Math.max(0.02, r1((b.strength - dir * 0.05) * 100) / 100)) })
            else setActiveBrush({ ...b, radius: Math.min(500, Math.max(0.5, r1(b.radius * (dir > 0 ? 1 / 1.12 : 1.12)))) })
        },
        stroke: (phase, pt, mods) => {
            if (!st || !view) return
            try {
                if (phase === "start" && pt) {
                    if (tab === "foliage") {
                        stroke.current = { foliage: [[pt[0], pt[2]]], tool: "paint", start: pt }
                        return
                    }
                    const b = tab === "paint" ? paintBrush : brush
                    const tool: BrushTool = mods.alt ? (tab === "paint" ? "pick" : "sample") : b.tool
                    const s = new Stroke(
                        st,
                        world,
                        { ...b, tool, invert: mods.shift ? !b.invert : b.invert, seed: (b.seed ?? 7) + Math.floor(Math.random() * 1e5) },
                        tool === "sample" || tool === "pick" ? undefined : tab === "paint" ? layerIdOf(t!, "paint", layerId) : layerIdOf(t!, "sculpt", layerId)
                    )
                    stroke.current = { s, tool, start: pt }
                    const r = s.moveTo(pt[0], pt[2])
                    if (r) view.terrain.patched(r)
                } else if (phase === "move" && pt && stroke.current) {
                    const c = stroke.current
                    if (c.foliage) {
                        const last = c.foliage[c.foliage.length - 1]
                        if (Math.hypot(pt[0] - last[0], pt[2] - last[1]) > brush.radius * 0.6) c.foliage.push([pt[0], pt[2]])
                        return
                    }
                    if (c.tool === "sample" || c.tool === "pick") return
                    const r = c.s!.moveTo(pt[0], pt[2])
                    if (r) (view.terrain.patched(r), view.invalidate())
                } else if (phase === "end" && stroke.current) {
                    const c = stroke.current
                    stroke.current = undefined
                    if (c.foliage) {
                        void paintFoliage(c.foliage, mods.shift)
                        return
                    }
                    const s = c.s!
                    if (c.tool === "sample" && typeof s.sampled === "number") {
                        setBrush({ ...brush, height: r1(s.sampled) })
                        notify("Sampled height " + r1(s.sampled) + " m")
                        return
                    }
                    if (c.tool === "pick" && typeof s.sampled === "string") {
                        setPaintBrush({ ...paintBrush, material: s.sampled })
                        notify("Picked material " + s.sampled)
                        return
                    }
                    const res = s.end()
                    if (res.world !== world) commitStroke(res.world)
                }
            } catch (e) {
                stroke.current = undefined
                notify(String((e as Error).message), "error")
                st.update(world)
                view.terrain.setWorld(world, { entries: p.entries, approved: () => undefined })
            }
        },
        point: (pt, mods) => {
            if (tab === "sculpt" && brush.tool === "ramp" && !points) {
                const c = stroke.current
                if (!c?.start) return ((stroke.current = { tool: "ramp", start: pt }), notify("Ramp: click the end point"))
                stroke.current = undefined
                try {
                    const s = new Stroke(st!, world, brush, layerIdOf(t!, "sculpt", layerId))
                    const r = s.ramp([c.start[0], c.start[2]], [pt[0], pt[2]], brush.height, undefined)
                    if (r) view?.terrain.patched(r)
                    const res = s.end()
                    if (res.world !== world) commitStroke(res.world)
                } catch (e) {
                    notify(String((e as Error).message), "error")
                }
                return
            }
            if (!points) return
            if (points.kind === "flatten") {
                setPoints(undefined)
                void run("terrain_flatten", { kind: shapeKind, at: [r1(pt[0]), r1(pt[2])], size: shapeSize, blend: shapeBlend, height: shapeHeight })
                return
            }
            if (points.kind === "stamp") {
                if (!mods.shift) setPoints(undefined)
                void run("terrain_stamp", { stamp: stampKind, at: [r1(pt[0]), r1(pt[2])], radius: stampRadius, height: stampHeight, yaw: brush.rotation })
                return
            }
            const next = { ...points, pts: mods.double ? points.pts : [...points.pts, pt] }
            const need = points.kind === "region" || points.kind === "ramp" ? 2 : 0
            if (mods.double || (need && next.pts.length >= need)) void finishPoints(next)
            else setPoints(next)
        },
        key: (e) => {
            const k = e.key
            if (points) {
                if (k === "Enter") return (void finishPoints(points), true)
                if (k === "Escape") return (setPoints(undefined), true)
                if (k === "Backspace") return (setPoints({ ...points, pts: points.pts.slice(0, -1) }), true)
            }
            if (k === "[" || k === "]") return (p.handlers.current.wheel?.(k === "[" ? 1 : -1, false), true)
            if (k === "{" || k === "}") return (p.handlers.current.wheel?.(k === "{" ? 1 : -1, true), true)
            if (tab === "sculpt" && /^[1-9]$/.test(k)) return (setBrush({ ...brush, tool: SCULPT_TOOLS[Number(k) - 1] }), true)
            return false
        },
    }

    const paintFoliage = async (pts: [number, number][], erase: boolean) => {
        if (!layerId || !view) return
        let w = world
        try {
            for (const q of pts) {
                const r = await runTerrainEditAsync(
                    w,
                    "terrain_scatter",
                    { action: erase ? "erase" : "paint", layer: layerId, at: [r1(q[0]), r1(q[1])], radius: brush.radius },
                    view.terrain.state,
                    primeGenerators
                )
                w = r.world
            }
            if (w !== world) p.commit(w)
        } catch (e) {
            notify(String((e as Error).message), "error")
        }
    }

    // ---------- Tabs ----------
    const tabs = (
        <div className="sb-tabs tr-tabs" role="tablist">
            {TERRAIN_TABS.map((x) => (
                <button
                    key={x}
                    type="button"
                    role="tab"
                    aria-selected={tab === x}
                    className={tab === x ? "on" : ""}
                    disabled={!t && x !== "generate" && x !== "settings"}
                    onClick={() => (setTab(x), setPoints(undefined))}
                    title={x}
                >
                    {x[0].toUpperCase() + x.slice(1)}
                </button>
            ))}
        </div>
    )
    const pointHint = points && (
        <p className="tr-hint">
            {points.kind === "flatten" || points.kind === "stamp"
                ? "Click on the terrain to place" + (points.kind === "stamp" ? " (Shift: keep placing)" : "")
                : points.kind === "region" || points.kind === "ramp"
                  ? "Click two points"
                  : "Click points · Enter or double click finishes · Backspace removes the last · Esc cancels"}{" "}
            ({points.pts.length})
            <button type="button" className="sc-btn" onClick={() => setPoints(undefined)}>
                Cancel
            </button>
            {!["flatten", "stamp", "region", "ramp"].includes(points.kind) && (
                <button type="button" className="sc-btn is-primary" disabled={points.pts.length < 2} onClick={() => void finishPoints(points)}>
                    Finish
                </button>
            )}
        </p>
    )
    return (
        <div className="tr-panel">
            {tabs}
            {!p.ready && t && <p className="sc-hint">Loading terrain data…</p>}
            {pointHint}
            <div className="tr-body">
                {tab === "sculpt" && t && (
                    <>
                        <div className="tr-tools">
                            {SCULPT_TOOLS.map((x, k) => (
                                <button
                                    key={x}
                                    type="button"
                                    className={"tr-tool" + (brush.tool === x ? " on" : "")}
                                    title={x + (k < 9 ? " (" + (k + 1) + ")" : "")}
                                    onClick={() => setBrush({ ...brush, tool: x })}
                                >
                                    {x}
                                </button>
                            ))}
                        </div>
                        <BrushControls b={brush} set={setBrush} />
                        {(brush.tool === "flatten" || brush.tool === "set" || brush.tool === "plateau" || brush.tool === "ramp") && (
                            <Row label="Height">
                                <Num value={brush.height ?? 0} step={0.5} onChange={(height) => setBrush({ ...brush, height })} title="Target height (Alt+click samples)" />
                                <button type="button" className="sc-btn" onClick={() => setBrush({ ...brush, height: undefined })}>
                                    Auto
                                </button>
                            </Row>
                        )}
                        {brush.tool === "terrace" && (
                            <Row label="Step">
                                <Num value={brush.step ?? 3} min={0.1} step={0.5} onChange={(step) => setBrush({ ...brush, step })} />
                            </Row>
                        )}
                        {brush.tool === "stamp" && (
                            <Row label="Stamp">
                                <Select value={brush.stamp ?? "hill"} options={STAMPS} onChange={(stamp) => setBrush({ ...brush, stamp })} />
                            </Row>
                        )}
                        <Row label="Layer">
                            <Select value={layerIdOf(t, "sculpt", layerId) ?? ""} options={t.layers.filter((l) => l.kind === "sculpt").map((l) => l.id)} onChange={setLayerId} />
                        </Row>
                        <p className="tr-hint">Shift inverts · Alt+click samples height · [ ] radius · {"{ }"} strength · Ctrl+wheel radius · right drag orbits</p>
                        <Section title="Shapes (non-destructive)">
                            <Row label="Area">
                                <Select value={shapeKind} options={SHAPE_KINDS.filter((k) => k !== "stamp" && k !== "ramp")} onChange={setShapeKind} />
                                <Num label="W" value={shapeSize[0]} min={1} onChange={(v) => setShapeSize([v, shapeSize[1]])} />
                                <Num label="D" value={shapeSize[1]} min={1} onChange={(v) => setShapeSize([shapeSize[0], v])} />
                            </Row>
                            <Row label="Blend / h">
                                <Num value={shapeBlend} min={0} onChange={setShapeBlend} />
                                <Num label="h" value={shapeHeight ?? NaN} onChange={(v) => setShapeHeight(Number.isFinite(v) ? v : undefined)} title="Empty = median ground height" />
                            </Row>
                            <div className="sc-actions">
                                <button type="button" className="sc-btn" onClick={() => setPoints({ kind: "flatten", pts: [] })}>
                                    Place {shapeKind}
                                </button>
                                <button type="button" className="sc-btn" onClick={() => setPoints({ kind: "ramp", pts: [] })}>
                                    Ramp (2 points)
                                </button>
                            </div>
                            <Row label="Landform">
                                <Select value={stampKind} options={STAMPS} onChange={setStampKind} />
                                <Num label="r" value={stampRadius} min={1} onChange={setStampRadius} />
                                <Num label="h" value={stampHeight} onChange={setStampHeight} />
                            </Row>
                            <div className="sc-actions">
                                <button type="button" className="sc-btn" onClick={() => setPoints({ kind: "stamp", pts: [] })}>
                                    Place {stampKind}
                                </button>
                            </div>
                            <ShapeList t={t} run={run} focus={(x, z, r) => view?.focus(x, z, r)} />
                        </Section>
                    </>
                )}
                {tab === "paint" && t && (
                    <>
                        <div className="tr-swatches">
                            {t.materials.map((m) => (
                                <button
                                    key={m.id}
                                    type="button"
                                    className={"tr-swatch" + (paintBrush.material === m.id ? " on" : "")}
                                    title={m.name ?? m.id}
                                    onClick={() => setPaintBrush({ ...paintBrush, material: m.id })}
                                >
                                    <span style={{ background: m.color }} />
                                    {m.name ?? m.id}
                                </button>
                            ))}
                        </div>
                        <BrushControls b={paintBrush} set={setPaintBrush} />
                        <Row label="Layer">
                            <Select value={layerIdOf(t, "paint", layerId) ?? ""} options={t.layers.filter((l) => l.kind === "paint").map((l) => l.id)} onChange={setLayerId} />
                        </Row>
                        <p className="tr-hint">Shift erases paint · Alt+click picks the material under the cursor</p>
                        <Section title="Palette">
                            <p className="tr-hint">Up to four PNGs · 1024 px · Smooth mode · tile size in metres</p>
                            {t.materials.map((m) => (
                                <div key={m.id} className="tr-slot">
                                    <label className="sc-btn tr-file" title="Import PNG texture">
                                        <FileUp size={12} />
                                        <input
                                            aria-label={"Texture " + m.id}
                                            type="file"
                                            accept="image/png"
                                            onChange={(e) => {
                                                const file = e.target.files?.[0]
                                                if (file) void setTexture(m.id, file)
                                                e.target.value = ""
                                            }}
                                        />
                                    </label>
                                    {m.texture && <IB icon={<Trash size={12} />} label={"Remove texture " + m.id} onClick={() => void setTexture(m.id)} />}

                                    <input
                                        type="color"
                                        value={m.color}
                                        onChange={(e) => void run("terrain_paint", { slot: { id: m.id, color: e.target.value } }, true)}
                                        aria-label={"Colour of " + m.id}
                                    />
                                    <span>{m.name ?? m.id}</span>
                                    <Num label="tile" value={m.scale} min={0.1} onChange={(scale) => void run("terrain_paint", { slot: { id: m.id, scale } }, true)} title="Texture tiling (m)" />
                                </div>
                            ))}
                        </Section>
                        <AutoRules t={t} run={run} />
                    </>
                )}
                {tab === "generate" && <GeneratePanel t={t} run={run} busy={busy} presets={presets} setPresets={setPresets} />}
                {tab === "layers" && t && <LayersPanel t={t} run={run} selected={layerId} select={setLayerId} />}
                {tab === "roads" && t && (
                    <>
                        <Row label="Kind">
                            <Select value={roadKind} options={ROAD_KINDS.filter((k) => k !== "river")} onChange={setRoadKind} />
                        </Row>
                        <Row label="Width">
                            <Num value={roadWidth} min={0.5} step={0.5} onChange={setRoadWidth} />
                        </Row>
                        <Row label="Edges">
                            {(["curb", "guardrail", "fence"] as const).map((x) => (
                                <Check key={x} label={x} value={roadEdges.includes(x)} onChange={(on) => setRoadEdges(on ? [...roadEdges, x] : roadEdges.filter((y) => y !== x))} />
                            ))}
                        </Row>
                        <div className="sc-actions">
                            <button type="button" className="sc-btn is-primary" onClick={() => setPoints({ kind: "road", pts: [] })}>
                                <Plus size={13} /> Draw {roadKind}
                            </button>
                        </div>
                        <RoadList t={t} run={run} entries={p.entries} focus={(x, z, r) => view?.focus(x, z, r)} />
                    </>
                )}
                {tab === "foliage" && t && <FoliagePanel t={t} world={world} st={st} run={run} entries={p.entries} selected={layerId} select={setLayerId} brush={brush} setBrush={setBrush} />}
                {tab === "water" && t && (
                    <>
                        <Row label="Sea">
                            <Check label="On" value={t.water.sea.enabled} onChange={(on) => void run("terrain_water", { sea: on ? t.water.sea.level : false })} />
                            <Num label="level" value={t.water.sea.level} step={0.5} onChange={(v) => void run("terrain_water", { sea: v })} />
                        </Row>
                        <Row label="Colours">
                            <input type="color" value={t.water.shallow} onChange={(e) => void run("terrain_water", { style: { shallow: e.target.value } }, true)} aria-label="Shallow water colour" />
                            <input type="color" value={t.water.deep} onChange={(e) => void run("terrain_water", { style: { deep: e.target.value } }, true)} aria-label="Deep water colour" />
                        </Row>
                        <Row label="Waves / opac.">
                            <Num value={t.water.waves} min={0} max={2} step={0.05} onChange={(waves) => void run("terrain_water", { style: { waves } }, true)} />
                            <Num value={t.water.opacity} min={0.1} max={1} step={0.05} onChange={(opacity) => void run("terrain_water", { style: { opacity } }, true)} />
                        </Row>
                        <Row label="Style">
                            <Select value={t.water.style} options={["lowpoly", "smooth"] as const} onChange={(style) => void run("terrain_water", { style: { style } }, true)} />
                            <Check label="Reflect" value={t.water.reflect} onChange={(reflect) => void run("terrain_water", { style: { reflect } }, true)} />
                        </Row>
                        <div className="sc-actions">
                            <Select value={lakeKind} options={["lake", "pond"] as const} onChange={setLakeKind} />
                            <button type="button" className="sc-btn" onClick={() => setPoints({ kind: "lake", pts: [] })}>
                                Draw {lakeKind}
                            </button>
                            <button type="button" className="sc-btn" onClick={() => setPoints({ kind: "river", pts: [] })}>
                                Draw river
                            </button>
                        </div>
                        <Section title={"Bodies (" + t.water.bodies.length + ")"}>
                            {t.water.bodies.map((b) => (
                                <div key={b.id} className="tr-row">
                                    <button type="button" className="tr-link" onClick={() => view?.focus(b.points[0][0], b.points[0][1], 60)}>
                                        {b.id} · {b.kind} · {r1(b.level ?? 0)} m
                                    </button>
                                    <IB icon={<Trash size={12} />} label={"Remove " + b.id} danger onClick={() => void run("terrain_water", { remove: b.id })} />
                                </div>
                            ))}
                        </Section>
                    </>
                )}
                {tab === "biomes" && t && <BiomesPanel t={t} run={run} presets={presets} setPresets={setPresets} />}
                {tab === "settings" && (
                    <SettingsPanel
                        t={t}
                        world={world}
                        view={view}
                        st={st}
                        run={run}
                        commit={p.commit}
                        notify={notify}
                        download={p.download}
                        tv={p.tvView}
                        setTv={p.setTvView}
                        perf={p.perf}
                        setPerf={p.setPerf}
                        measure={() => setPoints({ kind: "measure", pts: [] })}
                        region={() => setPoints({ kind: "region", pts: [] })}
                    />
                )}
            </div>
            {points?.kind === "measure" && points.pts.length > 1 && <MeasureReadout pts={points.pts} />}
        </div>
    )
}

function layerIdOf(t: Terrain, kind: Layer["kind"], wanted?: string) {
    const l = wanted ? t.layers.find((x) => x.id === wanted && x.kind === kind) : undefined
    return (l ?? [...t.layers].reverse().find((x) => x.kind === kind))?.id
}

function BrushControls({ b, set }: { b: BrushSettings; set(b: BrushSettings): void }) {
    return (
        <>
            <Row label="Radius">
                <input className="tr-slider" type="range" min={0.5} max={200} step={0.5} value={b.radius} onChange={(e) => set({ ...b, radius: Number(e.target.value) })} aria-label="Radius" />
                <Num value={b.radius} min={0.5} max={2000} step={0.5} onChange={(radius) => set({ ...b, radius })} />
            </Row>
            <Row label="Strength">
                <input className="tr-slider" type="range" min={0.02} max={1} step={0.01} value={b.strength} onChange={(e) => set({ ...b, strength: Number(e.target.value) })} aria-label="Strength" />
                <Num value={b.strength} min={0} max={1} step={0.05} onChange={(strength) => set({ ...b, strength })} />
            </Row>
            <Row label="Hardness">
                <input className="tr-slider" type="range" min={0} max={0.95} step={0.05} value={b.hardness} onChange={(e) => set({ ...b, hardness: Number(e.target.value) })} aria-label="Hardness" />
                <Num value={b.hardness} min={0} max={1} step={0.05} onChange={(hardness) => set({ ...b, hardness })} />
            </Row>
            <Row label="Falloff">
                <Select value={b.falloff} options={FALLOFFS} onChange={(falloff) => set({ ...b, falloff })} />
                <Select value={b.shape} options={b.alpha ? BRUSH_SHAPES : BRUSH_SHAPES.filter((s) => s !== "custom")} onChange={(shape) => set({ ...b, shape })} />
            </Row>
            <Row label="Brush mask">
                <label className="sc-btn tr-file">
                    Import mask
                    <input
                        type="file"
                        accept="image/png,image/jpeg"
                        aria-label="Import brush mask"
                        onChange={async (e) => {
                            const file = e.target.files?.[0]
                            e.target.value = ""
                            if (!file) return
                            try {
                                const bitmap = await createImageBitmap(file)
                                const size = 64
                                const canvas = document.createElement("canvas")
                                canvas.width = canvas.height = size
                                const ctx = canvas.getContext("2d")!
                                ctx.drawImage(bitmap, 0, 0, size, size)
                                bitmap.close()
                                const rgba = ctx.getImageData(0, 0, size, size).data
                                const data = Float32Array.from({ length: size * size }, (_, i) => ((rgba[4 * i] + rgba[4 * i + 1] + rgba[4 * i + 2]) * rgba[4 * i + 3]) / (3 * 255 * 255))
                                set({ ...b, shape: "custom", alpha: { size, data } })
                            } catch {
                                window.alert("Could not read the brush mask. Use PNG or JPEG.")
                            }
                        }}
                    />
                </label>
            </Row>
            <Row label="Rot / space">
                <Num label="°" value={(b.rotation * 180) / Math.PI} step={5} onChange={(v) => set({ ...b, rotation: (v * Math.PI) / 180 })} />
                <Num label="sp" value={b.spacing} min={0.02} max={2} step={0.05} onChange={(spacing) => set({ ...b, spacing })} />
                <Num label="var" value={b.jitter} min={0} max={1} step={0.05} onChange={(jitter) => set({ ...b, jitter })} title="Random variation of position and strength" />
            </Row>
            <Row label="Height lim.">
                <Check label="" value={!!b.heightLimit} onChange={(on) => set({ ...b, heightLimit: on ? [-10, 50] : undefined })} title="Only affect heights in this range" />
                {b.heightLimit && (
                    <>
                        <Num value={b.heightLimit[0]} onChange={(v) => set({ ...b, heightLimit: [v, b.heightLimit![1]] })} />
                        <Num value={b.heightLimit[1]} onChange={(v) => set({ ...b, heightLimit: [b.heightLimit![0], v] })} />
                    </>
                )}
            </Row>
            <Row label="Slope lim.">
                <Check label="" value={!!b.slopeLimit} onChange={(on) => set({ ...b, slopeLimit: on ? [0, 35] : undefined })} title="Only affect slopes in this range (degrees)" />
                {b.slopeLimit && (
                    <>
                        <Num value={b.slopeLimit[0]} min={0} max={90} onChange={(v) => set({ ...b, slopeLimit: [v, b.slopeLimit![1]] })} />
                        <Num value={b.slopeLimit[1]} min={0} max={90} onChange={(v) => set({ ...b, slopeLimit: [b.slopeLimit![0], v] })} />
                    </>
                )}
            </Row>
            <Row label="Invert">
                <Check label="Reverse (Shift)" value={!!b.invert} onChange={(invert) => set({ ...b, invert })} />
            </Row>
        </>
    )
}

type Run = (op: string, args: Record<string, unknown>, quiet?: boolean) => Promise<unknown>

function ShapeList({ t, run, focus }: { t: Terrain; run: Run; focus(x: number, z: number, r: number): void }) {
    const shapes = t.layers.filter((l) => l.kind === "shapes").flatMap((l) => (l.shapes ?? []).map((s) => ({ layer: l.id, s })))
    if (!shapes.length) return null
    return (
        <div className="tr-list">
            {shapes.slice(0, 60).map(({ layer, s }) => (
                <div key={layer + s.id} className="tr-row">
                    <button type="button" className="tr-link" onClick={() => focus(s.at[0], s.at[1], Math.max(20, (s.radius ?? 20) * 2))}>
                        {s.id} · {s.kind}
                        {s.stamp ? " " + s.stamp : ""} · {layer}
                    </button>
                    <IB
                        icon={<Trash size={12} />}
                        label={"Remove shape " + s.id}
                        danger
                        onClick={() => void run(s.kind === "stamp" ? "terrain_stamp" : "terrain_flatten", { at: [0, 0], layer, shapeId: s.id, remove: true })}
                    />
                </div>
            ))}
        </div>
    )
}

function AutoRules({ t, run }: { t: Terrain; run: Run }) {
    const [rules, setRules] = useState(t.auto)
    useEffect(() => setRules(t.auto), [t.auto])
    const ids = t.materials.map((m) => m.id)
    return (
        <Section title={"Automatic materials (" + rules.length + ")"} open={false}>
            <p className="tr-hint">By height and slope, later rules win; blend softens the borders.</p>
            {rules.map((r, k) => (
                <div key={k} className="tr-rule">
                    <Select value={r.material} options={ids} onChange={(material) => setRules(rules.map((x, i) => (i === k ? { ...x, material } : x)))} />
                    <Num label="h" value={r.height?.[0] ?? -1000} onChange={(v) => setRules(rules.map((x, i) => (i === k ? { ...x, height: [v, x.height?.[1] ?? 10000] } : x)))} />
                    <Num value={r.height?.[1] ?? 10000} onChange={(v) => setRules(rules.map((x, i) => (i === k ? { ...x, height: [x.height?.[0] ?? -10000, v] } : x)))} />
                    <Num label="°" value={r.slope?.[0] ?? 0} min={0} max={90} onChange={(v) => setRules(rules.map((x, i) => (i === k ? { ...x, slope: [v, x.slope?.[1] ?? 90] } : x)))} />
                    <Num value={r.slope?.[1] ?? 90} min={0} max={90} onChange={(v) => setRules(rules.map((x, i) => (i === k ? { ...x, slope: [x.slope?.[0] ?? 0, v] } : x)))} />
                    <IB icon={<Trash size={12} />} label="Remove rule" danger onClick={() => setRules(rules.filter((_, i) => i !== k))} />
                </div>
            ))}
            <div className="sc-actions">
                <button type="button" className="sc-btn" onClick={() => setRules([...rules, { material: "rock", slope: [35, 90], blend: 4, noise: 0.2, weight: 1 } as (typeof rules)[number]])}>
                    <Plus size={13} /> Rule
                </button>
                <button type="button" className="sc-btn is-primary" onClick={() => void run("terrain_paint", { auto: rules })}>
                    Apply rules
                </button>
            </div>
        </Section>
    )
}

function GeneratePanel({
    t,
    run,
    busy,
    presets,
    setPresets,
}: {
    t?: Terrain
    run: Run
    busy: boolean
    presets: { terrain: string[]; biomes: string[] }
    setPresets(p: { terrain: string[]; biomes: string[] }): void
}) {
    const baseGen = t?.layers.find((l) => l.kind === "generate")?.gen
    const [preset, setPreset] = useState<(typeof PRESETS)[number]>(baseGen?.preset && baseGen.preset !== "image" ? baseGen.preset : "rolling_hills")
    const [g, setG] = useState<Record<string, number>>(() =>
        Object.fromEntries(GEN_KEYS.filter((k) => baseGen && typeof (baseGen as Record<string, unknown>)[k] === "number").map((k) => [k, baseGen![k]]))
    )
    const [size, setSize] = useState<number>(t?.size[0] ?? 512)
    const [water, setWater] = useState<number | false>(t ? (t.water.sea.enabled ? t.water.sea.level : false) : false)
    const [terraces, setTerraces] = useState(baseGen?.terraces?.steps ?? 0)
    const [thermal, setThermal] = useState(baseGen?.erosion?.thermal ?? 0)
    const [hydraulic, setHydraulic] = useState(baseGen?.erosion?.hydraulic ?? 0)
    const [coast, setCoast] = useState<"none" | "n" | "e" | "s" | "w">((baseGen?.coast as "none") ?? "none")
    const [biome, setBiome] = useState(!t)
    const [name, setName] = useState("")
    const args = (extra: Record<string, unknown> = {}) => ({ preset, ...g, terraces, coast, erosion: { thermal, hydraulic }, water, biome, ...(t ? {} : { size, cell: defaultCell(size) }), ...extra })
    const num = (k: (typeof GEN_KEYS)[number], label: string, o: { min?: number; max?: number; step?: number } = {}) => (
        <Row label={label}>
            <Num value={g[k] ?? NaN} min={o.min} max={o.max} step={o.step} onChange={(v) => setG({ ...g, [k]: v })} title="Empty = preset default" />
            {g[k] !== undefined && (
                <button type="button" className="sc-btn" onClick={() => setG(Object.fromEntries(Object.entries(g).filter(([x]) => x !== k)))}>
                    Default
                </button>
            )}
        </Row>
    )
    return (
        <>
            <Row label="Preset">
                <Select
                    value={preset}
                    options={PRESETS.filter((x) => x !== "image")}
                    onChange={(next) => {
                        const def = PRESET_DEFS[next]
                        setPreset(next)
                        setG({ seed: g.seed ?? t?.seed ?? 1 })
                        setThermal(def.gen.erosion?.thermal ?? 0)
                        setHydraulic(def.gen.erosion?.hydraulic ?? 0)
                        setCoast(def.gen.coast ?? "none")
                        setTerraces(def.gen.terraces?.steps ?? 0)
                        setWater(def.sea ?? false)
                    }}
                />
            </Row>
            {!t && (
                <Row label="Size (m)">
                    <Select value={String(size) as `${number}`} options={SIZE_PRESETS.map(String) as `${number}`[]} onChange={(v) => setSize(Number(v))} />
                    <span className="sc-meta">cell {defaultCell(size)} m</span>
                </Row>
            )}
            <Row label="Seed">
                <Num value={g.seed ?? t?.seed ?? 1} step={1} digits={0} min={0} onChange={(seed) => setG({ ...g, seed: Math.round(seed) })} />
                <IB icon={<Dice5 size={13} />} label="Random seed" onClick={() => setG({ ...g, seed: Math.floor(Math.random() * 1e6) })} />
            </Row>
            {num("relief", "Relief (m)", { min: 0, step: 1 })}
            {num("base", "Base (m)", { step: 0.5 })}
            {num("scale", "Feature size", { min: 4, step: 10 })}
            {num("octaves", "Octaves", { min: 1, max: 10, step: 1 })}
            {num("ridged", "Ridged", { min: 0, max: 1, step: 0.05 })}
            {num("warp", "Warp", { min: 0, max: 1, step: 0.05 })}
            {num("island", "Island", { min: 0, max: 1, step: 0.05 })}
            {num("valley", "Valley", { min: 0, max: 1, step: 0.05 })}
            {num("curve", "Curve", { min: 0.2, max: 5, step: 0.1 })}
            <Row label="Coast">
                <Select value={coast} options={["none", "n", "e", "s", "w"] as const} onChange={setCoast} />
            </Row>
            <Row label="Terraces">
                <Num value={terraces} min={0} max={64} step={1} digits={0} onChange={(v) => setTerraces(Math.round(v))} />
            </Row>
            <Row label="Erosion">
                <Num label="th" value={thermal} min={0} max={200} step={5} digits={0} onChange={(v) => setThermal(Math.round(v))} title="Thermal iterations" />
                <Num label="hy" value={hydraulic} min={0} max={200000} step={5000} digits={0} onChange={(v) => setHydraulic(Math.round(v))} title="Hydraulic droplets" />
            </Row>
            <Row label="Sea level">
                <Check label="" value={water !== false} onChange={(on) => setWater(on ? 2 : false)} />
                {water !== false && <Num value={water} step={0.5} onChange={setWater} />}
            </Row>
            <Row label="Vegetation">
                <Check label="Preset biome" value={biome} onChange={setBiome} />
            </Row>
            <div className="sc-actions">
                <button type="button" className="sc-btn is-primary" disabled={busy} onClick={() => void run("terrain_generate", args())}>
                    <Wand2 size={13} /> {t ? "Regenerate base" : "Create terrain"}
                </button>
            </div>
            <Section title="Saved presets" open={false}>
                <Row label="Save as">
                    <input className="sc-input" value={name} placeholder="my-preset" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
                    <button
                        type="button"
                        className="sc-btn"
                        disabled={!t || !/^[A-Za-z0-9_-]{1,40}$/.test(name)}
                        onClick={() => void run("terrain_generate", args({ save: name })).then(() => setPresets({ ...presets, terrain: [...new Set([...presets.terrain, name])] }))}
                    >
                        Save
                    </button>
                </Row>
                {presets.terrain.map((x) => (
                    <div key={x} className="tr-row">
                        <span>{x}</span>
                        <button type="button" className="sc-btn" onClick={() => void run("terrain_generate", { from: x, water, biome: false })}>
                            Apply
                        </button>
                    </div>
                ))}
            </Section>
        </>
    )
}

function LayersPanel({ t, run, selected, select }: { t: Terrain; run: Run; selected?: string; select(id: string): void }) {
    const [kind, setKind] = useState<(typeof LAYER_KINDS)[number]>("sculpt")
    const [rename, setRename] = useState<{ id: string; name: string }>()
    const layers = [...t.layers].map((l, i) => ({ l, i })).reverse()
    const L = (action: string, l: Layer, extra: Record<string, unknown> = {}) => void run("terrain_layer", { action, layer: l.id, ...extra }, true)
    const sel = t.layers.find((l) => l.id === selected)
    return (
        <>
            <div className="tr-list tr-layers">
                {layers.map(({ l, i }) => (
                    <div key={l.id} className={"tr-layer" + (l.id === selected ? " on" : "")} onClick={() => select(l.id)}>
                        <IB icon={l.visible ? <Eye size={12} /> : <EyeOff size={12} />} label="Visible" active={l.visible} onClick={() => L("update", l, { visible: !l.visible })} />
                        <IB icon={l.locked ? <Lock size={12} /> : <LockOpen size={12} />} label="Lock" active={l.locked} onClick={() => L("update", l, { locked: !l.locked })} />
                        {rename?.id === l.id ? (
                            <input
                                className="sc-input"
                                autoFocus
                                value={rename.name}
                                onChange={(e) => setRename({ id: l.id, name: e.target.value })}
                                onKeyDown={(e) => {
                                    e.stopPropagation()
                                    if (e.key === "Enter") (L("update", l, { name: rename.name }), setRename(undefined))
                                    if (e.key === "Escape") setRename(undefined)
                                }}
                                onBlur={() => (rename.name !== l.name && L("update", l, { name: rename.name }), setRename(undefined))}
                            />
                        ) : (
                            <span className="tr-layer-name" onDoubleClick={() => setRename({ id: l.id, name: l.name })} title="Double click to rename">
                                {l.name} <span className="sc-meta">{l.kind}</span>
                            </span>
                        )}
                        <IB icon={<MoveUp size={12} />} label="Move up" disabled={i === t.layers.length - 1} onClick={() => L("move", l, { index: i + 1 })} />
                        <IB icon={<MoveDown size={12} />} label="Move down" disabled={i === 0} onClick={() => L("move", l, { index: i - 1 })} />
                    </div>
                ))}
            </div>
            {sel && (
                <Section title={"Layer " + sel.name}>
                    <Row label="Opacity">
                        <input
                            className="tr-slider"
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={sel.opacity}
                            onChange={(e) => L("update", sel, { opacity: Number(e.target.value) })}
                            aria-label="Opacity"
                        />
                        <Num value={sel.opacity} min={0} max={1} step={0.05} onChange={(opacity) => L("update", sel, { opacity })} />
                    </Row>
                    <Row label="Mask">
                        <Select
                            value={(sel.mask?.kind as string) ?? "none"}
                            options={["none", "height", "slope", "edge"] as const}
                            onChange={(k) =>
                                L("update", sel, {
                                    mask:
                                        k === "none"
                                            ? null
                                            : k === "height"
                                              ? { kind: "height", range: [0, 30], falloff: 2 }
                                              : k === "slope"
                                                ? { kind: "slope", range: [0, 30], falloff: 4 }
                                                : { kind: "edge", range: [0, 40], falloff: 20 },
                                })
                            }
                        />
                        {sel.mask && "range" in sel.mask && Array.isArray(sel.mask.range) && (
                            <>
                                <Num value={sel.mask.range[0] as number} onChange={(v) => L("update", sel, { mask: { ...sel.mask, range: [v, (sel.mask as { range: number[] }).range[1]] } })} />
                                <Num value={sel.mask.range[1] as number} onChange={(v) => L("update", sel, { mask: { ...sel.mask, range: [(sel.mask as { range: number[] }).range[0], v] } })} />
                                <Check label="inv" value={!!sel.mask.invert} onChange={(invert) => L("update", sel, { mask: { ...sel.mask, invert } })} />
                            </>
                        )}
                    </Row>
                    <div className="sc-actions">
                        <IB icon={<Copy size={13} />} label="Duplicate" onClick={() => L("duplicate", sel)} />
                        <IB icon={<Merge size={13} />} label="Merge with the layer below" onClick={() => L("merge", sel)} />
                        <IB icon={<RotateCcw size={13} />} label="Reset (clear its content)" onClick={() => confirm("Clear layer " + sel.name + "?") && L("reset", sel)} />
                        <IB icon={<Trash size={13} />} label="Remove layer" danger onClick={() => confirm("Remove layer " + sel.name + "?") && L("remove", sel)} />
                    </div>
                </Section>
            )}
            <Row label="Add layer">
                <Select value={kind} options={LAYER_KINDS} onChange={setKind} />
                <button type="button" className="sc-btn" onClick={() => void run("terrain_layer", { action: "add", kind }, true)}>
                    <Plus size={13} /> Add
                </button>
            </Row>
        </>
    )
}

function RoadList({ t, run, entries, focus }: { t: Terrain; run: Run; entries: Entry[]; focus(x: number, z: number, r: number): void }) {
    const [open, setOpen] = useState<string>()
    const props = useMemo(() => entries.filter((e) => /lamp|bollard|bench|tree|post|sign|bin|fence|planter/i.test(e.asset.name)).slice(0, 200), [entries])
    const [asset, setAsset] = useState("")
    return (
        <Section title={"Roads (" + t.roads.length + ")"}>
            {t.roads.map((r) => (
                <div key={r.id}>
                    <div className="tr-row">
                        <button type="button" className="tr-link" onClick={() => (setOpen(open === r.id ? undefined : r.id), focus(r.points[0][0], r.points[0][1], 60))}>
                            {r.id} · {r.kind} · {r.width} m · {r.points.length} pts
                        </button>
                        <IB icon={<Trash size={12} />} label={"Remove " + r.id} danger onClick={() => void run("terrain_road", { action: "remove", road: r.id })} />
                    </div>
                    {open === r.id && (
                        <div className="tr-sub">
                            <Row label="Width / blend">
                                <Num value={r.width ?? ROAD_DEFAULTS[r.kind].width} min={0.5} step={0.5} onChange={(width) => void run("terrain_road", { action: "update", road: r.id, width })} />
                                <Num value={r.blend ?? ROAD_DEFAULTS[r.kind].blend} min={0} step={0.5} onChange={(blend) => void run("terrain_road", { action: "update", road: r.id, blend })} />
                            </Row>
                            <Row label="Curve">
                                <Select value={r.curve} options={["catmull", "bezier", "linear"] as const} onChange={(curve) => void run("terrain_road", { action: "update", road: r.id, curve })} />
                                <Check label="Conform" value={r.conform} onChange={(conform) => void run("terrain_road", { action: "update", road: r.id, conform })} />
                            </Row>
                            <Row label="Bridge">
                                <span className="sc-meta">{r.bridges.map((b) => b.join("–")).join(", ") || "none"}</span>
                                {r.points.length > 2 && (
                                    <button type="button" className="sc-btn" onClick={() => void run("terrain_road", { action: "update", road: r.id, bridges: [[1, r.points.length - 2]] })}>
                                        Middle as bridge
                                    </button>
                                )}
                                {r.bridges.length > 0 && (
                                    <button type="button" className="sc-btn" onClick={() => void run("terrain_road", { action: "update", road: r.id, bridges: [] })}>
                                        Clear
                                    </button>
                                )}
                            </Row>
                            <Row label="Props">
                                <select className="sc-select" value={asset} onChange={(e) => setAsset(e.target.value)} aria-label="Prop asset">
                                    <option value="">Library asset…</option>
                                    {props.map((e) => (
                                        <option key={e.id} value={e.id}>
                                            {e.asset.name}
                                        </option>
                                    ))}
                                </select>
                                <button
                                    type="button"
                                    className="sc-btn"
                                    disabled={!asset}
                                    onClick={() =>
                                        void run("terrain_road", {
                                            action: "update",
                                            road: r.id,
                                            props: [
                                                ...r.props.map((x) => ({ asset: x.ref.asset, spacing: x.spacing, offset: x.offset, bothSides: x.bothSides })),
                                                { asset, spacing: 20, offset: 1, bothSides: true },
                                            ],
                                        })
                                    }
                                >
                                    Add
                                </button>
                            </Row>
                            {r.props.map((x, k) => (
                                <div key={k} className="tr-row">
                                    <span className="sc-meta">
                                        {entries.find((e) => e.id === x.ref.asset)?.asset.name ?? x.ref.asset.slice(0, 8)} every {x.spacing} m
                                    </span>
                                    <IB
                                        icon={<Trash size={12} />}
                                        label="Remove props"
                                        danger
                                        onClick={() =>
                                            void run("terrain_road", {
                                                action: "update",
                                                road: r.id,
                                                props: r.props.filter((_, i) => i !== k).map((y) => ({ asset: y.ref.asset, spacing: y.spacing, offset: y.offset, bothSides: y.bothSides })),
                                            })
                                        }
                                    />
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            ))}
        </Section>
    )
}

function FoliagePanel(p: {
    t: Terrain
    world: World
    st?: import("./compose").TerrainState
    run: Run
    entries: Entry[]
    selected?: string
    select(id: string | undefined): void
    brush: BrushSettings
    setBrush(b: BrushSettings): void
}) {
    const { t, run } = p
    const [counts, setCounts] = useState<Record<string, number>>({})
    useEffect(() => {
        if (!p.st) return
        const h = setTimeout(() => {
            try {
                setCounts(foliageCounts(p.world, p.st!))
            } catch {
                /* state not ready */
            }
        }, 300)
        return () => clearTimeout(h)
    }, [p.world, p.st])
    const plants = useMemo(
        () => p.entries.filter((e) => /tree|palm|bush|shrub|grass|rock|boulder|fir|cypress|agave|flower|fern|hedge|bloom|moss|pine|oak/i.test(e.asset.name)).slice(0, 300),
        [p.entries]
    )
    const [asset, setAsset] = useState("")
    const sel = t.foliage.find((f) => f.id === p.selected)
    return (
        <>
            <div className="tr-list">
                {t.foliage.map((f) => (
                    <div key={f.id} className={"tr-layer" + (f.id === p.selected ? " on" : "")} onClick={() => p.select(f.id === p.selected ? undefined : f.id)}>
                        <IB
                            icon={f.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                            label="Visible"
                            active={f.visible}
                            onClick={() => void run("terrain_scatter", { action: "update", layer: f.id, visible: !f.visible }, true)}
                        />
                        <span className="tr-layer-name">
                            {f.name} <span className="sc-meta">{counts[f.id] ?? "…"}</span>
                        </span>
                        <IB icon={<Trash size={12} />} label={"Remove " + f.id} danger onClick={() => void run("terrain_scatter", { action: "remove", layer: f.id })} />
                    </div>
                ))}
            </div>
            {sel ? (
                <Section title={"Layer " + sel.name}>
                    <p className="tr-hint">Brush: drag on the terrain to add, Shift+drag removes.</p>
                    <Row label="Radius">
                        <Num value={p.brush.radius} min={1} onChange={(radius) => p.setBrush({ ...p.brush, radius })} />
                    </Row>
                    <Row label="Density">
                        <Num
                            value={sel.density}
                            min={0}
                            max={1000}
                            step={0.5}
                            onChange={(density) => void run("terrain_scatter", { action: "update", layer: sel.id, density }, true)}
                            title="Per 100 m²"
                        />
                        <Num
                            label="min d"
                            value={sel.minDistance}
                            min={0.2}
                            step={0.5}
                            onChange={(minDistance) => void run("terrain_scatter", { action: "update", layer: sel.id, minDistance }, true)}
                        />
                    </Row>
                    <Row label="Seed">
                        <Num value={sel.seed} digits={0} step={1} onChange={(seed) => void run("terrain_scatter", { action: "update", layer: sel.id, seed: Math.round(seed) }, true)} />
                        <IB
                            icon={<Dice5 size={13} />}
                            label="Random seed"
                            onClick={() => void run("terrain_scatter", { action: "update", layer: sel.id, seed: Math.floor(Math.random() * 1e6) }, true)}
                        />
                    </Row>
                    <Row label="Slope max">
                        <Num value={sel.slope?.[1] ?? 90} min={0} max={90} onChange={(v) => void run("terrain_scatter", { action: "update", layer: sel.id, slope: [sel.slope?.[0] ?? 0, v] }, true)} />
                        <Num label="align" value={sel.align} min={0} max={1} step={0.1} onChange={(align) => void run("terrain_scatter", { action: "update", layer: sel.id, align }, true)} />
                    </Row>
                    <Row label="Avoid">
                        <Num
                            label="road"
                            value={sel.avoid.roads}
                            min={0}
                            onChange={(roads) => void run("terrain_scatter", { action: "update", layer: sel.id, avoid: { ...sel.avoid, roads } }, true)}
                        />
                        <Num
                            label="bldg"
                            value={sel.avoid.buildings}
                            min={0}
                            onChange={(buildings) => void run("terrain_scatter", { action: "update", layer: sel.id, avoid: { ...sel.avoid, buildings } }, true)}
                        />
                    </Row>
                    <Row label="Where">
                        <Select
                            value={sel.area.kind}
                            options={["all", "none", "region"] as const}
                            onChange={(areaKind) => void run("terrain_scatter", { action: "update", layer: sel.id, areaKind, region: areaKind === "region" ? t.regions[0]?.id : undefined })}
                        />
                        <span className="sc-meta">{sel.stamps.length} painted</span>
                    </Row>
                    <div className="sc-actions">
                        <button type="button" className="sc-btn" onClick={() => void run("terrain_scatter", { action: "clear", layer: sel.id })}>
                            Clear painting and edits
                        </button>
                    </div>
                    {sel.assets.map((a, k) => (
                        <div key={k} className="tr-row">
                            <span className="sc-meta">
                                {p.entries.find((e) => e.id === a.ref.asset)?.asset.name ?? a.ref.asset} · w {a.weight} · {a.scale.join("–")}
                            </span>
                        </div>
                    ))}
                </Section>
            ) : (
                <p className="tr-hint">Select a layer to paint vegetation with the brush.</p>
            )}
            <Row label="New layer">
                <select className="sc-select" value={asset} onChange={(e) => setAsset(e.target.value)} aria-label="Vegetation asset">
                    <option value="">Library asset…</option>
                    {plants.map((e) => (
                        <option key={e.id} value={e.id}>
                            {e.asset.name}
                        </option>
                    ))}
                </select>
                <button
                    type="button"
                    className="sc-btn"
                    disabled={!asset}
                    onClick={() => void run("terrain_scatter", { action: "add", assets: [asset], name: p.entries.find((e) => e.id === asset)?.asset.name.slice(0, 40), density: 1, minDistance: 4 })}
                >
                    <Plus size={13} /> Add
                </button>
            </Row>
        </>
    )
}

function BiomesPanel({ t, run, presets, setPresets }: { t: Terrain; run: Run; presets: { terrain: string[]; biomes: string[] }; setPresets(p: { terrain: string[]; biomes: string[] }): void }) {
    const [region, setRegion] = useState("")
    const [replace, setReplace] = useState(false)
    const [auto, setAuto] = useState(true)
    const [name, setName] = useState("")
    const all = [...BUILTIN_BIOMES.map((b) => b.id), ...t.biomes.map((b) => b.id), ...presets.biomes]
    return (
        <>
            <Row label="Where">
                <select className="sc-select" value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Region">
                    <option value="">Whole terrain</option>
                    {t.regions.map((r) => (
                        <option key={r.id} value={r.id}>
                            {r.id} {r.name ?? ""}
                        </option>
                    ))}
                </select>
            </Row>
            <Row label="Options">
                <Check label="Replace" value={replace} onChange={setReplace} />
                <Check label="Materials" value={auto} onChange={setAuto} />
            </Row>
            <div className="tr-list">
                {[...new Set(all)].map((b) => (
                    <div key={b} className="tr-row">
                        <span>{b}</span>
                        <button type="button" className="sc-btn" onClick={() => void run("terrain_biome", { action: "apply", biome: b, region: region || undefined, replace, auto })}>
                            Apply
                        </button>
                    </div>
                ))}
            </div>
            <Row label="Save current">
                <input className="sc-input" value={name} placeholder="my-biome" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
                <button
                    type="button"
                    className="sc-btn"
                    disabled={!t.foliage.length || !/^[A-Za-z0-9_-]{1,40}$/.test(name)}
                    onClick={() => void run("terrain_biome", { action: "save", biome: name }).then(() => setPresets({ ...presets, biomes: [...new Set([...presets.biomes, name])] }))}
                >
                    Save
                </button>
            </Row>
        </>
    )
}

function SettingsPanel(p: {
    t?: Terrain
    world: World
    view: WorldView | null
    st?: import("./compose").TerrainState
    run: Run
    commit(w: World): void
    notify(m: string, kind?: "info" | "error"): void
    download(b: Blob, name: string): void
    tv: TerrainView
    setTv(v: TerrainView): void
    perf: boolean
    setPerf(v: boolean): void
    measure(): void
    region(): void
}) {
    const { t, run, tv, setTv, view } = p
    const [camName, setCamName] = useState("")
    const [imp, setImp] = useState({ min: 0, max: 100 })
    const fileRef = useRef<HTMLInputElement>(null)
    const set = (v: Partial<TerrainView>) => setTv({ ...tv, ...v })
    const importFile = async (f: File) => {
        if (!p.st || !t) return
        try {
            const bytes = new Uint8Array(await f.arrayBuffer())
            const raw = /\.(raw|r16)$/i.test(f.name)
            const side = raw ? Math.round(Math.sqrt(bytes.length / 2)) : undefined
            const r = importHeightmapEdit(p.world, p.st, bytes, { format: raw ? "raw" : "png", width: side, height: side, min: imp.min, max: imp.max })
            p.commit(r.world)
            p.notify("Imported " + f.name + " (" + r.image.join(" x ") + ")")
        } catch (e) {
            p.notify(String((e as Error).message), "error")
        }
    }
    const saveCamera = () => {
        if (!view || !t) return
        const c = view.getCamera()
        const id = "c" + (t.cameras.length + 1)
        p.commit({
            ...p.world,
            terrain: {
                ...t,
                cameras: [...t.cameras.filter((x) => x.id !== id), { id, name: camName || "Camera " + (t.cameras.length + 1), position: c.position, target: c.target, ortho: c.top || undefined }],
            },
        })
        setCamName("")
    }
    return (
        <>
            <Section title="View">
                <Row label="Overlay">
                    <Select value={tv.overlay} options={OVERLAYS} onChange={(overlay) => set({ overlay })} />
                </Row>
                <Row label="Contours">
                    <Num value={tv.contours} min={0} step={1} onChange={(contours) => set({ contours })} title="Interval in metres (0 = off)" />
                    <Num label="walk°" value={tv.slopeLimit} min={5} max={80} onChange={(slopeLimit) => set({ slopeLimit })} title="Walkable slope limit" />
                </Row>
                <Row label="Show">
                    <Check label="Wire" value={tv.wireframe} onChange={(wireframe) => set({ wireframe })} />
                    <Check label="Chunks" value={tv.bounds} onChange={(bounds) => set({ bounds })} />
                    <Check label="Plants" value={tv.foliage} onChange={(foliage) => set({ foliage })} />
                    <Check label="Water" value={tv.water} onChange={(water) => set({ water })} />
                </Row>
                <Row label="Tools">
                    <Check label="Perf" value={p.perf} onChange={p.setPerf} />
                    <IB icon={<Ruler size={13} />} label="Measuring tape" onClick={p.measure} text="Measure" />
                    <button type="button" className="sc-btn" disabled={!t} onClick={p.region}>
                        Region
                    </button>
                </Row>
            </Section>
            {t && (
                <Section title="Cameras and regions">
                    <Row label="Save view">
                        <input className="sc-input" value={camName} placeholder="Name" onChange={(e) => setCamName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
                        <IB icon={<Camera size={13} />} label="Save camera" onClick={saveCamera} />
                    </Row>
                    {t.cameras.map((c) => (
                        <div key={c.id} className="tr-row">
                            <button type="button" className="tr-link" onClick={() => view?.setCamera({ position: c.position, target: c.target, top: c.ortho })}>
                                {c.name}
                            </button>
                            <IB icon={<Trash size={12} />} label="Remove camera" danger onClick={() => p.commit({ ...p.world, terrain: { ...t, cameras: t.cameras.filter((x) => x.id !== c.id) } })} />
                        </div>
                    ))}
                    {t.regions.map((r) => (
                        <div key={r.id} className="tr-row">
                            <button
                                type="button"
                                className="tr-link"
                                onClick={() =>
                                    r.center
                                        ? view?.focus(r.center[0], r.center[1], r.radius ?? 30)
                                        : r.min && r.max && view?.focus((r.min[0] + r.max[0]) / 2, (r.min[1] + r.max[1]) / 2, Math.max(r.max[0] - r.min[0], r.max[1] - r.min[1]) / 2 + 10)
                                }
                            >
                                {r.id} {r.name ?? ""}
                            </button>
                            <IB icon={<Trash size={12} />} label="Remove region" danger onClick={() => void run("terrain_region", { action: "remove", region: r.id })} />
                        </div>
                    ))}
                </Section>
            )}
            {t ? (
                <>
                    <Section title="Terrain">
                        <Row label="Size (m)">
                            <Num value={t.size[0]} min={8} step={64} onChange={(x) => void run("terrain_create", { size: [x, t.size[1]] })} />
                            <Num value={t.size[1]} min={8} step={64} onChange={(z) => void run("terrain_create", { size: [t.size[0], z] })} />
                        </Row>
                        <Row label="Cell / chunk">
                            <Num value={t.cell} min={0.25} max={64} step={0.25} onChange={(cell) => void run("terrain_create", { cell })} title="Metres between samples" />
                            <Select value={String(t.chunk) as "64"} options={["16", "32", "64", "128"] as const} onChange={(c) => void run("terrain_create", { chunk: Number(c) })} />
                        </Row>
                        <Row label="Min / max">
                            <Num value={t.min} max={0} onChange={(min) => void run("terrain_create", { min })} />
                            <Num value={t.max} min={1} onChange={(max) => void run("terrain_create", { max })} />
                        </Row>
                        <Row label="Style">
                            <Select value={t.style} options={["lowpoly", "smooth"] as const} onChange={(style) => void run("terrain_create", { style })} />
                        </Row>
                        <Row label="LOD">
                            <Num label="view" value={t.lod.view} min={50} step={100} onChange={(v) => p.commit({ ...p.world, terrain: { ...t, lod: { ...t.lod, view: v } } })} />
                            <Num
                                label="d0"
                                value={t.lod.distances[0]}
                                min={0.2}
                                step={0.2}
                                onChange={(v) => p.commit({ ...p.world, terrain: { ...t, lod: { ...t.lod, distances: t.lod.distances.map((d, k) => (k === 0 ? v : Math.max(v * 2 ** k, d))) } } })}
                                title="LOD distance factor (chunk sizes)"
                            />
                        </Row>
                        <Row label="Foundations">
                            <Check label="On" value={t.foundations.enabled} onChange={(enabled) => p.commit({ ...p.world, terrain: { ...t, foundations: { ...t.foundations, enabled } } })} />
                            <Num label="blend" value={t.foundations.blend} min={0} onChange={(blend) => p.commit({ ...p.world, terrain: { ...t, foundations: { ...t.foundations, blend } } })} />
                            <Num label="apron" value={t.foundations.apron} min={0} onChange={(apron) => p.commit({ ...p.world, terrain: { ...t, foundations: { ...t.foundations, apron } } })} />
                        </Row>
                    </Section>
                    <Section title="Import / export" open={false}>
                        <Row label="Import range">
                            <Num label="min" value={imp.min} onChange={(min) => setImp({ ...imp, min })} />
                            <Num label="max" value={imp.max} onChange={(max) => setImp({ ...imp, max })} />
                        </Row>
                        <div className="sc-actions">
                            <input ref={fileRef} type="file" accept=".png,.raw,.r16" hidden onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} />
                            <IB icon={<FileUp size={13} />} label="Import heightmap (PNG 8/16-bit, RAW16)" onClick={() => fileRef.current?.click()} text="Import" />
                            <IB
                                icon={<FileDown size={13} />}
                                label="Export heightmap PNG (16-bit)"
                                text="PNG"
                                onClick={() => {
                                    if (!p.st) return
                                    const h = exportHeightmap(p.st, "png")
                                    p.download(new Blob([h.bytes as BlobPart], { type: "image/png" }), p.world.id + "-heights.png")
                                    p.notify("Heights " + r1(h.min) + "…" + r1(h.max) + " m mapped to 0…65535")
                                }}
                            />
                            <IB
                                icon={<FileDown size={13} />}
                                label="Export heightmap RAW16"
                                text="RAW"
                                onClick={() => {
                                    if (!p.st) return
                                    const h = exportHeightmap(p.st, "raw")
                                    p.download(new Blob([h.bytes as BlobPart]), p.world.id + "-heights-" + h.width + "x" + h.height + ".raw")
                                }}
                            />
                            <IB
                                icon={<FileDown size={13} />}
                                label="Export splatmaps"
                                text="Splat"
                                onClick={() => {
                                    if (!p.st) return
                                    for (const s of exportSplats(p.st)) p.download(new Blob([s.bytes as BlobPart], { type: "image/png" }), p.world.id + "-" + s.name.replace(/^.*\//, ""))
                                }}
                            />
                        </div>
                    </Section>
                    <div className="sc-actions">
                        <button
                            type="button"
                            className="sc-btn is-danger"
                            onClick={() => confirm("Remove the terrain of " + p.world.name + "? (Undo restores it)") && p.commit({ ...p.world, terrain: undefined })}
                        >
                            <Trash size={13} /> Remove terrain
                        </button>
                    </div>
                </>
            ) : (
                <p className="tr-hint">This world is flat. Create a terrain in the Generate tab.</p>
            )}
        </>
    )
}

function MeasureReadout({ pts }: { pts: Vec3[] }) {
    let len = 0
    for (let k = 1; k < pts.length; k++) len += dist(pts[k - 1], pts[k])
    const a = pts[0],
        b = pts[pts.length - 1]
    const flat = Math.hypot(b[0] - a[0], b[2] - a[2])
    const dy = b[1] - a[1]
    return (
        <div className="tr-measure">
            <Ruler size={12} /> {r1(len)} m · Δh {r1(dy)} m · {flat > 0 ? r1((Math.atan2(Math.abs(dy), flat) * 180) / Math.PI) : 0}° · {flat > 0 ? Math.round((Math.abs(dy) / flat) * 100) : 0}%
        </div>
    )
}

/** Minimap: top-down map of the terrain with the camera position; click focuses the camera there. */
export function Minimap({ view, world, version }: { view: WorldView | null; world: World; version: number }) {
    const canvas = useRef<HTMLCanvasElement>(null)
    const img = useRef<ImageData | undefined>(undefined)
    const t = world.terrain
    useEffect(() => {
        if (!view || !t) return
        const h = setTimeout(async () => {
            try {
                const r = renderMap(view.terrain.state, world, "map", { px: 176 })
                img.current = new ImageData(new Uint8ClampedArray(r.data), r.width, r.height)
                draw()
            } catch {
                /* not ready */
            }
        }, 500)
        return () => clearTimeout(h)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, version, t])
    const draw = () => {
        const c = canvas.current
        if (!c || !img.current || !view || !t) return
        c.width = img.current.width
        c.height = img.current.height
        const g = c.getContext("2d")!
        g.putImageData(img.current, 0, 0)
        const r = view.terrain.state.fullRect()
        const cam = view.getCamera()
        const sx = c.width / (r.x1 - r.x0),
            sz = c.height / (r.z1 - r.z0)
        const cx = (cam.position[0] - r.x0) * sx,
            cz = (cam.position[2] - r.z0) * sz
        const tx = (cam.target[0] - r.x0) * sx,
            tz = (cam.target[2] - r.z0) * sz
        g.strokeStyle = "#bbf572"
        g.lineWidth = 1.5
        g.beginPath()
        g.moveTo(cx, cz)
        g.lineTo(tx, tz)
        g.stroke()
        g.fillStyle = "#bbf572"
        g.beginPath()
        g.arc(cx, cz, 3.5, 0, Math.PI * 2)
        g.fill()
    }
    useEffect(() => {
        const i = setInterval(draw, 300)
        return () => clearInterval(i)
    })
    if (!t) return null
    return (
        <canvas
            ref={canvas}
            className="tr-minimap"
            title="Minimap: click to look at a point"
            onClick={(e) => {
                const c = canvas.current
                if (!c || !view) return
                const b = c.getBoundingClientRect()
                const r = view.terrain.state.fullRect()
                const x = r.x0 + ((e.clientX - b.left) / b.width) * (r.x1 - r.x0),
                    z = r.z0 + ((e.clientY - b.top) / b.height) * (r.z1 - r.z0)
                const cam = view.getCamera()
                view.focus(x, z, Math.max(20, Math.hypot(cam.position[0] - cam.target[0], cam.position[2] - cam.target[2]) * 0.6))
            }}
        />
    )
}
