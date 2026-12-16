/**
 * Small inspector controls shared by the World workspace and the terrain panel (numbers commit on Enter/blur,
 * arrow keys step, Shift x10).
 */
import { useEffect, useState, type ReactNode } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"

export const fmt = (n: number, digits = 3) => (Number.isFinite(n) ? String(+n.toFixed(digits)) : "")

export function Num(p: { label?: string; value: number; onChange(v: number): void; step?: number; digits?: number; min?: number; max?: number; title?: string }) {
    const [text, setText] = useState(fmt(p.value, p.digits))
    const [editing, setEditing] = useState(false)
    useEffect(() => {
        if (!editing) setText(fmt(p.value, p.digits))
    }, [p.value, p.digits, editing])
    const clamp = (v: number) => Math.min(p.max ?? Infinity, Math.max(p.min ?? -Infinity, v))
    const commit = () => {
        const v = Number(text.replace(",", "."))
        if (Number.isFinite(v) && clamp(v) !== p.value) p.onChange(clamp(v))
        else setText(fmt(p.value, p.digits))
    }
    return (
        <label className="sc-num" title={p.title}>
            {p.label && <span>{p.label}</span>}
            <input
                value={text}
                inputMode="decimal"
                onFocus={(e) => (setEditing(true), e.currentTarget.select())}
                onBlur={() => (setEditing(false), commit())}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === "Enter") e.currentTarget.blur()
                    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                        e.preventDefault()
                        const v = clamp(+(p.value + (e.key === "ArrowUp" ? 1 : -1) * (p.step ?? 0.1) * (e.shiftKey ? 10 : 1)).toFixed(6))
                        setText(fmt(v, p.digits))
                        p.onChange(v)
                    }
                }}
            />
        </label>
    )
}
export function Vec({ value, onChange, step, labels = "XYZ" }: { value: number[]; onChange(v: number[]): void; step?: number; labels?: string }) {
    return (
        <div className="sc-vec">
            {value.map((v, i) => (
                <Num key={i} label={labels[i]} value={v} step={step} onChange={(n) => onChange(value.map((x, j) => (j === i ? n : x)))} />
            ))}
        </div>
    )
}
export function Row({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="sc-row">
            <span className="sc-row-label">{label}</span>
            <div className="sc-row-body">{children}</div>
        </div>
    )
}
export function Check({ label, value, onChange, title }: { label: string; value: boolean; onChange(v: boolean): void; title?: string }) {
    return (
        <label className="sc-check" title={title}>
            <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
            {label}
        </label>
    )
}
export function Select<T extends string>({ value, options, onChange, title }: { value: string; options: readonly T[]; onChange(v: NoInfer<T>): void; title?: string }) {
    return (
        <select className="sc-input" value={value} title={title} onChange={(e) => onChange(e.target.value as T)} onKeyDown={(e) => e.stopPropagation()}>
            {options.map((o) => (
                <option key={o} value={o}>
                    {o}
                </option>
            ))}
        </select>
    )
}
export function IB(p: { icon: ReactNode; label: string; onClick(): void; active?: boolean; disabled?: boolean; shortcut?: string; danger?: boolean; text?: string }) {
    return (
        <button
            type="button"
            className={"sc-ib" + (p.active ? " is-active" : "") + (p.danger ? " is-danger" : "") + (p.text ? " has-text" : "")}
            title={p.label + (p.shortcut ? " (" + p.shortcut + ")" : "")}
            aria-label={p.label}
            aria-pressed={p.active}
            disabled={p.disabled}
            onClick={p.onClick}
        >
            {p.icon}
            {p.text && <span>{p.text}</span>}
        </button>
    )
}
export function Section({ title, children, open: initial = true }: { title: string; children: ReactNode; open?: boolean }) {
    const [open, setOpen] = useState(initial)
    return (
        <section className="sc-section">
            <div className="sc-group-head">
                <button type="button" className="sc-section-toggle" onClick={() => setOpen(!open)}>
                    {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {title}
                </button>
            </div>
            {open && <div className="sc-section-body">{children}</div>}
        </section>
    )
}

/** Colour field with swatch and hex code (same markup as the model inspector; the native input is invisible on top). */
export function ColorField({ value, onChange, title }: { value: string; onChange(v: string): void; title?: string }) {
    return (
        <label className="in-swatch" title={title}>
            <b style={{ background: value }} />
            <code>{value.toUpperCase()}</code>
            <input aria-label={title ?? "Colour"} type="color" value={value} onChange={(e) => onChange(e.target.value)} />
        </label>
    )
}
