/**
 * Node-side store for immutable JSON revisions, shared by scenes and worlds. Every save writes a new file
 * <id>.<revision>.json (flag "wx"), like the asset library. Callers pass the revision they edited; a mismatch throws
 * CONFLICT and nothing is written.
 */
import fs from "node:fs"
import path from "node:path"
import { FormaError } from "./errors"

const FILE = /^([A-Za-z0-9_-]{1,64})\.(\d+)\.json$/

export type RevisionSummary<Counts> = { id: string; name: string; revision: number; revisions: number[]; savedAt?: string } & Counts

export function revisionStore<Doc extends { id: string; name: string; revision: number }, Counts extends Record<string, number>>(o: {
    /** Used in error messages, e.g. "World". */
    label: string
    dir: () => string
    /** Throws for an invalid ID. */
    checkId: (id: string) => unknown
    parse: (input: unknown) => Doc
    /** JSON indentation of written files. */
    indent: number
    counts: (doc?: Doc) => Counts
}) {
    const fileOf = (id: string, revision: number) => path.join(o.dir(), id + "." + revision + ".json")
    function files() {
        const dir = o.dir()
        if (!fs.existsSync(dir)) return []
        return fs
            .readdirSync(dir)
            .map((f) => FILE.exec(f))
            .filter((m): m is RegExpExecArray => !!m)
            .map((m) => ({ id: m[1], revision: Number(m[2]) }))
    }
    function revisions(id: string) {
        o.checkId(id)
        return files()
            .filter((f) => f.id === id)
            .map((f) => f.revision)
            .sort((a, b) => a - b)
    }
    const latestRevision = (id: string) => revisions(id).at(-1) ?? 0

    const cache = new Map<string, { stamp: string; doc: Doc }>()
    function read(file: string): Doc {
        const st = fs.statSync(file),
            stamp = st.mtimeMs + ":" + st.size
        const hit = cache.get(file)
        if (hit?.stamp === stamp) return structuredClone(hit.doc)
        const doc = o.parse(JSON.parse(fs.readFileSync(file, "utf8")))
        cache.set(file, { stamp, doc })
        return structuredClone(doc)
    }
    /** Load a document. Without revision the latest one. */
    function get(id: string, revision?: number): Doc {
        o.checkId(id)
        const rev = revision ?? latestRevision(id)
        const file = fileOf(id, rev)
        if (!rev || !fs.existsSync(file))
            throw new FormaError("NOT_FOUND", revision ? o.label + " " + id + " has no revision " + revision : "Unknown " + o.label.toLowerCase() + " " + id)
        return read(file)
    }
    function list(): RevisionSummary<Counts>[] {
        const byId = new Map<string, number[]>()
        for (const f of files()) byId.set(f.id, [...(byId.get(f.id) ?? []), f.revision])
        return [...byId.entries()]
            .map(([id, revs]) => {
                revs.sort((a, b) => a - b)
                const latest = revs.at(-1)!
                const file = fileOf(id, latest)
                try {
                    const doc = read(file)
                    return { id, name: doc.name, revision: latest, revisions: revs, savedAt: fs.statSync(file).mtime.toISOString(), ...o.counts(doc) }
                } catch {
                    return { id, name: id + " (unreadable)", revision: latest, revisions: revs, ...o.counts() }
                }
            })
            .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    }
    /**
     * Save a new revision. expectedRevision is the revision the edit is based on (0 for a new document).
     * dryRun validates and checks the conflict without writing.
     */
    function save(input: unknown, expectedRevision: number, dryRun = false): Doc {
        const doc = o.parse(input)
        const current = latestRevision(doc.id)
        if (current !== expectedRevision)
            throw new FormaError("CONFLICT", o.label + " " + doc.id + " changed: latest revision is " + current + ", edit is based on " + expectedRevision + ".", {
                current,
            })
        const next: Doc = { ...doc, revision: current + 1 }
        if (dryRun) return next
        fs.mkdirSync(o.dir(), { recursive: true })
        try {
            fs.writeFileSync(fileOf(doc.id, next.revision), JSON.stringify(next, null, o.indent), { flag: "wx" })
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code === "EEXIST")
                throw new FormaError("CONFLICT", o.label + " " + doc.id + " revision " + next.revision + " was written concurrently.", { current: next.revision })
            throw e
        }
        return next
    }
    return { revisions, latestRevision, get, list, save }
}
