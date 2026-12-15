import { useEffect, useMemo, useRef, useState } from "react"
import * as T from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { Download, Focus, Save, Check, Ban } from "lucide-react"
import { build } from "../../model"
import { level } from "../../quality"
import { glb } from "../../glb"
import { api } from "../library/client"
import { ASSET_TYPES, DEFAULT_BUDGETS, REFERENCES, classify, type AssetType } from "../core/budgets"
import { subGeometry, trianglesOf } from "../modeling/bounds"
import type { Finding, Severity } from "./checks"
import { studioLights, groundGrid, fitCamera, disposeMesh } from "./stage"
import { type AuditState, type BudgetDraft, type TabContext, fmt, pct, sameRecipe } from "./shared"

const ORDER: Severity[] = ["error", "warning", "info", "passed"]
const LABEL: Record<Severity, string> = { error: "Errors", warning: "Warnings", info: "Info", passed: "Passed" }

type View = {
    scene: T.Scene
    cam: T.PerspectiveCamera
    controls: OrbitControls
    mesh?: T.Mesh
    overlay?: T.Mesh
    grid?: T.GridHelper
    fitted: boolean
    /** Identity of the asset the camera was framed for. */
    framedFor?: string
}

/** Overlay geometry for a finding: sampled triangles, else the triangle ranges of the affected parts (LOD 0 only). */
function overlayGeometry(mesh: T.Mesh, f: Finding, lod: number) {
    if (f.triangles?.length) {
        const src = mesh.geometry.attributes.position.array as Float32Array
        const count = src.length / 9
        const tris = f.triangles.filter((t) => t >= 0 && t < count)
        if (!tris.length) return undefined
        return subGeometry(
            mesh as never,
            tris.map((t) => ({ start: t, count: 1 }))
        )
    }
    if (f.parts?.length && lod === 0) {
        const ranges = trianglesOf(mesh as never, new Set(f.parts))
        if (ranges.length) return subGeometry(mesh as never, ranges)
    }
    return undefined
}

