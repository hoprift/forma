/**
 * Game Bridge: status, dependencies, diff, incremental sync with validation, atomic swap and rollback, live export.
 *
 * Sync is incremental at file level: the pack is built in memory (reproducible), every file is hashed and only files
 * whose bytes changed are written; unchanged files are copied from the current pack into a temporary folder next to
 * the target, the folder is verified, then swapped in. The previous pack goes to output/bridge/<project>/<map>/backups/
 * (game_rollback). Pinned revisions change only through game_sync/game_rollback, never through live sync.
 */
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { FormaError } from "../core/errors"
import * as store from "../worlds/store"
import { COLLECTIONS, type World } from "../worlds/schema"
import { list as libraryList } from "../../library"
import { readMeta } from "../library/store"
import { buildWorldPack, outDir } from "../agents/world-ops"
import { verifyPackDir } from "../agents/import-ops"
import { mapOf, openProject, packDir, pinRevision, readRegistry, type MapConfig, type Project } from "./projects"

const sha = (b: Uint8Array | Buffer) => crypto.createHash("sha256").update(b).digest("hex")
const first = <T>(a: T[], n = 8): (T | string)[] => (a.length > n ? [...a.slice(0, n), "+" + (a.length - n)] : a)
export const bridgeDir = (...parts: string[]) => path.join(outDir(), "bridge", ...parts)
export const liveDir = (project: string, map: string) => path.join(outDir(), "live", project, map)

type Manifest = { format?: string; version?: number; files?: string[]; hashes?: Record<string, string>; world?: { id: string; revision: number }; target?: { project: string; map: string }; dependencies?: { runtime?: string[] } }
export function readManifest(dir: string): Manifest | null {
    try {
        return JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"))
    } catch {
        return null
    }
}
/** Files of a pack whose bytes no longer match manifest.hashes (or are missing). */
function modifiedFiles(dir: string, m: Manifest) {
    const out: string[] = []
    for (const f of m.files ?? []) {
        if (f === "manifest.json") continue
        const file = path.join(dir, f)
        if (!fs.existsSync(file)) out.push(f + " (missing)")
        else if (m.hashes?.[f] && sha(fs.readFileSync(file)) !== m.hashes[f]) out.push(f)
    }
    return out
}

// ── Sync log ─────────────────────────────────────────────────────────────────────────────────────────────────────
export type LogEntry = { at: string; map: string; action: "sync" | "rollback"; from?: number; to: number; changed: string[]; skipped: number; removed: string[]; backup?: string }
const logFile = (project: string) => bridgeDir(project, "log.json")
export function readLog(project: string): LogEntry[] {
    try {
        return JSON.parse(fs.readFileSync(logFile(project), "utf8")).entries ?? []
    } catch {
        return []
    }
}
function appendLog(project: string, e: LogEntry) {
    const entries = [...readLog(project), e].slice(-200)
    fs.mkdirSync(path.dirname(logFile(project)), { recursive: true })
    const tmp = logFile(project) + ".tmp-" + process.pid
    fs.writeFileSync(tmp, JSON.stringify({ format: "forma.bridge.log", entries }, null, 1))
    fs.renameSync(tmp, logFile(project))
}

