/**
 * Inspector panels for the modelling kernel: non-destructive modifier stack, constraints, group transform
 * (parent-child hierarchy) and the shape parameters of curve / sweep / loft / lathe / mesh parts.
 */
import React, { useMemo, useState } from "react"
import { ChevronUp, ChevronDown, Trash2, Eye, EyeOff, Check, Plus } from "lucide-react"
import type { Asset } from "../../catalog"
import { part as partSchema } from "../../catalog"
import * as P from "../core/parts"
import {
    addModifier,
    updateModifier,
    removeModifier,
    moveModifier,
    applyModifierAt,
    stackReport,
    sourceFaces,
    convertPart,
    MODIFIER_DEFAULTS,
    setConstraints,
} from "../core/meshops"
import { kernelSupports, isKernelType, hasTransform } from "../geometry/stack"
import type { Modifier, Constraint } from "../geometry/schema"
import { NumberField, IconButton } from "../components/controls"
import type { ModelCtx } from "./context"

const MOD_LABEL: Record<Modifier["type"], string> = {
    subdivision: "Subdivision surface",
    bevel: "Bevel",
    solidify: "Solidify",
    decimate: "Decimate",
    boolean: "Boolean",
    mirror: "Mirror",
    array: "Array",
    smooth: "Smooth",
    weld: "Weld",
    triangulate: "Triangulate",
}
const rad = (d: number) => (d * Math.PI) / 180,
    deg = (r?: number) => +(((r ?? 0) * 180) / Math.PI).toFixed(3)

function useRun(ctx: ModelCtx) {
    return (fn: () => Asset) => {
        try {
            ctx.change(fn())
        } catch (e) {
            ctx.notify((e as Error).message, "error")
        }
    }
}
function Num(props: {
    ctx: ModelCtx
    label: string
    value: number
    onChange(v: number): void
    step?: number
    min?: number
    max?: number
    precision?: number
    unit?: string
}) {
    return <NumberField {...props} onScrubStart={props.ctx.begin} onScrubEnd={props.ctx.commit} />
}

