/**
 * Monte Sole road drive preview (ported from the original Quality Lab). The asset is instanced along the circuit with
 * runtime.js batchLevels, so LOD switching uses the same code path as the game.
 */
import { useEffect, useRef, useState } from "react"
import * as T from "three"
import { Play, Pause } from "lucide-react"
import { build } from "../../model"
import { level } from "../../quality"
import { batchLevels } from "../../runtime.js"
import track from "../../track.json"
import { disposeMesh } from "./stage"
import type { TabContext } from "./shared"
import type { Thresholds } from "./lodMath"

function circuit(scene: T.Scene, models: T.Mesh[], t: Thresholds) {
    const curve = new T.CatmullRomCurve3(
        track.line.map(([x, y, z]) => new T.Vector3(x, y, z)),
        true
    )
    curve.arcLengthDivisions = 4000
    const length = curve.getLength()
    const frame = (d: number, x = 0) => {
        const u = (((d / length) % 1) + 1) % 1,
            p = curve.getPointAt(u),
            tan = curve.getTangentAt(u),
            side = new T.Vector3(-tan.z, 0, tan.x).normalize()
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
    models[0].geometry.computeBoundingBox()
    const bounds = models[0].geometry.boundingBox!.getSize(new T.Vector3())
    const transforms: T.Matrix4[] = []
    for (let d = 0; d < length; d += Math.max(14, bounds.x + 6)) {
        for (const s of [-1, 1]) {
            const { p, yaw } = frame(d, s * (w + 2 + bounds.z * 0.5))
            transforms.push(new T.Matrix4().makeRotationY(yaw + (s > 0 ? Math.PI : 0)).setPosition(p))
        }
    }
    const batch = batchLevels(models, transforms, t.near, t.far, t.cutoff)
    scene.add(batch.root)
    return {
        length,
        count: transforms.length,
        visible: () => batch.batches.map((b: T.InstancedMesh) => b.count),
        update(cam: T.PerspectiveCamera, d: number) {
            const p = frame(d, 7).p
            cam.position.copy(p)
            cam.position.y += 2.45
            cam.lookAt(frame(d + 21, 11).p.add(new T.Vector3(0, 2.1, 0)))
            batch.update(cam)
        },
        clear() {
            batch.dispose()
            for (const m of resources) disposeMesh(m)
        },
    }
}

export function DriveTab({ stage, ws, thresholds }: TabContext) {
    const { asset } = ws
    const [playing, setPlaying] = useState(true)
    const [speed, setSpeed] = useState(120)
    const [light, setLight] = useState(1)
    const [instances, setInstances] = useState(0)
    const [progress, setProgress] = useState(0)
    const [counts, setCounts] = useState<number[]>([0, 0, 0])
    const params = useRef({ playing, speed, light })
    params.current = { playing, speed, light }
    const pos = useRef(0)

    useEffect(() => {
        const scene = new T.Scene()
        scene.background = new T.Color(0x9bd5f7)
        scene.fog = new T.Fog(0xd0e7f0, 45, 190)
        const sun = new T.DirectionalLight(0xffefd7, 2.1)
        sun.position.set(6, 9, 4)
        const sky = new T.HemisphereLight(0xfffaff, 0xf4ddce, 1.8)
        scene.add(sky, sun)
        const cam = new T.PerspectiveCamera(68, 1, 0.05, 1600)
        let models: T.Mesh[]
        try {
            const m = build(asset)
            models = [m, level(m, 1), level(m, 2)]
        } catch (e) {
            ws.notify("Cannot build model: " + String(e), "error")
            return
        }
        const road = circuit(scene, models, thresholds)
        setInstances(road.count)
        let tick = -1
        stage.setFrame((dt) => {
            const v = params.current
            if (v.playing) pos.current = (pos.current + (dt * v.speed) / 3.6) % road.length
            sun.intensity = 2.1 * v.light
            sky.intensity = 1.8 * v.light
            stage.view({ x: 0, y: 0, w: stage.width, h: stage.height })
            cam.aspect = stage.width / stage.height
            cam.updateProjectionMatrix()
            road.update(cam, pos.current)
            stage.renderer.render(scene, cam)
            if (Math.floor(pos.current) !== Math.floor(tick)) {
                setProgress(Math.round(pos.current))
                setCounts(road.visible())
            }
            tick = pos.current
        })
        return () => {
            stage.setFrame(undefined)
            stage.continuous = false
            road.clear()
            models.forEach(disposeMesh)
        }
    }, [asset, stage, thresholds])

    useEffect(() => {
        stage.continuous = playing
        stage.invalidate()
    }, [playing, stage, asset, thresholds])
    useEffect(() => {
        stage.invalidate()
    }, [light])

    return (
        <>
            <div className="ql-overlays">
                <div className="caption ql-caption ql-wide" style={{ left: 10 }}>
                    Monte Sole · {progress} m · {instances} instances · Auto LOD
                </div>
                <div className="ql-distance-badge">
                    Visible L0 {counts[0]} · L1 {counts[1]} · L2 {counts[2]} · switches {thresholds.near} / {thresholds.far} m, cull {thresholds.cutoff} m
                </div>
            </div>
            <div className="ql-tools">
                <button className="primary" onClick={() => setPlaying(!playing)}>
                    {playing ? <Pause /> : <Play />}
                    Drive
                </button>
                <label className="ql-range">
                    <span className="ql-num">{speed} km/h</span>
                    <input aria-label="Speed" type="range" min={0} max={300} value={speed} onChange={(e) => setSpeed(+e.target.value)} />
                </label>
                <button
                    onClick={() => {
                        pos.current = 0
                        setProgress(0)
                        stage.invalidate()
                    }}
                >
                    Restart
                </button>
                <label className="ql-range">
                    Light
                    <input type="range" min=".25" max="1.8" step=".05" value={light} onChange={(e) => setLight(+e.target.value)} />
                </label>
            </div>
            <aside className="ql-side">
                <section>
                    <h4>Road preview</h4>
                    <p className="ql-note">
                        The current edit is instanced on both road sides of the Monte Sole circuit (track.json) and switched with runtime.js batchLevels, the
                        game's own LOD code. Switch distances follow the LOD Inspector settings.
                    </p>
                    <p className="ql-note">Apex Rush ↗ in the header opens the full game preview with this asset.</p>
                </section>
            </aside>
        </>
    )
}