// ── Dependencies ─────────────────────────────────────────────────────────────────────────────────────────────────
type AssetDep = { id: string; name?: string; pinned?: number; latest?: number; approved?: number; instances: number; state: "ok" | "outdated" | "missing" | "latest" }
function approvedOf(id: string) {
    try {
        return readMeta(id).approvedRevision
    } catch {
        return undefined
    }
}
function nameOf(id: string) {
    try {
        const m = readMeta(id) as { name?: string; alias?: string }
        return m.alias ?? m.name
    } catch {
        return undefined
    }
}
/** Library refs of a world (props, foliage, road props) with their pinned revisions and the newest available. */
export function assetDeps(w: World): AssetDep[] {
    const latest = new Map<string, number>()
    const exists = new Set<string>()
    for (const e of libraryList()) {
        latest.set(e.id, Math.max(latest.get(e.id) ?? 0, e.revision))
        exists.add(e.id + "@" + e.revision)
    }
    const refs = [...w.props.flatMap((p) => (p.ref ? [p.ref] : [])), ...(w.terrain?.foliage.flatMap((l) => l.assets.map((a) => a.ref)) ?? []), ...(w.terrain?.roads.flatMap((r) => r.props.map((p) => p.ref)) ?? [])]
    const by = new Map<string, AssetDep>()
    for (const r of refs) {
        const key = r.asset + "@" + (r.revision ?? "latest")
        const d = by.get(key)
        if (d) {
            d.instances++
            continue
        }
        const approved = approvedOf(r.asset)
        const newest = latest.get(r.asset)
        let state: AssetDep["state"] = "ok"
        if (!newest || (r.revision && !exists.has(r.asset + "@" + r.revision))) state = "missing"
        else if (!r.revision || r.mode === "latest") state = "latest"
        else if ((approved && approved > r.revision) || (!approved && newest > r.revision)) state = "outdated"
        by.set(key, { id: r.asset, name: nameOf(r.asset), pinned: r.revision, latest: newest, approved, instances: 1, state })
    }
    return [...by.values()].sort((a, b) => b.instances - a.instances)
}
/** Revision an outdated pin should move to: the approved revision, else the newest. */
const upgradeTo = (d: AssetDep) => d.approved ?? d.latest

// ── Status ───────────────────────────────────────────────────────────────────────────────────────────────────────
export type MapStatus = {
    map: string
    status: string
    world?: string
    head?: number
    pinned?: number
    exported?: number | null
    assets?: number
    outdated?: number
    missing?: number
    pack?: "ok" | "missing" | "modified" | "stale" | "foreign"
    modified?: (string | number)[]
    lastSync?: string
    state?: "ok" | "update-available" | "needs-sync" | "broken"
}
export function mapStatus(p: Project, m: MapConfig): MapStatus {
    if (!m.world) return { map: m.id, status: m.status ?? "legacy" }
    const head = store.latestRevision(m.world.id) ?? 0
    const s: MapStatus = { map: m.id, status: m.status ?? "migrated", world: m.world.id, head, pinned: m.world.revision }
    if (!head) return { ...s, state: "broken", pack: "missing", missing: 1 }
    const deps = assetDeps(store.get(m.world.id, Math.min(m.world.revision, head)))
    s.assets = deps.length
    s.outdated = deps.filter((d) => d.state === "outdated").length
    s.missing = deps.filter((d) => d.state === "missing").length
    const dir = packDir(p, m)
    const man = readManifest(dir)
    s.exported = man?.world?.revision ?? null
    if (!man) s.pack = "missing"
    else if (man.world?.id !== m.world.id || (man.target && (man.target.project !== p.entry.id || man.target.map !== m.id))) s.pack = "foreign"
    else {
        const mod = modifiedFiles(dir, man)
        if (mod.length) {
            s.pack = "modified"
            s.modified = first(mod, 4)
        } else s.pack = man.world.revision === m.world.revision ? "ok" : "stale"
    }
    const last = readLog(p.entry.id).filter((e) => e.map === m.id).at(-1)
    if (last) s.lastSync = last.at
    s.state = s.pack !== "ok" || s.missing ? (s.pack === "stale" ? "needs-sync" : "broken") : head > m.world.revision || s.outdated ? "update-available" : "ok"
    return s
}
export function projectStatus(project?: string) {
    const p = openProject(project)
    return { project: p.entry.id, name: p.config.name ?? p.entry.name, root: p.root.replaceAll("\\", "/"), connected: true, maps: p.config.maps.map((m) => mapStatus(p, m)), dev: p.config.dev?.url }
}
export function listProjects() {
    const reg = readRegistry()
    return {
        active: reg.active,
        projects: reg.projects.map((e) => {
            try {
                const p = openProject(e.id)
                const maps = p.config.maps
                return { id: e.id, name: p.config.name ?? e.name, connected: true, maps: maps.length, migrated: maps.filter((m) => m.world).length }
            } catch (err) {
                return { id: e.id, name: e.name, connected: false, error: (err as Error).message }
            }
        }),
    }
}

