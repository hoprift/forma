import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react"
import * as T from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { Plus, Trash2, Focus, Camera, Play, Pause } from "lucide-react"
import type { Kind } from "../../catalog"
import { studioLights, groundGrid, fitCamera, disposeMesh } from "./stage"
import {
    type Slot,
    type SlotSource,
    type TabContext,
    REFERENCE_MODELS,
    PRESET_KINDS,
    buildResolved,
    fmt,
    hasOriginal,
    kindLabel,
    latestEntries,
    resolveSource,
} from "./shared"

type Mode = "side" | "split" | "overlay"
type SlotView = {
    scene: T.Scene
    mesh?: T.Mesh
    lights: ReturnType<typeof studioLights>
    label: string
    detail: string
    tris: number
    span: number
    error?: string
}
const LETTERS = "ABCD"

function sourceKey(s: SlotSource) {
    return JSON.stringify(s)
}
/** Select value <-> source. */
function encode(s: SlotSource) {
    switch (s.type) {
        case "current":
        case "base":
            return s.type
        case "reference":
            return "ref:" + s.key
        case "kind":
            return "kind:" + s.kind
        case "revision":
            return "rev"
    }
}

export function CompareTab({ stage, ws }: TabContext) {
    const { asset, entry, library } = ws
    const [slots, setSlots] = useState<Slot[]>([
        { source: { type: "base" }, lod: 0 },
        { source: { type: "current" }, lod: 0 },
    ])
    const [mode, setMode] = useState<Mode>("side")
    const [normalize, setNormalize] = useState(false)
    const [overlayStyle, setOverlayStyle] = useState<"ghost" | "wire">("ghost")
    const [split, setSplit] = useState(0.5)
    const [light, setLight] = useState(1)
    const [spin, setSpin] = useState(false)
    const [views, setViews] = useState<SlotView[]>([])
    const latest = useMemo(() => latestEntries(library.entries), [library.entries])
    const params = useRef({ mode, split, overlayStyle, spin })
    params.current = { mode, split, overlayStyle, spin }
    const s = useRef<{
        cam: T.PerspectiveCamera
        controls: OrbitControls
        views: SlotView[]
        ghost: T.Material
        wire: T.Material
        fitKey?: string
    }>(undefined)

    useEffect(() => {
        const cam = new T.PerspectiveCamera(35, 1, 0.01, 4000)
        const controls = new OrbitControls(cam, stage.canvas)
        controls.screenSpacePanning = true
        const ghost = new T.MeshBasicMaterial({ color: 0xbbf572, transparent: true, opacity: 0.35, depthWrite: false, side: T.DoubleSide })
        const wire = new T.MeshBasicMaterial({ color: 0xbbf572, wireframe: true, depthTest: false, transparent: true, opacity: 0.8 })
        const state = { cam, controls, views: [] as SlotView[], ghost, wire, fitKey: undefined as string | undefined }
        s.current = state
        const onChange = () => stage.invalidate()
        controls.addEventListener("change", onChange)
        stage.setFrame((dt) => {
            const p = params.current
            const r = stage.renderer
            controls.autoRotate = p.spin
            controls.autoRotateSpeed = 2
            if (p.spin) controls.update(dt)
            const vs = state.views
            if (!vs.length) return
            const full = { x: 0, y: 0, w: stage.width, h: stage.height }
            if (p.mode === "side") {
                stage.columns(vs.length).forEach((rect, i) => {
                    stage.view(rect)
                    cam.aspect = rect.w / rect.h
                    cam.updateProjectionMatrix()
                    r.render(vs[i].scene, cam)
                })
                return
            }
            cam.aspect = full.w / full.h
            cam.updateProjectionMatrix()
            if (p.mode === "split") {
                const cut = Math.round(full.w * p.split)
                r.setScissorTest(true)
                r.setViewport(0, 0, full.w, full.h)
                r.setScissor(0, 0, cut, full.h)
                r.render(vs[0].scene, cam)
                if (vs[1]) {
                    r.setScissor(cut, 0, full.w - cut, full.h)
                    r.render(vs[1].scene, cam)
                }
                return
            }
            // Overlay: A solid, B on top (ghost or wireframe).
            stage.view(full)
            r.render(vs[0].scene, cam)
            if (vs[1]?.mesh) {
                const b = vs[1].scene
                const bg = b.background
                b.background = null
                b.overrideMaterial = p.overlayStyle === "wire" ? state.wire : state.ghost
                const auto = r.autoClear
                r.autoClear = false
                r.clearDepth()
                const grid = b.getObjectByName("grid")
                if (grid) grid.visible = false
                r.render(b, cam)
                if (grid) grid.visible = true
                r.autoClear = auto
                b.overrideMaterial = null
                b.background = bg
            }
        })
        return () => {
            stage.setFrame(undefined)
            controls.removeEventListener("change", onChange)
            controls.dispose()
            for (const v of state.views) disposeMesh(v.mesh)
            ghost.dispose()
            wire.dispose()
            s.current = undefined
        }
    }, [stage])

    useEffect(() => {
        stage.invalidate()
    }, [mode, split, overlayStyle])
    useEffect(() => {
        stage.continuous = spin
        stage.invalidate()
        return () => void (stage.continuous = false)
    }, [spin])

    // Build slot scenes.
    const slotsKey = JSON.stringify(slots) + "|" + normalize
    useEffect(() => {
        const st = s.current
        if (!st) return
        for (const v of st.views) disposeMesh(v.mesh)
        const built: SlotView[] = slots.map((slot) => {
            const scene = new T.Scene()
            scene.background = new T.Color(0x262b33)
            const lights = studioLights(scene, light)
            const r = resolveSource(slot.source, asset, entry, library.entries)
            if ("error" in r) return { scene, lights, label: r.label, detail: "", tris: 0, span: 0, error: r.error }
            try {
                const mesh = buildResolved(r, slot.lod)
                mesh.geometry.computeBoundingBox()
                scene.add(mesh)
                const span = Math.max(...mesh.geometry.boundingBox!.getSize(new T.Vector3()).toArray())
                return { scene, mesh, lights, label: r.label, detail: r.detail, tris: mesh.geometry.attributes.position.count / 3, span }
            } catch (e) {
                return { scene, lights, label: r.label, detail: "", tris: 0, span: 0, error: String(e) }
            }
        })
        const largest = Math.max(0.01, ...built.map((b) => b.span))
        const box = new T.Box3()
        for (const b of built) {
            if (!b.mesh) continue
            if (normalize && b.span > 0) b.mesh.scale.setScalar(largest / b.span)
            b.mesh.updateMatrixWorld()
            box.union(b.mesh.geometry.boundingBox!.clone().applyMatrix4(b.mesh.matrixWorld))
            const grid = groundGrid(largest)
            grid.name = "grid"
            b.scene.add(grid)
        }
        st.views = built
        setViews(built)
        // Refit when the set of models or the scale mode changes, not on LOD toggles.
        const fitKey =
            slots.map((x) => sourceKey(x.source)).join() +
            normalize +
            (box.isEmpty()
                ? ""
                : box
                      .getSize(new T.Vector3())
                      .toArray()
                      .map((x) => x.toFixed(1))
                      .join())
        if (fitKey !== st.fitKey && !box.isEmpty()) {
            st.fitKey = fitKey
            frame(box)
        }
        stage.invalidate()
        return () => {
            for (const b of built)
                b.scene.traverse((o) => {
                    if ((o as T.GridHelper).isLineSegments) (o as T.GridHelper).dispose()
                })
        }
    }, [slotsKey, asset, entry, library.entries, stage])

    useEffect(() => {
        for (const v of s.current?.views ?? []) v.lights.set(light)
        stage.invalidate()
    }, [light])

    function frame(box?: T.Box3) {
        const st = s.current
        if (!st) return
        const b = box ?? new T.Box3()
        if (!box) for (const v of st.views) if (v.mesh) b.union(v.mesh.geometry.boundingBox!.clone().applyMatrix4(v.mesh.matrixWorld))
        if (b.isEmpty()) return
        const n = params.current.mode === "side" ? Math.max(1, st.views.length) : 1
        st.cam.aspect = stage.width / n / Math.max(1, stage.height)
        const dir = st.cam.position.clone().sub(st.controls.target)
        if (dir.lengthSq() < 1e-6) dir.set(0.66, 0.44, 1)
        fitCamera(st.cam, b, dir, st.controls.target, 1.1)
        st.controls.update()
        stage.invalidate()
    }

    const update = (i: number, patch: Partial<Slot>) => setSlots(slots.map((x, j) => (j === i ? { ...x, ...patch } : x)))
    function pick(i: number, value: string) {
        let source: SlotSource
        if (value === "current" || value === "base") source = { type: value }
        else if (value.startsWith("ref:")) source = { type: "reference", key: value.slice(4) }
        else if (value.startsWith("kind:")) source = { type: "kind", kind: value.slice(5) as Kind }
        else {
            const e = (entry && latest.find((x) => x.id === entry.id)) ?? latest[0]
            if (!e) return
            source = { type: "revision", id: e.id, revision: e.revision }
        }
        update(i, { source })
    }

    // Draggable split divider.
    const drag = useRef(false)
    function onDividerMove(e: RPointerEvent<HTMLDivElement>) {
        if (!drag.current) return
        const rect = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect()
        setSplit(Math.min(0.95, Math.max(0.05, (e.clientX - rect.left) / rect.width)))
    }

    const visibleViews = mode === "side" ? views : views.slice(0, 2)
    const refEntryMissing = (key: string) => {
        const ref = REFERENCE_MODELS.find((r) => r.key === key)
        return !!ref && "id" in ref && !library.entries.some((e) => e.id === ref.id && e.revision === ref.revision)
    }
    return (
        <>
            <div className="ql-overlays">
                {mode === "side" &&
                    views.map((v, i) => (
                        <div
                            key={i}
                            className="caption ql-caption"
                            style={{ left: `calc(${(i * 100) / views.length}% + 10px)`, maxWidth: `calc(${100 / views.length}% - 20px)` }}
                        >
                            <b>{LETTERS[i]}</b> {v.label} · L{slots[i]?.lod} · {v.error ? <span className="bad">{v.error}</span> : fmt(v.tris) + " tris"}
                        </div>
                    ))}
                {mode === "side" && views.slice(1).map((_, i) => <div key={i} className="ql-divline" style={{ left: ((i + 1) * 100) / views.length + "%" }} />)}
                {mode === "split" && (
                    <>
                        <div className="caption ql-caption" style={{ left: 10, maxWidth: `calc(${split * 100}% - 20px)` }}>
                            <b>A</b> {views[0]?.label} · L{slots[0]?.lod} · {fmt(views[0]?.tris)} tris
                        </div>
                        {views[1] && (
                            <div
                                className="caption ql-caption"
                                style={{ left: `calc(${split * 100}% + 10px)`, maxWidth: `calc(${100 - split * 100}% - 20px)` }}
                            >
                                <b>B</b> {views[1].label} · L{slots[1]?.lod} · {fmt(views[1].tris)} tris
                            </div>
                        )}
                        <div
                            className="ql-splitter"
                            style={{ left: split * 100 + "%" }}
                            role="separator"
                            aria-label="Split position"
                            aria-valuenow={Math.round(split * 100)}
                            tabIndex={0}
                            onPointerDown={(e) => {
                                drag.current = true
                                e.currentTarget.setPointerCapture(e.pointerId)
                            }}
                            onPointerMove={onDividerMove}
                            onPointerUp={() => (drag.current = false)}
                            onKeyDown={(e) => {
                                if (e.key === "ArrowLeft") setSplit(Math.max(0.05, split - 0.02))
                                if (e.key === "ArrowRight") setSplit(Math.min(0.95, split + 0.02))
                            }}
                        />
                    </>
                )}
                {mode === "overlay" && (
                    <div className="caption ql-caption ql-wide" style={{ left: 10 }}>
                        <b>A</b> {views[0]?.label} (solid) · <b>B</b> {views[1]?.label ?? "–"} ({overlayStyle === "wire" ? "wireframe" : "ghost"})
                    </div>
                )}
            </div>
            <div className="ql-tools">
                <div className="ql-seg">
                    {(
                        [
                            ["side", "Side by side"],
                            ["split", "Split screen"],
                            ["overlay", "Overlay"],
                        ] as const
                    ).map(([m, l]) => (
                        <button
                            key={m}
                            className={mode === m ? "active" : ""}
                            disabled={m !== "side" && slots.length < 2}
                            onClick={() => (setMode(m), requestAnimationFrame(() => frame()))}
                        >
                            {l}
                        </button>
                    ))}
                </div>
                {mode === "overlay" && (
                    <div className="ql-seg">
                        <button className={overlayStyle === "ghost" ? "active" : ""} onClick={() => setOverlayStyle("ghost")}>
                            Ghost
                        </button>
                        <button className={overlayStyle === "wire" ? "active" : ""} onClick={() => setOverlayStyle("wire")}>
                            Wire
                        </button>
                    </div>
                )}
                <label className="ql-check">
                    <input type="checkbox" checked={normalize} onChange={(e) => setNormalize(e.target.checked)} />
                    Normalize size
                </label>
                <button className="primary" onClick={() => setSpin(!spin)}>
                    {spin ? <Pause /> : <Play />}
                    Spin
                </button>
                <button onClick={() => frame()}>
                    <Focus />
                    Frame
                </button>
                <label className="ql-range">
                    Light
                    <input type="range" min=".25" max="1.8" step=".05" value={light} onChange={(e) => setLight(+e.target.value)} />
                </label>
                <button
                    onClick={() => {
                        const url = stage.capture()
                        if (url) ws.download(url, asset.name.replace(/[^\w-]+/g, "_") + "-compare.png")
                    }}
                >
                    <Camera />
                    Screenshot
                </button>
            </div>
            <aside className="ql-side">
                <section>
                    <h4>Slots</h4>
                    {mode !== "side" && slots.length > 2 && <p className="ql-note">{mode === "split" ? "Split screen" : "Overlay"} uses slots A and B.</p>}
                    {slots.map((slot, i) => {
                        const v = views[i]
                        const src = slot.source
                        const revAsset = src.type === "revision" ? src.id : undefined
                        const revisions = revAsset ? library.entries.filter((e) => e.id === revAsset).sort((a, b) => b.revision - a.revision) : []
                        return (
                            <div key={i} className={"ql-slot" + (visibleViews.includes(v!) ? "" : " dim")}>
                                <div className="ql-slot-head">
                                    <b>{LETTERS[i]}</b>
                                    <span className="ql-slot-name">{v?.label ?? "…"}</span>
                                    {slots.length > 1 && (
                                        <button
                                            aria-label={"Remove slot " + LETTERS[i]}
                                            title="Remove slot"
                                            onClick={() => setSlots(slots.filter((_, j) => j !== i))}
                                        >
                                            <Trash2 />
                                        </button>
                                    )}
                                </div>
                                <select
                                    className="ql-select"
                                    aria-label={"Source slot " + LETTERS[i]}
                                    value={encode(src)}
                                    onChange={(e) => pick(i, e.target.value)}
                                >
                                    <option value="current">Current edit</option>
                                    <option value="base">
                                        {hasOriginal(asset.kind)
                                            ? "Racing original of this kind"
                                            : entry
                                              ? "Saved base r" + entry.revision
                                              : "Preset of this kind"}
                                    </option>
                                    <optgroup label="AGENTS.md references">
                                        {REFERENCE_MODELS.map((r) => (
                                            <option key={r.key} value={"ref:" + r.key} disabled={refEntryMissing(r.key)}>
                                                {r.label}
                                            </option>
                                        ))}
                                    </optgroup>
                                    <optgroup label="Generators">
                                        {PRESET_KINDS.map((k) => (
                                            <option key={k} value={"kind:" + k}>
                                                {(hasOriginal(k) ? "Original · " : "Preset · ") + kindLabel(k)}
                                            </option>
                                        ))}
                                    </optgroup>
                                    <option value="rev" disabled={!latest.length}>
                                        Saved revision…
                                    </option>
                                </select>
                                {src.type === "revision" && (
                                    <div className="ql-row">
                                        <select
                                            className="ql-select"
                                            aria-label={"Asset slot " + LETTERS[i]}
                                            value={src.id}
                                            onChange={(e) => {
                                                const e2 = latest.find((x) => x.id === e.target.value)
                                                if (e2) update(i, { source: { type: "revision", id: e2.id, revision: e2.revision } })
                                            }}
                                        >
                                            {latest.map((e) => (
                                                <option key={e.id} value={e.id}>
                                                    {e.asset.name}
                                                </option>
                                            ))}
                                        </select>
                                        <select
                                            className="ql-select ql-narrow"
                                            aria-label={"Revision slot " + LETTERS[i]}
                                            value={src.revision}
                                            onChange={(e) => update(i, { source: { ...src, revision: +e.target.value } })}
                                        >
                                            {revisions.map((e) => (
                                                <option key={e.revision} value={e.revision}>
                                                    r{e.revision}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                )}
                                <div className="ql-row">
                                    <span className="ql-lbl">Level</span>
                                    <div className="ql-seg">
                                        {[0, 1, 2].map((l) => (
                                            <button
                                                key={l}
                                                className={slot.lod === l ? "active" : ""}
                                                aria-label={"Slot " + LETTERS[i] + " level " + l}
                                                onClick={() => update(i, { lod: l })}
                                            >
                                                L{l}
                                            </button>
                                        ))}
                                    </div>
                                    <span className="ql-num ql-dim">{v?.error ? "" : fmt(v?.tris) + " tris"}</span>
                                </div>
                                {v?.detail && <div className="ql-note">{v.detail}</div>}
                                {v?.error && <div className="ql-err">{v.error}</div>}
                            </div>
                        )
                    })}
                    {slots.length < 4 && (
                        <button className="ql-btn" onClick={() => setSlots([...slots, { source: { type: "reference", key: "stall" }, lod: 0 }])}>
                            <Plus />
                            Add slot
                        </button>
                    )}
                </section>
                <section>
                    <p className="ql-note">
                        One camera for all views, studio lighting.{" "}
                        {normalize ? "Sizes normalized to the largest model." : "Physical scale: all models in metres."}
                    </p>
                </section>
            </aside>
        </>
    )
}
