import React, { useEffect, useRef, useState } from "react"
import * as T from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { X, Play, Pause, Download, Camera } from "lucide-react"
import { type Asset, preset } from "./catalog"
import { build, stats } from "./model"
import { audit, level, dispose, ready, dna, type Model } from "./quality"
import { batchLevels } from "./runtime.js"
import { sources } from "./tools3d"
import track from "./track.json"
import { glb } from "./glb"

function circuit(scene: T.Scene, models: Model[]) {
    const curve = new T.CatmullRomCurve3(
        track.line.map(([x, y, z]) => new T.Vector3(x, y, z)),
        true
    )
    curve.arcLengthDivisions = 4000
    const length = curve.getLength()
    const frame = (d: number, x = 0) => {
        const u = (((d / length) % 1) + 1) % 1,
            p = curve.getPointAt(u),
            t = curve.getTangentAt(u),
            side = new T.Vector3(-t.z, 0, t.x).normalize()
        return { p: p.addScaledVector(side, x), yaw: Math.atan2(side.x, side.z) }
    }
    const w = track.halfWidth
    const resources: T.Mesh[] = []
    function strip(left: number, right: number, y: number, color: number, dashed = false) {
        const v: number[] = []
        for (let i = 0; i < track.line.length; i++) {
            if (dashed && i % 3 !== 0) continue
            const a = (i / track.line.length) * length,
                b = ((i + 1) / track.line.length) * length
            for (const [d, x] of [
                [a, left],
                [a, right],
                [b, right],
                [a, left],
                [b, right],
                [b, left],
            ]) {
                const p = frame(d, x).p
                v.push(p.x, p.y + y, p.z)
            }
        }
        const geo = new T.BufferGeometry()
        geo.setAttribute("position", new T.Float32BufferAttribute(v, 3))
        const m = new T.Mesh(geo, new T.MeshBasicMaterial({ color, side: T.DoubleSide }))
        scene.add(m)
        resources.push(m)
    }
    strip(-w, w, 0, 0x555965)
    strip(-0.12, 0.12, 0.025, 0xffefcf, true)
    for (const s of [-1, 1]) {
        strip(s * w, s * (w + 80), -0.07, 0x99ac6d)
        strip(s * (w - 0.38), s * w, 0.018, 0xf7eed4)
        strip(s * w, s * (w + 1.15), 0.012, 0xf5edcf)
        strip(s * w, s * (w + 1.15), 0.028, 0xe45337, true)
    }
    const bounds = models[0].geometry.boundingBox!.getSize(new T.Vector3())
    const transforms: T.Matrix4[] = []
    for (let d = 0; d < length; d += Math.max(14, bounds.x + 6)) {
        for (const s of [-1, 1]) {
            const { p, yaw } = frame(d, s * (w + 2 + bounds.z * 0.5))
            transforms.push(new T.Matrix4().makeRotationY(yaw + (s > 0 ? Math.PI : 0)).setPosition(p))
        }
    }
    const batch = batchLevels(models, transforms)
    scene.add(batch.root)
    return {
        length,
        count: transforms.length,
        update(cam: T.PerspectiveCamera, d: number) {
            const p = frame(d, 7).p
            cam.position.copy(p)
            cam.position.y += 2.45
            cam.lookAt(frame(d + 21, 11).p.add(new T.Vector3(0, 2.1, 0)))
            batch.update(cam)
        },
        clear() {
            batch.dispose()
            for (const m of resources) {
                m.geometry.dispose()
                ;(m.material as T.Material).dispose()
            }
        },
    }
}
export function Lab({ a, base, close, download }: { a: Asset; base: Asset; close: () => void; download: (d: Blob | string, n: string) => void }) {
    const host = useRef<HTMLDivElement>(null)
    const [race, R] = useState(false),
        [playing, P] = useState(false),
        [speed, S] = useState(120),
        [lod, L] = useState(0),
        [distance, D] = useState(0),
        [budget, B] = useState(5000),
        [light, H] = useState(1),
        [reports, Q] = useState<ReturnType<typeof audit>[]>([]),
        [instances, I] = useState(0),
        [progress, U] = useState(0),
        [loading, E] = useState("")
    const params = useRef({ playing, speed, lod, distance, light })
    params.current = { playing, speed, lod, distance, light }
    const pos = useRef(0)
    useEffect(() => {
        let dead = false,
            stop = () => {}
        ready
            .then(() => {
                if (dead) return
                const orig = sources[a.kind] ? build(preset(a.kind), false, true) : build(base)
                const m = build(a),
                    models = [m, level(m, 1), level(m, 2)]
                Q([orig, ...models].map((m) => audit(m, Number.MAX_SAFE_INTEGER)))
                const el = host.current!,
                    r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
                r.setPixelRatio(Math.min(1.5, devicePixelRatio))
                el.append(r.domElement)
                const scene = new T.Scene(),
                    cam = new T.PerspectiveCamera(race ? 68 : 38, 1, 0.05, 1600)
                const controls = new OrbitControls(cam, r.domElement)
                controls.enabled = !race
                controls.enablePan = false
                controls.enableZoom = false
                const size = m.geometry.boundingBox!.getSize(new T.Vector3()),
                    span = Math.max(...size.toArray())
                const sun = new T.DirectionalLight(0xffefd7, 2.1)
                sun.position.set(6, 9, 4)
                const sky = new T.HemisphereLight(0xfffaff, 0xf4ddce, 1.8)
                scene.add(sky, sun)
                scene.background = new T.Color(race ? 0x9bd5f7 : 0x303741)
                let road: ReturnType<typeof circuit> | undefined, grid: T.GridHelper | undefined
                if (race) {
                    scene.fog = new T.Fog(0xd0e7f0, 45, 190)
                    road = circuit(scene, models)
                    I(road.count)
                } else {
                    const b = orig.geometry.boundingBox!.getSize(new T.Vector3())
                    orig.scale.setScalar(span / Math.max(...b.toArray()))
                    grid = new T.GridHelper(span * 9, 45, 0x616d7d, 0x444e5c)
                    scene.add(grid, orig, ...models)
                    controls.target.set(0, size.y / 2, 0)
                    cam.position.set(0.66, 0.44, 1).add(controls.target)
                    controls.update()
                }
                let last = performance.now(),
                    tick = 0,
                    w = 0,
                    h = 0,
                    previous = "",
                    dirty = true
                controls.addEventListener("change", () => (dirty = true))
                r.setAnimationLoop((time) => {
                    const v = params.current,
                        dt = Math.min(0.1, (time - last) / 1000)
                    last = time
                    if (w !== el.clientWidth || h !== el.clientHeight) {
                        w = el.clientWidth
                        h = el.clientHeight
                        r.setSize(w, h)
                        cam.aspect = w / h / (race ? 1 : 2)
                        cam.updateProjectionMatrix()
                        dirty = true
                    }
                    const key = JSON.stringify(v)
                    if (!dirty && !v.playing && key === previous && tick === pos.current) return
                    previous = key
                    dirty = false
                    sun.intensity = 2.1 * v.light
                    sky.intensity = 1.8 * v.light
                    if (road) {
                        if (v.playing) pos.current = (pos.current + (dt * v.speed) / 3.6) % road.length
                        road.update(cam, pos.current)
                        if (Math.floor(pos.current) !== Math.floor(tick)) U(Math.round(pos.current))
                        r.render(scene, cam)
                    } else {
                        const d = v.distance || (span * 2.42) / Math.min(1, cam.aspect)
                        cam.position.sub(controls.target).setLength(d).add(controls.target)
                        controls.autoRotate = v.playing
                        controls.autoRotateSpeed = 2
                        controls.update(dt)
                        r.setScissorTest(true)
                        for (let i = 0; i < 2; i++) {
                            orig.visible = !i
                            models.forEach((m, j) => (m.visible = i === 1 && j === v.lod))
                            r.setScissor((i * w) / 2, 0, w / 2, h)
                            r.setViewport((i * w) / 2, 0, w / 2, h)
                            r.render(scene, cam)
                        }
                    }
                    tick = pos.current
                })
                stop = () => {
                    r.setAnimationLoop(null)
                    controls.dispose()
                    road?.clear()
                    grid?.dispose()
                    ;[orig, ...models].forEach(dispose)
                    r.dispose()
                    r.domElement.remove()
                }
            })
            .catch((err) => E(String(err)))
        return () => {
            dead = true
            stop()
        }
    }, [race, a])
    const focus = reports[lod + 1]
    return (
        <div className="lab">
            <div className="labhead">
                <strong>Quality Lab</strong>
                <i />
                {a.name}
                <div className="spacer" />
                <button
                    className={!race ? "active" : ""}
                    onClick={() => {
                        R(false)
                        P(false)
                    }}
                >
                    Compare
                </button>
                <button
                    className={race ? "active" : ""}
                    onClick={() => {
                        R(true)
                        P(true)
                    }}
                >
                    Monte Sole
                </button>
                <button
                    className="game"
                    onClick={() => {
                        P(false)
                        sessionStorage.setItem("forma.preview", JSON.stringify(a))
                        window.open("/.racing/monte-sole.html", "_blank")
                    }}
                >
                    Apex Rush ↗
                </button>
                <button
                    aria-label="Capture comparison"
                    onClick={() => {
                        const canvas = host.current?.querySelector("canvas")
                        if (canvas) download(canvas.toDataURL(), a.name + "-lab.png")
                    }}
                >
                    <Camera />
                </button>
                <button aria-label="Close lab" onClick={close}>
                    <X />
                </button>
            </div>
            <div className="labview">
                <div ref={host} className="labcanvas" />
                {race ? (
                    <div className="caption">
                        Monte Sole · {progress} m · {instances} instances · Auto LOD
                    </div>
                ) : (
                    <>
                        <div className="divider" />
                        <div className="caption">
                            {sources[a.kind] ? "Racing · static" : "Saved / preset"} · {reports[0]?.triangles} tris
                        </div>
                        <div className="caption second">
                            Studio · LOD {lod} · {focus?.triangles} tris
                        </div>
                    </>
                )}
                {loading && <p>{loading}</p>}
            </div>
            <div className="labtools">
                <button className="primary" onClick={() => P(!playing)}>
                    {playing ? <Pause /> : <Play />}
                    {race ? "Drive" : "Spin"}
                </button>
                {race ? (
                    <>
                        <label>
                            {speed} km/h
                            <input type="range" min={0} max={300} value={speed} onChange={(e) => S(+e.target.value)} />
                        </label>
                        <button
                            onClick={() => {
                                pos.current = 0
                                U(0)
                            }}
                        >
                            Restart
                        </button>
                    </>
                ) : (
                    <>
                        <label>
                            {distance ? distance + " m" : "Fit"}
                            <input aria-label="Distance" type="range" min={0} max={200} value={distance} onChange={(e) => D(+e.target.value)} />
                        </label>
                        {[0, 1, 2].map((i) => (
                            <button key={i} className={lod === i ? "active" : ""} onClick={() => L(i)}>
                                LOD {i}
                            </button>
                        ))}
                        <button onClick={async () => download(new Blob([await glb(a, lod)]), a.kind + "-lod" + lod + ".glb")}>
                            <Download />
                            GLB
                        </button>
                    </>
                )}
                <label>
                    Light
                    <input type="range" min=".25" max="1.8" step=".05" value={light} onChange={(e) => H(+e.target.value)} />
                </label>
            </div>
            <div className="labinfo">
                <span>
                    {dna(a).source} · {a.style ?? "Custom"} · {a.surface ?? "Matte"}
                </span>
                {!race && (
                    <>
                        <label>
                            Budget <input type="number" min="1" value={budget} onChange={(e) => B(+e.target.value)} />
                        </label>
                        <span className={focus && focus.triangles > budget ? "warn" : "good"}>
                            {focus && focus.triangles > budget ? "Over budget" : "Within budget"}
                        </span>
                        <span>{focus?.warnings.join(" · ") || "Geometry checked"}</span>
                    </>
                )}
                {race && <span>Racing route · studio road preview · LOD at 24 / 65 m</span>}
            </div>
        </div>
    )
}
