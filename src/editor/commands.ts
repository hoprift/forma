/**
 * Central command registry. The command palette (Ctrl+K), keyboard shortcuts, menus and the shortcut overview
 * all read from the same list, so a shortcut shown anywhere is the one that runs.
 */
export type Command = {
    id: string
    title: string
    group: string
    shortcut?: string
    /** Optional second shortcut, e.g. Ctrl+Y for redo. */
    alt?: string
    run: () => void
    enabled?: () => boolean
    /** Commands that should also fire while a text field has focus (e.g. Ctrl+S). */
    global?: boolean
}
export function normalizeKey(e: KeyboardEvent) {
    const parts: string[] = []
    if (e.ctrlKey || e.metaKey) parts.push("Ctrl")
    if (e.altKey) parts.push("Alt")
    if (e.shiftKey) parts.push("Shift")
    let k = e.key
    if (k === " ") k = "Space"
    else if (k.length === 1) k = k.toUpperCase()
    if (["Control", "Shift", "Alt", "Meta"].includes(k)) return ""
    parts.push(k)
    return parts.join("+")
}
export function isTyping(target: EventTarget | null) {
    const el = target as HTMLElement | null
    if (!el) return false
    return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)
}
export function findCommand(list: Command[], e: KeyboardEvent) {
    const key = normalizeKey(e)
    if (!key) return undefined
    return list.find((c) => (c.shortcut === key || c.alt === key) && (c.enabled?.() ?? true))
}
/** Subsequence fuzzy score; lower is better, -1 = no match. */
export function fuzzy(query: string, text: string) {
    const q = query.toLowerCase().trim(),
        t = text.toLowerCase()
    if (!q) return 0
    const direct = t.indexOf(q)
    if (direct >= 0) return direct
    let i = 0,
        score = 0,
        last = -1
    for (const ch of q) {
        const at = t.indexOf(ch, last + 1)
        if (at < 0) return -1
        score += at - last
        last = at
        i++
    }
    return 100 + score
}
