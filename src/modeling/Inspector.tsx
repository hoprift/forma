/**
 * Right sidebar of the Model workspace. Every edit goes through ctx.change, so it is serialisable and undoable.
 * Scrubbing a field is wrapped in one transaction (one undo step).
 */
import React, { useMemo, useRef, useState } from "react"
import * as T from "three"
import { ChevronDown, ChevronRight, Copy, ClipboardPaste, Plus, Pipette, Shuffle, History, Star, Check } from "lucide-react"
import { families, labels, adjustable, preset, part as partSchema, component, kinds, type Asset, type Entry } from "../../catalog"
import { aliasProblem, suggestAlias } from "../core/alias"
import { partId } from "../../model"
import { styles, materials, sources } from "../../tools3d"
import * as P from "../core/parts"
import { NumberField, IconButton, Segmented } from "../components/controls"
import type { ModelCtx } from "./context"
import type { AssetMeta } from "../core/meta"
import { STATUSES } from "../core/meta"
import { ASSET_TYPES } from "../core/budgets"
import { ModifierStack, ConstraintList, GroupTransform, KernelShape } from "./StackPanel"
import { isKernelType } from "../geometry/stack"
import { meshShape } from "../core/meshops"

const deg = (r: number | undefined) => +(((r ?? 0) * 180) / Math.PI).toFixed(3)
const rad = (d: number) => (d * Math.PI) / 180
const PRIMS = ["box", "cone", "sphere", "cylinder", "bevel", "pipe", "link", "extrude", "lathe"]

function Section({
    title,
    children,
    open,
    onToggle,
    extra,
}: {
    title: string
    children: React.ReactNode
    open: boolean
    onToggle: () => void
    extra?: React.ReactNode
}) {
    return (
        <section className="in-sec">
            <header>
                <button className="in-sec-title" aria-expanded={open} onClick={onToggle}>
                    {open ? <ChevronDown /> : <ChevronRight />}
                    {title}
                </button>
                {extra}
            </header>
            {open && <div className="in-sec-body">{children}</div>}
        </section>
    )
}
function Vec(props: {
    label: string
    value: number[]
    onChange: (v: [number, number, number]) => void
    ctx: ModelCtx
    step?: number
    min?: number
    max?: number
    unit?: string
    reset?: number[]
    names?: string[]
}) {
    return (
        <div className="in-vec">
            <span className="in-vec-label">{props.label}</span>
            {[0, 1, 2].map((k) => (
                <NumberField
                    key={k}
                    label={(props.names ?? ["X", "Y", "Z"])[k]}
                    ariaLabel={props.label + " " + "XYZ"[k]}
                    value={props.value[k]}
                    step={props.step ?? 0.01}
                    min={props.min}
                    max={props.max}
                    unit={props.unit}
                    reset={props.reset?.[k]}
                    onScrubStart={props.ctx.begin}
                    onScrubEnd={props.ctx.commit}
                    onChange={(v) => {
                        const next = [...props.value] as [number, number, number]
                        next[k] = v
                        props.onChange(next)
                    }}
                />
            ))}
        </div>
    )
}

