import fs from "node:fs"
import { schema, entry, type Asset, type Entry } from "./catalog.ts"
import { z } from "zod"
/** Library folder. FORMA_LIBRARY redirects it, e.g. to an isolated copy for automated tests. */
export const libraryDir = () => process.env.FORMA_LIBRARY ?? "library"
// Parsed revision files, keyed by path. Revisions are immutable, mtime and size guard against external edits.
const cache = new Map<string, { stamp: string; entry: Entry }>()
export function list() {
    return readEntries()
}
/** Limit revision checks to one ID when saving or approving large imports. */
export function entriesForId(id: string) {
    return readEntries(id)
}
function readEntries(id?: string, dir = libraryDir()) {
    fs.mkdirSync(dir, { recursive: true })
    return listAt(dir, id)
}
/** Explicit libraries must exist. An unavailable directory is not an empty catalog. */
export function listAt(dir: string, id?: string) {
    return fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".json") && (id === undefined || f.startsWith(id + ".")))
        .map((f) => {
            const file = dir + "/" + f,
                st = fs.statSync(file),
                stamp = st.mtimeMs + ":" + st.size
            const hit = cache.get(file)
            if (hit?.stamp === stamp) return hit.entry
            const e = entry.parse(JSON.parse(fs.readFileSync(file, "utf8")))
            cache.set(file, { stamp, entry: e })
            return e
        })
        .sort((a, b) => b.revision - a.revision)
}
/** Modification time of a revision file. Revision files carry no timestamp of their own. */
export function revisionTime(id: string, revision: number) {
    try {
        return fs.statSync(libraryDir() + "/" + id + "." + revision + ".json").mtime.toISOString()
    } catch {
        return undefined
    }
}
export function save(asset: Asset, id = crypto.randomUUID() as string, base = 0, dir = libraryDir()) {
    const data = entry.parse({ id, asset: schema.parse(asset), revision: z.number().int().nonnegative().parse(base) + 1 })
    const prev = readEntries(id, dir).find((e) => e.id === id)
    if ((prev?.revision ?? 0) !== base) throw Error("Version conflict. Reload the library.")
    fs.writeFileSync(dir + "/" + id + "." + data.revision + ".json", JSON.stringify(data, null, 2), { flag: "wx" })
    return data
}
