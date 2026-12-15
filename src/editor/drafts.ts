/**
 * Draft recovery. Unsaved tabs are written to localStorage (debounced). Drafts never create library revisions.
 *
 * Every browser window has its own session ID and heartbeat. A window only writes its own draft key, so two open
 * windows never overwrite each other. On start, drafts of sessions without a recent heartbeat (closed or crashed)
 * are offered for recovery. Each draft remembers the base revision it was edited on; if the library has a newer
 * revision by now, the recovery dialog says so and saving will hit the normal revision conflict instead of
 * silently replacing newer work.
 */
import { schema, type Asset } from "../../catalog"

const PREFIX = "forma.draft."
const BEAT = "forma.alive."
const STALE_MS = 15000
export type DraftTab = { asset: Asset; entryId?: string; entryRevision?: number; dirty: boolean }
export type Draft = { session: string; savedAt: number; workspace: string; active: number; tabs: DraftTab[] }

export const session = Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
function storage(): Storage | undefined {
    try {
        return localStorage
    } catch {
        return undefined
    }
}
export function startHeartbeat() {
    const s = storage()
    if (!s) return () => {}
    const beat = () => s.setItem(BEAT + session, String(Date.now()))
    beat()
    const t = setInterval(beat, 5000)
    const bye = () => s.removeItem(BEAT + session)
    window.addEventListener("pagehide", bye)
    return () => {
        clearInterval(t)
        window.removeEventListener("pagehide", bye)
        bye()
    }
}
let timer: ReturnType<typeof setTimeout> | undefined
let pending: Draft | undefined
/** Debounced write of this window's draft. Clean sessions remove their draft. */
export function writeDraft(d: Omit<Draft, "session" | "savedAt">, delay = 700) {
    pending = { ...d, session, savedAt: Date.now() }
    clearTimeout(timer)
    timer = setTimeout(flushDraft, delay)
}
export function flushDraft() {
    const s = storage()
    if (!s || !pending) return
    const d = pending
    pending = undefined
    try {
        if (!d.tabs.some((t) => t.dirty)) s.removeItem(PREFIX + session)
        else s.setItem(PREFIX + session, JSON.stringify(d))
    } catch {
        // Quota exceeded: keep only dirty tabs.
        try {
            s.setItem(PREFIX + session, JSON.stringify({ ...d, tabs: d.tabs.filter((t) => t.dirty) }))
        } catch {
            /* nothing more we can do */
        }
    }
}
/** Drafts left behind by closed or crashed windows, newest first. Invalid recipes are skipped. */
export function orphanedDrafts(): Draft[] {
    const s = storage()
    if (!s) return []
    const out: Draft[] = []
    for (let i = 0; i < s.length; i++) {
        const key = s.key(i)!
        if (!key.startsWith(PREFIX)) continue
        const id = key.slice(PREFIX.length)
        if (id === session) continue
        const alive = Number(s.getItem(BEAT + id) ?? 0)
        if (Date.now() - alive < STALE_MS) continue
        try {
            const d = JSON.parse(s.getItem(key)!) as Draft
            const tabs = d.tabs.filter((t) => t.dirty && schema.safeParse(t.asset).success)
            if (tabs.length) out.push({ ...d, tabs })
        } catch {
            /* corrupt draft */
        }
    }
    return out.sort((a, b) => b.savedAt - a.savedAt)
}
export function discardDraft(sessionId: string) {
    const s = storage()
    s?.removeItem(PREFIX + sessionId)
    s?.removeItem(BEAT + sessionId)
}
