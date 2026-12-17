import { useState, useEffect, type ReactNode } from "react"
import { api } from "../library/client"
import { Num, Row, Select, Vec, Check, ColorField } from "./controls"
import {
    BUILDING_TYPES,
    MODULE_KINDS,
    LIGHT_KINDS,
    FURNITURE,
    DEFAULT_MATERIALS,
    mat,
    type World,
    type Vec3,
    type Collection,
    type Material,
    type WorldLight,
    type ModuleKind,
    type recipe,
} from "./schema"
import type { z } from "zod"
import type { Sel } from "./view"
import { inspectWorld, type Finding } from "./inspection"
import { styles } from "./architecture"
import { prefabBundle, overrides, type Bundle } from "./prefabs"
import { ROOM_FUNCTIONS, type RoomFunction } from "./schema"
import { workshop, splineCurve, intersections, type Action } from "./workshop"

import { productionTabs, ProductionPanel } from "./ProductionPanel"
const tools = ["Buildings", "Modules", "Prefabs", "Spline", "Scatter", "Lighting", "Materials", "Inspect", ...productionTabs] as const
type Parts = z.input<typeof recipe>
type Props = {
    view: import("./view").WorldView | null
    boundsOf?: import("./kit").PropBounds
    world: World
    sel: Sel
    select: (s: Sel) => void
    commit: (w: World) => void
    close: () => void
    pick: (fn?: (v: Vec3) => void) => void
    height?: (x: number, z: number) => number
    moduleSize: (k: ModuleKind) => Vec3
}
export function WorkshopPanel({ world: w, view, boundsOf, sel, select, commit, close, pick, height, moduleSize }: Props) {
    const [tool, tab] = useState<(typeof tools)[number]>("Buildings")
    const [msg, message] = useState("")
    const [pos, move] = useState<Vec3>([0, 0, 0])
    const [slot, choose] = useState("wood")
    const [building, model] = useState<World["buildings"][number]["type"]>("house")
    const [size, resize] = useState<Vec3>([12, 2, 10])
    const [roof, cover] = useState<"gable" | "flat">("gable")
    const [furnish, furniture] = useState(true)
    const [module, kind] = useState<ModuleKind>("wall")
    const [dims, setDims] = useState<Vec3>(moduleSize("wall"))
    const [yaw, rotate] = useState(0)
    const [name, rename] = useState("seating")
    const [parts, compose] = useState<Parts>([{ at: [0, 0, 0], content: { type: "kit", kit: "bench_indoor" } }])
    const [kit, item] = useState<(typeof FURNITURE)[number]>("table")
    const [child, childName] = useState(Object.keys(w.recipes ?? {})[0] ?? "")
    const [query, search] = useState("")
    const [matches, results] = useState<[string, number, string, number][]>([])
    const [radius, setRadius] = useState(10),
        [count, setCount] = useState(12),
        [seed, setSeed] = useState(1),
        [spacing, space] = useState(2)
    const [path, id] = useState("fence")
    const [points, plot] = useState<Vec3[]>([])
    const [width, thick] = useState(0.15),
        [high, raise] = useState(1.1),
        [closed, loop] = useState(false)
    const [light, lamp] = useState<WorldLight>({ id: "key", kind: "point", intensity: 12, position: [0, 3, 0], castShadow: false, color: "#fff2db" })
    const [source, from] = useState("")
    const [catalog, list] = useState<string[]>([])
    const [paint, setPaint] = useState<Material>(mat(w, "wood"))
    const [dest, saveAs] = useState("oak")
    const [pairs, show] = useState<ReturnType<typeof intersections>>([])
    const [style, setStyle] = useState("classic"),
        [shell, setShell] = useState(false),
        [program, setProgram] = useState(""),
        [custom, setCustom] = useState(false)
    const [findings, setFindings] = useState<Finding[]>([]),
        [preview, setPreview] = useState<Finding>()
    const [shared, setShared] = useState<[string, number][]>([]),
        [replace, setReplace] = useState(false)
    const names = [...new Set([...Object.keys(w.recipes ?? {}), ...Object.keys(w.variants ?? {})])]
    const root = sel && w.prefabLinks?.[sel.id] ? sel.id : undefined
    useEffect(() => {
        if (!view || !preview) return
        view.setMeasure([preview.at, preview.to ?? [preview.at[0], preview.at[1] + 1, preview.at[2]]], "path")
        return () => view.setMeasure([], "path")
    }, [preview, view])
    useEffect(() => setPreview(undefined), [tool])
    const slots = Object.keys({ ...DEFAULT_MATERIALS, ...w.materials })
    useEffect(() => {
        show([])
        setFindings([])
        setPreview(undefined)
    }, [w])
    useEffect(() => {
        if (tool !== "Spline" || !view) return
        view.setMeasure(
            points.length >= 2
                ? splineCurve(points, closed)
                      .getSpacedPoints(Math.max(32, points.length * 6))
                      .map((p) => p.toArray() as Vec3)
                : points,
            "path"
        )
        return () => view.setMeasure([], "path")
    }, [view, tool, points, closed])
    const button = (s: string, fn: () => unknown) => (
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
            {s}
        </button>
    )
    const apply = (a: Action) => {
        const next = workshop(w, [a], { height, boundsOf })
        commit(next)
        message("Applied · Undo with Ctrl+Z")
    }
    const vec = (label: string, v: Vec3, set: (v: Vec3) => void) => (
        <Row label={label}>
            <Vec value={v} onChange={(v) => set(v as Vec3)} />
        </Row>
    )
    const num = (label: string, v: number, set: (n: number) => void, min = 0, max = 200, step = 0.1) => (
        <Row label={label}>
            <Num value={v} onChange={set} min={min} max={max} step={step} />
        </Row>
    )
    const text = (label: string, v: string, set: (s: string) => void) => (
        <Row label={label}>
            <input value={v} onChange={(e) => set(e.target.value)} />
        </Row>
    )
    const material = (
        <Row label="Material">
            <Select value={slot} options={slots} onChange={choose} />
        </Row>
    )
    const spot = (
        <>
            {vec("Position", pos, move)}
            {button("Pick in viewport", () => pick(move))}
        </>
    )
    const pickRecipe = (
        <Row label="Prefab">
            <Select value={child} options={["", ...names]} onChange={childName} />
        </Row>
    )
    function loadPath(key: string) {
        const a = w.paths?.[key]
        if (a) {
            id(key)
            plot(a.points)
            loop(a.closed)
            choose(a.material)
            space(a.spacing)
            thick(a.width)
            raise(a.height)
        }
    }
    let body: ReactNode
    switch (tool) {
        case "Audio":
        case "Physics":
        case "Surfaces":
        case "Compose":
        case "Gameplay":
            body = (
                <ProductionPanel
                    w={w}
                    sel={sel}
                    view={view}
                    apply={apply}
                    tab={tool}
                    commit={commit}
                    options={{ height, boundsOf }}
                    pick={pick}
                    message={message}
                />
            )
            break
        case "Buildings":
            body = (
                <>
                    <Row label="Plan">
                        <Select value={building} options={BUILDING_TYPES} onChange={model} />
                    </Row>
                    {spot}
                    {num("Width", size[0], (x) => resize([x, size[1], size[2]]), 6)}
                    {num("Depth", size[2], (z) => resize([size[0], size[1], z]), 6)}
                    {num("Floors", size[1], (y) => resize([size[0], y, size[2]]), 1, 20, 1)}
                    <Row label="Roof">
                        <Select value={roof} options={["gable", "flat"] as const} onChange={cover} />
                    </Row>
                    <Row label="Style">
                        <Select value={style} options={["classic", ...Object.keys(styles)]} onChange={setStyle} />
                    </Row>
                    {num("Building seed", seed, setSeed, 1, 999999, 1)}
                    <Check label="Exterior only" value={shell} onChange={setShell} />
                    {!shell && (
                        <>
                            {text("Floor layouts", program, setProgram)}
                            <small>Comma between rooms, / between floors. {ROOM_FUNCTIONS.join(", ")}</small>
                        </>
                    )}
                    {style !== "classic" && <Check label="Custom facade" value={custom} onChange={setCustom} />}
                    {(style === "classic" || custom) && material}
                    {!shell && <Check label="Furnish rooms" value={furnish} onChange={furniture} />}
                    {button("Build editable rooms", () =>
                        apply({
                            op: "building",
                            position: pos,
                            width: size[0],
                            depth: size[2],
                            floors: size[1],
                            roof,
                            type: building,
                            facade: style === "classic" || custom ? slot : "facade",
                            style: style === "classic" ? undefined : (style as keyof typeof styles),
                            shell,
                            seed,
                            program:
                                !shell && program.trim()
                                    ? program.split("/").map((f) => f.split(",").map((s) => s.trim() as RoomFunction))
                                    : undefined,
                            furnish,
                        })
                    )}
                </>
            )
            break
        case "Modules":
            body = (
                <>
                    <Row label="Module">
                        <Select
                            value={module}
                            options={MODULE_KINDS}
                            onChange={(v) => {
                                kind(v)
                                setDims(moduleSize(v))
                            }}
                        />
                    </Row>
                    {spot}
                    {vec("Size", dims, setDims)}
                    {num("Yaw °", yaw, rotate, -360, 360, 15)}
                    {material}
                    {button("Add at nearest socket", () =>
                        apply({ op: "module", position: pos, kind: module, size: dims, yaw: (yaw * Math.PI) / 180, material: slot })
                    )}
                    {button("Snap selected face / socket", () => apply({ op: "snap", id: sel?.id ?? "" }))}
                </>
            )
            break
        case "Prefabs":
            body = (
                <>
                    {pickRecipe}
                    {button("Load parts", () => {
                        const p = w.recipes?.[child] ?? (w.variants?.[child] ? [] : undefined)
                        if (p) {
                            compose(p)
                            rename(child)
                        }
                    })}
                    {text("Recipe", name, rename)}
                    {parts.map((p, i) => (
                        <div className="ws-part" key={i}>
                            {text("Part key", p.key ?? "slot" + i, (key) => compose(parts.map((part, j) => (j === i ? { ...part, key } : part))))}
                            <strong>
                                {p.content.type === "recipe" ? p.content.name : p.content.type === "kit" ? p.content.kit : p.content.type}
                            </strong>
                            {button("Remove", () => compose(parts.filter((_, j) => i !== j)))}
                            {vec("Offset", p.at ?? [0, 0, 0], (at) => compose(parts.map((part, j) => (j === i ? { ...part, at } : part))))}
                            {num(
                                "Yaw °",
                                ((p.yaw ?? 0) * 180) / Math.PI,
                                (v) => compose(parts.map((part, j) => (j === i ? { ...part, yaw: (v * Math.PI) / 180 } : part))),
                                -360,
                                360,
                                15
                            )}
                        </div>
                    ))}
                    <Row label="Kit">
                        <Select value={kit} options={FURNITURE} onChange={item} />
                    </Row>
                    <div>
                        {button("+ Kit", () => compose([...parts, { content: { type: "kit", kit } }]))}
                        {child && button("+ Nested " + child, () => compose([...parts, { content: { type: "recipe", name: child } }]))}
                    </div>
                    {text("Library", query, search)}
                    {button("Match existing assets", async () => results(await api("asset_match", { query, limit: 4 })))}
                    {matches.map(([asset, revision, title, score]) => (
                        <div key={asset}>
                            {button("+ " + title + " · " + score, () => compose([...parts, { content: { type: "asset", asset, revision } }]))}
                        </div>
                    ))}
                    {button("Save recipe in world", () => {
                        apply({ op: "define", name, parts, extends: w.variants?.[name] })
                        childName(name)
                    })}
                    {spot}
                    {button("Place editable group", () => apply({ op: "place", name: child, position: pos }))}
                    {child &&
                        name !== child &&
                        button("Inherit from " + child, () => {
                            apply({ op: "variant", name, base: child })
                            childName(name)
                            compose([])
                        })}
                    {sel?.coll === "groups" &&
                        button("Capture selected group", () => {
                            apply({ op: "capture", name, group: sel.id })
                            childName(name)
                        })}
                    {root && (
                        <>
                            <small>
                                {w.prefabLinks![root].recipe} ·{" "}
                                {overrides(w, root)
                                    .map((o) => o.id + " " + o.fields.join(","))
                                    .join(" / ") || "No overrides"}
                            </small>
                            {button("Reset overrides", () => apply({ op: "reset", root }))}
                            {button("Unlink instance", () => apply({ op: "unlink", root }))}
                        </>
                    )}
                    {button("List shared prefabs", async () => setShared((await api<{ prefabs: [string, number][] }>("prefab_library")).prefabs))}
                    {child &&
                        button("Publish " + child, async () => {
                            const result = await api<{ revision: number }>("prefab_library", {
                                publish: true,
                                name: child,
                                bundle: prefabBundle(w, child),
                                expected: shared.find(([n]) => n === child)?.[1] ?? 0,
                            })
                            setShared([...shared.filter(([n]) => n !== child), [child, result.revision]])
                            message("Published " + child + " r" + result.revision)
                        })}
                    {!!shared.length && <Check label="Replace local definitions" value={replace} onChange={setReplace} />}
                    {shared.map(([n, revision]) => (
                        <div key={n}>
                            {button("Import " + n + " r" + revision, async () => {
                                const { bundle } = await api<{ bundle: Bundle }>("prefab_library", { name: n, revision })
                                apply({ op: "import_prefab", bundle, revision, replace })
                                childName(n)
                            })}
                        </div>
                    ))}
                </>
            )
            break
        case "Scatter":
            body = (
                <>
                    {pickRecipe}
                    {spot}
                    {num("Radius", radius, setRadius, 0.1)}
                    {num("Spacing", spacing, space, 0.1)}
                    {num("Count", count, setCount, 1, 500, 1)}
                    {num("Seed", seed, setSeed, 1, 999999, 1)}
                    {button("Scatter prefab", () => apply({ op: "scatter", name: child, position: pos, radius, spacing, count, seed }))}
                </>
            )
            break
        case "Spline":
            body = (
                <>
                    <Row label="Saved">
                        <Select options={["", ...Object.keys(w.paths ?? {})]} value={w.paths?.[path] ? path : ""} onChange={loadPath} />
                    </Row>
                    {text("Path ID", path, id)}
                    {points.map((p, i) => (
                        <div key={i} className="ws-point">
                            {vec("#" + (i + 1), p, (v) => plot(points.map((x, j) => (i === j ? v : x))))}
                            {button("×", () => plot(points.filter((_, j) => i !== j)))}
                        </div>
                    ))}
                    <div>
                        {button("+ Pick point", () => pick((v) => plot((old) => [...old, v])))}
                        {button("Clear", () => plot([]))}
                    </div>
                    {num("Segment m", spacing, space, 0.1, 100)}
                    {num("Width", width, thick, 0.02, 50)}
                    {num("Height", high, raise, 0.02, 50)}
                    {material}
                    <Check label="Closed loop" value={closed} onChange={loop} />
                    {button("Build / update path", () =>
                        apply({ op: "spline", name: path, points, spacing, width, height: high, material: slot, closed })
                    )}
                </>
            )
            break
        case "Lighting":
            body = (
                <>
                    <Row label="Preset">
                        <Select
                            value={w.environment.preset}
                            options={["day", "sunset", "night", "studio"] as const}
                            onChange={(preset) => apply({ op: "environment", patch: { preset, presetLights: true } })}
                        />
                    </Row>
                    <Check
                        label="Preset lights"
                        value={w.environment.presetLights !== false}
                        onChange={(presetLights) => apply({ op: "environment", patch: { presetLights } })}
                    />
                    {num(
                        "Fog density",
                        w.environment.fog.density,
                        (density) => apply({ op: "environment", patch: { fog: { enabled: density > 0, density } } }),
                        0,
                        0.2,
                        0.001
                    )}
                    <Row label="Lights">
                        <Select
                            options={["", ...w.lights.map((l) => l.id)]}
                            value={w.lights.find((l) => l.id === light.id)?.id ?? ""}
                            onChange={(id) => lamp(w.lights.find((l) => l.id === id) ?? light)}
                        />
                    </Row>
                    {text("Light ID", light.id, (id) => lamp({ ...light, id }))}
                    <Row label="Type">
                        <Select options={LIGHT_KINDS} value={light.kind} onChange={(kind) => lamp({ ...light, kind })} />
                    </Row>
                    {vec("Position", light.position, (position) => lamp({ ...light, position }))}
                    {vec("Target", light.target ?? [0, 0, 0], (target) => lamp({ ...light, target }))}
                    {num("Intensity", light.intensity, (intensity) => lamp({ ...light, intensity }), 0, 100000)}
                    <Row label="Color">
                        <ColorField value={light.color} onChange={(color) => lamp({ ...light, color })} />
                    </Row>
                    <Check label="Cast shadow" value={light.castShadow} onChange={(castShadow) => lamp({ ...light, castShadow })} />
                    {button("Add / update light", () => apply({ op: "light", item: light }))}
                </>
            )
            break
        case "Materials":
            body = (
                <>
                    <div className="ws-swatches">
                        {slots.map((key) => (
                            <button
                                key={key}
                                title={key}
                                aria-label={key}
                                style={{ background: mat(w, key).color }}
                                onClick={() => {
                                    choose(key)
                                    setPaint(mat(w, key))
                                    saveAs(key)
                                }}
                            />
                        ))}
                    </div>
                    {text("From world", source, from)}
                    {button("Browse saved palette", async () =>
                        list((await api<{ materials: string[] }>("studio_library", { id: source })).materials)
                    )}
                    {catalog.length > 0 && (
                        <Row label="Import">
                            <Select
                                options={["", ...catalog]}
                                value=""
                                onChange={async (key) => {
                                    try {
                                        const { material } = await api<{ material: Material }>("studio_library", { id: source, key })
                                        if (material) {
                                            setPaint(material)
                                            saveAs(key)
                                        }
                                    } catch (e) {
                                        message(String(e))
                                    }
                                }}
                            />
                        </Row>
                    )}
                    {text("Slot", dest, saveAs)}
                    <Row label="Base color">
                        <ColorField value={paint.color} onChange={(color) => setPaint({ ...paint, color })} />
                    </Row>
                    {num("Metalness", paint.metalness, (metalness) => setPaint({ ...paint, metalness }), 0, 1, 0.05)}
                    {num("Roughness", paint.roughness, (roughness) => setPaint({ ...paint, roughness }), 0, 1, 0.05)}
                    {num("Opacity", paint.opacity, (opacity) => setPaint({ ...paint, opacity }), 0.05, 1, 0.05)}
                    {button("Save slot", () => apply({ op: "material", name: dest, item: paint }))}
                    {sel && button("Apply to " + sel.id, () => apply({ op: "material", name: dest, item: paint, target: sel.id }))}
                </>
            )
            break
        case "Inspect":
            body = (
                <>
                    <small>
                        First 30 overlap candidates. Box blocks use oriented bounds. Other meshes use approximate bounds. Depth is measured along
                        world axes.
                    </small>
                    {button("Inspect world", () => {
                        const { issues } = inspectWorld(w, { boundsOf, height, geometryOf: view?.geometryOf })
                        setFindings(issues)
                        show([])
                        setPreview(undefined)
                        message(issues.length + " findings shown")
                    })}
                    {findings.map((f, i) => (
                        <div className="ws-part" key={i}>
                            {button(f.code + " · " + f.key, () => {
                                const [coll, id] = f.key.split(":")
                                select({ coll: coll as Collection, id })
                                setPreview(f)
                            })}
                            <small>{f.hint}</small>
                            {preview === f && f.fix && button("Apply previewed move", () => apply({ op: "edit", edits: [f.fix!] }))}
                        </div>
                    ))}
                    {button("Check intersections", () => {
                        const p = intersections(w, { boundsOf }, 30)
                        show(p)
                        message(p.length ? "Select an element to inspect" : "No candidates found")
                    })}
                    {pairs.map(([a, b, d]) => (
                        <div key={a + "|" + b} className="ws-part">
                            {[a, b].map((k) => (
                                <div key={k}>
                                    {button(k, () => {
                                        const [coll, id] = k.split(":")
                                        select({ coll: coll as Collection, id })
                                    })}
                                </div>
                            ))}
                            {d} m
                        </div>
                    ))}
                </>
            )
            break
    }
    return (
        <div role="region" className="ws-panel" aria-label="World workshop">
            <div className="ws-heading">
                <strong>World workshop</strong>
                {button("Close", close)}
            </div>
            <div className="ws-tabs">
                {tools.map((t) => (
                    <button
                        key={t}
                        aria-pressed={tool === t}
                        onClick={() => {
                            tab(t)
                            message("")
                            pick()
                        }}
                    >
                        {t}
                    </button>
                ))}
            </div>
            <div className="ws-tools">{body}</div>
            {msg && <output>{msg}</output>}
        </div>
    )
}