// ── Diff ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Element-level difference of two world revisions: per collection added / removed / changed IDs. */
export function worldDiff(a: World, b: World) {
    const out: Record<string, { added: (string | number)[]; removed: (string | number)[]; changed: (string | number)[] }> = {}
    for (const c of COLLECTIONS) {
        const A = new Map(((a as Record<string, unknown>)[c] as { id: string }[] | undefined)?.map((x) => [x.id, JSON.stringify(x)]) ?? [])
        const B = new Map(((b as Record<string, unknown>)[c] as { id: string }[] | undefined)?.map((x) => [x.id, JSON.stringify(x)]) ?? [])
        const added = [...B.keys()].filter((k) => !A.has(k)),
            removed = [...A.keys()].filter((k) => !B.has(k)),
            changed = [...B.keys()].filter((k) => A.has(k) && A.get(k) !== B.get(k))
        if (added.length || removed.length || changed.length) out[c] = { added: first(added, 6), removed: first(removed, 6), changed: first(changed, 6) }
    }
    const other: string[] = []
    for (const k of ["environment", "settings", "ground", "terrain", "materials"] as const) if (JSON.stringify((a as Record<string, unknown>)[k]) !== JSON.stringify((b as Record<string, unknown>)[k])) other.push(k)
    return { collections: out, ...(other.length ? { other } : {}) }
}

type Built = { files: { name: string; data: Uint8Array; hash: string }[]; notes: string[] }
async function buildFor(p: Project, m: MapConfig, w: World, runtime: boolean): Promise<Built> {
    const { pack, notes, missing } = await buildWorldPack(w, { reproducible: true, kern: m.kern === true, runtime, target: { project: p.entry.id, map: m.id } })
    if (missing.length) throw new FormaError("INVALID", "World " + w.id + "@" + w.revision + " references missing assets: " + first(missing, 4).join("; "))
    return { files: pack.files.map((f) => ({ name: f.name, data: f.data, hash: sha(f.data) })), notes }
}
/** Which files of the current pack a build would change. */
function fileDiff(dir: string, built: Built) {
    const man = readManifest(dir)
    const old = new Set(man?.files ?? [])
    const changed: string[] = [],
        unchanged: string[] = []
    for (const f of built.files) {
        const file = path.join(dir, f.name)
        const same = old.has(f.name) && fs.existsSync(file) && (man?.hashes?.[f.name] ? man.hashes[f.name] === f.hash && sha(fs.readFileSync(file)) === f.hash : sha(fs.readFileSync(file)) === f.hash)
        ;(same ? unchanged : changed).push(f.name)
    }
    const removed = [...old].filter((f) => !built.files.some((b) => b.name === f))
    return { changed, unchanged, removed }
}
const shipsRuntime = (dir: string) => (readManifest(dir)?.dependencies?.runtime?.length ?? 1) > 0

export async function diffMap(project: string | undefined, map: string, opts: { to?: number; files?: boolean }) {
    const p = openProject(project)
    const m = mapOf(p, map)
    if (!m.world) throw new FormaError("INVALID", "Map " + map + " is not connected to a Forma world (status " + (m.status ?? "legacy") + ")")
    const head = store.latestRevision(m.world.id) ?? 0
    const to = opts.to ?? head
    const from = m.world.revision
    const a = store.get(m.world.id, from),
        b = store.get(m.world.id, to)
    const da = new Map(assetDeps(a).map((d) => [d.id, d])),
        db = assetDeps(b)
    const assets = db.filter((d) => da.get(d.id)?.pinned !== d.pinned).map((d) => d.id + ": " + (da.get(d.id)?.pinned ?? "new") + " → " + d.pinned)
    const outdated = db.filter((d) => d.state === "outdated").map((d) => (d.name ?? d.id) + "@" + d.pinned + " → " + upgradeTo(d))
    const res: Record<string, unknown> = { map, world: m.world.id, from, to, head, ...worldDiff(a, b), ...(assets.length ? { assets: first(assets, 6) } : {}), ...(outdated.length ? { outdatedAssets: first(outdated, 6) } : {}) }
    if (opts.files !== false) {
        const dir = packDir(p, m)
        const fd = fileDiff(dir, await buildFor(p, m, b, shipsRuntime(dir)))
        res.files = { changed: fd.changed, skipped: fd.unchanged.length, removed: fd.removed }
    }
    return res
}

