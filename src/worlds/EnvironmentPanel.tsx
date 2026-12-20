import { useLayoutEffect, useRef, useState } from "react"
import { environmentDefaults, environmentProfile } from "@kern/runtime"
import { RotateCcw, Sun, X } from "lucide-react"
import { Check, IB, Row, Section, Select } from "./controls"
import type { EnvironmentStyle, World } from "./schema"

const levels = ["low", "medium", "high", "ultra"] as const
export type PreviewLevel = (typeof levels)[number]
const looks = { neutral: "Neutral", tropical: "Tropical", golden: "Golden" }
type Preset = keyof typeof looks
type Props = {
    ocean?: { enabled: boolean; toggle(enabled: boolean): void }
    environment: World["environment"]
    level: PreviewLevel
    setLevel(level: PreviewLevel): void
    perf: boolean
    setPerf(on: boolean): void
    commit(patch: Record<string, unknown>): boolean
    preview(style: EnvironmentStyle | undefined, level: PreviewLevel): void
    close(): void
}

// React onChange fires for every sample. Native change gives us one history step
// per drag, with inexpensive viewport-only updates during input.
function Field({ label, value, max, sample, commit }: {
    label: string
    value: string | number
    max: number
    sample(next: number | string): void
    commit(next: number | string): void
}) {
    const ref = useRef<HTMLInputElement>(null)
    const [pending, setPending] = useState<number | string>()
    const numeric = typeof value === "number"
    const read = (input: HTMLInputElement) => numeric ? input.valueAsNumber : input.value
    useLayoutEffect(() => {
        const node = ref.current!
        const finish = () => {
            setPending(undefined)
            const next = read(node)
            if (next !== value) commit(next)
        }
        node.addEventListener("change", finish)
        return () => node.removeEventListener("change", finish)
    })
    const display = pending ?? value
    return (
        <label className="wd-env-field">
            <span>{label}</span>
            <input ref={ref} aria-label={label} type={numeric ? "range" : "color"} min={0} max={max} step={0.01}
                value={display} onInput={e => {
                    const next = read(e.currentTarget)
                    setPending(next)
                    sample(next)
                }} />
            <output>{typeof display === "number" ? Math.round(display * 100) + "%" : display.toUpperCase()}</output>
        </label>
    )
}

export function EnvironmentPanel({ environment, ocean, level, setLevel, perf, setPerf, commit, preview, close }: Props) {
    const style = environment.style
    const values = environmentDefaults(style)
    const profile = environmentProfile(style, level)
    const preset = style?.preset ?? "neutral"
    const apply = (next?: EnvironmentStyle) => {
        if (!commit({ style: next })) preview(style, level)
    }
    const field = (key: Exclude<keyof EnvironmentStyle, "preset">, label: string) => (
        <Field label={label} value={values[key]} max={key === "bloom" ? 1 : 2}
            sample={value => preview({ ...style, [key]: value }, level)}
            commit={value => apply({ ...style, [key]: value })} />
    )
    return (
        <div className="wd-env">
            <div className="wd-env-title">
                <Sun size={16} />
                <h3 className="sc-insp-title">Environment &amp; Lighting</h3>
                <IB label="Close environment" icon={<X size={14} />} onClick={close} />
            </div>
            <div className="wd-env-looks">
                {(Object.keys(looks) as Preset[]).map(id => {
                    const v = environmentDefaults({ preset: id })
                    return <button type="button" key={id} aria-pressed={!!style && preset === id}
                        onClick={() => apply({ preset: id })} title="Apply preset and reset adjustments">
                        <span style={{ background: `linear-gradient(170deg, ${v.shadowColor}, ${v.sunColor} 56%, ${v.shallowColor} 57%, ${v.deepColor})` }} />
                        {looks[id]}
                    </button>
                })}
            </div>
            {style ? <>
                <div className="wd-env-actions">
                    <button className="sc-btn sc-btn-sm" type="button" onClick={() => apply({ preset })}>
                        <RotateCcw size={12} /> Reset adjustments
                    </button>
                    <button className="sc-btn sc-btn-sm" type="button" onClick={() => apply()}>Remove style</button>
                </div>
                <Section title="Viewport">
                    <Row label="Quality">
                        <Select title="Preview quality" options={levels} value={level} onChange={next => {
                            setLevel(next)
                            preview(style, next)
                        }} />
                    </Row>
                    <Check label="Show FPS, draw calls and triangles" value={perf} onChange={setPerf} />
                    <p className="sc-hint">Preview only. The game selects its own quality level.</p>
                </Section>
                <Section title="Sun & atmosphere">
                    <Row label="Shadows">
                        <Select title="World shadows" value={environment.shadows} options={["off", "low", "high"] as const}
                            onChange={shadows => commit({ shadows })} />
                    </Row>
                    {field("sunColor", "Sun colour")}
                    {field("shadowColor", "Shadow tint")}
                    {field("sunIntensity", "Sun strength")}
                    {field("fillIntensity", "Fill light")}
                    {field("haze", "Haze")}
                </Section>
                <Section title="Water & wind">
                    {ocean && <Check label="Preview dynamic ocean" value={ocean.enabled} onChange={ocean.toggle} />}
                    {field("shallowColor", "Shallows")}
                    {field("deepColor", "Deep water")}
                    {field("waveStrength", "Waves")}
                    {field("wind", "Wind")}
                </Section>
                <Section title="Colour grading">
                    {field("exposure", "Exposure")}
                    {field("saturation", "Saturation")}
                    {field("contrast", "Contrast")}
                    {field("bloom", "Bloom")}
                    {values.bloom > 0 && !profile.bloom && <p className="sc-hint">Bloom is disabled at this quality level.</p>}
                </Section>
            </> : <p className="sc-hint">Using the original world lighting. Choose a preset to start styling this world.</p>}
        </div>
    )
}