export function AuditTab({
    stage,
    ws,
    state,
    fresh,
    draft,
    setDraft,
}: TabContext & { state: AuditState; fresh: boolean; draft: BudgetDraft; setDraft: (d: BudgetDraft) => void }) {
    const { asset, entry } = ws
    const [lod, setLod] = useState(0)
    const [wire, setWire] = useState(false)
    const [selected, setSelected] = useState<string>()
    const [showPassed, setShowPassed] = useState(false)
    const [busy, setBusy] = useState("")
    const [verdict, setVerdict] = useState<"pass" | "fail">("pass")
    const [note, setNote] = useState("")
    const view = useRef<View>(undefined)
    const audit = state.audit

    useEffect(() => {
        const scene = new T.Scene()
        scene.background = new T.Color(0x262b33)
        studioLights(scene)
        const cam = new T.PerspectiveCamera(35, 1, 0.01, 4000)
        const controls = new OrbitControls(cam, stage.canvas)
        controls.screenSpacePanning = true
        const onChange = () => stage.invalidate()
        controls.addEventListener("change", onChange)
        const v: View = { scene, cam, controls, fitted: false }
        view.current = v
        stage.setFrame(() => {
            stage.view({ x: 0, y: 0, w: stage.width, h: stage.height })
            cam.aspect = stage.width / stage.height
            cam.updateProjectionMatrix()
            stage.renderer.render(scene, cam)
        })
        return () => {
            stage.setFrame(undefined)
            controls.removeEventListener("change", onChange)
            controls.dispose()
            disposeMesh(v.mesh)
            disposeMesh(v.overlay)
            v.grid?.dispose()
            view.current = undefined
        }
    }, [stage])

    function frame(box?: T.Box3) {
        const v = view.current
        if (!v?.mesh) return
        const b = box ?? v.mesh.geometry.boundingBox!.clone()
        // Tiny highlights (single triangles) get a minimum framing size of 25 cm.
        const len = b.getSize(new T.Vector3()).length()
        if (len < 0.25) b.expandByScalar((0.25 - len) / 2)
        v.cam.aspect = stage.width / Math.max(1, stage.height)
        const dir = v.cam.position.clone().sub(v.controls.target)
        if (!v.fitted || dir.lengthSq() < 1e-6) dir.set(0.66, 0.46, 1)
        fitCamera(v.cam, b, dir, v.controls.target, box ? 1.6 : 1.15)
        v.controls.update()
        v.fitted = true
        stage.invalidate()
    }

    // Model at the inspected LOD.
    useEffect(() => {
        const v = view.current
        if (!v) return
        disposeMesh(v.overlay)
        v.overlay = undefined
        disposeMesh(v.mesh)
        v.grid?.dispose()
        v.grid?.removeFromParent()
        let mesh: T.Mesh
        try {
            const base = build(asset)
            mesh = lod ? level(base, lod) : base
            if (lod) {
                base.geometry.dispose()
                base.material.dispose()
            }
        } catch (e) {
            ws.notify("Cannot build model: " + String(e), "error")
            return
        }
        mesh.geometry.computeBoundingBox()
        ;(mesh.material as T.MeshStandardMaterial).wireframe = wire
        v.mesh = mesh
        v.scene.add(mesh)
        const span = Math.max(...mesh.geometry.boundingBox!.getSize(new T.Vector3()).toArray())
        v.grid = groundGrid(span)
        v.scene.add(v.grid)
        const identity = entry ? entry.id : "preset:" + asset.kind
        if (!v.fitted || v.framedFor !== identity) {
            v.fitted = false
            v.framedFor = identity
            frame()
        }
        stage.invalidate()
    }, [asset, lod, stage])

    useEffect(() => {
        const m = view.current?.mesh
        if (m) (m.material as T.MeshStandardMaterial).wireframe = wire
        stage.invalidate()
    }, [wire])

    const findings = useMemo(() => (audit ? (lod === 0 ? audit.findings : (audit.lodFindings[lod] ?? [])) : []), [audit, lod])
    const current = findings.find((f) => f.id === selected)

    // Highlight overlay for the selected finding.
    useEffect(() => {
        const v = view.current
        if (!v?.mesh) return
        disposeMesh(v.overlay)
        v.overlay = undefined
        const mat = v.mesh.material as T.MeshStandardMaterial
        mat.transparent = false
        mat.opacity = 1
        const g = current && fresh ? overlayGeometry(v.mesh, current, lod) : undefined
        if (g) {
            v.overlay = new T.Mesh(g, new T.MeshBasicMaterial({ color: 0xff3fd2, transparent: true, opacity: 0.9, depthTest: false, side: T.DoubleSide }))
            v.overlay.renderOrder = 10
            v.scene.add(v.overlay)
            mat.transparent = true
            mat.opacity = 0.42
            frame(g.boundingBox!.clone())
        }
        mat.needsUpdate = true
        stage.invalidate()
    }, [current, fresh, lod, audit])

    // ---------- Budget ----------
    const meta = entry ? ws.metaOf(entry.id) : undefined
    const autoType: AssetType | undefined = audit?.lods[0] ? classify({ kind: asset.kind, name: asset.name, size: audit.lods[0].size }) : undefined
    const effective = (draft.assetType || audit?.assetType || autoType) as AssetType | undefined
    const central = effective ? DEFAULT_BUDGETS[effective] : undefined
    const storedDraft: BudgetDraft = { assetType: meta?.assetType ?? "", custom: meta?.budget?.triangles ? [...meta.budget.triangles] : null }
    const budgetChanged = JSON.stringify(storedDraft) !== JSON.stringify(draft)
    const customValid = !draft.custom || draft.custom.every((n) => Number.isInteger(n) && n > 0)

    async function saveBudget() {
        if (!entry || !customValid) return
        setBusy("budget")
        try {
            const keep = { drawCalls: meta?.budget?.drawCalls, materials: meta?.budget?.materials }
            const rest = Object.fromEntries(Object.entries(keep).filter(([, v]) => v !== undefined))
            const budget = draft.custom ? { ...rest, triangles: draft.custom } : Object.keys(rest).length ? rest : null
            await api("assets_meta", { ids: [entry.id], patch: { budget, assetType: draft.assetType || null } })
            await ws.refreshLibrary()
            ws.notify("Budget saved for " + asset.name)
        } catch (e) {
            ws.notify("Budget not saved: " + (e as Error).message, "error")
        } finally {
            setBusy("")
        }
    }

    // ---------- Manual visual review ----------
    const dirty = !entry || !sameRecipe(asset, entry.asset)
    async function recordReview() {
        if (!entry || dirty) return
        setBusy("review")
        try {
            const visualReview = { revision: entry.revision, verdict, note: note.trim() || undefined, at: new Date().toISOString() }
            await api("assets_meta", { ids: [entry.id], patch: { visualReview } })
            await ws.refreshLibrary()
            setNote("")
            ws.notify("Visual review recorded: " + verdict + " for r" + entry.revision)
        } catch (e) {
            ws.notify("Review not recorded: " + (e as Error).message, "error")
        } finally {
            setBusy("")
        }
    }

    const grouped = ORDER.map((s) => [s, findings.filter((f) => f.severity === s)] as const)
    const summary = audit?.summary
    return (
        <>
            <div className="ql-overlays">
                <div className="caption ql-caption ql-wide">
                    {asset.name} · LOD {lod} · {fmt(audit?.lods[lod]?.triangles)} tris
                    {current && fresh && <span className="ql-hl"> · highlight: {current.title}</span>}
                </div>
            </div>
            <div className="ql-tools">
                {[0, 1, 2].map((i) => (
                    <button key={i} className={lod === i ? "active" : ""} onClick={() => (setLod(i), setSelected(undefined))}>
                        LOD {i}
                    </button>
                ))}
                <span className="ql-sep" />
                <button className={wire ? "active" : ""} aria-pressed={wire} onClick={() => setWire(!wire)}>
                    Wireframe
                </button>
                <button onClick={() => frame()} title="Frame the whole model">
                    <Focus />
                    Frame
                </button>
                {selected && <button onClick={() => setSelected(undefined)}>Clear highlight</button>}
                <span className="ql-sep" />
                <button
                    title={"Download GLB of LOD " + lod}
                    onClick={async () => {
                        try {
                            ws.download(
                                new Blob([await glb(asset, lod)], { type: "model/gltf-binary" }),
                                asset.name.replace(/[^\w-]+/g, "_") + "-lod" + lod + ".glb"
                            )
                        } catch (e) {
                            ws.notify("GLB export failed: " + String(e), "error")
                        }
                    }}
                >
                    <Download />
                    GLB
                </button>
            </div>
            <aside className="ql-side">
                <section>
                    <div className="ql-status">
                        {state.running ? (
                            <span className="ql-run">Auditing{audit ? " · showing previous result" : ""}…</span>
                        ) : state.error ? (
                            <span className="ql-err">Audit failed: {state.error}</span>
                        ) : state.at ? (
                            <span>
                                Checked {new Date(state.at).toLocaleTimeString()} · {state.mode === "worker" ? "worker" : "main thread"}
                                {!fresh && " · outdated"}
                            </span>
                        ) : (
                            <span className="ql-run">Waiting for first audit…</span>
                        )}
                    </div>
                    {summary && (
                        <div className="ql-summary">
                            <span className={"ql-pill " + summary.status}>{summary.status}</span>
                            <span className="ql-count error">{summary.errors} errors</span>
                            <span className="ql-count warning">{summary.warnings} warnings</span>
                            <span className="ql-count info">{summary.info} info</span>
                            <span className="ql-count passed">{summary.passed} passed</span>
                        </div>
                    )}
                </section>

                {audit && (
                    <section>
                        <h4>Levels of detail</h4>
                        <table className="ql-table">
                            <thead>
                                <tr>
                                    <th>Level</th>
                                    <th>Tris</th>
                                    <th>Verts</th>
                                    <th>Red.</th>
                                    <th>Budget</th>
                                    <th>Use</th>
                                </tr>
                            </thead>
                            <tbody>
                                {audit.lods.map((l, i) => {
                                    const u = audit.usage[i]
                                    return (
                                        <tr key={i} className={i === lod ? "sel" : ""} onClick={() => (setLod(i), setSelected(undefined))}>
                                            <td>{i}</td>
                                            <td>{fmt(l.triangles)}</td>
                                            <td>{fmt(l.vertices)}</td>
                                            <td>{i ? pct(l.reduction) : "–"}</td>
                                            <td>{fmt(u?.budget)}</td>
                                            <td className={u && !u.within ? "warn" : "ok"}>
                                                {pct(u?.ratio)}
                                                <span className="ql-meter">
                                                    <span style={{ width: Math.min(100, (u?.ratio ?? 0) * 100) + "%" }} />
                                                </span>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                        <div className="ql-kv">
                            <span>Size</span>
                            <b>{audit.lods[0]?.size.join(" × ")} m</b>
                            <span>Draw calls / materials</span>
                            <b>
                                {audit.lods[0]?.drawCalls} / {audit.lods[0]?.materials} (budget {audit.budget.drawCalls} / {audit.budget.materials})
                            </b>
                            <span>GLB round trip</span>
                            <b className={audit.roundTrip ? (audit.roundTrip.ok ? "ok" : "bad") : ""}>
                                {audit.roundTrip
                                    ? (audit.roundTrip.ok ? "passed" : "failed") +
                                      " · " +
                                      audit.roundTrip.triangles +
                                      "/" +
                                      audit.roundTrip.expected +
                                      " tris · " +
                                      (audit.roundTrip.bytes / 1024).toFixed(1) +
                                      " KiB"
                                    : "not run"}
                            </b>
                        </div>
                    </section>
                )}

                <section>
                    <h4>Budget</h4>
                    <div className="ql-kv">
                        <span>Classified</span>
                        <b>{autoType ?? "–"}</b>
                        <span>Central budget</span>
                        <b>{central ? central.triangles.map((n) => fmt(n)).join(" / ") : "–"}</b>
                        <span>Reference</span>
                        <b>{effective ? REFERENCES[effective].model + " · " + fmt(REFERENCES[effective].triangles) + " tris" : "–"}</b>
                    </div>
                    <div className="ql-row">
                        <span className="ql-lbl">Asset type</span>
                        <select
                            className="ql-select"
                            aria-label="Asset type"
                            value={draft.assetType}
                            onChange={(e) => setDraft({ ...draft, assetType: e.target.value })}
                        >
                            <option value="">Auto{autoType ? " (" + autoType + ")" : ""}</option>
                            {ASSET_TYPES.map((t) => (
                                <option key={t} value={t}>
                                    {t}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="ql-row">
                        <label className="ql-check">
                            <input
                                type="checkbox"
                                checked={!!draft.custom}
                                onChange={(e) =>
                                    setDraft({
                                        ...draft,
                                        custom: e.target.checked ? ([...(central?.triangles ?? [1000, 600, 250])] as [number, number, number]) : null,
                                    })
                                }
                            />
                            Custom per-asset budget
                        </label>
                    </div>
                    {draft.custom && (
                        <div className="ql-row ql-triple">
                            {draft.custom.map((n, i) => (
                                <input
                                    key={i}
                                    type="number"
                                    min={1}
                                    step={1}
                                    aria-label={"Budget LOD " + i}
                                    title={"Triangle budget LOD " + i}
                                    value={n}
                                    onChange={(e) => {
                                        const c = [...draft.custom!] as [number, number, number]
                                        c[i] = Math.round(+e.target.value)
                                        setDraft({ ...draft, custom: c })
                                    }}
                                />
                            ))}
                        </div>
                    )}
                    {!customValid && <p className="ql-err">Budgets must be positive whole numbers.</p>}
                    <div className="ql-row">
                        {entry ? (
                            <button className="ql-btn" disabled={!budgetChanged || !customValid || busy === "budget"} onClick={saveBudget}>
                                <Save />
                                {busy === "budget" ? "Saving…" : "Save budget"}
                            </button>
                        ) : (
                            <span className="ql-note">Presets are not stored. The override applies to this session only.</span>
                        )}
                        {budgetChanged && entry && <button onClick={() => setDraft(storedDraft)}>Revert</button>}
                    </div>
                </section>

                <section className="ql-findings">
                    <h4>
                        Findings · LOD {lod}
                        {!fresh && audit && <em className="ql-stale"> outdated</em>}
                    </h4>
                    {!audit && !state.error && <p className="ql-note">No audit yet.</p>}
                    {grouped.map(([sev, list]) =>
                        !list.length ? null : (
                            <div key={sev} className="ql-group">
                                <div className={"ql-group-head " + sev}>
                                    {LABEL[sev]} <b>{list.length}</b>
                                    {sev === "passed" && (
                                        <button className="ql-link" onClick={() => setShowPassed(!showPassed)}>
                                            {showPassed ? "hide" : "show"}
                                        </button>
                                    )}
                                </div>
                                {(sev !== "passed" || showPassed) &&
                                    list.map((f) => {
                                        const hit = (f.triangles?.length ?? 0) > 0 || ((f.parts?.length ?? 0) > 0 && lod === 0)
                                        return (
                                            <div
                                                key={f.id}
                                                className={"ql-finding " + sev + (selected === f.id ? " sel" : "") + (hit ? " hit" : "")}
                                                role="button"
                                                tabIndex={0}
                                                onClick={() => {
                                                    setSelected(selected === f.id ? undefined : f.id)
                                                    if (selected !== f.id && f.parts?.length) ws.selectParts(f.parts)
                                                }}
                                                onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLElement).click()}
                                            >
                                                <div className="ql-ftitle">
                                                    <span className={"ql-dot " + sev} />
                                                    {f.title}
                                                    {f.heuristic && <span className="ql-badge">heuristic</span>}
                                                </div>
                                                <div className="ql-detail">{f.detail}</div>
                                                {!!f.parts?.length && (
                                                    <div className="ql-parts">
                                                        {f.parts.slice(0, 8).map((p) => (
                                                            <code key={p}>{p}</code>
                                                        ))}
                                                        {f.parts.length > 8 && <span>+{f.parts.length - 8}</span>}
                                                    </div>
                                                )}
                                            </div>
                                        )
                                    })}
                            </div>
                        )
                    )}
                </section>

                <section>
                    <h4>Manual visual approval</h4>
                    {entry ? (
                        <>
                            <div className="ql-kv">
                                <span>Status</span>
                                <b>{meta?.status ?? "Draft"}</b>
                                <span>Approved revision</span>
                                <b>{meta?.approvedRevision ? "r" + meta.approvedRevision : "none"}</b>
                                <span>Visual review</span>
                                <b className={meta?.visualReview ? (meta.visualReview.verdict === "pass" ? "ok" : "bad") : ""}>
                                    {meta?.visualReview
                                        ? meta.visualReview.verdict +
                                          " · r" +
                                          meta.visualReview.revision +
                                          " · " +
                                          new Date(meta.visualReview.at).toLocaleString() +
                                          (meta.visualReview.note ? " · " + meta.visualReview.note : "")
                                        : "not recorded"}
                                </b>
                            </div>
                            <p className="ql-note">Recorded by a person after looking at the model. Technical checks never set it.</p>
                            <div className="ql-row">
                                <div className="ql-seg" role="radiogroup" aria-label="Verdict">
                                    <button
                                        role="radio"
                                        aria-checked={verdict === "pass"}
                                        className={verdict === "pass" ? "active" : ""}
                                        onClick={() => setVerdict("pass")}
                                    >
                                        <Check />
                                        Pass
                                    </button>
                                    <button
                                        role="radio"
                                        aria-checked={verdict === "fail"}
                                        className={verdict === "fail" ? "active" : ""}
                                        onClick={() => setVerdict("fail")}
                                    >
                                        <Ban />
                                        Fail
                                    </button>
                                </div>
                            </div>
                            <textarea
                                className="ql-textarea"
                                aria-label="Review note"
                                maxLength={500}
                                placeholder="Note (optional)"
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                            />
                            <div className="ql-row">
                                <button className="ql-btn" disabled={dirty || busy === "review"} onClick={recordReview}>
                                    {busy === "review" ? "Recording…" : "Record visual review for r" + entry.revision}
                                </button>
                            </div>
                            {dirty && <p className="ql-note">Unsaved edits: save a new revision before recording a review.</p>}
                        </>
                    ) : (
                        <p className="ql-note">Visual reviews are stored per saved revision. Save this preset to the library first.</p>
                    )}
                </section>
            </aside>
        </>
    )
}
