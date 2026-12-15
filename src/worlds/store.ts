/**
 * Node-side world store. Every save writes a new immutable revision file <id>.<revision>.json (flag "wx"), like the
 * asset library. Callers pass the revision they edited; a mismatch throws CONFLICT and nothing is written.
 * FORMA_WORLDS redirects the folder (tests use an isolated temp folder).
 */
import fs from "node:fs"
import path from "node:path"
import { FormaError } from "../core/errors"
import { parseWorld, sid, type World } from "./schema"

export const worldsDir = () => process.env.FORMA_WORLDS ?? "worlds"
const FILE = /^([A-Za-z0-9_-]{1,64})\.(\d+)\.json$/

export type WorldSummary = { id: string; name: string; revision: number; revisions: number[]; savedAt?: string; buildings: number; rooms: number; props: number }

function files() {
    const dir = worldsDir()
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
const cache = new Map<string, { stamp: string; world: World }>()
function read(file: string): World {
    const st = fs.statSync(file),
        stamp = st.mtimeMs + ":" + st.size
    const hit = cache.get(file)
    if (hit?.stamp === stamp) return structuredClone(hit.world)
    const world = parseWorld(JSON.parse(fs.readFileSync(file, "utf8")))
    cache.set(file, { stamp, world })
    return structuredClone(world)
}
/** Load a world. Without revision the latest one. */
export function get(id: string, revision?: number): World {
    sid.parse(id)
    const rev = revision ?? latestRevision(id)
    const file = path.join(worldsDir(), id + "." + rev + ".json")
    if (!rev || !fs.existsSync(file)) throw new FormaError("NOT_FOUND", revision ? "World " + id + " has no revision " + revision : "Unknown world " + id)
    return read(file)
}
export function list(): WorldSummary[] {
    const byId = new Map<string, number[]>()
    for (const f of files()) byId.set(f.id, [...(byId.get(f.id) ?? []), f.revision])
    return [...byId.entries()]
        .map(([id, revs]) => {
            revs.sort((a, b) => a - b)
            const latest = revs.at(-1)!
            const file = path.join(worldsDir(), id + "." + latest + ".json")
            try {
                const s = read(file)
                return {
                    id,
                    name: s.name,
                    revision: latest,
                    revisions: revs,
                    savedAt: fs.statSync(file).mtime.toISOString(),
                    buildings: s.buildings.length,
                    rooms: s.rooms.length,
                    props: s.props.length,
                }
            } catch {
                return { id, name: id + " (unreadable)", revision: latest, revisions: revs, buildings: 0, rooms: 0, props: 0 }
            }
        })
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}
/**
 * Save a new revision. expectedRevision is the revision the edit is based on (0 for a new world).
 * dryRun validates and checks the conflict without writing.
 */
export function save(input: unknown, expectedRevision: number, dryRun = false): World {
    const world = parseWorld(input)
    const current = latestRevision(world.id)
    if (current !== expectedRevision)
        throw new FormaError("CONFLICT", "World " + world.id + " changed: latest revision is " + current + ", edit is based on " + expectedRevision + ".", {
            current,
        })
    const next: World = { ...world, revision: current + 1 }
    if (dryRun) return next
    const dir = worldsDir()
    fs.mkdirSync(dir, { recursive: true })
    try {
        fs.writeFileSync(path.join(dir, world.id + "." + next.revision + ".json"), JSON.stringify(next, null, 1), { flag: "wx" })
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "EEXIST")
            throw new FormaError("CONFLICT", "World " + world.id + " revision " + next.revision + " was written concurrently.", { current: next.revision })
        throw e
    }
    return next
}
