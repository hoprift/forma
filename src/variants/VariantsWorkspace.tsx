/**
 * Variants workspace: procedural variant generator with a synchronized gallery, compare modal and explicit save.
 * Generation runs in chunks (one variant per macrotask) and thumbnails go through the shared, idle-queued
 * thumbnail cache, so 16 variants never freeze the UI. Nothing is written to the library before "Save selected".
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react"
import { BookmarkPlus, Columns3, ExternalLink, LoaderCircle, RefreshCw, Save, Shuffle, Sparkles, Star, X } from "lucide-react"
import type { WorkspaceProps } from "../editor/workspace"
import { adjustable, type Asset } from "../../catalog"
import { describeImage, match, vector, predict, type Vote, type Descriptor } from "./director"
import { preview } from "../../render"
import { thumbnail, cachedThumbnail, cancelThumbnail, recipeKey } from "../library/thumbs"
import { saveRevision } from "../library/client"
import { classify, budgetFor } from "../core/budgets"
import {
    generateVariantsAsync,
    lockLabel,
    DEFAULT_TOGGLES,
    LOCK_KEYS,
    VARIANT_COUNTS,
    type LockKey,
    type VariantCount,
    type VariantResult,
    type VariantToggles,
} from "./generate"
import { allPresets, deleteCustomPreset, saveCustomPreset, type VariantPreset } from "./presets"
import "./variants.css"

const THUMB = 192
const VIEWS = [
    ["angle", "Angle"],
    ["front", "Front"],
    ["side", "Side"],
    ["top", "Top"],
] as const
const TOGGLES: [keyof VariantToggles, string][] = [
    ["color", "Color"],
    ["material", "Material"],
    ["size", "Size"],
    ["proportion", "Proportion"],
    ["partCount", "Part count"],
    ["parameters", "Parameters"],
]
const keyOf = (v: VariantResult) => recipeKey(v.asset, 0, "variant", 0)
const fmt = (n: number) => n.toFixed(2)
const dims = (s: number[]) => s.map(fmt).join(" × ") + " m"
function budget(v: VariantResult) {
    const type = classify({ kind: v.asset.kind, name: v.asset.name, size: v.size })
    const limit = budgetFor(type).triangles[0]
    return { type, limit, within: v.triangles <= limit }
}
const clampNum = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function VariantsWorkspace(props: WorkspaceProps) {
    const base = props.asset
    const baseKey = useMemo(() => recipeKey(base, 0, "base", 0), [base])
    const [count, setCount] = useState<VariantCount>(8)
    const [seed, setSeed] = useState(1)
    const [strength, setStrength] = useState(0.5)
    const [toggles, setToggles] = useState<VariantToggles>(DEFAULT_TOGGLES)
    const [locks, setLocks] = useState<LockKey[]>([])
    const [presetName, setPresetName] = useState("")
    const [presets, setPresets] = useState<VariantPreset[]>(() => allPresets())
    const [view, setView] = useState<string>("angle")
    const [similarOf, setSimilarOf] = useState<VariantResult | null>(null)
    const [results, setResults] = useState<VariantResult[]>([])
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
    const [error, setError] = useState("")
    const [favourites, setFavourites] = useState<Map<string, VariantResult>>(() => new Map())
    const [selected, setSelected] = useState<string[]>([])
    const [comparing, setComparing] = useState<VariantResult[] | null>(null)
    const [saving, setSaving] = useState(false)
    const [presetDraft, setPresetDraft] = useState<string | null>(null)
    const anchor = useRef<string | null>(null)

    // A different base model starts a fresh session (favourites and selection belong to one base).
    const lastBase = useRef(baseKey)
    useEffect(() => {
        if (lastBase.current === baseKey) return
        lastBase.current = baseKey
        setSimilarOf(null)
        setFavourites(new Map())
        setSelected([])
    }, [baseKey])

    // ---------- Generation (debounced, chunked, abortable, paused while hidden) ----------
    const paramsKey = JSON.stringify([baseKey, count, seed, strength, toggles, [...locks].sort(), presetName, similarOf && keyOf(similarOf)])
    const lastRun = useRef("")
    useEffect(() => {
        if (!props.active || lastRun.current === paramsKey) return
        const ctrl = new AbortController()
        let finished = false
        const timer = setTimeout(() => {
            lastRun.current = paramsKey
            setError("")
            setProgress({ done: 0, total: count })
            setResults([])
            const acc: VariantResult[] = []
            generateVariantsAsync(
                similarOf ?? base,
                { count, seed, strength, toggles, locks, preset: presetName || undefined },
                {
                    similar: !!similarOf,
                    signal: ctrl.signal,
                    onResult: (r) => {
                        acc.push(r)
                        setResults([...acc])
                        setProgress({ done: acc.length, total: count })
                    },
                }
            )
                .then(() => {
                    if (ctrl.signal.aborted) return
                    finished = true
                    setProgress(null)
                })
                .catch((e: unknown) => {
                    if (ctrl.signal.aborted) return
                    finished = true
                    setProgress(null)
                    setResults([])
                    setError(e instanceof Error ? e.message : String(e))
                })
        }, 200)
        return () => {
            clearTimeout(timer)
            ctrl.abort()
            // An interrupted run must be repeated when the workspace becomes active again.
            if (!finished && lastRun.current === paramsKey) lastRun.current = ""
        }
    }, [paramsKey, props.active])

    const [reference, setReference] = useState<Descriptor>()
    const [rated, setRated] = useState(new Map<string, ReturnType<typeof match>>())
    const memoryKey = "forma.director.1." + base.kind
    const [votes, setVotes] = useState<Vote[]>([])
    useEffect(() => {
        try {
            setVotes(JSON.parse(localStorage.getItem(memoryKey) ?? "[]"))
        } catch {
            setVotes([])
        }
        setReference(undefined)
    }, [memoryKey])
    function remember(like?: boolean) {
        const examples = chosen.map((v) => ({ features: vector(v.asset), like: !!like }))
        const next =
            like === undefined ? [] : [...votes.filter((v) => !examples.some((e) => e.features.every((n, i) => n === v.features[i]))), ...examples].slice(-128)
        setVotes(next)
        try {
            localStorage.setItem(memoryKey, JSON.stringify(next))
        } catch {
            props.notify("Preferences available for this session only")
        }
    }
    useEffect(() => {
        setRated(new Map())
        if (!reference || progress || !props.active) return
        let live = true
        async function score(ref: Descriptor) {
            const scores = new Map<string, ReturnType<typeof match>>()
            for (const v of results) {
                if (!live) return
                const image = await fetch(preview(v.asset, view, 128)).then((r) => r.blob())
                scores.set(keyOf(v), match(await describeImage(image), ref))
                await new Promise((resolve) => setTimeout(resolve, 0))
            }
            if (live) setRated(scores)
        }
        score(reference).catch((e) => {
            if (live) props.notify(e.message)
        })
        return () => {
            live = false
        }
    }, [reference, results, progress, props.active, view])
    const ranked = useMemo(
        () =>
            results
                .map((v) => {
                    const visual = rated.get(keyOf(v)),
                        taste = predict(vector(v.asset), votes)
                    return { v, visual, score: visual ? (votes.length ? 0.8 * visual.score + 0.2 * taste : visual.score) : taste }
                })
                .sort((a, b) => b.score - a.score),
        [results, votes, rated]
    )
    const best = ranked.find((r) => budget(r.v).within && (!reference || r.visual))
    // Favourites from earlier runs stay pinned in front of the current results.
    const items = useMemo(() => {
        const current = new Set(results.map(keyOf))
        const pinned = [...favourites.entries()].filter(([k]) => !current.has(k)).map(([, v]) => v)
        return [...pinned.map((v) => ({ v, key: keyOf(v), pinned: true })), ...ranked.map(({ v }) => ({ v, key: keyOf(v), pinned: false }))]
    }, [results, favourites, ranked])
    const byKey = useMemo(() => new Map(items.map((i) => [i.key, i.v])), [items])
    const chosen = selected.filter((k) => byKey.has(k)).map((k) => byKey.get(k)!)

    function onCardClick(e: MouseEvent, key: string) {
        const multi = e.ctrlKey || e.metaKey
        if (e.shiftKey && anchor.current && byKey.has(anchor.current)) {
            const keys = items.map((i) => i.key)
            const [a, b] = [keys.indexOf(anchor.current), keys.indexOf(key)].sort((x, y) => x - y)
            const range = keys.slice(a, b + 1)
            setSelected((s) => (multi ? [...s.filter((k) => !range.includes(k)), ...range] : range))
            return
        }
        anchor.current = key
        if (multi) setSelected((s) => (s.includes(key) ? s.filter((k) => k !== key) : [...s, key]))
        else setSelected((s) => (s.length === 1 && s[0] === key ? [] : [key]))
    }
    const toggleSelect = (key: string) => {
        anchor.current = key
        setSelected((s) => (s.includes(key) ? s.filter((k) => k !== key) : [...s, key]))
    }
    const toggleFavourite = (v: VariantResult) =>
        setFavourites((f) => {
            const next = new Map(f)
            const k = keyOf(v)
            if (next.has(k)) next.delete(k)
            else next.set(k, v)
            return next
        })

    function open(v: VariantResult) {
        props.openAsset(v.asset, undefined, { newTab: true })
    }
    async function saveSelected() {
        if (!chosen.length || saving) return
        setSaving(true)
        let ok = 0
        try {
            for (const v of chosen) {
                await saveRevision(v.asset, undefined, 0)
                ok++
            }
            await props.refreshLibrary()
            props.notify("Saved " + ok + (ok === 1 ? " variant" : " variants") + " to the library")
        } catch (e) {
            if (ok) await props.refreshLibrary().catch(() => undefined)
            props.notify("Saved " + ok + " of " + chosen.length + ". " + (e instanceof Error ? e.message : String(e)), "error")
        } finally {
            setSaving(false)
        }
    }
    function toggleBest(v: VariantResult) {
        setFavourites((prev) => new Map(prev).set(keyOf(v), v))
        setSimilarOf(v)
        setSelected([])
        setSeed((s) => s + 1)
    }
    function similar() {
        if (!chosen.length) return
        setSimilarOf(chosen[0])
        setSelected([])
    }
    function presetFromSelection(name: string): VariantPreset {
        const src = chosen[0]?.asset ?? base
        const ratio = (["width", "height", "depth"] as const).map((ax) => src[ax] / base[ax])
        const mean = Math.cbrt(ratio[0] * ratio[1] * ratio[2])
        return {
            name,
            description: "Saved from " + src.name,
            palettes: [[src.colors[0], src.colors[1], src.colors[2]]],
            surfaces: [src.surface ?? "Matte"],
            ...(src.style ? { styles: [src.style] } : {}),
            scale: +clampNum(mean, 0.8, 1.25).toFixed(3),
            proportion: ratio.map((r) => +clampNum(r / mean, 0.85, 1.18).toFixed(3)) as [number, number, number],
            strength,
        }
    }
    function commitPreset() {
        const name = (presetDraft ?? "").trim()
        if (!name) return
        try {
            saveCustomPreset(presetFromSelection(name))
            setPresets(allPresets())
            setPresetName(name)
            setPresetDraft(null)
            props.notify("Preset " + name + " saved")
        } catch (e) {
            props.notify(e instanceof Error ? e.message : String(e), "error")
        }
    }
    const currentPreset = presets.find((p) => p.name === presetName)
    const hasParts = !!base.parts?.length
    const lockDisabled = (k: LockKey) => (k === "count" && !adjustable[base.kind]) || (k === "parts" && !hasParts)
    const nothingToVary = !Object.values(toggles).some(Boolean)

    return (
        <div className="vg-root">
            <aside className="vg-controls">
                <section>
                    <h4>Variants</h4>
                    <div className="vg-seg" role="radiogroup" aria-label="Variant count">
                        {VARIANT_COUNTS.map((n) => (
                            <button key={n} role="radio" aria-checked={count === n} className={count === n ? "vg-on" : ""} onClick={() => setCount(n)}>
                                {n}
                            </button>
                        ))}
                    </div>
                </section>
                <section>
                    <h4>Seed</h4>
                    <div className="vg-row">
                        <input
                            className="vg-num"
                            type="number"
                            min={0}
                            max={999999}
                            value={seed}
                            onChange={(e) => setSeed(clampNum(Math.trunc(Number(e.target.value) || 0), 0, 999999))}
                        />
                        <button className="vg-icon" title="Random seed" onClick={() => setSeed(Math.floor(Math.random() * 1000000))}>
                            <Shuffle />
                        </button>
                    </div>
                </section>
                <section>
                    <h4>
                        Strength <span className="vg-mono">{Math.round(strength * 100)} %</span>
                    </h4>
                    <input
                        className="vg-range"
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={strength}
                        onChange={(e) => setStrength(Number(e.target.value))}
                        style={{ "--fill": strength * 100 + "%" } as CSSProperties}
                    />
                </section>
                <section>
                    <h4>Vary</h4>
                    <div className="vg-checks">
                        {TOGGLES.map(([k, label]) => (
                            <label key={k} className="vg-check">
                                <input type="checkbox" checked={toggles[k]} onChange={(e) => setToggles((t) => ({ ...t, [k]: e.target.checked }))} />
                                {label}
                            </label>
                        ))}
                    </div>
                </section>
                <section>
                    <h4>Lock</h4>
                    <div className="vg-checks">
                        {LOCK_KEYS.map((k) => (
                            <label
                                key={k}
                                className={"vg-check" + (lockDisabled(k) ? " vg-dim" : "")}
                                title={lockDisabled(k) ? "Not used by this model" : "Keep unchanged"}
                            >
                                <input
                                    type="checkbox"
                                    disabled={lockDisabled(k)}
                                    checked={locks.includes(k)}
                                    onChange={(e) => setLocks((l) => (e.target.checked ? [...l, k] : l.filter((x) => x !== k)))}
                                />
                                {k.startsWith("colors.") ? (
                                    <>
                                        <i className="vg-swatch" style={{ background: base.colors[Number(k.slice(7))] }} />
                                        {lockLabel(base.kind, k)}
                                    </>
                                ) : (
                                    lockLabel(base.kind, k)
                                )}
                            </label>
                        ))}
                    </div>
                </section>
                <section>
                    <h4>Preset</h4>
                    <div className="vg-row">
                        <select
                            className="vg-select"
                            value={presetName}
                            onChange={(e) => {
                                const p = presets.find((x) => x.name === e.target.value)
                                setPresetName(e.target.value)
                                if (p) setStrength(p.strength)
                            }}
                        >
                            <option value="">None</option>
                            <optgroup label="Built-in">
                                {presets
                                    .filter((p) => !p.custom)
                                    .map((p) => (
                                        <option key={p.name}>{p.name}</option>
                                    ))}
                            </optgroup>
                            {presets.some((p) => p.custom) && (
                                <optgroup label="Custom">
                                    {presets
                                        .filter((p) => p.custom)
                                        .map((p) => (
                                            <option key={p.name}>{p.name}</option>
                                        ))}
                                </optgroup>
                            )}
                        </select>
                        {currentPreset?.custom && (
                            <button
                                className="vg-icon"
                                title="Delete custom preset"
                                onClick={() => {
                                    deleteCustomPreset(currentPreset.name)
                                    setPresets(allPresets())
                                    setPresetName("")
                                }}
                            >
                                <X />
                            </button>
                        )}
                    </div>
                    {currentPreset && (
                        <div className="vg-preset">
                            <span className="vg-palettes">
                                {currentPreset.palettes.slice(0, 4).map((p, i) => (
                                    <span key={i}>
                                        {p.map((c, j) => (
                                            <i key={j} style={{ background: c }} />
                                        ))}
                                    </span>
                                ))}
                            </span>
                            {currentPreset.description && <p>{currentPreset.description}</p>}
                        </div>
                    )}
                    {presetDraft === null ? (
                        <button
                            className="vg-btn vg-wide"
                            onClick={() => setPresetDraft("")}
                            title="Save colours, surface and proportions of the selected variant (or the base) as a preset"
                        >
                            <BookmarkPlus /> Save as preset
                        </button>
                    ) : (
                        <div className="vg-row">
                            <input
                                className="vg-text"
                                autoFocus
                                placeholder="Preset name"
                                maxLength={32}
                                value={presetDraft}
                                onChange={(e) => setPresetDraft(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") commitPreset()
                                    if (e.key === "Escape") setPresetDraft(null)
                                }}
                            />
                            <button className="vg-btn" disabled={!presetDraft.trim()} onClick={commitPreset}>
                                Save
                            </button>
                            <button className="vg-icon" title="Cancel" onClick={() => setPresetDraft(null)}>
                                <X />
                            </button>
                        </div>
                    )}
                </section>
                <section>
                    <h4>Art director</h4>
                    <small>Match the camera to a single object on a plain background.</small>
                    <input
                        type="file"
                        aria-label="Reference image"
                        accept="image/png,image/jpeg,image/webp"
                        style={{ maxWidth: "100%" }}
                        onChange={async (e) => {
                            const file = e.target.files?.[0]
                            if (file)
                                try {
                                    setReference(await describeImage(file))
                                } catch {
                                    props.notify("Choose a clear PNG, JPEG or WebP object image")
                                }
                        }}
                    />
                    {reference && (
                        <button className="vg-btn" onClick={() => setReference(undefined)}>
                            Clear reference
                        </button>
                    )}
                    <small>
                        {votes.length} local ratings for {base.kind}
                    </small>
                    <div className="vg-row">
                        <button className="vg-btn" disabled={!chosen.length} onClick={() => remember(true)}>
                            Prefer
                        </button>
                        <button className="vg-btn" disabled={!chosen.length} onClick={() => remember(false)}>
                            Avoid
                        </button>
                        <button className="vg-btn" disabled={!votes.length} onClick={() => remember()}>
                            Reset
                        </button>
                    </div>
                    {best && (reference || votes.length > 0) && (
                        <>
                            <b>
                                {best.v.asset.name} / {Math.round(best.score * 100)}%
                            </b>
                            {best.visual && (
                                <small>
                                    Shape {Math.round(best.visual.shape * 100)}% / Color {Math.round(best.visual.color * 100)}%
                                </small>
                            )}
                            <button
                                className="vg-btn"
                                disabled={!!progress}
                                onClick={() => {
                                    toggleBest(best.v)
                                }}
                            >
                                Evolve best in budget
                            </button>
                        </>
                    )}
                </section>
            </aside>

            <main className="vg-main">
                <div className="vg-toolbar">
                    <button className="vg-btn" onClick={() => setSeed(Math.floor(Math.random() * 1000000))} title="Generate a new set with a new seed">
                        <RefreshCw /> Regenerate
                    </button>
                    <button className="vg-btn" disabled={!chosen.length} onClick={similar} title="Variants close to the first selected variant">
                        <Sparkles /> Generate similar
                    </button>
                    <button
                        className="vg-btn"
                        disabled={chosen.length < 2 || chosen.length > 4}
                        onClick={() => setComparing(chosen)}
                        title="Compare 2–4 selected variants"
                    >
                        <Columns3 /> Compare
                    </button>
                    <button className="vg-btn" disabled={chosen.length !== 1} onClick={() => open(chosen[0])} title="Open as a new unsaved model">
                        <ExternalLink /> Open in editor
                    </button>
                    <button
                        className="vg-btn vg-primary"
                        disabled={!chosen.length || saving}
                        onClick={saveSelected}
                        title="Create one new library asset per selected variant"
                    >
                        {saving ? <LoaderCircle className="vg-spin" /> : <Save />} Save selected{chosen.length ? " (" + chosen.length + ")" : ""}
                    </button>
                    <span className="vg-flex" />
                    {progress && (
                        <span className="vg-status">
                            <LoaderCircle className="vg-spin" /> <span className="vg-mono">{progress.done + "/" + progress.total}</span>
                        </span>
                    )}
                    <select className="vg-select vg-view" value={view} onChange={(e) => setView(e.target.value)} title="Camera for all thumbnails">
                        {VIEWS.map(([v, l]) => (
                            <option key={v} value={v}>
                                {l}
                            </option>
                        ))}
                    </select>
                </div>
                <div className="vg-crumb">
                    <span>
                        Base <b>{base.name}</b> <span className="vg-mono vg-muted">{base.kind}</span>
                    </span>
                    {similarOf && (
                        <span className="vg-chip">
                            Similar to <b>{similarOf.asset.name}</b>
                            <button className="vg-icon vg-small" title="Back to variants of the base" onClick={() => setSimilarOf(null)}>
                                <X />
                            </button>
                        </span>
                    )}
                    <span className="vg-flex" />
                    <span className="vg-muted">
                        {items.length} shown · {chosen.length} selected · {favourites.size} favourites
                    </span>
                </div>
                {error ? (
                    <div className="vg-empty vg-error">{error}</div>
                ) : nothingToVary ? (
                    <div className="vg-empty">Enable at least one property under Vary.</div>
                ) : !items.length && !progress ? (
                    <div className="vg-empty">No valid variants with these locks. Unlock properties or raise the strength.</div>
                ) : (
                    <div className="vg-grid">
                        {items.map(({ v, key, pinned }) => (
                            <Card
                                key={key}
                                v={v}
                                view={view}
                                active={props.active}
                                pinned={pinned}
                                selected={selected.includes(key)}
                                favourite={favourites.has(key)}
                                onClick={(e) => onCardClick(e, key)}
                                onSelect={() => toggleSelect(key)}
                                onFavourite={() => toggleFavourite(v)}
                                onOpen={() => open(v)}
                            />
                        ))}
                    </div>
                )}
            </main>
            {comparing && (
                <Compare
                    items={comparing}
                    view={view}
                    onClose={() => setComparing(null)}
                    onOpen={(v) => {
                        setComparing(null)
                        open(v)
                    }}
                />
            )}
        </div>
    )
}

function Card(p: {
    v: VariantResult
    view: string
    active: boolean
    pinned: boolean
    selected: boolean
    favourite: boolean
    onClick(e: MouseEvent): void
    onSelect(): void
    onFavourite(): void
    onOpen(): void
}) {
    const { v, view, active } = p
    const [url, setUrl] = useState(() => cachedThumbnail(v.asset, THUMB, view) ?? "")
    useEffect(() => {
        if (!active) return
        let live = true
        const hit = cachedThumbnail(v.asset, THUMB, view)
        setUrl(hit ?? "")
        if (hit) return
        thumbnail(v.asset, THUMB, view).then((u) => live && setUrl(u))
        return () => {
            live = false
            cancelThumbnail(v.asset, THUMB, view)
        }
    }, [v.asset, view, active])
    const b = budget(v)
    return (
        <div
            className={"vg-card" + (p.selected ? " vg-selected" : "")}
            onClick={p.onClick}
            onDoubleClick={p.onOpen}
            title={v.changes.join("\n")}
            aria-selected={p.selected}
            role="option"
        >
            <div className="vg-thumb">
                {url ? <img src={url} alt={v.asset.name} draggable={false} /> : <span className="vg-placeholder" />}
                <input
                    type="checkbox"
                    className="vg-select-box"
                    checked={p.selected}
                    aria-label="Select variant"
                    onClick={(e) => e.stopPropagation()}
                    onChange={p.onSelect}
                />
                <button
                    className={"vg-star" + (p.favourite ? " vg-on" : "")}
                    title={p.favourite ? "Remove favourite" : "Favourite (kept across regenerations)"}
                    onClick={(e) => {
                        e.stopPropagation()
                        p.onFavourite()
                    }}
                >
                    <Star />
                </button>
                {p.pinned && <span className="vg-pin">Pinned</span>}
            </div>
            <div className="vg-meta">
                <div className="vg-name">
                    <i className={"vg-dot " + (b.within ? "vg-ok" : "vg-over")} title={(b.within ? "Within " : "Over ") + b.type + " LOD0 budget " + b.limit} />
                    <span>{v.asset.name}</span>
                </div>
                <div className="vg-facts">
                    <span className="vg-mono">{v.triangles.toLocaleString("en-US")} tris</span>
                    <span className="vg-mono vg-muted">{dims(v.size)}</span>
                </div>
                <div className="vg-changes">{v.changes.length + (v.changes.length === 1 ? " change" : " changes")}</div>
            </div>
        </div>
    )
}

function Compare(p: { items: VariantResult[]; view: string; onClose(): void; onOpen(v: VariantResult): void }) {
    const [view, setView] = useState(p.view)
    const [images, setImages] = useState<string[]>([])
    useEffect(() => {
        // Large renders with the shared preview renderer, one per frame so the modal opens immediately.
        let live = true
        setImages([])
        const out: string[] = []
        const step = (i: number) => {
            if (!live || i >= p.items.length) return
            try {
                out.push(preview(p.items[i].asset, view, 360))
            } catch {
                out.push("")
            }
            setImages([...out])
            requestAnimationFrame(() => step(i + 1))
        }
        requestAnimationFrame(() => step(0))
        return () => {
            live = false
        }
    }, [p.items, view])
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && p.onClose()
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [p])
    // Same scale for all: preview() fits each model, so images are shrunk by their span relative to the largest.
    const spans = p.items.map((v) => Math.max(...v.size))
    const largest = Math.max(...spans)
    const rows: [string, (v: VariantResult) => ReactNode][] = [
        ["Triangles", (v) => <span className="vg-mono">{v.triangles.toLocaleString("en-US")}</span>],
        [
            "LOD0 budget",
            (v) => {
                const b = budget(v)
                return (
                    <span className="vg-mono">
                        <i className={"vg-dot " + (b.within ? "vg-ok" : "vg-over")} /> {Math.round((v.triangles / b.limit) * 100)} % of {b.limit}
                    </span>
                )
            },
        ],
        ["Size (m)", (v) => <span className="vg-mono">{dims(v.size)}</span>],
        ["W / H / D", (v) => <span className="vg-mono">{[v.asset.width, v.asset.height, v.asset.depth].map(fmt).join(" / ")}</span>],
        ["Count", (v) => <span className="vg-mono">{v.asset.count}</span>],
        ["Surface", (v) => v.asset.surface ?? "Matte"],
        ["Style", (v) => v.asset.style ?? "—"],
        [
            "Colors",
            (v) => (
                <span className="vg-swatches">
                    {v.asset.colors.map((c, i) => (
                        <i key={i} className="vg-swatch" style={{ background: c }} title={c} />
                    ))}
                </span>
            ),
        ],
        ["Changes", (v) => <span className="vg-changelist">{v.changes.join(" · ")}</span>],
    ]
    return (
        <div className="vg-backdrop" onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
            <div className="vg-modal" role="dialog" aria-label="Compare variants">
                <header className="vg-modal-head">
                    <h3>Compare</h3>
                    <span className="vg-muted">Same camera and scale</span>
                    <span className="vg-flex" />
                    <select className="vg-select vg-view" value={view} onChange={(e) => setView(e.target.value)}>
                        {VIEWS.map(([v, l]) => (
                            <option key={v} value={v}>
                                {l}
                            </option>
                        ))}
                    </select>
                    <button className="vg-icon" title="Close" onClick={p.onClose}>
                        <X />
                    </button>
                </header>
                <table className="vg-table">
                    <thead>
                        <tr>
                            <th />
                            {p.items.map((v, i) => (
                                <td key={i} className="vg-compare-cell">
                                    <div className="vg-compare-img">
                                        {images[i] ? (
                                            <img src={images[i]} alt={v.asset.name} style={{ width: (spans[i] / largest) * 100 + "%" }} />
                                        ) : (
                                            <span className="vg-placeholder" />
                                        )}
                                    </div>
                                    <div className="vg-compare-name">
                                        <b>{v.asset.name}</b>
                                        <button className="vg-icon vg-small" title="Open in editor" onClick={() => p.onOpen(v)}>
                                            <ExternalLink />
                                        </button>
                                    </div>
                                </td>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(([label, cell]) => (
                            <tr key={label}>
                                <th>{label}</th>
                                {p.items.map((v, i) => (
                                    <td key={i}>{cell(v)}</td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    )
}
