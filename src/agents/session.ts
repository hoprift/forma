/**
 * Agent sessions: the server remembers the working model, selection, recent changes, references and the last check,
 * so an agent sends only the next step and gets only what changed.
 *
 * Stored as JSON in $FORMA_SESSIONS (default <FORMA_OUTPUT|output>/sessions/<id>.json), mirrored in memory. A session
 * never touches the library until "save"; the draft is an ordinary recipe. Undo keeps the last 20 states.
 */
import fs from "node:fs"
import path from "node:path"
import type { Asset } from "../../catalog"
import { FormaError } from "../core/errors"

export type Issue = [string, string, string]
export type Snapshot = { hash: string; tris: number; size: number[]; parts: Record<string, string>; groups: string[] }
export type Session = {
    id: string
    created: string
    touched: string
    draft?: Asset
    /** Saved asset the draft belongs to; save writes the next revision of it. */
    base?: { id: string; revision: number }
    /** Script lines and edits applied since the session started (capped), for a compact replay or review. */
    history: string[]
    selection: string[]
    refs: string[]
    undo: Asset[]
    /** Metrics of the draft at the last answer, for delta answers. */
    last?: Snapshot
    /** Open issues at the last check, for "new" and "fixed". */
    issues?: Issue[]
    step: number
}
const SESSION_ID = /^[A-Za-z0-9_-]{1,32}$/
const dir = () => process.env.FORMA_SESSIONS ?? path.join(process.env.FORMA_OUTPUT ?? "output", "sessions")
const live = new Map<string, Session>()

export function sessionId(id?: string) {
    const s = id ?? "main"
    if (!SESSION_ID.test(s)) throw new FormaError("INVALID", "Session id: 1-32 letters, digits, - or _")
    return s
}
export function getSession(id?: string, create = true): Session {
    const sid = sessionId(id)
    const hit = live.get(sid)
    if (hit) return hit
    try {
        const s = JSON.parse(fs.readFileSync(path.join(dir(), sid + ".json"), "utf8")) as Session
        live.set(sid, s)
        return s
    } catch {
        if (!create) throw new FormaError("NOT_FOUND", "Unknown session " + sid)
        const now = new Date().toISOString()
        const s: Session = { id: sid, created: now, touched: now, history: [], selection: [], refs: [], undo: [], step: 0 }
        live.set(sid, s)
        return s
    }
}
export function saveSession(s: Session) {
    s.touched = new Date().toISOString()
    s.history = s.history.slice(-200)
    s.undo = s.undo.slice(-20)
    live.set(s.id, s)
    try {
        fs.mkdirSync(dir(), { recursive: true })
        fs.writeFileSync(path.join(dir(), s.id + ".json"), JSON.stringify(s))
    } catch {
        // Memory still holds the session; persistence only matters across server restarts.
    }
}
export function closeSession(id?: string) {
    const sid = sessionId(id)
    live.delete(sid)
    fs.rmSync(path.join(dir(), sid + ".json"), { force: true })
}
export function listSessions() {
    const ids = new Set(live.keys())
    try {
        for (const f of fs.readdirSync(dir())) if (f.endsWith(".json")) ids.add(f.slice(0, -5))
    } catch {
        // no folder yet
    }
    return [...ids].sort()
}
/** Replace the draft and remember the previous state for undo. */
export function setDraft(s: Session, next: Asset) {
    if (s.draft) s.undo.push(s.draft)
    s.draft = next
}
