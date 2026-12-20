import { composition, compareLayouts, layoutSpec } from "./composition"
import { playtest } from "./playtest"
import { api } from "../library/client"
import { useEffect, useState } from "react"
import * as T from "three"
import { Num, Row, Select, Vec, Check, ColorField } from "./controls"
import { mat, bodySettings, audioSettings, streamingSettings, type World, type Vec3 } from "./schema"
import { production } from "./production"
import type { WorldView, Sel } from "./view"
import type { Action } from "./workshop"
import { bakeNav, walkSurface, type Options } from "./navigation"
import { landscapeSteps } from "../terrain/landscape"
import { runTerrainEdit } from "../terrain/edits"

import { TerrainState } from "../terrain/compose"
import { editorStore } from "../terrain/client"

export const productionTabs = ["Compose", "Gameplay", "Surfaces", "Physics", "Audio"] as const
type Panel = {
    w: World
    view: WorldView | null
    sel: Sel
    tab: (typeof productionTabs)[number]
    apply: (a: Action) => void
    commit: (w: World) => void
    options: Options
    pick: (fn: (v: Vec3) => void) => void
    message: (s: string) => void
}
export function ProductionPanel({ w, view, sel, tab, apply, commit, options, pick, message }: Panel) {
    const [p, pos] = useState<Vec3>([0, 0, 0]),
        [q, end] = useState<Vec3>([10, 0, 10])
    const [seed, setSeed] = useState(7),
        [theme, setTheme] = useState("harbor"),
        [rows, setRows] = useState(2),
        [floors, setFloors] = useState(2),
        [span, setSpan] = useState(96),
        [prefab, setPrefab] = useState("")
    const [land, setLand] = useState("coast"),
        [species, setSpecies] = useState("mixed"),
        [count, setCount] = useState(20),
        [radius, setRadius] = useState(10),
        [relation, setRelation] = useState("chairs")
    const [slot, setSlot] = useState("wood"),
        [pattern, setPattern] = useState("grain"),
        [design, setDesign] = useState("warning"),
        [color, setColor] = useState("#ecc234"),
        [vertical, setVertical] = useState(false),
        [yaw, setYaw] = useState(0),
        [strength, setStrength] = useState(0.6)
    const [venue, setVenue] = useState("studio"),
        [width, setWidth] = useState(18),
        [depth, setDepth] = useState(12)
    const [substrate, setSubstrate] = useState("plain"),
        [grime, setGrime] = useState(0)
    const [query, setQuery] = useState(""),
        [memory, setMemory] = useState<{ colors: string[]; source: string; revision: number; samples: number }>()
    const [report, setReport] = useState<ReturnType<typeof composition>>()
    const [layouts, setLayouts] = useState<ReturnType<typeof compareLayouts>>()
    const [building, setBuilding] = useState(""),
        [part, setPart] = useState("facade"),
        [roof, setRoof] = useState("gable")
    const [pitch, setPitch] = useState(32),
        [steps, setSteps] = useState(18),
        [balcony, setBalcony] = useState(1.1)
    const [race, setRace] = useState<ReturnType<typeof playtest>>()
    const [effect, setEffect] = useState("smoke"),
        [scale, setScale] = useState(1)
    const [sky, setSky] = useState<NonNullable<World["atmosphere"]>>(w.atmosphere ?? { hour: 14, wind: 0.6, mist: 0.1, bake: false })
    const [stream, setStream] = useState(w.streaming ?? streamingSettings.parse({}))
    const [area, setArea] = useState(w.navigation ?? { center: [0, 0] as [number, number], cell: 0.5, size: [80, 80] as [number, number] })
    const [scan, setScan] = useState<ReturnType<typeof bakeNav>>(),
        [overlay, layer] = useState("Walkable")
    const [name, setName] = useState("zone1"),
        [audio, setAudio] = useState(audioSettings.parse({ position: [0, 1.5, 0], size: [8, 3, 8], kind: "room" }))
    const [body, setBody] = useState(bodySettings.parse({ kind: "door" }))
    const id = sel?.id ?? ""
    useEffect(() => setScan(undefined), [area])
    useEffect(() => {
        setScan(undefined)
        if (id) setBody(w.bodies?.[id] ?? bodySettings.parse({ kind: "door" }))
    }, [w, id])
    const number = (label: string, v: number, set: (n: number) => void, min = 0, max = 200, step = 0.1) => (
        <Row label={label}>
            <Num value={v} onChange={set} min={min} max={max} step={step} />
        </Row>
    )
    const menu = (label: string, v: string, choices: readonly string[], set: (s: string) => void) => (
        <Row label={label}>
            <Select value={v} options={choices} onChange={set} />
        </Row>
    )
    const text = (label: string, v: string, set: (s: string) => void) => (
        <Row label={label}>
            <input value={v} onChange={(e) => set(e.target.value)} />
        </Row>
    )
    const btn = (label: string, fn: () => unknown) => (
        <button
            type="button"
            className="sc-btn"
            onClick={() => {
                message("")
                Promise.resolve()
                    .then(fn)
                    .catch((e) => message(e.message))
            }}
        >
            {label}
        </button>
    )
    const xyz = (label: string, v: Vec3, set: (v: Vec3) => void) => (
        <Row label={label}>
            <Vec value={v} onChange={(v) => set(v as Vec3)} />
        </Row>
    )
    const origin = (
        <>
            {xyz("Origin", p, pos)}
            {btn("Pick origin", () => pick(pos))}
        </>
    )
    const target = building || w.buildings[0]?.id || ""
    useEffect(() => {
        setLayouts(undefined)
    }, [w, p, span, rows, floors, seed])
    useEffect(() => {
        setReport(undefined)
    }, [w, area])
    useEffect(() => {
        if (sel?.coll === "buildings") setBuilding(sel.id)
        else if (building && !w.buildings.some((b) => b.id === building)) setBuilding("")
    }, [w, sel?.coll, id])
    useEffect(() => {
        const b = w.buildings.find((b) => b.id === target)
        if (b) {
            setRoof(b.roof.type)
            setPitch(b.roof.pitch)
            setSteps(w.modules.find((m) => m.building === target && m.kind === "stairs")?.steps ?? 18)
        }
    }, [w, target])
    const run = (a: unknown) => apply(production.parse(a))
    useEffect(() => {
        setRace(undefined)
    }, [scan, q])
    const route = scan?.route(p, q)
    useEffect(() => {
        if (!view || tab !== "Gameplay" || !scan) return
        const heat = overlay === "Heat",
            choke = overlay === "Chokes"
        const data =
            overlay === "Contact"
                ? (race?.contacts ?? [])
                : heat
                  ? scan.summary.heat.map((h) => [h.center[0], 0.4, h.center[1]])
                  : choke
                    ? scan.summary.bottlenecks
                    : scan.points
        const size = overlay === "Contact" ? 0.42 : heat ? 15 : choke ? 0.65 : scan.cell * 0.93
        const g = new T.BoxGeometry(size, 0.045, size),
            m = new T.MeshBasicMaterial({ transparent: true, opacity: 0.48, depthWrite: false, depthTest: !heat })
        const instances = new T.InstancedMesh(g, m, data.length)
        instances.name = "Gameplay overlay"
        data.forEach(([x, y, z], i) => {
            instances.setMatrixAt(i, new T.Matrix4().makeTranslation(x, y + 0.045, z))
            instances.setColorAt(
                i,
                heat
                    ? new T.Color().setHSL(0.32 * (1 - scan.summary.heat[i].solids / Math.max(1, scan.summary.heat[0].solids)), 0.9, 0.5)
                    : new T.Color(choke || overlay === "Contact" ? "#ff6330" : "#16b995")
            )
        })
        view.scene.add(instances)
        view.setMeasure(scan.route(p, q)?.path ?? [], "path")
        return () => {
            instances.removeFromParent()
            instances.dispose()
            m.dispose()
            g.dispose()
            view.setMeasure([], "path")
        }
    }, [view, scan, tab, overlay, p, q, race])
    useEffect(() => {
        if (!view || tab !== "Audio") return
        const b = new T.Box3Helper(new T.Box3().setFromCenterAndSize(new T.Vector3(...audio.position), new T.Vector3(...audio.size)), 0x55beef)
        view.scene.add(b)
        return () => {
            b.removeFromParent()
            b.dispose()
        }
    }, [view, audio, tab])
    if (tab === "Gameplay")
        return (
            <>
                <strong>Navigation & visibility</strong>
                <Row label="Center">
                    <Vec labels="XZ" value={area.center} onChange={(v) => setArea({ ...area, center: v as [number, number] })} />
                </Row>
                <Row label="Size">
                    <Vec labels="XZ" value={area.size} onChange={(v) => setArea({ ...area, size: v as [number, number] })} />
                </Row>
                {number("Cell", area.cell, (cell) => setArea({ ...area, cell }), 0.15, 4, 0.05)}
                {origin}
                {xyz("Goal", q, end)}
                {btn("Pick goal", () => pick(end))}
                {menu("Overlay", overlay, ["Walkable", "Chokes", "Heat", "Contact"], layer)}
                {btn("Analyze map", () =>
                    setScan(bakeNav(w, area, { ...options, walkable: view && w.terrain ? walkSurface(w, view.terrain.state) : undefined }))
                )}
                {scan && (
                    <div className="ws-part">
                        <strong>
                            {scan.summary.cells} cells · {scan.summary.components} regions
                        </strong>
                        <small>
                            {route ? route.length + " m path" : "No route"} ·{" "}
                            {scan.sight([p[0], p[1] + w.settings.player.eye, p[2]], [q[0], q[1] + w.settings.player.eye, q[2]])
                                ? "Clear sight"
                                : "Sight blocked"}
                        </small>
                        {scan.summary.pairs.map((r) => (
                            <small key={r.to}>
                                {r.from} → {r.to} · {r.meters === null ? "Disconnected" : r.meters + " m · " + r.seconds + " s at 5 m/s"}
                            </small>
                        ))}
                        {scan.summary.spawns.map((s) => (
                            <small key={s.id}>
                                {s.id} · {s.walkable ? "walkable" : "blocked"} · cover {s.cover}/8 · visible to {s.visible.join(", ") || "none"}
                            </small>
                        ))}
                        {btn("Race bots to goal", () => {
                            setRace(playtest(w, scan, q))
                            layer("Contact")
                        })}
                        {race && (
                            <>
                                <strong>Arrival gap {race.gap ?? "-"} s</strong>
                                {race.bots.map((b) => (
                                    <small key={b.id}>
                                        {b.id} / {b.seconds === null ? "blocked" : b.seconds + " s"} / exposed {b.exposure} s
                                    </small>
                                ))}
                                {race.warnings.map((x) => (
                                    <small key={x}>{x}</small>
                                ))}
                            </>
                        )}
                        {btn("Include navigation in export", () => run({ op: "navmesh", area }))}
                    </div>
                )}
                <strong>Composition</strong>
                {btn("Review area", () => setReport(composition(w, area, options)))}
                {report && (
                    <>
                        <small>
                            {report.empty} open / {report.repeated} repetitive / 36 zones
                        </small>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(6,1fr)", gap: 2 }}>
                            {report.cells.map((c, i) => (
                                <button
                                    type="button"
                                    key={i}
                                    style={{ background: c.repeated ? "#994923" : c.count ? "#266756" : "#414756", color: "white", border: 0, padding: 4 }}
                                    title={"Frame " + c.x.toFixed(1) + ", " + c.z.toFixed(1)}
                                    onClick={() =>
                                        view?.frame({
                                            min: [c.x - area.size[0] / 12, 0, c.z - area.size[1] / 12],
                                            max: [c.x + area.size[0] / 12, Math.max(3, c.height), c.z + area.size[1] / 12],
                                        })
                                    }
                                >
                                    {c.count}
                                </button>
                            ))}
                        </div>
                        {report.hints.map((s) => (
                            <small key={s}>{s}</small>
                        ))}
                    </>
                )}
                <strong>Streaming & LOD</strong>
                {(["tile", "radius", "near", "far"] as const).map((k) => (
                    <div key={k}>{number(k, stream[k], (n) => setStream({ ...stream, [k]: n }), 1, 1000, 1)}</div>
                ))}
                <Check label="Adaptive streaming" value={stream.adaptive ?? false} onChange={(adaptive) => setStream({ ...stream, adaptive: adaptive || undefined })} />
                <Check label="Occlusion culling" value={stream.occlusion} onChange={(occlusion) => setStream({ ...stream, occlusion })} />
                {number("Tile budget MB", stream.budgetMB ?? 0, (v) => setStream({ ...stream, budgetMB: v || undefined }), 0, 4096, 1)}
                <small>0 = unlimited GLB bytes</small>
                {number("Parallel loads", stream.parallel ?? 4, (parallel) => setStream({ ...stream, parallel }), 1, 16, 1)}
                {btn("Enable streaming export", () => run({ op: "optimize", settings: stream }))}
                {w.streaming && btn("Disable streaming", () => commit({ ...w, streaming: undefined }))}
            </>
        )
    if (tab === "Physics")
        return (
            <>
                <strong>{id || "Select a block, mesh or group"}</strong>
                {menu("Behavior", body.kind, bodySettings.shape.kind.options, (v) =>
                    setBody({ ...body, kind: v as typeof body.kind, travel: v === "door" ? 1.57 : 3 })
                )}
                {menu("Joint", body.joint, bodySettings.shape.joint.unwrap().options, (v) => setBody({ ...body, joint: v as typeof body.joint }))}
                {xyz("Axis", body.axis, (axis) => setBody({ ...body, axis }))}
                {btn("Pick pivot", () => pick((pivot) => setBody({ ...body, pivot })))}
                {body.pivot && (
                    <>
                        {xyz("Pivot", body.pivot, (pivot) => setBody({ ...body, pivot }))}
                        {btn("Auto pivot", () => setBody({ ...body, pivot: undefined }))}
                    </>
                )}
                {number("Travel m / rad", body.travel, (travel) => setBody({ ...body, travel }), -500, 500)}
                {number("Mass kg", body.mass, (mass) => setBody({ ...body, mass }), 0, 100000)}
                {number("Friction", body.friction, (friction) => setBody({ ...body, friction }), 0, 2, 0.05)}
                {number("Bounce", body.bounce, (bounce) => setBody({ ...body, bounce }), 0, 1, 0.05)}
                {body.kind === "switch" && text("Target ID", body.target ?? "", (target) => setBody({ ...body, target: target || undefined }))}
                {body.kind === "breakable" && (
                    <>
                        {number("Health", body.health, (health) => setBody({ ...body, health }), 1, 5000, 1)}
                        {number("Pieces", body.pieces, (pieces) => setBody({ ...body, pieces }), 2, 64, 1)}
                    </>
                )}
                {btn("Attach behavior", () => run({ op: "body", id, item: body }))}
                {w.bodies?.[id] && btn("Remove behavior", () => run({ op: "body", id, item: null }))}
            </>
        )
    if (tab === "Audio")
        return (
            <>
                {menu("Saved", w.audioZones?.[name] ? name : "", ["", ...Object.keys(w.audioZones ?? {})], (v) => {
                    if (v) {
                        setName(v)
                        setAudio(w.audioZones![v])
                    }
                })}
                {text("ID", name, setName)}
                {menu("Type", audio.kind, audioSettings.shape.kind.options, (v) => setAudio({ ...audio, kind: v as typeof audio.kind }))}
                {xyz("Center", audio.position, (position) => setAudio({ ...audio, position }))}
                {btn("Pick sound position", () => pick((position) => setAudio({ ...audio, position })))}
                {xyz("Size", audio.size, (size) => setAudio({ ...audio, size }))}
                {number("Volume", audio.volume, (volume) => setAudio({ ...audio, volume }), 0, 2, 0.05)}
                {audio.kind === "source" ? (
                    <>
                        {text("Clip path", audio.clip ?? "", (clip) => setAudio({ ...audio, clip: clip || undefined }))}
                        <small>Relative WAV, OGG or MP3 supplied by the game.</small>
                        <Check label="Loop" value={audio.loop} onChange={(loop) => setAudio({ ...audio, loop })} />
                    </>
                ) : (
                    number("Reverb", audio.reverb, (reverb) => setAudio({ ...audio, reverb }), 0, 1, 0.05)
                )}
                {btn("Save audio zone", () => run({ op: "audio", name, item: audio }))}
                {w.audioZones?.[name] && btn("Delete audio zone", () => run({ op: "audio", name, item: null }))}
            </>
        )
    if (tab === "Surfaces")
        return (
            <>
                <strong>Atmosphere</strong>
                {menu("Weather", sky.weather ?? "clear", ["clear", "rain", "snow", "overcast"], (weather) =>
                    setSky({ ...sky, weather: weather as typeof sky.weather })
                )}
                {number("Hour", sky.hour, (hour) => setSky({ ...sky, hour }), 0, 24)}
                {number("Mist", sky.mist, (mist) => setSky({ ...sky, mist }), 0, 1, 0.05)}
                {number("Wind", sky.wind, (wind) => setSky({ ...sky, wind }), 0, 5)}
                <Check label="Bake vertex light & AO" value={sky.bake} onChange={(bake) => setSky({ ...sky, bake })} />
                {btn("Set sky", () => run({ op: "sky", ...sky }))}
                <strong>Particles / {w.atmosphere?.emitters?.length ?? 0}</strong>
                {origin}
                {menu("Effect", effect, ["smoke", "embers", "fireflies"], setEffect)}
                {number("Scale", scale, setScale, 0.1, 10)}
                {btn("Place emitter", () => run({ op: "particles", kind: effect, scale, position: p }))}
                {btn("Remove nearest emitter", () => run({ op: "particles", kind: "remove", position: p }))}
                <strong>Material layer</strong>
                {text("Slot", slot, setSlot)}
                {menu("Finish", pattern, ["grain", "rust", "concrete", "wear", "dirt"], setPattern)}
                {number("Amount", strength, setStrength, 0, 1, 0.05)}
                {menu("Substrate", substrate, ["plain", "planks", "brick", "panels"], setSubstrate)}
                {number("Grime", grime, setGrime, 0, 1, 0.05)}
                {btn("Bake seamless texture", async () => {
                    const { item } = await api<{ item: import("./schema").Material }>("material_pattern", { pattern, seed, amount: strength, substrate, grime })
                    apply({ op: "material", name: slot, item, target: id || undefined })
                })}
                {btn("Apply finish", () => run({ op: "finish", name: slot, pattern, amount: strength, target: id || undefined }))}
                <strong>Style memory</strong>
                {text("Approved assets", query, (v) => {
                    setQuery(v)
                    setMemory(undefined)
                })}
                {btn("Learn palette", async () => setMemory(await api("style_memory", { query: query.trim() || undefined })))}
                {memory && (
                    <>
                        <small title={memory.source}>
                            From {memory.samples} approved assets / source r{memory.revision}
                        </small>
                        {memory.colors.map((color, i) => (
                            <button
                                className="sc-btn"
                                key={i}
                                style={{ borderLeft: "18px solid " + color }}
                                onClick={() => run({ op: "material", name: slot, item: { ...mat(w, slot), color } })}
                            >
                                Tint {slot} {color}
                            </button>
                        ))}
                    </>
                )}
                <strong>Decal at origin</strong>
                {menu("Design", design, ["stripe", "warning", "impact", "stain", "graffiti"], setDesign)}
                <ColorField value={color} onChange={setColor} />
                {number("Yaw °", yaw, setYaw, -360, 360, 1)}
                <Check label="On wall" value={vertical} onChange={setVertical} />
                {btn("Place decal", () => run({ op: "decal", position: p, yaw: (yaw * Math.PI) / 180, design, color, vertical, seed }))}
            </>
        )
    return (
        <>
            {origin}
            {number("Seed", seed, setSeed, 0, 100000, 1)}
            <strong>Landscape</strong>
            {menu("Terrain", land, ["coast", "river", "highlands"], setLand)}
            {btn("Generate terrain layers", () => {
                let world = w
                const state = new TerrainState(editorStore)
                if (w.terrain) state.update(w)
                for (const op of landscapeSteps({ kind: land, size: Math.max(64, span), seed })) world = runTerrainEdit(world, op.op, op.a, state).world
                commit(world)
                message("Terrain updated · Ctrl+Z to undo")
            })}
            <strong>District blueprint</strong>
            {menu("Theme", theme, ["harbor", "industrial", "residential", "market", "mixed"], setTheme)}
            {number("Span m", span, setSpan, 56, 350, 1)}
            {number("Rows", rows, setRows, 1, 5, 1)}
            {number("Floors", floors, setFloors, 1, 6, 1)}
            {menu("Prefab", prefab, ["", ...new Set([...Object.keys(w.recipes ?? {}), ...Object.keys(w.variants ?? {})])], setPrefab)}
            {btn("Build district", () => run({ op: "district", theme, position: p, rows, floors, span, seed, prefab: prefab || undefined }))}
            <small>Compare mixed layouts up to 160 m, 4 rows and 4 floors.</small>
            {btn("Compare 4 mixed layouts", () => {
                const spec = layoutSpec.parse({ position: p, span, rows, floors, seed })
                setLayouts(compareLayouts(w, spec, { ...options, walkable: view && w.terrain ? walkSurface(w, view.terrain.state) : undefined }))
            })}
            {layouts && (
                <>
                    {layouts.candidates.map((c) => (
                        <small key={c.step.layout}>
                            {c.step.layout} / {c.score ?? "invalid"} / gap {c.gap ?? "-"} s / visible {Math.round(c.exposure * 100)}%
                        </small>
                    ))}
                    {layouts.best && btn("Build recommended layout", () => run(layouts.best))}
                </>
            )}
            <strong>Building planner</strong>
            {menu("Use", venue, ["studio", "cafe", "inn", "academy"], setVenue)}
            {number("Width", width, setWidth, 14, 48)}
            {number("Depth", depth, setDepth, 10, 40)}
            {btn("Build furnished venue", () => run({ op: "venue", use: venue, width, depth, position: p, seed, floors }))}
            {btn("Furnish with clear aisles", () => run({ op: "interior", aisles: true, seed, rooms: sel?.coll === "rooms" ? [id] : undefined }))}
            {btn("Furnish rooms", () => run({ op: "interior", seed, rooms: sel?.coll === "rooms" ? [id] : undefined }))}
            {target && (
                <>
                    <strong>Remodel</strong>
                    {menu(
                        "Building ID",
                        target,
                        w.buildings.map((b) => b.id),
                        setBuilding
                    )}
                    {menu("Roof", roof, ["flat", "gable", "shed", "none"], setRoof)}
                    {number("Pitch", pitch, setPitch, 5, 60, 1)}
                    {btn("Change roof", () => run({ op: "remodel", id: target, roof, pitch }))}
                    {menu("Part", part, ["facade", "trim", "balcony", "roof", "stairs", "gutter", "window"], setPart)}
                    {text("Material", slot, setSlot)}
                    {btn("Apply material to part", () => run({ op: "remodel", id: target, part, material: slot }))}
                    {number("Risers", steps, setSteps, 3, 100, 1)}
                    {btn("Change stairs", () => run({ op: "remodel", id: target, steps }))}
                    {number("Depth m", balcony, setBalcony, 0.7, 2)}
                    {btn("Resize balconies", () => run({ op: "remodel", id: target, balconyDepth: balcony }))}
                    {btn(w.blocks.some((b) => b.building === target && b.name === "Window canopy") ? "Remove window canopies" : "Add window canopies", () =>
                        run({ op: "remodel", id: target, awnings: !w.blocks.some((b) => b.building === target && b.name === "Window canopy") })
                    )}
                </>
            )}
            <strong>Placement</strong>
            {menu("Around selection", relation, ["chairs", "lamps", "stack", "beside"], setRelation)}
            {btn("Arrange at anchor", () => run({ op: "arrange", target: id, relation, prefab: prefab || undefined }))}
            {menu("Planting", species, ["mixed", "trees", "shrubs", "grass"], setSpecies)}
            {number("Count", count, setCount, 1, 500, 1)}
            {number("Radius", radius, setRadius, 1, 500)}
            {btn("Plant grove", () => run({ op: "grove", position: p, radius, count, species, seed }))}
        </>
    )
}
