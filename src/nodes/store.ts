/**
 * Generator storage. Versions are immutable files <library>/generators/<name>.<version>.json (written with wx).
 *
 *   builtin   graphs shipped in code (version 1, read-only; save a copy under another name)
 *   local     the project's library
 *   shared    read-only folders from FORMA_GENERATOR_PATH (path list, e.g. a shared drive or another project's
 *             library/generators), so generators can be versioned and used across projects
 */
import fs from "node:fs"
import path from "node:path"
import { libraryDir } from "../../library"
import { FormaError } from "../core/errors"
import { BUILTIN_GRAPHS } from "./builtins"
import { graphSchema, GRAPH_FORMAT, type Graph } from "./schema"
import { validate } from "./evaluate"

export type Source = "builtin" | "local" | "shared"
export type GraphInfo = { name: string; version: number; label?: string; category?: string; description?: string; tags?: string[]; params: number; nodes: number; source: Source; versions: number[] }

const FILE = /^([a-z][a-z0-9_]{1,31}(?:\.[a-z][a-z0-9_]{1,31})?)\.(\d+)\.json$/
export const generatorsDir = () => path.join(libraryDir(), "generators")
const sharedDirs = () =>
    (process.env.FORMA_GENERATOR_PATH ?? "")
        .split(path.delimiter)
        .map((s) => s.trim())
        .filter(Boolean)
const builtins = () => new Map(BUILTIN_GRAPHS.map((g) => [g.name, graphSchema.parse(g)]))

function scan(dir: string): Map<string, number[]> {
    const out = new Map<string, number[]>()
    let files: string[] = []
    try {
        files = fs.readdirSync(dir)
    } catch {
        return out
    }
    for (const f of files) {
        const m = FILE.exec(f)
        if (!m) continue
        out.set(m[1], [...(out.get(m[1]) ?? []), Number(m[2])].sort((a, b) => a - b))
    }
    return out
}
function readFile(file: string, source: Source): Graph {
    const g = graphSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")))
    return { ...g, source: g.source && source === "local" ? g.source : source === "shared" ? "shared:" + path.dirname(file) : (g.source ?? source) }
}
export function isBuiltin(name: string) {
    return builtins().has(name)
}

/** Every generator, newest version each: built-ins first, then local, then shared (local shadows shared). */
export function listGraphs(): GraphInfo[] {
    const out = new Map<string, GraphInfo>()
    const info = (g: Graph, source: Source, versions: number[]): GraphInfo => ({
        name: g.name,
        version: g.version,
        ...(g.label ? { label: g.label } : {}),
        ...(g.category ? { category: g.category } : {}),
        ...(g.description ? { description: g.description } : {}),
        ...(g.tags?.length ? { tags: g.tags } : {}),
        params: g.params.length,
        nodes: g.nodes.length,
        source,
        versions,
    })
    for (const g of builtins().values()) out.set(g.name, info(g, "builtin", [1]))
    const add = (dir: string, source: Source) => {
        for (const [name, versions] of scan(dir)) {
            if (out.has(name)) continue
            try {
                out.set(name, info(readFile(path.join(dir, name + "." + versions[versions.length - 1] + ".json"), source), source, versions))
            } catch {
                // A broken file never hides the others.
            }
        }
    }
    add(generatorsDir(), "local")
    for (const d of sharedDirs()) add(d, "shared")
    return [...out.values()]
}

/** A generator by name, newest version or the given one. */
export function readGraph(name: string, version?: number): Graph {
    const b = builtins().get(name)
    if (b) {
        if (version && version !== 1) throw new FormaError("NOT_FOUND", `Built-in generator ${name} has only version 1`)
        return b
    }
    for (const [dir, source] of [[generatorsDir(), "local"], ...sharedDirs().map((d) => [d, "shared"])] as [string, Source][]) {
        const versions = scan(dir).get(name)
        if (!versions) continue
        const v = version ?? versions[versions.length - 1]
        if (!versions.includes(v)) throw new FormaError("NOT_FOUND", `Generator ${name} has no version ${v}. Versions: ${versions.join(", ")}`)
        return readFile(path.join(dir, name + "." + v + ".json"), source)
    }
    const known = listGraphs()
        .map((g) => g.name)
        .join(", ")
    throw new FormaError("NOT_FOUND", `Unknown generator ${name}. Known: ${known}`)
}
/** Latest saved version of a local generator (0 if none). */
export function localVersion(name: string) {
    return scan(generatorsDir()).get(name)?.at(-1) ?? 0
}

/**
 * Save a new immutable version in the local library. expectedVersion guards against concurrent edits
 * (0 for a new generator). Built-in names are reserved: fork them under a new name (basedOn records the origin).
 */
export function saveGraph(input: unknown, expectedVersion?: number): Graph {
    const draft = graphSchema.parse({ ...(input as object), format: GRAPH_FORMAT, version: 0 })
    if (isBuiltin(draft.name)) throw new FormaError("CONFLICT", `${draft.name} is a built-in generator. Save it under a new name, e.g. my.${draft.name.split(".").pop()}`)
    const issues = validate(draft)
    if (issues.length) throw new FormaError("INVALID", "Graph has problems: " + issues.slice(0, 3).map((i) => (i.node ? i.node + ": " : "") + i.message).join("; "), { issues })
    const current = localVersion(draft.name)
    if (expectedVersion !== undefined && expectedVersion !== current)
        throw new FormaError("CONFLICT", `Generator ${draft.name} is at version ${current}, expected ${expectedVersion}`, { current })
    const next: Graph = { ...draft, version: current + 1, source: draft.source && draft.source !== "builtin" && !draft.source.startsWith("shared") ? draft.source : "local" }
    fs.mkdirSync(generatorsDir(), { recursive: true })
    fs.writeFileSync(path.join(generatorsDir(), next.name + "." + next.version + ".json"), JSON.stringify(next, null, 2), { flag: "wx" })
    return next
}