export function Inspector(props: {
    ctx: ModelCtx
    entries: Entry[]
    meta?: AssetMeta
    saveMeta(patch: Record<string, unknown>): void
    approve(revision: number): void
    showHistory(): void
    metrics: { triangles: number; size: number[]; warnings: string[] }
    tool: string
    setTool(t: string): void
}) {
    const { ctx } = props
    const a = ctx.asset
    const [closed, setClosed] = useState<string[]>([])
    const [slot, setSlot] = useState(0)
    const arraySnapshot = useRef<{ id: string; part: P.Part } | undefined>(undefined)
    const sec = (title: string, body: React.ReactNode, extra?: React.ReactNode) => (
        <Section
            title={title}
            open={!closed.includes(title)}
            onToggle={() => setClosed(closed.includes(title) ? closed.filter((t) => t !== title) : [...closed, title])}
            extra={extra}
        >
            {body}
        </Section>
    )
    const latest = useMemo(() => props.entries.filter((e, i) => props.entries.findIndex((o) => o.id === e.id) === i), [props.entries])
    const sel = ctx.selection.filter((id) => P.findPart(a, id))
    const single = sel.length === 1 ? P.findPart(a, sel[0]) : undefined
    const locked = sel.some((id) => P.effective(a, id).locked)
    const base = preset(a.kind)
    const run = (fn: () => Asset) => {
        try {
            ctx.change(fn())
        } catch (e) {
            ctx.notify((e as Error).message, "error")
        }
    }
    const bounds = () => ctx.engine.current?.recipeBounds() ?? new Map()
    const selBox = useMemo(() => ctx.engine.current?.selectionSize(), [a, ctx.selection, ctx.engine])

    // ---------- Transform ----------
    const transform = () => {
        if (!a.parts) return <p className="in-note">Generator presets have no editable parts. Use Parameters.</p>
        if (!sel.length) return <p className="in-note">Select a part in the viewport or the outliner.</p>
        if (single) {
            const id = sel[0]
            return (
                <>
                    {locked && <p className="in-note warn">Locked parts cannot be transformed.</p>}
                    <fieldset disabled={locked} className="in-fields">
                        <Vec
                            label="Position"
                            ctx={ctx}
                            value={single.at}
                            reset={[0, 0, 0]}
                            min={-500}
                            max={500}
                            unit="m"
                            onChange={(v) => run(() => P.setPosition(a, id, v))}
                        />
                        <Vec
                            label="Rotation"
                            ctx={ctx}
                            step={1}
                            value={[deg(single.pitch), deg(single.yaw), deg(single.roll)]}
                            reset={[0, 0, 0]}
                            unit="°"
                            onChange={(v) => run(() => P.setRotationEuler(a, id, [rad(v[0]), rad(v[1]), rad(v[2])]))}
                        />
                        <Vec
                            label={single.snapshot || !PRIMS.includes(single.type) ? "Scale" : "Size"}
                            ctx={ctx}
                            value={single.size ?? [1, 1, 1]}
                            reset={[1, 1, 1]}
                            min={0.001}
                            max={100}
                            onChange={(v) => run(() => P.setSize(a, id, v))}
                        />
                        <Vec
                            label="Pivot"
                            ctx={ctx}
                            value={single.pivot ?? [0, 0, 0]}
                            reset={[0, 0, 0]}
                            unit="m"
                            onChange={(v) => {
                                // Editing pivot numerically keeps the geometry in place.
                                const r = new T.Quaternion().setFromEuler(P.rotationOf(single))
                                const old = new T.Vector3(...(single.pivot ?? [0, 0, 0]))
                                const at = new T.Vector3(...single.at).add(new T.Vector3(...v).sub(old).applyQuaternion(r))
                                run(() => P.setPivot(a, id, at))
                            }}
                        />
                    </fieldset>
                </>
            )
        }
        const c = selBox?.getCenter(new T.Vector3())
        return (
            <fieldset disabled={locked} className="in-fields">
                <p className="in-note">{sel.length} parts · shared bounding box</p>
                {c && (
                    <Vec
                        label="Centre"
                        ctx={ctx}
                        value={c.toArray().map((v) => +v.toFixed(4))}
                        unit="m"
                        onChange={(v) => run(() => P.translate(a, sel, [v[0] - c.x, v[1] - c.y, v[2] - c.z]))}
                    />
                )}
                <Vec
                    label="Rotate by"
                    ctx={ctx}
                    step={15}
                    value={[0, 0, 0]}
                    unit="°"
                    onChange={(v) => run(() => P.rotate(a, sel, new T.Quaternion().setFromEuler(new T.Euler(rad(v[0]), rad(v[1]), rad(v[2]), "YXZ")), c))}
                />
            </fieldset>
        )
    }
    const copyTransform = () => {
        if (!single) return
        const t = { at: single.at, pitch: single.pitch, yaw: single.yaw, roll: single.roll, size: single.size, pivot: single.pivot }
        void navigator.clipboard?.writeText(JSON.stringify({ forma: "transform", ...t }))
        sessionStorage.setItem("forma.transform", JSON.stringify(t))
        ctx.notify("Transform copied")
    }
    const pasteTransform = async () => {
        let raw = sessionStorage.getItem("forma.transform")
        try {
            const text = await navigator.clipboard?.readText()
            if (text?.includes('"forma":"transform"')) raw = text
        } catch {
            /* clipboard permission denied: use session copy */
        }
        if (!raw || !sel.length) return
        const t = JSON.parse(raw)
        run(() => P.updateParts(a, sel, { at: t.at, pitch: t.pitch, yaw: t.yaw, roll: t.roll, size: t.size, pivot: t.pivot }))
    }

    // ---------- Modifiers ----------
    const modifiers = () => {
        if (!single) return <p className="in-note">Select one part to edit its modifiers.</p>
        const id = sel[0]
        const p = single
        const edit = (attrs: Partial<P.Part>) => run(() => P.updateParts(a, [id], attrs))
        const arr = (p.repeat ?? 1) > 1
        const step = p.step ?? [1.2, 0, 0]
        const axisOf = (v: number[]) => (["x", "y", "z"] as const)[v.map(Math.abs).indexOf(Math.max(...v.map(Math.abs)))]
        const spacing = Math.hypot(...step)
        return (
            <div className="in-mods">
                <div className="in-mod">
                    <label className="in-check">
                        <input
                            type="checkbox"
                            aria-label="Array"
                            checked={arr}
                            onChange={(e) => {
                                if (e.target.checked) {
                                    arraySnapshot.current = { id, part: p }
                                    edit({ repeat: 3, step: p.step ?? [1.2, 0, 0] })
                                } else edit({ repeat: undefined, step: undefined, radial: undefined, radialAxis: undefined, arc: undefined })
                            }}
                        />
                        Array
                    </label>
                    {arr && (
                        <>
                            <Segmented
                                label="Array type"
                                value={p.radial ? "radial" : "linear"}
                                options={[
                                    { value: "linear", label: "Linear" },
                                    { value: "radial", label: "Radial" },
                                ]}
                                onChange={(v) => edit({ radial: v === "radial" || undefined })}
                            />
                            <NumberField
                                label="Count"
                                value={p.repeat ?? 1}
                                step={1}
                                min={1}
                                max={24}
                                precision={0}
                                reset={3}
                                onScrubStart={ctx.begin}
                                onScrubEnd={ctx.commit}
                                onChange={(v) => edit({ repeat: Math.round(v) })}
                            />
                            {p.radial ? (
                                <>
                                    <Segmented
                                        label="Radial axis"
                                        value={p.radialAxis ?? "y"}
                                        options={["x", "y", "z"].map((v) => ({ value: v, label: v.toUpperCase() }))}
                                        onChange={(v) => edit({ radialAxis: v as "x" })}
                                    />
                                    <NumberField
                                        label="Angle"
                                        unit="°"
                                        value={p.arc ?? 360}
                                        step={5}
                                        min={1}
                                        max={360}
                                        precision={1}
                                        reset={360}
                                        onScrubStart={ctx.begin}
                                        onScrubEnd={ctx.commit}
                                        onChange={(v) => edit({ arc: v >= 360 ? undefined : v })}
                                    />
                                </>
                            ) : (
                                <>
                                    <Segmented
                                        label="Array axis"
                                        value={axisOf(step)}
                                        options={["x", "y", "z"].map((v) => ({ value: v, label: v.toUpperCase() }))}
                                        onChange={(v) =>
                                            edit({ step: [0, 1, 2].map((k) => (k === "xyz".indexOf(v) ? spacing || 1 : 0)) as [number, number, number] })
                                        }
                                    />
                                    <NumberField
                                        label="Spacing"
                                        unit="m"
                                        value={+spacing.toFixed(4)}
                                        step={0.05}
                                        min={-500}
                                        max={500}
                                        onScrubStart={ctx.begin}
                                        onScrubEnd={ctx.commit}
                                        onChange={(v) => {
                                            const k = spacing > 1e-9 ? v / spacing : 1
                                            edit({ step: (spacing > 1e-9 ? step.map((s) => +(s * k).toFixed(5)) : [v, 0, 0]) as [number, number, number] })
                                        }}
                                    />
                                    <Vec label="Offset" ctx={ctx} value={step} onChange={(v) => edit({ step: v })} />
                                </>
                            )}
                            <div className="in-row">
                                <button onClick={() => run(() => P.applyArray(a, id).asset)}>Apply</button>
                                <button
                                    onClick={() => {
                                        const snap = arraySnapshot.current
                                        if (snap?.id === id)
                                            run(() =>
                                                P.updateParts(a, [id], () => ({
                                                    ...snap.part,
                                                    repeat: snap.part.repeat,
                                                    step: snap.part.step,
                                                    radial: snap.part.radial,
                                                    radialAxis: snap.part.radialAxis,
                                                    arc: snap.part.arc,
                                                }))
                                            )
                                        else edit({ repeat: undefined, step: undefined, radial: undefined, radialAxis: undefined, arc: undefined })
                                        arraySnapshot.current = undefined
                                    }}
                                >
                                    Cancel
                                </button>
                            </div>
                        </>
                    )}
                </div>
                <div className="in-mod">
                    <label className="in-check">
                        <input
                            type="checkbox"
                            aria-label="Mirror"
                            checked={!!p.mirror}
                            onChange={(e) =>
                                edit({ mirror: e.target.checked || undefined, ...(e.target.checked ? {} : { mirrorAxis: undefined, mirrorOffset: undefined }) })
                            }
                        />
                        Mirror <small>linked copy</small>
                    </label>
                    {p.mirror && (
                        <>
                            <Segmented
                                label="Mirror axis"
                                value={p.mirrorAxis ?? "x"}
                                options={["x", "y", "z"].map((v) => ({ value: v, label: v.toUpperCase() }))}
                                onChange={(v) => edit({ mirrorAxis: v === "x" ? undefined : (v as "y") })}
                            />
                            <NumberField
                                label="Plane"
                                unit="m"
                                value={p.mirrorOffset ?? 0}
                                step={0.05}
                                min={-500}
                                max={500}
                                reset={0}
                                onScrubStart={ctx.begin}
                                onScrubEnd={ctx.commit}
                                onChange={(v) => edit({ mirrorOffset: v || undefined })}
                            />
                            <div className="in-row">
                                <button
                                    disabled={!P.mirrorBakeable.has(p.type) || !!p.snapshot}
                                    title={
                                        P.mirrorBakeable.has(p.type)
                                            ? "Bake into an independent part"
                                            : "Not supported for " + p.type + ": keeps the linked mirror"
                                    }
                                    onClick={() => run(() => P.applyMirror(a, id).asset)}
                                >
                                    Apply
                                </button>
                                {!P.mirrorBakeable.has(p.type) && <small className="in-unsupported">Apply not supported for {p.type}</small>}
                            </div>
                        </>
                    )}
                </div>
                <div className="in-mod">
                    <span className="in-check">Bevel</span>
                    {P.bevelSupported.has(p.type) && !p.snapshot ? (
                        <>
                            <NumberField
                                label="Width"
                                unit="m"
                                value={p.type === "bevel" ? (p.radius ?? 0.08) : 0}
                                step={0.005}
                                min={0}
                                max={10}
                                onScrubStart={ctx.begin}
                                onScrubEnd={ctx.commit}
                                onChange={(v) =>
                                    run(() =>
                                        v <= 0
                                            ? P.updateParts(a, [id], { type: "box", radius: undefined, segments: undefined })
                                            : P.bevel(a, [id], v, p.segments ?? 2).asset
                                    )
                                }
                            />
                            <NumberField
                                label="Segments"
                                value={p.segments ?? 2}
                                step={1}
                                min={1}
                                max={6}
                                precision={0}
                                reset={2}
                                onScrubStart={ctx.begin}
                                onScrubEnd={ctx.commit}
                                onChange={(v) => run(() => P.bevel(a, [id], p.type === "bevel" ? (p.radius ?? 0.08) : 0.05, v).asset)}
                            />
                            <small className="in-note">Radius is clamped below half of the shortest side.</small>
                        </>
                    ) : (
                        <small className="in-unsupported">Not supported for {p.snapshot ? "embedded models" : p.type}. Bevel works on box parts.</small>
                    )}
                </div>
                {(p.type === "pipe" || p.type === "link" || p.type === "bevel") && (
                    <NumberField
                        label="Radius"
                        unit="m"
                        value={p.radius ?? 0.08}
                        step={0.01}
                        min={0.001}
                        max={10}
                        onScrubStart={ctx.begin}
                        onScrubEnd={ctx.commit}
                        onChange={(v) => edit({ radius: v })}
                    />
                )}
                {(p.type === "pipe" || p.type === "link" || p.type === "lathe" || p.type === "extrude") && (
                    <PointsField p={p} onChange={edit} notify={ctx.notify} />
                )}
            </div>
        )
    }

    // ---------- Appearance ----------
    const appearance = () => (
        <>
            <div className="in-row">
                <span className="in-label">Style</span>
                <select
                    aria-label="Style"
                    value={a.style ?? ""}
                    onChange={(e) => {
                        const style = e.target.value as keyof typeof styles
                        run(() => ({ ...a, style: style || undefined, colors: style ? [...styles[style]] : base.colors }))
                    }}
                >
                    <option value="">Original</option>
                    {Object.keys(styles).map((s) => (
                        <option key={s}>{s}</option>
                    ))}
                </select>
            </div>
            <div className="in-row">
                <span className="in-label">Surface</span>
                <select aria-label="Surface" value={a.surface ?? "Matte"} onChange={(e) => run(() => ({ ...a, surface: e.target.value as Asset["surface"] }))}>
                    {["Matte", "Polished", "Metal", "Grain"].map((s) => (
                        <option key={s}>{s}</option>
                    ))}
                </select>
            </div>
            <div className="in-row">
                <span className="in-label">Paint slot</span>
                <select aria-label="Paint slot" value={slot} onChange={(e) => setSlot(+e.target.value)}>
                    {(labels[a.kind] ?? ["Primary", "Accent", "Base"]).map((l, i) => (
                        <option key={l} value={i}>
                            {l}
                        </option>
                    ))}
                </select>
            </div>
            <div className="in-palette">
                {Object.entries(materials).map(([name, c]) => (
                    <button
                        key={name}
                        title={name}
                        aria-label={name}
                        style={{ background: c }}
                        onClick={() => run(() => ({ ...a, colors: a.colors.map((v, i) => (slot === i ? c : v)) }))}
                    />
                ))}
            </div>
            {a.colors.map((c, i) => (
                <div className="in-row" key={i}>
                    <span className="in-label">{(labels[a.kind] ?? ["Primary", "Accent", "Base"])[i]}</span>
                    <label className="in-swatch">
                        <b style={{ background: c }} />
                        <code>{c.toUpperCase()}</code>
                        <input
                            aria-label={"Color " + i}
                            type="color"
                            value={c}
                            onChange={(e) => run(() => ({ ...a, colors: a.colors.map((v, j) => (j === i ? e.target.value : v)) }))}
                        />
                    </label>
                </div>
            ))}
            {sel.length > 0 && a.parts && (
                <div className="in-row">
                    <span className="in-label">Part colour</span>
                    {sel.every((id) => PRIMS.includes(P.findPart(a, id)!.type) && !P.findPart(a, id)!.snapshot) ? (
                        <>
                            <label className="in-swatch">
                                <b style={{ background: colorOf(a, sel[0]) }} />
                                <code>{colorOf(a, sel[0]).toUpperCase()}</code>
                                <input
                                    aria-label="Part color"
                                    type="color"
                                    value={colorOf(a, sel[0])}
                                    onChange={(e) => run(() => P.updateParts(a, sel, { color: e.target.value }))}
                                />
                            </label>
                            <select
                                aria-label="Part colour slot"
                                value={typeof single?.color === "number" ? single.color : ""}
                                onChange={(e) => run(() => P.updateParts(a, sel, { color: e.target.value === "" ? undefined : +e.target.value }))}
                            >
                                <option value="">Custom</option>
                                {(labels[a.kind] ?? ["Primary", "Accent", "Base"]).map((l, i) => (
                                    <option key={l} value={i}>
                                        Slot · {l}
                                    </option>
                                ))}
                            </select>
                        </>
                    ) : (
                        <small className="in-unsupported">Embedded models use their own palette.</small>
                    )}
                    <IconButton
                        label="Material eyedropper"
                        shortcut="I"
                        icon={<Pipette />}
                        active={props.tool === "eyedropper"}
                        onClick={() => props.setTool(props.tool === "eyedropper" ? "select" : "eyedropper")}
                    />
                </div>
            )}
        </>
    )

    // ---------- Parameters ----------
    const parameters = () => (
        <>
            <div className="in-row">
                <span className="in-label">Name</span>
                <input
                    className="in-text"
                    aria-label="Asset name"
                    value={a.name}
                    maxLength={48}
                    onChange={(e) => e.target.value.trim() && run(() => ({ ...a, name: e.target.value }))}
                />
            </div>
            {(["width", "height", "depth"] as const).map((k) => (
                <NumberField
                    key={k}
                    label={k[0].toUpperCase() + k.slice(1)}
                    ariaLabel={k[0].toUpperCase() + k.slice(1)}
                    value={a[k]}
                    step={0.01}
                    min={0.5}
                    max={1.8}
                    unit="×"
                    reset={base[k]}
                    onScrubStart={ctx.begin}
                    onScrubEnd={ctx.commit}
                    onChange={(v) => run(() => ({ ...a, [k]: v }))}
                />
            ))}
            {adjustable[a.kind] && (
                <NumberField
                    label={adjustable[a.kind]!}
                    ariaLabel={adjustable[a.kind]!}
                    value={a.count}
                    step={1}
                    min={3}
                    max={16}
                    precision={0}
                    reset={base.count}
                    onScrubStart={ctx.begin}
                    onScrubEnd={ctx.commit}
                    onChange={(v) => run(() => ({ ...a, count: Math.round(v) }))}
                />
            )}
            <div className="in-row">
                <NumberField
                    label="Seed"
                    value={a.seed}
                    step={1}
                    min={0}
                    max={99999}
                    precision={0}
                    reset={42}
                    onScrubStart={ctx.begin}
                    onScrubEnd={ctx.commit}
                    onChange={(v) => run(() => ({ ...a, seed: Math.round(v) }))}
                />
                <IconButton label="Randomize seed" icon={<Shuffle />} onClick={() => run(() => ({ ...a, seed: Math.floor(Math.random() * 99999) }))} />
            </div>
        </>
    )

    // ---------- Parts list / add ----------
    const parts = () =>
        a.parts && (
            <>
                {single && (
                    <div className="in-row">
                        <span className="in-label">Part</span>
                        <code>{single.snapshot?.name ?? single.type}</code>
                        <small>{sel[0]}</small>
                    </div>
                )}
                {a.parts.length < 48 && (
                    <label className="in-add">
                        <Plus />
                        Add part
                        <select
                            value=""
                            aria-label="Add part"
                            onChange={(e) => {
                                const saved = latest.find((item) => item.id === e.target.value)
                                const withIds = P.ensureIds(a)
                                const id = P.freshId(withIds)
                                if (saved) {
                                    if (saved.asset.parts?.some((p) => p.snapshot)) return ctx.notify("This component already embeds a saved model.", "error")
                                    run(() => ({
                                        ...withIds,
                                        parts: [...withIds.parts!, { ...component(saved), id }],
                                        componentIds: P.componentIdsOf([...withIds.parts!, component(saved)]),
                                    }))
                                } else
                                    run(() => ({
                                        ...withIds,
                                        parts: [
                                            ...withIds.parts!,
                                            partSchema.parse({
                                                type: e.target.value,
                                                at: [0, 0, 0],
                                                id,
                                                ...(e.target.value === "mesh" ? { mesh: meshShape("cube") } : {}),
                                            }),
                                        ],
                                    }))
                                ctx.select([id])
                            }}
                        >
                            <option value="" disabled>
                                Choose part
                            </option>
                            {partSchema.shape.type.options.map((t) => (
                                <option key={t}>{t}</option>
                            ))}
                            <optgroup label="Saved components">
                                {latest
                                    .filter((e) => e.asset.kind !== "promenade")
                                    .map((e) => (
                                        <option key={e.id} value={e.id}>
                                            {e.asset.name} · v{e.revision}
                                        </option>
                                    ))}
                            </optgroup>
                        </select>
                    </label>
                )}
            </>
        )

    // ---------- Metadata ----------
    const metadata = () => {
        const m = props.meta
        if (!ctx.entry || !m) return <p className="in-note">Save the asset to the library to add tags, status and collections.</p>
        return (
            <>
                <div className="in-row">
                    <span className="in-label">Status</span>
                    <select aria-label="Status" value={m.status} onChange={(e) => props.saveMeta({ status: e.target.value })}>
                        {STATUSES.map((s) => (
                            <option key={s}>{s}</option>
                        ))}
                    </select>
                    <IconButton
                        label={m.favorite ? "Remove favourite" : "Add favourite"}
                        icon={<Star fill={m.favorite ? "currentColor" : "none"} />}
                        active={m.favorite}
                        onClick={() => props.saveMeta({ favorite: !m.favorite })}
                    />
                </div>
                <div className="in-row">
                    <span className="in-label">Approved</span>
                    <code>{m.approvedRevision ? "v" + m.approvedRevision : "none"}</code>
                    {ctx.entry.revision !== m.approvedRevision && (
                        <button className="in-small" onClick={() => props.approve(ctx.entry!.revision)} title="Mark the saved revision as approved">
                            <Check /> Approve v{ctx.entry.revision}
                        </button>
                    )}
                </div>
                <AliasField key={"a" + m.etag} alias={m.alias} suggestion={suggestAlias(a.name)} onSave={(alias) => props.saveMeta({ alias })} />
                <TagEditor tags={m.tags} onChange={(tags) => props.saveMeta({ tags })} />
                {(
                    [
                        ["Track", "track"],
                        ["Source", "source"],
                        ["Style tag", "style"],
                    ] as const
                ).map(([label, key]) => (
                    <div className="in-row" key={key}>
                        <span className="in-label">{label}</span>
                        <input
                            className="in-text"
                            aria-label={label}
                            defaultValue={m[key] ?? ""}
                            key={String(m[key]) + m.etag}
                            maxLength={key === "source" ? 160 : 48}
                            onBlur={(e) => e.target.value !== (m[key] ?? "") && props.saveMeta({ [key]: e.target.value.trim() || null })}
                        />
                    </div>
                ))}
                <div className="in-row">
                    <span className="in-label">Type</span>
                    <select aria-label="Asset type" value={m.assetType ?? ""} onChange={(e) => props.saveMeta({ assetType: e.target.value || null })}>
                        <option value="">Automatic</option>
                        {ASSET_TYPES.map((t) => (
                            <option key={t}>{t}</option>
                        ))}
                    </select>
                </div>
                <textarea
                    className="in-desc"
                    aria-label="Description"
                    placeholder="Description"
                    defaultValue={m.description ?? ""}
                    key={"d" + m.etag}
                    maxLength={2000}
                    onBlur={(e) => e.target.value !== (m.description ?? "") && props.saveMeta({ description: e.target.value || null })}
                />
                <small className="in-note">
                    Created {m.createdAt?.slice(0, 10) ?? "–"} · updated {m.updatedAt?.slice(0, 10) ?? "–"}
                </small>
            </>
        )
    }

    const geometry = () => (
        <>
            {(
                [
                    ["Dimensions", props.metrics.size.join(" × ") + " m"],
                    ["Triangles", props.metrics.triangles.toLocaleString("en-US")],
                    ["Draw calls", "1"],
                    ["Pivot", "Bottom centre"],
                    ...(selBox && sel.length
                        ? ([
                              [
                                  "Selection",
                                  selBox
                                      .getSize(new T.Vector3())
                                      .toArray()
                                      .map((v) => v.toFixed(3))
                                      .join(" × ") + " m",
                              ],
                          ] as const)
                        : []),
                ] as const
            ).map(([k, v]) => (
                <div className="in-metric" key={k}>
                    {k}
                    <code>{v}</code>
                </div>
            ))}
            <div className="in-dna">
                {sources[a.kind] ?? "Forma"} · {a.kind} · {a.edits?.length ?? 0} vertex edits
                {a.componentIds?.map((r) => (
                    <div key={r}>{r}</div>
                ))}
                {props.metrics.warnings.map((w) => (
                    <div key={w} className="warn">
                        {w}
                    </div>
                ))}
            </div>
        </>
    )

    return (
        <div className="in">
            <div className="in-identity">
                <div className="in-identity-text">
                    <strong title={a.name}>{a.name}</strong>
                    <span>
                        {families[a.kind][1]} · {ctx.entry ? "v" + ctx.entry.revision : "Preset"}
                        {props.meta ? " · " + props.meta.status : ""}
                    </span>
                </div>
                {ctx.entry && <IconButton label="Version history" icon={<History />} onClick={props.showHistory} />}
            </div>
            {sec(
                "Transform",
                transform(),
                single && (
                    <span className="in-extra">
                        <IconButton label="Copy transform" icon={<Copy />} onClick={copyTransform} />
                        <IconButton label="Paste transform" icon={<ClipboardPaste />} onClick={pasteTransform} />
                    </span>
                )
            )}
            {sec("Parameters", parameters())}
            {a.parts && sec("Parts", parts())}
            {a.parts && sec("Modifiers", modifiers())}
            {single && (isKernelType(single.type) || single.type === "lathe") && sec("Shape", <KernelShape ctx={ctx} id={sel[0]} />)}
            {single && !locked && sec("Modifier stack", <ModifierStack ctx={ctx} id={sel[0]} />)}
            {single && !locked && sec("Constraints", <ConstraintList ctx={ctx} id={sel[0]} />)}
            {single?.group && sec("Parent group", <GroupTransform ctx={ctx} groupId={single.group} />)}
            {sec("Appearance", appearance())}
            {sec("Metadata", metadata())}
            {sec("Geometry", geometry())}
        </div>
    )
}
function colorOf(a: Asset, id: string) {
    const p = P.findPart(a, id)
    return typeof p?.color === "string" ? p.color : a.colors[p?.color ?? 0]
}
function TagEditor({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
    const [text, setText] = useState("")
    return (
        <div className="in-tags">
            {tags.map((t) => (
                <span key={t} className="ui-chip">
                    {t}
                    <button aria-label={"Remove tag " + t} onClick={() => onChange(tags.filter((x) => x !== t))}>
                        ×
                    </button>
                </span>
            ))}
            <input
                aria-label="Add tag"
                placeholder="Add tag…"
                value={text}
                maxLength={32}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "Enter" && text.trim()) {
                        onChange([...tags, text.trim()])
                        setText("")
                    }
                    e.stopPropagation()
                }}
            />
        </div>
    )
}
function PointsField({ p, onChange, notify }: { p: P.Part; onChange: (a: Partial<P.Part>) => void; notify: ModelCtx["notify"] }) {
    const field = p.type === "pipe" || p.type === "link" ? "path" : "profile"
    return (
        <label className="in-points">
            {field} · JSON
            <textarea
                key={JSON.stringify(p[field])}
                aria-label={field}
                defaultValue={JSON.stringify(p[field] ?? null)}
                onKeyDown={(e) => e.stopPropagation()}
                onBlur={(e) => {
                    try {
                        const value = JSON.parse(e.target.value)
                        if (value === null) return
                        partSchema.parse({ ...p, [field]: value })
                        onChange({ [field]: value })
                    } catch {
                        e.target.value = JSON.stringify(p[field] ?? null)
                        notify("Invalid coordinates. Previous points restored.", "error")
                    }
                }}
            />
        </label>
    )
}
export { partId }

