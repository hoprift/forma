/**
 * Shared editor controls: icon buttons with shortcut tooltips, numeric fields with drag scrubbing and reset,
 * context menus, modals and resizable panel handles. Styled in src/styles/editor.css (prefix "ui-").
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from "react"
import { RotateCcw } from "lucide-react"

export function tip(label: string, shortcut?: string) {
    return shortcut ? label + " (" + shortcut + ")" : label
}
export function IconButton(props: {
    label: string
    shortcut?: string
    icon: React.ReactNode
    onClick: (e: React.MouseEvent) => void
    active?: boolean
    disabled?: boolean
    className?: string
    text?: string
}) {
    return (
        <button
            type="button"
            aria-label={props.label}
            title={tip(props.label, props.shortcut)}
            className={"ui-icon " + (props.active ? "active " : "") + (props.className ?? "")}
            aria-pressed={props.active}
            disabled={props.disabled}
            onClick={props.onClick}
        >
            {props.icon}
            {props.text && <span>{props.text}</span>}
        </button>
    )
}

/**
 * Number input with horizontal drag scrubbing on the label, keyboard arrows (Shift ×10, Alt ×0.1) and optional reset.
 * onScrubStart/onScrubEnd let callers wrap a whole scrub in one undo step.
 */
export function NumberField(props: {
    label: string
    value: number
    onChange: (v: number) => void
    step?: number
    min?: number
    max?: number
    precision?: number
    unit?: string
    reset?: number
    onScrubStart?: () => void
    onScrubEnd?: () => void
    disabled?: boolean
    ariaLabel?: string
}) {
    const { step = 0.01, min = -Infinity, max = Infinity, precision = 3 } = props
    const [text, setText] = useState<string>()
    const clamp = (v: number) => Math.min(max, Math.max(min, +v.toFixed(Math.max(precision, 6))))
    const drag = useRef<{ x: number; v: number; moved: boolean } | null>(null)
    const shown = text ?? (Number.isFinite(props.value) ? +props.value.toFixed(precision) + "" : "")
    return (
        <label className={"ui-num" + (props.disabled ? " disabled" : "")}>
            <span
                className="ui-num-label"
                title={"Drag to scrub " + props.label}
                onPointerDown={(e) => {
                    if (props.disabled) return
                    e.currentTarget.setPointerCapture(e.pointerId)
                    drag.current = { x: e.clientX, v: props.value, moved: false }
                    props.onScrubStart?.()
                }}
                onPointerMove={(e) => {
                    const d = drag.current
                    if (!d) return
                    const dx = e.clientX - d.x
                    if (Math.abs(dx) > 2) d.moved = true
                    const k = e.shiftKey ? 10 : e.altKey ? 0.1 : 1
                    if (d.moved) props.onChange(clamp(d.v + Math.round(dx / 3) * step * k))
                }}
                onPointerUp={() => {
                    drag.current = null
                    props.onScrubEnd?.()
                }}
                onLostPointerCapture={() => {
                    if (drag.current) {
                        drag.current = null
                        props.onScrubEnd?.()
                    }
                }}
            >
                {props.label}
            </span>
            <input
                aria-label={props.ariaLabel ?? props.label}
                type="text"
                inputMode="decimal"
                disabled={props.disabled}
                value={shown}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setText(e.target.value)}
                onBlur={() => {
                    if (text !== undefined) {
                        const v = Number(text.replace(",", "."))
                        if (Number.isFinite(v)) props.onChange(clamp(v))
                    }
                    setText(undefined)
                }}
                onKeyDown={(e) => {
                    if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur()
                    if (e.key === "Escape") {
                        setText(undefined)
                        ;(e.currentTarget as HTMLInputElement).blur()
                    }
                    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                        e.preventDefault()
                        const k = e.shiftKey ? 10 : e.altKey ? 0.1 : 1
                        props.onChange(clamp(props.value + (e.key === "ArrowUp" ? 1 : -1) * step * k))
                        setText(undefined)
                    }
                    e.stopPropagation()
                }}
            />
            {props.unit && <i>{props.unit}</i>}
            {props.reset !== undefined && props.value !== props.reset && !props.disabled && (
                <button
                    type="button"
                    className="ui-reset"
                    title={"Reset " + props.label + " to " + props.reset}
                    aria-label={"Reset " + props.label}
                    onClick={() => props.onChange(props.reset!)}
                >
                    <RotateCcw />
                </button>
            )}
        </label>
    )
}

