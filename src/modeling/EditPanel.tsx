/**
 * Edit mode panel (Blender: Tab). Element modes, the mesh operations of src/core/meshops.ts, proportional editing
 * and the component transform gizmo. Keyboard shortcuts follow Blender where they do not clash with the studio.
 */
import React, { useEffect, useRef, useState } from "react"
import type { ModelCtx } from "./context"
import * as P from "../core/parts"
import { meshOp, convertPart, addMeshPart, MESH_SHAPES, type MeshOp, type MeshShape } from "../core/meshops"
import { kernelSupports } from "../geometry/stack"
import { convertSelection, emptySelection, type EditSelection, type ElementMode, type Proportional } from "./meshEdit"
import { NumberField, Segmented } from "../components/controls"
import type { Falloff } from "../geometry/mesh"

export type EditUi = {
    mode: ElementMode
    selection: EditSelection
    proportional: Proportional
    transform: "move" | "rotate" | "scale"
}
export const initialEditUi = (): EditUi => ({
    mode: "vertex",
    selection: emptySelection(),
    proportional: { enabled: false, radius: 0.5, falloff: "smooth" },
    transform: "move",
})
const FALLOFFS: Falloff[] = ["smooth", "linear", "sharp", "root", "sphere", "constant"]

export function EditPanel(props: { ctx: ModelCtx; ui: EditUi; setUi(u: EditUi): void; exit(): void }) {
    const { ctx, ui, setUi } = props
    const [compact, setCompact] = useState(false)
    const [amount, setAmount] = useState({ extrude: 0.2, inset: 0.05, cuts: 1, bevel: 0.03, segments: 2, profile: 0.5, bridge: 1 })
    const id = ctx.selection.length === 1 ? ctx.selection[0] : undefined
    const part = id ? P.findPart(ctx.asset, id) : undefined
    const mesh = part?.type === "mesh" ? part.mesh : undefined
    const [last,setLast]=useState<MeshOp[]>()
    const run = (op: MeshOp|MeshOp[]) => {
        if (!id || !mesh) return
        try {
            const steps=Array.isArray(op)?op:[op]
            let r={asset:ctx.asset,mode:ui.mode,selection:ui.selection}
            for(const step of steps)r=meshOp(r.asset,id,r.mode,r.selection,step)
            if(r.asset!==ctx.asset){ctx.change(r.asset);setLast(steps)}
            setUi({ ...ui, mode: r.mode, selection: r.selection })
        } catch (e) {
            ctx.notify((e as Error).message, "error")
        }
    }
    const setMode = (mode: ElementMode) => mesh && setUi({ ...ui, mode, selection: convertSelection(mesh, ui.mode, mode, ui.selection) })
    // Keyboard: captured before the studio's global shortcuts while edit mode is active.
    const latest = useRef({ run, setMode, ui, setUi, amount, exit: props.exit })
    latest.current = { run, setMode, ui, setUi, amount, exit: props.exit }
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement | null
            if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return
            if (document.querySelector(".ui-overlay, .ui-menu")) return
            const L = latest.current
            const k = e.key.toLowerCase(),
                ctrl = e.ctrlKey || e.metaKey
            const act = (fn: () => void) => {
                e.preventDefault()
                e.stopPropagation()
                fn()
            }
            if (k === "tab") return act(L.exit)
            if (!ctrl && !e.altKey && ["1", "2", "3"].includes(k)) return act(() => L.setMode((["vertex", "edge", "face"] as const)[+k - 1]))
            if (k === "a" && e.altKey) return act(() => L.run({ op: "selectNone" }))
            if (k === "a" && !ctrl) return act(() => L.run({ op: "selectAll" }))
            if (k === "i" && ctrl) return act(() => L.run({ op: "selectInvert" }))
            if (k === "l" && !ctrl) return act(() => L.run({ op: "selectLinked" }))
            if (k === "e" && !ctrl) return act(() => L.run({ op: "extrude", distance: L.amount.extrude }))
            if (k === "i" && !ctrl) return act(() => L.run({ op: "inset", thickness: L.amount.inset }))
            if (k === "r" && ctrl) return act(() => L.run({ op: "loopcut", cuts: L.amount.cuts }))
            if (k === "b" && ctrl) return act(() => L.run({ op: "bevel", width: L.amount.bevel, segments: L.amount.segments, profile: L.amount.profile }))
            if (k === "f" && !ctrl) return act(() => L.run({ op: "bridge", segments: L.amount.bridge }))
            if (k === "m" && !ctrl) return act(() => L.run({ op: "merge", mode: "center" }))
            if ((k === "x" || k === "delete") && ctrl) return act(() => L.run({ op: "dissolve" }))
            if (k === "x" || k === "delete") return act(() => L.run({ op: "delete" }))
            if (k === "o" && !ctrl) return act(() => L.setUi({ ...L.ui, proportional: { ...L.ui.proportional, enabled: !L.ui.proportional.enabled } }))
            if (k === "g" && !ctrl) return act(() => L.setUi({ ...L.ui, transform: "move" }))
            if (k === "r" && !ctrl) return act(() => L.setUi({ ...L.ui, transform: "rotate" }))
            if (k === "s" && !ctrl && !e.shiftKey) return act(() => L.setUi({ ...L.ui, transform: "scale" }))
        }
        window.addEventListener("keydown", key, { capture: true })
        return () => window.removeEventListener("keydown", key, { capture: true })
    }, [])

    if (!id || !part) {
        return (
            <div className="mv-panel edit-panel" role="region" aria-label="Edit mode">
                <strong>Edit mode</strong>
                <span>Select one part, or add a mesh:</span>
                <select
                    aria-label="Add mesh"
                    value=""
                    onChange={(e) => {
                        try {
                            const r = addMeshPart(ctx.asset, e.target.value as MeshShape)
                            ctx.change(r.asset)
                            ctx.select([r.id])
                        } catch (err) {
                            ctx.notify((err as Error).message, "error")
                        }
                    }}
                >
                    <option value="" disabled>
                        Add mesh…
                    </option>
                    {MESH_SHAPES.map((s) => (
                        <option key={s}>{s}</option>
                    ))}
                </select>
                <button onClick={props.exit}>Exit (Tab)</button>
            </div>
        )
    }
    if (!mesh) {
        const ok = kernelSupports(part.type) && !part.snapshot
        return (
            <div className="mv-panel edit-panel" role="region" aria-label="Edit mode">
                <strong>Edit mode</strong>
                <span>
                    {ok
                        ? `"${part.name ?? id}" is a ${part.type}. Convert it to an editable mesh (modifiers are applied).`
                        : `"${part.type}" parts cannot be edited as meshes.`}
                </span>
                {ok && (
                    <button
                        className="primary"
                        onClick={() => {
                            try {
                                ctx.change(convertPart(ctx.asset, id))
                                setUi({ ...ui, selection: emptySelection() })
                            } catch (e) {
                                ctx.notify((e as Error).message, "error")
                            }
                        }}
                    >
                        Convert to mesh
                    </button>
                )}
                <button onClick={props.exit}>Exit (Tab)</button>
            </div>
        )
    }
    const count = ui.mode === "vertex" ? ui.selection.verts.length : ui.mode === "edge" ? ui.selection.edges.length : ui.selection.faces.length
    const num = (key: keyof typeof amount, label: string, step: number, min: number, max: number, precision?: number, unit?: string) => (
        <NumberField
            label={label}
            value={amount[key]}
            step={step}
            min={min}
            max={max}
            precision={precision}
            unit={unit}
            onChange={(v) => setAmount({ ...amount, [key]: v })}
        />
    )
    return (
        <div className="mv-panel edit-panel" role="region" aria-label="Edit mode">
            <div className="ep-row">
                <strong>Edit</strong>
                <Segmented
                    label="Select mode"
                    value={ui.mode}
                    options={[
                        { value: "vertex", label: "Vertex", title: "Vertex select (1)" },
                        { value: "edge", label: "Edge", title: "Edge select (2)" },
                        { value: "face", label: "Face", title: "Face select (3)" },
                    ]}
                    onChange={setMode}
                />
                <Segmented
                    label="Component transform"
                    value={ui.transform}
                    options={[
                        { value: "move", label: "Move", title: "Move (G)" },
                        { value: "rotate", label: "Rotate", title: "Rotate (R)" },
                        { value: "scale", label: "Scale", title: "Scale (S)" },
                    ]}
                    onChange={(transform) => setUi({ ...ui, transform })}
                />
                <code title="Selected elements / vertices / faces">
                    {count} sel · {mesh.v.length} v · {mesh.f.length} f
                </code>
                <button onClick={() => run({ op: "selectAll" })} title="Select all (A)">
                    All
                </button>
                <button onClick={() => run({ op: "selectNone" })} title="Select none (Alt+A)">
                    None
                </button>
                <button onClick={() => run({ op: "selectLinked" })} title="Select linked (L)">
                    Linked
                </button>
                <button onClick={props.exit} title="Leave edit mode (Tab)">
                    Exit
                </button>
                <button onClick={() => setCompact(!compact)} aria-expanded={!compact} title={compact ? "Show operations" : "Collapse to one row"}>
                    {compact ? "▸ Tools" : "▾"}
                </button>
            </div>
            {!compact && (
                <>
                    <div className="ep-row">
                        <button disabled={!last} onClick={()=>last&&run(last)} title="Repeat last geometry operation on this selection">Repeat</button>
                        <button disabled={ui.mode!=="face"} onClick={()=>run([{op:"inset",thickness:amount.inset},{op:"extrude",distance:amount.extrude}])} title="Inset and extrude in a single undo step">Raised panel</button>
                        <button disabled={ui.mode!=="face"} onClick={()=>run([{op:"inset",thickness:amount.inset},{op:"extrude",distance:-Math.abs(amount.extrude)}])}>Recess</button>
                        <button onClick={() => run({ op: "extrude", distance: amount.extrude })} title="Extrude region (E)">
                            Extrude
                        </button>
                        {num("extrude", "Dist", 0.01, -10, 10, 3, "m")}
                        <button onClick={() => run({ op: "inset", thickness: amount.inset })} title="Inset faces (I)">
                            Inset
                        </button>
                        {num("inset", "Width", 0.005, 0, 5, 3, "m")}
                        <button onClick={() => run({ op: "loopcut", cuts: amount.cuts })} title="Loop cut through the selected edge (Ctrl+R)">
                            Loop cut
                        </button>
                        {num("cuts", "Cuts", 1, 1, 16, 0)}
                        <button onClick={() => run({ op: "bridge", segments: amount.bridge })} title="Bridge two faces or edge loops (F)">
                            Bridge
                        </button>
                        {num("bridge", "Segs", 1, 1, 16, 0)}
                    </div>
                    <div className="ep-row">
                        <button
                            onClick={() => run({ op: "bevel", width: amount.bevel, segments: amount.segments, profile: amount.profile })}
                            title="Bevel edges (Ctrl+B)"
                        >
                            Bevel
                        </button>
                        {num("bevel", "Width", 0.005, 0.001, 5, 3, "m")}
                        {num("segments", "Segs", 1, 1, 12, 0)}
                        {num("profile", "Profile", 0.05, 0, 1, 2)}
                        <button onClick={() => run({ op: "merge", mode: "center" })} title="Merge at centre (M)">
                            Merge
                        </button>
                        <button onClick={() => run({ op: "merge", mode: "distance", distance: 0.001 })} title="Merge by distance">
                            By dist.
                        </button>
                        <button onClick={() => run({ op: "dissolve" })} title="Dissolve (Ctrl+X)">
                            Dissolve
                        </button>
                        <button onClick={() => run({ op: "delete" })} title="Delete (X)">
                            Delete
                        </button>
                        <button onClick={() => run({ op: "subdivide", simple: true })} title="Subdivide the whole mesh once">
                            Subdivide
                        </button>
                        <button onClick={() => run({ op: "flip" })} title="Flip normals of the selection">
                            Flip
                        </button>
                    </div>
                    <div className="ep-row">
                        <label title="Proportional editing (O)">
                            <input
                                type="checkbox"
                                checked={ui.proportional.enabled}
                                onChange={(e) => setUi({ ...ui, proportional: { ...ui.proportional, enabled: e.target.checked } })}
                            />{" "}
                            Proportional
                        </label>
                        <NumberField
                            label="Radius"
                            unit="m"
                            value={ui.proportional.radius}
                            step={0.05}
                            min={0.01}
                            max={50}
                            precision={2}
                            disabled={!ui.proportional.enabled}
                            onChange={(radius) => setUi({ ...ui, proportional: { ...ui.proportional, radius } })}
                        />
                        <select
                            aria-label="Falloff"
                            value={ui.proportional.falloff}
                            disabled={!ui.proportional.enabled}
                            onChange={(e) => setUi({ ...ui, proportional: { ...ui.proportional, falloff: e.target.value as Falloff } })}
                        >
                            {FALLOFFS.map((f) => (
                                <option key={f}>{f}</option>
                            ))}
                        </select>
                        <small>Drag the gizmo to move the selection. 1/2/3 modes · E I Ctrl+R Ctrl+B F M X · Tab exits</small>
                    </div>
                </>
            )}
        </div>
    )
}
