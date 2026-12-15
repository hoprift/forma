/**
 * Token budget per answer. An answer larger than max (estimated tokens) is cut at its largest list or, failing that,
 * at its last top-level fields; the rest waits under a handle and comes with op "more" {h}. Nothing is lost and the
 * agent decides whether it needs the rest.
 *
 * The estimate is deliberately simple and conservative for minified JSON (≈ 3.2 characters per token; benchmark.ts
 * reports the measured characters per token of real answers). It never calls a tokenizer, so it costs nothing at
 * run time.
 */
import { FormaError } from "../core/errors"

export const estimateTokens = (v: unknown) => Math.ceil((typeof v === "string" ? v : JSON.stringify(v) ?? "").length / 3.2)
const pending = new Map<string, { rest: unknown; kind: "list" | "fields"; path: string[] }>()
let counter = 0

type Cut = { value: unknown; more?: string; left?: number }
function largestArray(v: Record<string, unknown>, path: string[] = []): { path: string[]; size: number } | undefined {
    let best: { path: string[]; size: number } | undefined
    for (const [k, x] of Object.entries(v)) {
        if (Array.isArray(x)) {
            const size = JSON.stringify(x).length
            if (!best || size > best.size) best = { path: [...path, k], size }
        } else if (x && typeof x === "object" && path.length < 2) {
            const inner = largestArray(x as Record<string, unknown>, [...path, k])
            if (inner && (!best || inner.size > best.size)) best = inner
        }
    }
    return best
}
const getAt = (v: unknown, path: string[]) => path.reduce((o, k) => (o as Record<string, unknown>)[k], v)
function setAt(v: Record<string, unknown>, path: string[], value: unknown): Record<string, unknown> {
    if (!path.length) return value as Record<string, unknown>
    const [k, ...rest] = path
    return { ...v, [k]: rest.length ? setAt(v[k] as Record<string, unknown>, rest, value) : value }
}
function store(rest: unknown, kind: "list" | "fields", path: string[]) {
    const h = "m" + ++counter
    pending.set(h, { rest, kind, path })
    if (pending.size > 64) pending.delete(pending.keys().next().value!)
    return h
}
/** Fit value into max estimated tokens. Lists are cut by items (binary search), objects by trailing fields. */
export function fit(value: unknown, max: number): Cut {
    if (!max || estimateTokens(value) <= max) return { value }
    const room = Math.max(32, max - 12)
    const list = Array.isArray(value) ? { path: [] as string[] } : value && typeof value === "object" ? largestArray(value as Record<string, unknown>) : undefined
    if (list) {
        const arr = (list.path.length ? getAt(value, list.path) : value) as unknown[]
        const shell = (n: number) => (list.path.length ? setAt(value as Record<string, unknown>, list.path, arr.slice(0, n)) : arr.slice(0, n))
        let lo = 0,
            hi = arr.length
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1
            if (estimateTokens(shell(mid)) <= room) lo = mid
            else hi = mid - 1
        }
        if (lo > 0 || estimateTokens(shell(0)) <= room) {
            const rest = arr.slice(lo)
            return { value: shell(lo), more: store(rest, "list", list.path), left: rest.length }
        }
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
        const entries = Object.entries(value)
        const kept: Record<string, unknown> = {}
        let i = 0
        for (; i < entries.length; i++) {
            const next = { ...kept, [entries[i][0]]: entries[i][1] }
            if (estimateTokens(next) > room && i > 0) break
            kept[entries[i][0]] = entries[i][1]
        }
        if (i < entries.length) {
            const rest = Object.fromEntries(entries.slice(i))
            return { value: kept, more: store(rest, "fields", []), left: entries.length - i }
        }
        return { value: kept }
    }
    // A single huge string or number list without structure: cut the text.
    const text = JSON.stringify(value)
    const keep = Math.floor(room * 3.2)
    return { value: text.slice(0, keep), more: store(text.slice(keep), "list", ["text"]), left: text.length - keep }
}
/** Attach the continuation handle to an answer. */
export function withBudget(value: unknown, max?: number) {
    if (!max) return value
    const c = fit(value, max)
    if (!c.more) return c.value
    const marker = { more: c.more, left: c.left }
    return Array.isArray(c.value) ? { items: c.value, ...marker } : typeof c.value === "string" ? { text: c.value, ...marker } : { ...(c.value as object), ...marker }
}
/** Next part of a cut answer. */
export function more(h: string, max?: number) {
    const p = pending.get(h)
    if (!p) throw new FormaError("NOT_FOUND", "Unknown or expired handle " + h)
    pending.delete(h)
    const value = p.kind === "fields" ? p.rest : p.path[0] === "text" && typeof p.rest === "string" ? p.rest : { items: p.rest, ...(p.path.length ? { path: p.path.join(".") } : {}) }
    return withBudget(value, max)
}