/** Unique human-readable name of a saved asset. Checked here for form, uniqueness is checked by the library on save. */
function AliasField(props: { alias?: string; suggestion: string; onSave: (alias: string | null) => void }) {
    const [value, setValue] = useState(props.alias ?? "")
    const problem = value ? aliasProblem(value, kinds) : undefined
    const commit = () => {
        const next = value.trim()
        if (next === (props.alias ?? "") || (next && problem)) return
        props.onSave(next || null)
    }
    return (
        <>
            <div className="in-row">
                <span className="in-label" title="Unique name for CLI, MCP and the runtime API, usable instead of the UUID">
                    Alias
                </span>
                <input
                    className="in-text"
                    aria-label="Alias"
                    aria-invalid={!!problem}
                    value={value}
                    placeholder={props.suggestion}
                    maxLength={48}
                    spellCheck={false}
                    onChange={(e) => setValue(e.target.value.toLowerCase())}
                    onBlur={commit}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur()
                        if (e.key === "Escape") setValue(props.alias ?? "")
                    }}
                />
                {!props.alias && !value && (
                    <button className="in-small" title={"Use " + props.suggestion} onClick={() => (setValue(props.suggestion), props.onSave(props.suggestion))}>
                        Use
                    </button>
                )}
            </div>
            {problem && <small className="in-note in-error">{problem}</small>}
        </>
    )
}
