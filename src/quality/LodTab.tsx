import { useEffect, useRef, useState } from "react"
import * as T from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { RotateCcw, Play } from "lucide-react"
import { build } from "../../model"
import { level } from "../../quality"
import { studioLights, groundGrid, disposeMesh } from "./stage"
import { SilhouetteProbe } from "./silhouette"
import {
    DISTANCE_PRESETS,
    NOTICEABLE_IOU,
    RUNTIME_THRESHOLDS,
    SCREEN_HEIGHT,
    barPosition,
    judgeTransitions,
    lodForDistance,
    maskIoU,
    orbitRadiusForPivotDistance,
    reduction,
    thresholdError,
    type Thresholds,
    type TransitionSample,
    type TransitionVerdict,
} from "./lodMath"
import { type TabContext, fmt, pct } from "./shared"

type Live = { iou: number[]; pixels: number[]; height: number; scale: number }
type SweepRow = { d: number; lod: number; iou1: number; iou2: number; px0: number; height: number }
type Transition = { verdicts: TransitionVerdict[]; cutoffPixels: number; at: string; fov: number }
const FOVS = [
    { v: 38, label: "38° studio" },
    { v: 50, label: "50°" },
    { v: 68, label: "68° Monte Sole cam" },
]
const COLORS = ["#8fd16a", "#7fb2ff", "#f5c04e"]