// ── Sync ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function withLock<T>(project: string, map: string, fn: () => Promise<T>): Promise<T> {
    const file = bridgeDir(project, map, "sync.lock")
    fs.mkdirSync(path.dirname(file), { recursive: true })
    try {
        fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: "wx" })
    } catch {
        const age = Date.now() - fs.statSync(file).mtimeMs
        if (age < 10 * 60_000) throw new FormaError("CONFLICT", "Another sync of " + project + "/" + map + " is running (" + file + ")")
        fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }))
    }
    return fn().finally(() => fs.rmSync(file, { force: true }))
}
const backupsDir = (project: string, map: string) => bridgeDir(project, map, "backups")
export function listBackups(project: string, map: string) {
    const dir = backupsDir(project, map)
    if (!fs.existsSync(dir)) return []
    return fs
        .readdirSync(dir)
        .filter((d) => readManifest(path.join(dir, d)))
        .sort()
        .map((id) => ({
            id,
            revision: readManifest(path.join(dir, id))?.world?.revision ?? null,
            // A backup of a pack that was changed outside Forma is kept for inspection but never chosen by default.
            valid: verifyPackDir(path.join(dir, id)).ok,
            at: fs.statSync(path.join(dir, id)).mtime.toISOString(),
        }))
}
function backup(p: Project, m: MapConfig, dir: string) {
    if (!readManifest(dir)) return undefined
    const rev = readManifest(dir)?.world?.revision ?? 0
    const id = new Date().toISOString().replace(/[:.]/g, "-") + "-r" + rev
    const to = path.join(backupsDir(p.entry.id, m.id), id)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.cpSync(dir, to, { recursive: true })
    for (const old of listBackups(p.entry.id, m.id).slice(0, -10)) fs.rmSync(path.join(backupsDir(p.entry.id, m.id), old.id), { recursive: true, force: true })
    return id
}
/**
 * Replace dir by tmp as one step: rename the old folder away, rename tmp in, delete the old one. If the folder rename
 * is refused (Windows: a process holds a handle in it), files are replaced one by one and restored on failure.
 */
function swapIn(dir: string, tmp: string, changed: string[], removed: string[]) {
    const old = dir + ".forma-old-" + process.pid
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(path.dirname(dir), { recursive: true })
        fs.renameSync(tmp, dir)
        return "rename"
    }
    try {
        fs.renameSync(dir, old)
    } catch {
        return swapFiles(dir, tmp, changed, removed)
    }
    try {
        fs.renameSync(tmp, dir)
    } catch (e) {
        fs.renameSync(old, dir)
        throw e
    }
    fs.rmSync(old, { recursive: true, force: true })
    return "rename"
}
function swapFiles(dir: string, tmp: string, changed: string[], removed: string[]) {
    const saved: [string, Buffer | null][] = []
    try {
        for (const f of [...changed.filter((x) => x !== "manifest.json"), "manifest.json"]) {
            const file = path.join(dir, f)
            saved.push([file, fs.existsSync(file) ? fs.readFileSync(file) : null])
            fs.mkdirSync(path.dirname(file), { recursive: true })
            fs.copyFileSync(path.join(tmp, f), file + ".forma-new")
            fs.renameSync(file + ".forma-new", file)
        }
        for (const f of removed) {
            const file = path.join(dir, f)
            if (fs.existsSync(file)) {
                saved.push([file, fs.readFileSync(file)])
                fs.rmSync(file)
            }
        }
    } catch (e) {
        for (const [file, data] of saved.reverse()) data ? fs.writeFileSync(file, data) : fs.rmSync(file, { force: true })
        throw e
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true })
    }
    return "files"
}
function writeTmp(dir: string, built: Built, unchanged: string[]) {
    const tmp = dir + ".forma-tmp-" + process.pid + "-" + Date.now()
    fs.mkdirSync(tmp, { recursive: true })
    try {
        for (const f of built.files) {
            const to = path.join(tmp, f.name)
            fs.mkdirSync(path.dirname(to), { recursive: true })
            if (unchanged.includes(f.name)) fs.copyFileSync(path.join(dir, f.name), to)
            else fs.writeFileSync(to, f.data)
        }
        const v = verifyPackDir(tmp)
        if (!v.ok) throw new FormaError("INVALID", "Export failed validation, game files unchanged: " + v.errors.slice(0, 4).join("; "))
    } catch (e) {
        fs.rmSync(tmp, { recursive: true, force: true })
        throw e
    }
    return tmp
}

