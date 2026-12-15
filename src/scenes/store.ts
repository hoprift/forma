/**
 * Node-side scene store. Every save writes a new immutable revision file <id>.<revision>.json (flag "wx"), like the
 * asset library. Callers pass the revision they edited; a mismatch throws CONFLICT and nothing is written.
 * FORMA_SCENES redirects the folder (tests use an isolated temp folder).
 */
import fs from "node:fs"
import path from "node:path"
import { FormaError } from "../core/errors"
import { parseScene, sid, type Scene } from "./schema"

export const scenesDir = () => process.env.FORMA_SCENES ?? "scenes"
const FILE = /^([A-Za-z0-9_-]{1,64})\.(\d+)\.json$/

export type SceneSummary = { id: string; name: string; revision: number; revisions: number[]; savedAt?: string; instances: number; rules: number }

function files() {
    const dir = scenesDir()
    if (!fs.existsSync(dir)) return []
    return fs
        .readdirSync(dir)
        .map((f) => FILE.exec(f))
        .filter((m): m is RegExpExecArray => !!m)
        .map((m) => ({ id: m[1], revision: Number(m[2]), file: path.join(dir, m[0]) }))
}
export function revisions(id: string) {
    sid.parse(id)
    return files()
        .filter((f) => f.id === id)
        .map((f) => f.revision)
        .sort((a, b) => a - b)
}
export function latestRevision(id: string) {
    return revisions(id).at(-1) ?? 0
}
const cache = new Map<string, { stamp: string; scene: Scene }>()
function read(file: string): Scene {
    const st = fs.statSync(file),
        stamp = st.mtimeMs + ":" + st.size
    const hit = cache.get(file)
    if (hit?.stamp === stamp) return structuredClone(hit.scene)
    const scene = parseScene(JSON.parse(fs.readFileSync(file, "utf8")))
    cache.set(file, { stamp, scene })
    return structuredClone(scene)
}
/** Load a scene. Without revision the latest one. */
export function get(id: string, revision?: number): Scene {
    sid.parse(id)
    const rev = revision ?? latestRevision(id)
    const file = path.join(scenesDir(), id + "." + rev + ".json")
    if (!rev || !fs.existsSync(file)) throw new FormaError("NOT_FOUND", revision ? "Scene " + id + " has no revision " + revision : "Unknown scene " + id)
    return read(file)
}
export function list(): SceneSummary[] {
    const byId = new Map<string, number[]>()
    for (const f of files()) byId.set(f.id, [...(byId.get(f.id) ?? []), f.revision])
    return [...byId.entries()]
        .map(([id, revs]) => {
            revs.sort((a, b) => a - b)
            const latest = revs.at(-1)!
            const file = path.join(scenesDir(), id + "." + latest + ".json")
            try {
                const s = read(file)
                return {
                    id,
                    name: s.name,
                    revision: latest,
                    revisions: revs,
                    savedAt: fs.statSync(file).mtime.toISOString(),
                    instances: s.instances.length,
                    rules: s.paths.length + s.scatters.length,
                }
            } catch {
                return { id, name: id + " (unreadable)", revision: latest, revisions: revs, instances: 0, rules: 0 }
            }
        })
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}
/**
 * Save a new revision. expectedRevision is the revision the edit is based on (0 for a new scene).
 * dryRun validates and checks the conflict without writing.
 */
export function save(input: unknown, expectedRevision: number, dryRun = false): Scene {
    const scene = parseScene(input)
    const current = latestRevision(scene.id)
    if (current !== expectedRevision)
        throw new FormaError("CONFLICT", "Scene " + scene.id + " changed: latest revision is " + current + ", edit is based on " + expectedRevision + ".", {
            current,
        })
    const next: Scene = { ...scene, revision: current + 1 }
    if (dryRun) return next
    const dir = scenesDir()
    fs.mkdirSync(dir, { recursive: true })
    try {
        fs.writeFileSync(path.join(dir, scene.id + "." + next.revision + ".json"), JSON.stringify(next, null, 2), { flag: "wx" })
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "EEXIST")
            throw new FormaError("CONFLICT", "Scene " + scene.id + " revision " + next.revision + " was written concurrently.", { current: next.revision })
        throw e
    }
    return next
}
