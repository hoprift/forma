/**
 * Live Sync (local development only). Watched maps are re-exported to output/live/<project>/<map>/ whenever their
 * world gets a new revision or one of their library assets does (props at their newest revision, in memory only).
 * Games in dev mode subscribe to Server-Sent Events and reload the world from this folder, keeping camera, player and
 * game state. Pinned revisions and the committed packs are never touched by live sync.
 *
 * Served by the Studio dev server (vite.config.ts) and by `npm run live` (standalone). Both bind 127.0.0.1 only.
 *   GET /api/forma-live/events?project=<id>     text/event-stream: {type:"world", project, map, revision, changed[]}
 *   GET /api/forma-live/<project>/<map>/<file>  files of the live pack (CORS for the game's dev origin)
 *   GET /api/forma-live/status                  watched maps and the last export
 */
import fs from "node:fs"
import path from "node:path"
import type { IncomingMessage, ServerResponse } from "node:http"
import { bridgeDir, liveDir, liveExport, liveWorld } from "./bridge"
import { mapOf, openProject } from "./projects"

export type WatchEntry = { project: string; map: string; since: string }
const watchFile = () => bridgeDir("watch.json")
export function readWatch(): WatchEntry[] {
    try {
        return JSON.parse(fs.readFileSync(watchFile(), "utf8")).watch ?? []
    } catch {
        return []
    }
}
export function setWatch(project: string, map: string, on: boolean) {
    const p = openProject(project)
    const m = mapOf(p, map)
    if (on && !m.world) throw new Error("Map " + map + " has no Forma world to watch")
    const rest = readWatch().filter((w) => !(w.project === p.entry.id && w.map === m.id))
    const next = on ? [...rest, { project: p.entry.id, map: m.id, since: new Date().toISOString() }] : rest
    fs.mkdirSync(path.dirname(watchFile()), { recursive: true })
    fs.writeFileSync(watchFile(), JSON.stringify({ format: "forma.bridge.watch", watch: next }, null, 1))
    return next
}

type State = { signature?: string; revision?: number; at?: string; changed?: string[]; ahead?: boolean; error?: string }
const MIME: Record<string, string> = { ".json": "application/json", ".glb": "model/gltf-binary", ".bin": "application/octet-stream", ".png": "image/png", ".js": "text/javascript" }

/** One live hub per process: polling loop, SSE clients, HTTP handler. */
export function createLiveHub(opts: { interval?: number; log?: (s: string) => void } = {}) {
    const state = new Map<string, State>()
    const clients = new Set<{ res: ServerResponse; project?: string }>()
    const log = opts.log ?? (() => {})
    let running: Promise<void> | undefined
    const send = (project: string, data: unknown) => {
        for (const c of clients) if (!c.project || c.project === project) c.res.write("data: " + JSON.stringify(data) + "\n\n")
    }
    /** One polling pass; a call while a pass runs waits for that pass instead of starting a second one. */
    function tick(): Promise<void> {
        running ??= pass().finally(() => (running = undefined))
        return running
    }
    async function pass() {
        {
            for (const w of readWatch()) {
                const key = w.project + "/" + w.map
                const st = state.get(key) ?? {}
                try {
                    const p = openProject(w.project)
                    const m = mapOf(p, w.map)
                    const sig = liveWorld(m.world!.id).signature
                    if (sig === st.signature && fs.existsSync(path.join(liveDir(p.entry.id, m.id), "manifest.json"))) continue
                    const r = await liveExport(p, m)
                    state.set(key, { signature: r.signature, revision: r.revision, at: new Date().toISOString(), changed: r.changed, ahead: r.ahead })
                    if (st.signature || r.changed.length) send(w.project, { type: "world", project: w.project, map: w.map, revision: r.revision, signature: r.signature, changed: r.changed })
                    log("live " + key + " r" + r.revision + " " + r.changed.length + " files changed")
                } catch (e) {
                    state.set(key, { ...st, error: (e as Error).message })
                    log("live " + key + " failed: " + (e as Error).message)
                }
            }
        }
    }
    const timer = setInterval(tick, opts.interval ?? 1000)
    timer.unref?.()
    void tick()
    function cors(req: IncomingMessage, res: ServerResponse) {
        // Development only: any local origin (the game's dev server) may read.
        const origin = req.headers.origin
        if (origin && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin)) res.setHeader("Access-Control-Allow-Origin", origin)
    }
    /** Connect/Vite-style middleware. Returns true when handled. */
    function handle(req: IncomingMessage, res: ServerResponse): boolean {
        const url = new URL(req.url ?? "/", "http://local")
        if (!url.pathname.startsWith("/api/forma-live/")) return false
        cors(req, res)
        const rest = url.pathname.slice("/api/forma-live/".length)
        if (rest === "events") {
            res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" })
            const c = { res, project: url.searchParams.get("project") ?? undefined }
            clients.add(c)
            res.write("data: " + JSON.stringify({ type: "hello", watch: readWatch().filter((w) => !c.project || w.project === c.project) }) + "\n\n")
            // A page that opens after a change gets the live state at once (initial), not only on the next change.
            for (const w of readWatch()) {
                const st = state.get(w.project + "/" + w.map)
                if ((c.project && w.project !== c.project) || !st?.ahead || !st.signature) continue
                res.write("data: " + JSON.stringify({ type: "world", initial: true, project: w.project, map: w.map, revision: st.revision, signature: st.signature, changed: st.changed ?? [] }) + "\n\n")
            }
            req.on("close", () => clients.delete(c))
            return true
        }
        if (rest === "status") {
            res.writeHead(200, { "Content-Type": "application/json" })
            res.end(JSON.stringify({ watch: readWatch(), maps: Object.fromEntries(state), clients: clients.size }))
            return true
        }
        const parts = rest.split("/").map(decodeURIComponent)
        if (parts.length < 3 || parts.some((x) => !x || x === ".." || x.includes("\\"))) {
            res.writeHead(400).end()
            return true
        }
        const [project, map, ...file] = parts
        if (!readWatch().some((w) => w.project === project && w.map === map)) {
            res.writeHead(404).end("not watched")
            return true
        }
        const f = path.join(liveDir(project, map), ...file)
        if (!f.startsWith(path.resolve(liveDir(project, map))) && !path.resolve(f).startsWith(path.resolve(liveDir(project, map)))) {
            res.writeHead(400).end()
            return true
        }
        if (!fs.existsSync(f)) {
            res.writeHead(404).end()
            return true
        }
        res.writeHead(200, { "Content-Type": MIME[path.extname(f)] ?? "application/octet-stream", "Cache-Control": "no-store" })
        res.end(fs.readFileSync(f))
        return true
    }
    return { handle, tick, state, close: () => clearInterval(timer) }
}