/** Blender-style modifier stack: add, reorder, toggle, edit, apply or remove. Evaluated top to bottom. */
export function ModifierStack({ ctx, id }: { ctx: ModelCtx; id: string }) {
    const a = ctx.asset
    const p = P.findPart(a, id)!
    const run = useRun(ctx)
    const mods = p.modifiers ?? []
    const report = useMemo(() => (mods.length ? stackReport(a, id) : []), [a, id, mods.length])
    if (p.snapshot || !kernelSupports(p.type))
        return (
            <small className="in-unsupported">Modifiers work on primitives, meshes and curves, not on {p.snapshot ? "embedded models" : p.type} parts.</small>
        )
    const others = (a.parts ?? []).map((q, i) => ({ id: q.id ?? "p" + i, name: q.name ?? q.type })).filter((q) => q.id !== id)
    const field = (i: number, m: Modifier) => {
        const set = (patch: Partial<Modifier>) => run(() => updateModifier(a, id, i, patch))
        switch (m.type) {
            case "subdivision":
                return (
                    <>
                        <Num ctx={ctx} label="Levels" value={m.levels} step={1} min={1} max={3} precision={0} onChange={(levels) => set({ levels })} />
                        <label className="in-check">
                            <input type="checkbox" checked={!!m.simple} onChange={(e) => set({ simple: e.target.checked })} /> Simple
                        </label>
                    </>
                )
            case "bevel":
                return (
                    <>
                        <Num ctx={ctx} label="Width" unit="m" value={m.width} step={0.005} min={0.0001} max={5} onChange={(width) => set({ width })} />
                        <Num
                            ctx={ctx}
                            label="Segments"
                            value={m.segments ?? 1}
                            step={1}
                            min={1}
                            max={12}
                            precision={0}
                            onChange={(segments) => set({ segments })}
                        />
                        <Num ctx={ctx} label="Profile" value={m.profile ?? 0.5} step={0.05} min={0} max={1} onChange={(profile) => set({ profile })} />
                        {m.edges?.length ? (
                            <small className="in-note">{m.edges.length} chosen edges</small>
                        ) : (
                            <Num ctx={ctx} label="Angle" unit="°" value={m.angle ?? 30} step={1} min={0} max={180} onChange={(angle) => set({ angle })} />
                        )}
                    </>
                )
            case "solidify":
                return (
                    <>
                        <Num
                            ctx={ctx}
                            label="Thickness"
                            unit="m"
                            value={m.thickness}
                            step={0.005}
                            min={-5}
                            max={5}
                            onChange={(thickness) => set({ thickness })}
                        />
                        <Num ctx={ctx} label="Offset" value={m.offset ?? -1} step={0.1} min={-1} max={1} onChange={(offset) => set({ offset })} />
                        <label className="in-check">
                            <input type="checkbox" checked={m.rim !== false} onChange={(e) => set({ rim: e.target.checked })} /> Fill rim
                        </label>
                    </>
                )
            case "decimate":
                return <Num ctx={ctx} label="Ratio" value={m.ratio} step={0.05} min={0.02} max={1} onChange={(ratio) => set({ ratio })} />
            case "boolean":
                return (
                    <>
                        <select aria-label="Boolean operation" value={m.op} onChange={(e) => set({ op: e.target.value as "union" })}>
                            <option value="difference">Difference</option>
                            <option value="union">Union</option>
                            <option value="intersect">Intersect</option>
                        </select>
                        <select aria-label="Boolean object" value={m.target} onChange={(e) => set({ target: e.target.value })}>
                            <option value="">Choose part…</option>
                            {others.map((q) => (
                                <option key={q.id} value={q.id}>
                                    {q.name} · {q.id}
                                </option>
                            ))}
                        </select>
                        <label className="in-check" title="Keep showing the cutter part">
                            <input type="checkbox" checked={!!m.keep} onChange={(e) => set({ keep: e.target.checked })} /> Show cutter
                        </label>
                    </>
                )
            case "mirror":
                return (
                    <>
                        <select aria-label="Mirror axis" value={m.axis} onChange={(e) => set({ axis: e.target.value as "x" })}>
                            {["x", "y", "z"].map((k) => (
                                <option key={k}>{k}</option>
                            ))}
                        </select>
                        <Num ctx={ctx} label="Offset" unit="m" value={m.offset ?? 0} step={0.01} min={-500} max={500} onChange={(offset) => set({ offset })} />
                    </>
                )
            case "array":
                return (
                    <>
                        <Num ctx={ctx} label="Count" value={m.count} step={1} min={1} max={32} precision={0} onChange={(count) => set({ count })} />
                        {[0, 1, 2].map((k) => (
                            <Num
                                key={k}
                                ctx={ctx}
                                label={"XYZ"[k]}
                                unit="m"
                                value={m.offset[k]}
                                step={0.05}
                                min={-500}
                                max={500}
                                onChange={(v) => set({ offset: m.offset.map((x, j) => (j === k ? v : x)) as [number, number, number] })}
                            />
                        ))}
                    </>
                )
            case "smooth":
                return (
                    <>
                        <Num ctx={ctx} label="Factor" value={m.factor} step={0.05} min={0} max={1} onChange={(factor) => set({ factor })} />
                        <Num
                            ctx={ctx}
                            label="Repeat"
                            value={m.iterations ?? 1}
                            step={1}
                            min={1}
                            max={20}
                            precision={0}
                            onChange={(iterations) => set({ iterations })}
                        />
                    </>
                )
            case "weld":
                return (
                    <Num
                        ctx={ctx}
                        label="Distance"
                        unit="m"
                        value={m.distance}
                        step={0.001}
                        min={0}
                        max={1}
                        precision={4}
                        onChange={(distance) => set({ distance })}
                    />
                )
            default:
                return null
        }
    }
    return (
        <div className="in-stack">
            <div className="in-row">
                <span className="in-label">Source</span>
                <code>
                    {p.type} · {sourceFaces(p)} faces
                </code>
            </div>
            {others.some(o=>P.findPart(a,o.id)?.modifiers?.length)&&<select aria-label="Append modifier stack" value="" onChange={event=>{
                const source=P.findPart(a,event.target.value)
                if(!source?.modifiers)return
                const stack=structuredClone(source.modifiers)
                run(()=>{
                    if(stack.some(m=>m.type==="boolean"&&m.target===id))throw Error("A Boolean cannot target its own part")
                    return stack.reduce((asset,m)=>addModifier(asset,id,m),a)
                })
            }}>
                <option value="">Append stack from…</option>
                {others.filter(o=>P.findPart(a,o.id)?.modifiers?.length).map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
            </select>}
            {mods.map((m, i) => {
                const r = report.find((x) => x.index === i)
                const off = m.enabled === false
                return (
                    <div key={i} className={"in-mod-card" + (off ? " off" : "") + (r?.error ? " error" : "")}>
                        <header>
                            <strong>{m.name || MOD_LABEL[m.type]}</strong>
                            <IconButton
                                label={off ? "Enable modifier" : "Disable modifier"}
                                icon={off ? <EyeOff /> : <Eye />}
                                active={!off}
                                onClick={() => run(() => updateModifier(a, id, i, { enabled: off }))}
                            />
                            <IconButton label="Move up" icon={<ChevronUp />} disabled={i === 0} onClick={() => run(() => moveModifier(a, id, i, i - 1))} />
                            <IconButton
                                label="Move down"
                                icon={<ChevronDown />}
                                disabled={i === mods.length - 1}
                                onClick={() => run(() => moveModifier(a, id, i, i + 1))}
                            />
                            <button type="button" disabled={mods.length>=16} title="Duplicate modifier" onClick={()=>run(()=>moveModifier(addModifier(a,id,structuredClone(m)),id,mods.length,i+1))}>×2</button>
                            <IconButton label="Apply (bake into mesh)" icon={<Check />} disabled={off} onClick={() => run(() => applyModifierAt(a, id, i))} />
                            <IconButton label="Remove modifier" icon={<Trash2 />} onClick={() => run(() => removeModifier(a, id, i))} />
                        </header>
                        <div className="in-mod-fields">{field(i, m)}</div>
                        {r && <small className={r.error ? "warn" : "in-note"}>{r.error ?? `${r.faces} faces · ${r.ms} ms`}</small>}
                    </div>
                )
            })}
            <div className="in-row">
                <label className="in-add">
                    <Plus />
                    Add modifier
                    <select
                        aria-label="Add modifier"
                        value=""
                        onChange={(e) => {
                            const type = e.target.value as Modifier["type"]
                            const mod = { ...MODIFIER_DEFAULTS[type] } as Modifier
                            if (mod.type === "boolean") mod.target = others[0]?.id ?? ""
                            run(() => addModifier(a, id, mod))
                        }}
                    >
                        <option value="" disabled>
                            Choose…
                        </option>
                        {(Object.keys(MOD_LABEL) as Modifier["type"][]).map((t) => (
                            <option key={t} value={t}>
                                {MOD_LABEL[t]}
                            </option>
                        ))}
                    </select>
                </label>
                {p.type !== "mesh" && (
                    <button className="in-small" title="Bake the part and its stack into an editable mesh" onClick={() => run(() => convertPart(a, id))}>
                        Convert to mesh
                    </button>
                )}
            </div>
        </div>
    )
}

const CON_LABEL: Record<Constraint["type"], string> = {
    copyLocation: "Copy location",
    copyRotation: "Copy rotation",
    copySize: "Copy size",
    attach: "Attach to side",
    limitLocation: "Limit location",
    between: "Between two parts",
}
/** Constraints: position and size a part relative to others. Evaluated in order when the model is built. */
export function ConstraintList({ ctx, id }: { ctx: ModelCtx; id: string }) {
    const a = ctx.asset
    const p = P.findPart(a, id)!
    const run = useRun(ctx)
    const list = p.constraints ?? []
    const others = (a.parts ?? []).map((q, i) => ({ id: q.id ?? "p" + i, name: q.name ?? q.type })).filter((q) => q.id !== id)
    const save = (next: Constraint[]) => run(() => setConstraints(a, id, next))
    const set = (i: number, patch: Partial<Constraint>) => save(list.map((c, j) => (j === i ? ({ ...c, ...patch } as Constraint) : c)))
    const target = (i: number, value: string, key: "target" | "second" = "target") => (
        <select
            aria-label={key === "target" ? "Constraint target" : "Second target"}
            value={value}
            onChange={(e) => set(i, { [key]: e.target.value } as Partial<Constraint>)}
        >
            {others.map((q) => (
                <option key={q.id} value={q.id}>
                    {q.name} · {q.id}
                </option>
            ))}
        </select>
    )
    const axes = (i: number, value: string | undefined) => (
        <input
            className="in-text short"
            aria-label="Axes"
            defaultValue={value ?? "xyz"}
            key={value}
            maxLength={3}
            onBlur={(e) => /^[xyz]{1,3}$/.test(e.target.value) && set(i, { axes: e.target.value } as Partial<Constraint>)}
        />
    )
    const vec = (i: number, label: string, key: "offset" | "min" | "max", value?: number[]) =>
        [0, 1, 2].map((k) => (
            <Num
                key={key + k}
                ctx={ctx}
                label={label + "XYZ"[k]}
                unit="m"
                value={value?.[k] ?? 0}
                step={0.01}
                min={-500}
                max={500}
                onChange={(v) => set(i, { [key]: [0, 1, 2].map((j) => (j === k ? v : (value?.[j] ?? 0))) } as Partial<Constraint>)}
            />
        ))
    return (
        <div className="in-stack">
            {list.map((c, i) => (
                <div key={i} className={"in-mod-card" + (c.enabled === false ? " off" : "")}>
                    <header>
                        <strong>{CON_LABEL[c.type]}</strong>
                        <IconButton
                            label={c.enabled === false ? "Enable" : "Disable"}
                            icon={c.enabled === false ? <EyeOff /> : <Eye />}
                            active={c.enabled !== false}
                            onClick={() => set(i, { enabled: c.enabled === false })}
                        />
                        <IconButton label="Remove constraint" icon={<Trash2 />} onClick={() => save(list.filter((_, j) => j !== i))} />
                    </header>
                    <div className="in-mod-fields">
                        {"target" in c && target(i, c.target)}
                        {c.type === "between" && target(i, c.second, "second")}
                        {c.type === "between" && <Num ctx={ctx} label="t" value={c.t} step={0.05} min={-10} max={10} onChange={(t) => set(i, { t })} />}
                        {(c.type === "copyLocation" || c.type === "copySize") && axes(i, c.axes)}
                        {c.type === "copySize" && (
                            <Num ctx={ctx} label="Factor" value={c.factor ?? 1} step={0.05} min={0.001} max={100} onChange={(factor) => set(i, { factor })} />
                        )}
                        {c.type === "attach" && (
                            <>
                                <select aria-label="Side" value={c.side} onChange={(e) => set(i, { side: e.target.value as "+y" })}>
                                    {["+y", "-y", "+x", "-x", "+z", "-z"].map((x) => (
                                        <option key={x}>{x}</option>
                                    ))}
                                </select>
                                <Num ctx={ctx} label="Gap" unit="m" value={c.gap ?? 0} step={0.005} min={-500} max={500} onChange={(gap) => set(i, { gap })} />
                            </>
                        )}
                        {(c.type === "copyLocation" || c.type === "attach") && vec(i, "Δ", "offset", c.offset)}
                        {c.type === "limitLocation" && (
                            <>
                                {vec(i, "Min ", "min", c.min ?? [-500, -500, -500])}
                                {vec(i, "Max ", "max", c.max ?? [500, 500, 500])}
                            </>
                        )}
                    </div>
                </div>
            ))}
            {list.length < 8 && (
                <label className="in-add">
                    <Plus />
                    Add constraint
                    <select
                        aria-label="Add constraint"
                        value=""
                        onChange={(e) => {
                            const type = e.target.value as Constraint["type"]
                            const t = others[0]?.id
                            if (type !== "limitLocation" && !t) return ctx.notify("Constraints need a second part as target", "error")
                            const c: Constraint =
                                type === "limitLocation"
                                    ? { type, min: [-500, 0, -500] }
                                    : type === "attach"
                                      ? { type, target: t!, side: "+y" }
                                      : type === "between"
                                        ? { type, target: t!, second: others[1]?.id ?? t!, t: 0.5 }
                                        : ({ type, target: t! } as Constraint)
                            save([...list, c])
                        }}
                    >
                        <option value="" disabled>
                            Choose…
                        </option>
                        {(Object.keys(CON_LABEL) as Constraint["type"][]).map((t) => (
                            <option key={t} value={t}>
                                {CON_LABEL[t]}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {list.length > 0 && <small className="in-note">Constraints override the authored transform when the model is built.</small>}
        </div>
    )
}

/** Transform of the part's parent group; inherited by all children (and nested groups). */
export function GroupTransform({ ctx, groupId }: { ctx: ModelCtx; groupId: string }) {
    const a = ctx.asset
    const g = a.groups?.find((x) => x.id === groupId)
    const run = useRun(ctx)
    if (!g) return null
    const chain = P.groupAncestors(a, groupId)
    const set = (patch: Record<string, unknown>) =>
        run(() => ({ ...a, groups: a.groups!.map((x) => (x.id === groupId ? (P.stripUndefined({ ...x, ...patch }) as typeof x) : x)) }))
    const vec = (label: string, value: number[], onChange: (v: number[]) => void, step: number, unit?: string) => (
        <div className="in-vec">
            <span className="in-vec-label">{label}</span>
            {[0, 1, 2].map((k) => (
                <Num
                    key={k}
                    ctx={ctx}
                    label={"XYZ"[k]}
                    unit={unit}
                    value={value[k]}
                    step={step}
                    min={-500}
                    max={500}
                    onChange={(v) => onChange(value.map((x, j) => (j === k ? v : x)))}
                />
            ))}
        </div>
    )
    return (
        <div className="in-stack">
            <div className="in-row">
                <span className="in-label">Parent</span>
                <code>
                    {chain
                        .map((x) => x.name)
                        .reverse()
                        .join(" › ")}
                </code>
            </div>
            {vec("Location", g.at ?? [0, 0, 0], (v) => set({ at: v.every((x) => !x) ? undefined : v }), 0.01, "m")}
            {vec(
                "Rotation",
                [deg(g.pitch), deg(g.yaw), deg(g.roll)],
                (v) => set({ pitch: rad(v[0]) || undefined, yaw: rad(v[1]) || undefined, roll: rad(v[2]) || undefined }),
                1,
                "°"
            )}
            {vec("Scale", g.scale ?? [1, 1, 1], (v) => set({ scale: v.every((x) => x === 1) ? undefined : v.map((x) => Math.max(0.001, x)) }), 0.05)}
            <small className="in-note">
                {hasTransform(g)
                    ? "Children use this group's local coordinates."
                    : "Identity transform. Set a location, rotation or scale to move all children together."}
            </small>
        </div>
    )
}

/** Shape parameters of curve, sweep, loft, lathe and mesh parts. */
export function KernelShape({ ctx, id }: { ctx: ModelCtx; id: string }) {
    const p = P.findPart(ctx.asset, id)!
    const run = useRun(ctx)
    const edit = (patch: Partial<P.Part>) => run(() => P.updateParts(ctx.asset, [id], patch))
    const kernel = isKernelType(p.type) || p.type === "lathe"
    const [, force] = useState(0)
    if (!kernel) return null
    const json = (key: "path" | "profile" | "sections" | "handles", label: string) => (
        <label className="in-points" key={key}>
            {label} · JSON
            <textarea
                key={JSON.stringify(p[key])}
                aria-label={label}
                defaultValue={JSON.stringify(p[key] ?? null)}
                onKeyDown={(e) => e.stopPropagation()}
                onBlur={(e) => {
                    try {
                        const value = JSON.parse(e.target.value)
                        partSchema.parse({ ...p, [key]: value ?? undefined })
                        edit({ [key]: value ?? undefined })
                    } catch {
                        e.target.value = JSON.stringify(p[key] ?? null)
                        force((n) => n + 1)
                        ctx.notify(`Invalid ${label}. Previous value restored.`, "error")
                    }
                }}
            />
        </label>
    )
    return (
        <div className="in-stack">
            {(p.type === "curve" || p.type === "sweep" || p.type === "lathe") && (
                <Num
                    ctx={ctx}
                    label="Sides"
                    value={p.sides ?? (p.type === "lathe" ? 18 : 8)}
                    step={1}
                    min={3}
                    max={64}
                    precision={0}
                    onChange={(sides) => edit({ sides })}
                />
            )}
            {(p.type === "curve" || (p.type === "sweep" && !p.profile)) && (
                <Num
                    ctx={ctx}
                    label="Radius"
                    unit="m"
                    value={p.radius ?? (p.type === "curve" ? 0.05 : 0.1)}
                    step={0.005}
                    min={0.001}
                    max={10}
                    onChange={(radius) => edit({ radius })}
                />
            )}
            {(p.type === "curve" || p.type === "sweep") && (
                <>
                    <label className="in-check">
                        <input type="checkbox" checked={!!p.closed} onChange={(e) => edit({ closed: e.target.checked || undefined })} /> Cyclic
                    </label>
                    <Num
                        ctx={ctx}
                        label="Taper start"
                        value={p.taper?.[0] ?? 1}
                        step={0.05}
                        min={0}
                        max={10}
                        onChange={(v) => edit({ taper: [v, p.taper?.[1] ?? 1] })}
                    />
                    <Num
                        ctx={ctx}
                        label="Taper end"
                        value={p.taper?.[1] ?? 1}
                        step={0.05}
                        min={0}
                        max={10}
                        onChange={(v) => edit({ taper: [p.taper?.[0] ?? 1, v] })}
                    />
                    {json("path", "Bezier points")}
                    {json("handles", "Handles (in/out offsets)")}
                </>
            )}
            {p.type === "sweep" && (
                <>
                    <Num
                        ctx={ctx}
                        label="Twist"
                        unit="°"
                        value={p.twist ?? 0}
                        step={5}
                        min={-3600}
                        max={3600}
                        onChange={(twist) => edit({ twist: twist || undefined })}
                    />
                    {json("profile", "Profile [x, y]")}
                </>
            )}
            {p.type === "lathe" && (
                <>
                    <Num
                        ctx={ctx}
                        label="Arc"
                        unit="°"
                        value={p.sweepArc ?? 360}
                        step={5}
                        min={1}
                        max={360}
                        onChange={(sweepArc) => edit({ sweepArc: sweepArc >= 360 ? undefined : sweepArc })}
                    />
                </>
            )}
            {p.type === "loft" && json("sections", "Sections {y, points, scale}")}
            {p.type === "mesh" && (
                <small className="in-note">
                    {p.mesh?.v.length ?? 0} vertices · {p.mesh?.f.length ?? 0} faces. Edit the mesh in edit mode (Tab).
                </small>
            )}
        </div>
    )
}