export type SyncResult = { map: string; world: string; from?: number; revision: number; changed: number; skipped: number; removed: number; files?: (string | number)[]; backup?: string; swap?: string; errors: number; unchanged?: boolean; dryRun?: boolean; notes?: string[] }
/**
 * Export a world revision into the game and pin it. revision: a number or "head" (default). The pinned revision only
 * moves here, on request. force: overwrite a pack whose files were changed outside Forma.
 */
export async function syncMap(project: string | undefined, map: string, i: { revision?: number | "head"; force?: boolean; dryRun?: boolean; expectedPinned?: number }): Promise<SyncResult> {
    const p = openProject(project)
    const m = mapOf(p, map)
    if (!m.world) throw new FormaError("INVALID", "Map " + map + " is not connected to a Forma world. Migrate it first (docs/IMPORT.md).")
    const worldId = m.world.id
    const head = store.latestRevision(worldId)
    if (!head) throw new FormaError("NOT_FOUND", "Forma has no world " + worldId)
    const revision = i.revision === undefined || i.revision === "head" ? head : i.revision
    const pinned = m.world.revision
    if (i.expectedPinned !== undefined && i.expectedPinned !== pinned) throw new FormaError("CONFLICT", map + " is pinned to " + pinned + ", expected " + i.expectedPinned, { current: pinned })
    return withLock(p.entry.id, m.id, async () => {
        const dir = packDir(p, m)
        const man = readManifest(dir)
        if (man) {
            const mod = modifiedFiles(dir, man)
            if (mod.length && !i.force) throw new FormaError("CONFLICT", "Pack files changed outside Forma: " + first(mod, 4).join(", ") + ". Inspect them, then sync with force:true to replace.")
            if (man.world?.id && man.world.id !== worldId && !i.force) throw new FormaError("CONFLICT", dir + " holds world " + man.world.id + ", not " + worldId)
        }
        const built = await buildFor(p, m, store.get(worldId, revision), shipsRuntime(dir))
        const fd = fileDiff(dir, built)
        const base = { map: m.id, world: worldId, from: pinned, revision, changed: fd.changed.length, skipped: fd.unchanged.length, removed: fd.removed.length, errors: 0, ...(built.notes.length ? { notes: first(built.notes, 3) as string[] } : {}) }
        if (!fd.changed.length && !fd.removed.length && pinned === revision) return { ...base, unchanged: true }
        if (i.dryRun) return { ...base, files: first([...fd.changed, ...fd.removed.map((r) => "-" + r)]), dryRun: true }
        const tmp = writeTmp(dir, built, fd.unchanged)
        // Concurrency: the pin must still be what this sync started from.
        const now = JSON.parse(fs.readFileSync(p.configFile, "utf8")).maps.find((x: MapConfig) => x.id === m.id)?.world?.revision
        if (now !== pinned) {
            fs.rmSync(tmp, { recursive: true, force: true })
            throw new FormaError("CONFLICT", "forma.config.json changed during the sync (pin " + pinned + " → " + now + "). Nothing was written.")
        }
        const backupId = backup(p, m, dir)
        let swap: string
        try {
            swap = fd.changed.length || fd.removed.length ? swapIn(dir, tmp, fd.changed, fd.removed) : (fs.rmSync(tmp, { recursive: true, force: true }), "none")
            if (pinned !== revision) pinRevision(p, m.id, revision, pinned)
        } catch (e) {
            if (backupId && fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true })
            if (backupId) restoreFrom(path.join(backupsDir(p.entry.id, m.id), backupId), dir)
            throw e
        }
        appendLog(p.entry.id, { at: new Date().toISOString(), map: m.id, action: "sync", from: pinned, to: revision, changed: fd.changed, skipped: fd.unchanged.length, removed: fd.removed, backup: backupId })
        return { ...base, files: first([...fd.changed, ...fd.removed.map((r) => "-" + r)]), backup: backupId, swap }
    })
}
function restoreFrom(src: string, dir: string) {
    const tmp = dir + ".forma-tmp-restore-" + process.pid
    fs.rmSync(tmp, { recursive: true, force: true })
    fs.cpSync(src, tmp, { recursive: true })
    const man = readManifest(tmp)
    const cur = readManifest(dir)
    const removed = (cur?.files ?? []).filter((f) => !man?.files?.includes(f))
    return swapIn(dir, tmp, man?.files ?? [], removed)
}