export type MenuItem = { label: string; shortcut?: string; onClick: () => void; disabled?: boolean; danger?: boolean } | "separator"
/** Context menu at screen coordinates. Closes on outside click, Escape, scroll or selection. */
export function ContextMenu({ x, y, items, close }: { x: number; y: number; items: MenuItem[]; close: () => void }) {
    const ref = useRef<HTMLDivElement>(null)
    const [pos, setPos] = useState({ x, y })
    useLayoutEffect(() => {
        const r = ref.current!.getBoundingClientRect()
        setPos({ x: Math.min(x, innerWidth - r.width - 4), y: Math.min(y, innerHeight - r.height - 4) })
        ref.current!.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus()
    }, [x, y])
    useEffect(() => {
        const down = (e: Event) => {
            if (!ref.current?.contains(e.target as Node)) close()
        }
        const key = (e: KeyboardEvent) => {
            if (e.key === "Escape") close()
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault()
                const list = [...ref.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")]
                const i = list.indexOf(document.activeElement as HTMLButtonElement)
                list[(i + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length]?.focus()
            }
        }
        window.addEventListener("pointerdown", down, true)
        window.addEventListener("keydown", key, true)
        window.addEventListener("blur", close)
        return () => {
            window.removeEventListener("pointerdown", down, true)
            window.removeEventListener("keydown", key, true)
            window.removeEventListener("blur", close)
        }
    }, [close])
    return (
        <div className="ui-menu" role="menu" ref={ref} style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
            {items.map((it, i) =>
                it === "separator" ? (
                    <hr key={i} />
                ) : (
                    <button
                        key={i}
                        role="menuitem"
                        type="button"
                        disabled={it.disabled}
                        className={it.danger ? "danger" : ""}
                        onClick={() => {
                            close()
                            it.onClick()
                        }}
                    >
                        <span>{it.label}</span>
                        {it.shortcut && <kbd>{it.shortcut}</kbd>}
                    </button>
                )
            )}
        </div>
    )
}
export function useContextMenu() {
    const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] }>()
    const open = (e: { clientX: number; clientY: number; preventDefault?: () => void }, items: MenuItem[]) => {
        e.preventDefault?.()
        setMenu({ x: e.clientX, y: e.clientY, items })
    }
    const node = menu ? <ContextMenu {...menu} close={() => setMenu(undefined)} /> : null
    return { open, node }
}

export function Modal(props: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; footer?: React.ReactNode }) {
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.stopPropagation()
                props.onClose()
            }
        }
        window.addEventListener("keydown", key, true)
        return () => window.removeEventListener("keydown", key, true)
    })
    return (
        <div className="ui-overlay" onMouseDown={props.onClose}>
            <div className={"ui-modal" + (props.wide ? " wide" : "")} role="dialog" aria-label={props.title} onMouseDown={(e) => e.stopPropagation()}>
                <h3>{props.title}</h3>
                <div className="ui-modal-body">{props.children}</div>
                {props.footer && <div className="ui-modal-foot">{props.footer}</div>}
            </div>
        </div>
    )
}

/** Drag handle that resizes a neighbouring panel. side: which edge of the panel the handle sits on. */
export function Resizer({
    value,
    onChange,
    side,
    min,
    max,
    label,
}: {
    value: number
    onChange: (v: number) => void
    side: "left" | "right"
    min: number
    max: number
    label: string
}) {
    const start = useRef<{ x: number; v: number } | null>(null)
    return (
        <div
            className={"ui-resizer " + side}
            role="separator"
            aria-orientation="vertical"
            aria-label={label}
            aria-valuenow={value}
            tabIndex={0}
            onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                    const d = (e.key === "ArrowRight" ? 1 : -1) * (side === "right" ? 1 : -1) * 16
                    onChange(Math.min(max, Math.max(min, value + d)))
                }
            }}
            onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                start.current = { x: e.clientX, v: value }
            }}
            onPointerMove={(e) => {
                if (!start.current) return
                const dx = e.clientX - start.current.x
                onChange(Math.min(max, Math.max(min, start.current.v + (side === "right" ? dx : -dx))))
            }}
            onPointerUp={() => (start.current = null)}
        />
    )
}

/** Segmented control for small enumerations. */
export function Segmented<T extends string | number>({
    value,
    options,
    onChange,
    label,
}: {
    value: T
    options: { value: T; label: React.ReactNode; title?: string }[]
    onChange: (v: T) => void
    label: string
}) {
    return (
        <div className="ui-seg" role="radiogroup" aria-label={label}>
            {options.map((o) => (
                <button
                    type="button"
                    key={String(o.value)}
                    role="radio"
                    aria-checked={o.value === value}
                    title={o.title}
                    className={o.value === value ? "active" : ""}
                    onClick={() => onChange(o.value)}
                >
                    {o.label}
                </button>
            ))}
        </div>
    )
}