export function LodTab({ stage, ws, thresholds, setThresholds }: TabContext & { setThresholds: (t: Thresholds) => void }) {
    const { asset } = ws
    const [distance, setDistance] = useState(24)
    const [auto, setAuto] = useState(true)
    const [manual, setManual] = useState(0)
    const [layout, setLayout] = useState<"all" | "runtime">("all")
    const [wire, setWire] = useState(false)
    const [fov, setFov] = useState(68)
    const [tris, setTris] = useState<number[]>([])
    const [live, setLive] = useState<Live>()
    const [transition, setTransition] = useState<Transition>()
    const [sweep, setSweep] = useState<SweepRow[]>()
    const [draftT, setDraftT] = useState(thresholds)
    const [busy, setBusy] = useState("")
    const autoLod = lodForDistance(distance, thresholds)
    const shown = auto ? autoLod : manual
    const params = useRef({ distance, layout, shown, wire, fov })
    params.current = { distance, layout, shown, wire, fov }
    const v = useRef<{
        scene: T.Scene
        cam: T.PerspectiveCamera
        controls: OrbitControls
        probe: SilhouetteProbe
        meshes: T.Mesh[]
        grid?: T.GridHelper
        target: T.Vector3
        timer?: ReturnType<typeof setTimeout>
    }>(undefined)

    function measureSoon() {
        const s = v.current
        if (!s) return
        clearTimeout(s.timer)
        s.timer = setTimeout(() => {
            const x = v.current
            if (!x || x.meshes.length < 3) return
            place(x.cam, x.target, params.current.distance)
            const r = x.probe.compare(x.meshes, { position: x.cam.position.clone(), target: x.target, fov: params.current.fov })
            setLive({ iou: r.iou, pixels: r.pixels, height: r.screenHeight, scale: r.scale })
            stage.invalidate()
        }, 140)
    }
    function place(cam: T.PerspectiveCamera, target: T.Vector3, d: number, dir?: T.Vector3) {
        const n = (dir ?? cam.position.clone().sub(target)).normalize()
        if (!Number.isFinite(n.x) || n.lengthSq() < 0.5) n.set(0.55, 0.25, 0.8).normalize()
        const r = orbitRadiusForPivotDistance(target.toArray(), n.toArray(), d)
        cam.position.copy(target).addScaledVector(n, r)
        cam.lookAt(target)
        cam.near = Math.max(0.02, r / 400)
        cam.far = r * 8 + 400
    }

    useEffect(() => {
        const scene = new T.Scene()
        scene.background = new T.Color(0x262b33)
        studioLights(scene)
        const cam = new T.PerspectiveCamera(params.current.fov, 1, 0.05, 2000)
        cam.position.set(0.55, 0.25, 0.8)
        const controls = new OrbitControls(cam, stage.canvas)
        controls.enableZoom = false
        controls.enablePan = false
        controls.maxPolarAngle = Math.PI * 0.495
        const target = new T.Vector3()
        const probe = new SilhouetteProbe(stage.renderer)
        const s = {
            scene,
            cam,
            controls,
            probe,
            meshes: [] as T.Mesh[],
            target,
            grid: undefined as T.GridHelper | undefined,
            timer: undefined as ReturnType<typeof setTimeout> | undefined,
        }
        v.current = s
        const onChange = () => {
            stage.invalidate()
            measureSoon()
        }
        controls.addEventListener("change", onChange)
        const wheel = (e: WheelEvent) => {
            e.preventDefault()
            setDistance((d) => Math.min(250, Math.max(2, Math.round(d * (e.deltaY > 0 ? 1.1 : 1 / 1.1) * 10) / 10)))
        }
        stage.canvas.addEventListener("wheel", wheel, { passive: false })
        stage.setFrame(() => {
            const p = params.current
            const r = stage.renderer
            cam.fov = p.fov
            place(cam, target, p.distance)
            controls.target.copy(target)
            const cols = p.layout === "all" ? stage.columns(3) : [{ x: 0, y: 0, w: stage.width, h: stage.height }]
            cols.forEach((rect, i) => {
                const lod = p.layout === "all" ? i : p.shown
                s.meshes.forEach((m, j) => (m.visible = j === lod))
                stage.view(rect)
                cam.aspect = rect.w / rect.h
                cam.updateProjectionMatrix()
                r.render(scene, cam)
            })
        })
        return () => {
            clearTimeout(s.timer)
            stage.setFrame(undefined)
            stage.canvas.removeEventListener("wheel", wheel)
            controls.removeEventListener("change", onChange)
            controls.dispose()
            probe.dispose()
            s.meshes.forEach(disposeMesh)
            s.grid?.dispose()
            v.current = undefined
        }
    }, [stage])

    // LOD meshes of the active asset.
    useEffect(() => {
        const s = v.current
        if (!s) return
        s.meshes.forEach(disposeMesh)
        s.grid?.dispose()
        s.grid?.removeFromParent()
        let meshes: T.Mesh[]
        try {
            const m0 = build(asset)
            meshes = [m0, level(m0, 1), level(m0, 2)]
        } catch (e) {
            ws.notify("Cannot build model: " + String(e), "error")
            s.meshes = []
            return
        }
        for (const m of meshes) {
            m.geometry.computeBoundingBox()
            s.scene.add(m)
        }
        s.meshes = meshes
        const box = meshes[0].geometry.boundingBox!
        box.getCenter(s.target)
        s.grid = groundGrid(Math.max(30, Math.max(...box.getSize(new T.Vector3()).toArray())))
        s.scene.add(s.grid)
        setTris(meshes.map((m) => m.geometry.attributes.position.count / 3))
        setTransition(undefined)
        setSweep(undefined)
        applyWire(wire)
        measureSoon()
        stage.invalidate()
    }, [asset, stage])

    function applyWire(on: boolean) {
        for (const m of v.current?.meshes ?? []) (m.material as T.MeshStandardMaterial).wireframe = on
        stage.invalidate()
    }
    useEffect(() => {
        applyWire(wire)
    }, [wire])
    useEffect(() => {
        stage.invalidate()
        measureSoon()
    }, [distance, fov, layout, shown])
    useEffect(() => {
        setDraftT(thresholds)
    }, [thresholds])

    function directionAt(azimuthOffset: number) {
        const s = v.current!
        const cur = s.cam.position.clone().sub(s.target).normalize()
        const el = Math.asin(Math.max(-1, Math.min(1, cur.y)))
        const az = Math.atan2(cur.x, cur.z) + azimuthOffset
        return { dir: new T.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)), az }
    }
    function viewAt(d: number, dir: T.Vector3) {
        const s = v.current!
        const cam = new T.PerspectiveCamera(fov)
        place(cam, s.target, d, dir.clone())
        return { position: cam.position.clone(), target: s.target.clone(), fov }
    }

    function runTransitions() {
        const s = v.current
        if (!s || s.meshes.length < 3) return
        setBusy("transition")
        requestAnimationFrame(() => {
            const samples: TransitionSample[] = []
            let cutoffPixels = 0
            for (let k = 0; k < 4; k++) {
                const { dir, az } = directionAt((k * Math.PI) / 2)
                const deg = Math.round(((((az * 180) / Math.PI) % 360) + 360) % 360)
                for (const [from, to, d] of [
                    [0, 1, thresholds.near],
                    [1, 2, thresholds.far],
                ] as const) {
                    const r = s.probe.measure([s.meshes[from], s.meshes[to]], viewAt(d, dir))
                    samples.push({ from, to, distance: d, azimuth: deg, iou: maskIoU(r.masks[0], r.masks[1]), pixels: [r.pixels[0], r.pixels[1]] })
                }
                const c = s.probe.measure([s.meshes[2]], viewAt(thresholds.cutoff, dir))
                cutoffPixels = Math.max(cutoffPixels, c.pixels[0])
            }
            setTransition({ verdicts: judgeTransitions(samples, NOTICEABLE_IOU), cutoffPixels, at: new Date().toISOString(), fov })
            setBusy("")
            stage.invalidate()
        })
    }
    function runSweep() {
        const s = v.current
        if (!s || s.meshes.length < 3) return
        setBusy("sweep")
        requestAnimationFrame(() => {
            const { dir } = directionAt(0)
            const rows = DISTANCE_PRESETS.map((d) => {
                const r = s.probe.compare(s.meshes, viewAt(d, dir))
                return { d, lod: lodForDistance(d, thresholds), iou1: r.iou[1], iou2: r.iou[2], px0: r.pixels[0], height: r.screenHeight }
            })
            setSweep(rows)
            setBusy("")
            stage.invalidate()
        })
    }

    const tErr = thresholdError(draftT)
    const max = Math.max(thresholds.cutoff * 1.15, 160)
    const at = (d: number) => barPosition(d, max) * 100 + "%"
    const segs = [
        { from: 0, to: thresholds.near, label: "LOD 0", c: COLORS[0] },
        { from: thresholds.near, to: thresholds.far, label: "LOD 1", c: COLORS[1] },
        { from: thresholds.far, to: thresholds.cutoff, label: "LOD 2", c: COLORS[2] },
        { from: thresholds.cutoff, to: max, label: "culled", c: "#3a3f48" },
    ]
    const iouClass = (x: number | undefined) => (x === undefined ? "" : x < NOTICEABLE_IOU ? "bad" : x < 0.95 ? "warn" : "ok")
    const labels = layout === "all" ? [0, 1, 2] : [shown]
    return (
        <>
            <div className="ql-overlays">
                {labels.map((lod, i) => (
                    <div
                        key={i}
                        className={"caption ql-caption" + ((layout === "all" ? lod === shown : true) ? " ql-on" : "")}
                        style={{
                            left: layout === "all" ? `calc(${(i * 100) / 3}% + 10px)` : 10,
                            maxWidth: layout === "all" ? "calc(33.3% - 20px)" : "calc(100% - 20px)",
                        }}
                    >
                        {lod < 0 ? (
                            <>Culled beyond {thresholds.cutoff} m</>
                        ) : (
                            <>
                                L{lod} · {fmt(tris[lod])} tris{lod ? " · −" + pct(reduction(tris[0], tris[lod])) : ""}
                                {live && lod > 0 && <span className={iouClass(live.iou[lod])}> · IoU {live.iou[lod].toFixed(3)}</span>}
                                {(layout === "all" ? lod === shown : true) && <b> · {auto ? "auto" : "manual"}</b>}
                            </>
                        )}
                    </div>
                ))}
                <div className="ql-distance-badge">
                    {distance} m · {live ? fmt(live.height) + " px tall at " + SCREEN_HEIGHT + "p · " + fmt(live.pixels[0]) + " px covered" : "measuring…"}
                </div>
            </div>
            <div className="ql-tools ql-tools-col">
                <div className="ql-bar" aria-label="Switch distances">
                    {segs.map((s) => (
                        <div
                            key={s.label}
                            className="ql-seg-bar"
                            style={{ left: at(s.from), width: `calc(${at(s.to)} - ${at(s.from)})`, background: s.c }}
                            title={s.label + ": " + Math.round(s.from) + "–" + Math.round(s.to) + " m"}
                        >
                            <span>{s.label}</span>
                        </div>
                    ))}
                    {[thresholds.near, thresholds.far, thresholds.cutoff].map((d, i) => (
                        <div key={i} className="ql-mark" style={{ left: at(d) }}>
                            <span>{d} m</span>
                        </div>
                    ))}
                    {DISTANCE_PRESETS.map((d) => (
                        <button
                            key={d}
                            className="ql-tick"
                            style={{ left: at(d) }}
                            title={d + " m"}
                            aria-label={"Distance " + d + " m"}
                            onClick={() => setDistance(d)}
                        />
                    ))}
                    <div className="ql-cam" style={{ left: at(distance) }} title={"Camera " + distance + " m"} />
                </div>
                <div className="ql-toolrow">
                    <label className="ql-range">
                        <span className="ql-num">{distance} m</span>
                        <input
                            aria-label="Camera distance"
                            type="range"
                            min={2}
                            max={250}
                            step={0.5}
                            value={distance}
                            onChange={(e) => setDistance(+e.target.value)}
                        />
                    </label>
                    {DISTANCE_PRESETS.map((d) => (
                        <button key={d} className={distance === d ? "active" : ""} onClick={() => setDistance(d)}>
                            {d}
                        </button>
                    ))}
                    <span className="ql-sep" />
                    <div className="ql-seg">
                        <button className={auto ? "active" : ""} onClick={() => setAuto(true)}>
                            Auto LOD
                        </button>
                        {[0, 1, 2].map((i) => (
                            <button key={i} className={!auto && manual === i ? "active" : ""} onClick={() => (setAuto(false), setManual(i))}>
                                L{i}
                            </button>
                        ))}
                    </div>
                    <div className="ql-seg">
                        <button className={layout === "all" ? "active" : ""} onClick={() => setLayout("all")}>
                            All levels
                        </button>
                        <button className={layout === "runtime" ? "active" : ""} onClick={() => setLayout("runtime")}>
                            Runtime view
                        </button>
                    </div>
                    <button className={wire ? "active" : ""} aria-pressed={wire} onClick={() => setWire(!wire)}>
                        Wireframe
                    </button>
                    <select className="ql-select" aria-label="Field of view" value={fov} onChange={(e) => setFov(+e.target.value)}>
                        {FOVS.map((f) => (
                            <option key={f.v} value={f.v}>
                                FOV {f.label}
                            </option>
                        ))}
                    </select>
                </div>
            </div>
            <aside className="ql-side">
                <section>
                    <h4>Levels</h4>
                    <table className="ql-table">
                        <thead>
                            <tr>
                                <th>Level</th>
                                <th>Tris</th>
                                <th>Reduction</th>
                                <th>IoU vs L0</th>
                            </tr>
                        </thead>
                        <tbody>
                            {tris.map((t, i) => (
                                <tr key={i} className={shown === i ? "sel" : ""}>
                                    <td>
                                        <span className="ql-dot" style={{ background: COLORS[i] }} /> {i}
                                    </td>
                                    <td>{fmt(t)}</td>
                                    <td>{i ? pct(reduction(tris[0], t)) : "–"}</td>
                                    <td className={i ? iouClass(live?.iou[i]) : ""}>{i ? (live ? live.iou[i].toFixed(3) : "…") : "1.000"}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <p className="ql-note">
                        Silhouette IoU: flat coverage rendered offscreen at {distance} m, FOV {fov}°, {SCREEN_HEIGHT}p screen
                        {live && live.scale < 1 ? " (downscaled ×" + live.scale.toFixed(2) + ")" : ""}. Active level: {autoLod < 0 ? "culled" : "L" + autoLod}{" "}
                        (runtime rule).
                    </p>
                </section>
                <section>
                    <h4>Switch distances</h4>
                    <div className="ql-row ql-triple">
                        {(
                            [
                                ["near", "L1 from"],
                                ["far", "L2 from"],
                                ["cutoff", "Cull beyond"],
                            ] as const
                        ).map(([k, l]) => (
                            <label key={k} className="ql-field">
                                <span>{l}</span>
                                <input
                                    type="number"
                                    min={1}
                                    step={1}
                                    aria-label={l}
                                    value={draftT[k]}
                                    onChange={(e) => setDraftT({ ...draftT, [k]: +e.target.value })}
                                />
                            </label>
                        ))}
                    </div>
                    {tErr && <p className="ql-err">{tErr}</p>}
                    <div className="ql-row">
                        <button
                            className="ql-btn"
                            disabled={!!tErr || JSON.stringify(draftT) === JSON.stringify(thresholds)}
                            onClick={() => setThresholds(draftT)}
                        >
                            Apply
                        </button>
                        <button
                            disabled={JSON.stringify(thresholds) === JSON.stringify(RUNTIME_THRESHOLDS)}
                            onClick={() => setThresholds(RUNTIME_THRESHOLDS)}
                            title="runtime.js batchLevels defaults"
                        >
                            <RotateCcw />
                            Runtime 24 / 65 / 210
                        </button>
                    </div>
                </section>
                <section>
                    <h4>Transition check</h4>
                    <p className="ql-note">
                        Silhouette IoU between the two levels at each switch distance, 4 azimuths around the current view. Below {NOTICEABLE_IOU} counts as a
                        noticeable pop.
                    </p>
                    <button className="ql-btn" disabled={!!busy || tris.length < 3} onClick={runTransitions}>
                        <Play />
                        {busy === "transition" ? "Measuring…" : "Run transition check"}
                    </button>
                    {transition && (
                        <>
                            <table className="ql-table">
                                <thead>
                                    <tr>
                                        <th>Switch</th>
                                        <th>At</th>
                                        <th>Min</th>
                                        <th>Mean</th>
                                        <th>Result</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {transition.verdicts.map((t) => (
                                        <tr key={t.from + ">" + t.to} title={t.samples.map((x) => x.azimuth + "°: " + x.iou.toFixed(3)).join("\n")}>
                                            <td>
                                                L{t.from}→L{t.to}
                                            </td>
                                            <td>{t.distance} m</td>
                                            <td className={iouClass(t.min)}>{t.min.toFixed(3)}</td>
                                            <td>{t.mean.toFixed(3)}</td>
                                            <td className={t.noticeable ? "bad" : "ok"}>{t.noticeable ? "noticeable" : "smooth"}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            <div className="ql-azimuths">
                                {transition.verdicts.map((t) => (
                                    <div key={t.from + ">" + t.to}>
                                        L{t.from}→L{t.to}:{" "}
                                        {t.samples.map((x) => (
                                            <span key={x.azimuth} className={iouClass(x.iou)}>
                                                {x.azimuth}° {x.iou.toFixed(3)}{" "}
                                            </span>
                                        ))}
                                    </div>
                                ))}
                            </div>
                            <p className="ql-note">
                                L2 at cull distance {thresholds.cutoff} m covers up to {fmt(transition.cutoffPixels)} px before it disappears (FOV{" "}
                                {transition.fov}°).
                            </p>
                        </>
                    )}
                </section>
                <section>
                    <h4>Distance sweep</h4>
                    <button className="ql-btn" disabled={!!busy || tris.length < 3} onClick={runSweep}>
                        <Play />
                        {busy === "sweep" ? "Measuring…" : "Run distance sweep"}
                    </button>
                    {sweep && (
                        <table className="ql-table">
                            <thead>
                                <tr>
                                    <th>Dist.</th>
                                    <th>Level</th>
                                    <th>L1 IoU</th>
                                    <th>L2 IoU</th>
                                    <th>Height</th>
                                    <th>Pixels</th>
                                </tr>
                            </thead>
                            <tbody>
                                {sweep.map((r) => (
                                    <tr key={r.d} className={r.d === distance ? "sel" : ""} onClick={() => setDistance(r.d)}>
                                        <td>{r.d} m</td>
                                        <td>{r.lod < 0 ? "culled" : "L" + r.lod}</td>
                                        <td className={iouClass(r.iou1)}>{r.iou1.toFixed(3)}</td>
                                        <td className={iouClass(r.iou2)}>{r.iou2.toFixed(3)}</td>
                                        <td>{fmt(r.height)} px</td>
                                        <td>{fmt(r.px0)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </section>
            </aside>
        </>
    )
}