/** Assets of the map's world whose pins are behind the approved (else newest) revision → new world revision. */
export function upgradeAssets(project: string | undefined, map: string, dryRun = false) {
    const p = openProject(project)
    const m = mapOf(p, map)
    if (!m.world) throw new FormaError("INVALID", "Map " + map + " is not connected to a Forma world")
    const head = store.latestRevision(m.world.id)!
    const w = store.get(m.world.id, head)
    const outdated = assetDeps(w).filter((d) => d.state === "outdated")
    if (!outdated.length) return { map, world: m.world.id, revision: head, upgraded: 0 }
    const to = new Map(outdated.map((d) => [d.id + "@" + d.pinned, upgradeTo(d)!]))
    const next = structuredClone(w) as World
    let n = 0
    for (const pr of next.props) {
        const k = pr.ref && pr.ref.asset + "@" + pr.ref.revision
        if (k && to.has(k)) {
            pr.ref!.revision = to.get(k)!
            n++
        }
    }
    if (dryRun) return { map, world: m.world.id, revision: head, upgraded: n, assets: first(outdated.map((d) => (d.name ?? d.id) + "@" + d.pinned + " → " + upgradeTo(d))), dryRun: true }
    const saved = store.save(next, head)
    return { map, world: m.world.id, revision: saved.revision, upgraded: n, assets: first(outdated.map((d) => (d.name ?? d.id) + "@" + d.pinned + " → " + upgradeTo(d))) }
}

export async function rollbackMap(project: string | undefined, map: string, i: { backup?: string }) {
    const p = openProject(project)
    const m = mapOf(p, map)
    if (!m.world) throw new FormaError("INVALID", "Map " + map + " is not connected to a Forma world")
    const all = listBackups(p.entry.id, m.id)
    const pick = i.backup ? all.find((b) => b.id === i.backup) : all.filter((b) => b.valid).at(-1)
    const skippedInvalid = i.backup ? [] : all.filter((b) => !b.valid && (!pick || b.id > pick.id)).map((b) => b.id)
    if (!pick) throw new FormaError("NOT_FOUND", "No backup " + (i.backup ?? "") + " for " + map + ". Backups: " + (all.map((b) => b.id).join(", ") || "none"))
    return withLock(p.entry.id, m.id, async () => {
        const src = path.join(backupsDir(p.entry.id, m.id), pick.id)
        const v = verifyPackDir(src)
        if (!v.ok) throw new FormaError("INVALID", "Backup " + pick.id + " is not valid: " + v.errors.slice(0, 3).join("; "))
        const dir = packDir(p, m)
        const pinned = m.world!.revision
        const current = backup(p, m, dir)
        restoreFrom(src, dir)
        const rev = readManifest(dir)?.world?.revision ?? pinned
        if (rev !== pinned) pinRevision(p, m.id, rev, pinned)
        appendLog(p.entry.id, { at: new Date().toISOString(), map: m.id, action: "rollback", from: pinned, to: rev, changed: [], skipped: 0, removed: [], backup: current })
        return { map: m.id, world: m.world!.id, from: pinned, revision: rev, restored: pick.id, backupOfCurrent: current, ...(skippedInvalid.length ? { skippedInvalid } : {}), errors: 0 }
    })
}

// ── Validation ───────────────────────────────────────────────────────────────────────────────────────────────────
export async function validateMap(p: Project, m: MapConfig, reexport = false) {
    if (!m.world) return { map: m.id, status: m.status ?? "legacy", ok: true, skipped: true }
    const dir = packDir(p, m)
    const errors: string[] = [],
        warnings: string[] = []
    const man = readManifest(dir)
    if (!man) return { map: m.id, ok: false, errors: ["No pack in " + dir] }
    const v = verifyPackDir(dir)
    errors.push(...(v.errors as string[]))
    warnings.push(...v.warnings)
    if (man.world?.revision !== m.world.revision) errors.push("Pack holds " + man.world?.id + "@" + man.world?.revision + ", forma.config.json pins " + m.world.revision + " → game_sync")
    if (man.target && (man.target.project !== p.entry.id || man.target.map !== m.id)) errors.push("manifest.target is " + man.target.project + "/" + man.target.map)
    const versions = p.config.runtime?.supportedPackVersions
    if (versions && !versions.includes(man.version ?? 1)) errors.push("Pack version " + man.version + " not in supportedPackVersions " + versions.join(","))
    // Runtime exception targets must exist in the export (prop:<id>, marker:<id>).
    const world = JSON.parse(fs.readFileSync(path.join(dir, "world.json"), "utf8")) as World
    for (const e of p.config.runtimeExceptions ?? []) {
        if (e.map !== m.id || !e.target) continue
        const [kind, id] = e.target.split(":")
        const ok = kind === "prop" ? world.props.some((x) => x.id === id) : kind === "marker" ? world.markers.some((x) => x.id === id) : true
        if (!ok) errors.push("Runtime exception " + e.id + ": " + e.target + " is not in the export")
    }
    let reexported: string | undefined
    if (reexport && !errors.length) {
        const fd = fileDiff(dir, await buildFor(p, m, store.get(m.world.id, m.world.revision), shipsRuntime(dir)))
        reexported = fd.changed.length || fd.removed.length ? "differs: " + first([...fd.changed, ...fd.removed]).join(", ") : "byte-identical"
        if (fd.changed.length || fd.removed.length) errors.push("Re-export of " + m.world.id + "@" + m.world.revision + " " + reexported)
    }
    return { map: m.id, world: m.world.id + "@" + m.world.revision, ok: !errors.length, errors: first(errors, 10), warnings: warnings.length, ...(reexported ? { reexport: reexported } : {}) }
}

// ── Live export (development preview, never the pinned pack) ─────────────────────────────────────────────────────
/** The head revision with every library ref at its newest revision, in memory only (nothing is saved). */
export function liveWorld(worldId: string) {
    const head = store.latestRevision(worldId)
    if (!head) throw new FormaError("NOT_FOUND", "Forma has no world " + worldId)
    const w = structuredClone(store.get(worldId, head)) as World
    const latest = new Map<string, number>()
    for (const e of libraryList()) latest.set(e.id, Math.max(latest.get(e.id) ?? 0, e.revision))
    for (const pr of w.props) if (pr.ref && latest.has(pr.ref.asset)) pr.ref.revision = latest.get(pr.ref.asset)
    const signature = head + ":" + [...new Set(w.props.flatMap((x) => (x.ref ? [x.ref.asset + "@" + x.ref.revision] : [])))].sort().join(",")
    return { world: w, head, signature: sha(Buffer.from(signature)).slice(0, 16) }
}
/** Write the live pack of a map (output/live/<project>/<map>/), only files whose bytes changed. */
export async function liveExport(p: Project, m: MapConfig) {
    if (!m.world) throw new FormaError("INVALID", "Map " + m.id + " has no Forma world")
    const { world, head, signature } = liveWorld(m.world.id)
    const dir = liveDir(p.entry.id, m.id)
    const built = await buildFor(p, m, world, false)
    const fd = fileDiff(dir, built)
    fs.mkdirSync(dir, { recursive: true })
    for (const f of built.files) {
        if (!fd.changed.includes(f.name)) continue
        fs.mkdirSync(path.dirname(path.join(dir, f.name)), { recursive: true })
        fs.writeFileSync(path.join(dir, f.name) + ".tmp", f.data)
        fs.renameSync(path.join(dir, f.name) + ".tmp", path.join(dir, f.name))
    }
    for (const f of fd.removed) fs.rmSync(path.join(dir, f), { force: true })
    // ahead: the live state differs from the committed pack, so a game page that just opened should load it.
    const ahead = fileDiff(packDir(p, m), built).changed.some((f) => f !== "manifest.json")
    return { map: m.id, revision: head, signature, changed: fd.changed, skipped: fd.unchanged.length, ahead }
}
