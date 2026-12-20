/**
 * Game projects connected to Forma (Game Bridge). The registry (projects.json, FORMA_PROJECTS) only names projects
 * and where they live; everything about a project's maps is read from its own forma.config.json, the file its
 * compliance tools (forma:check, forma:validate) use too. Paths may be relative (to the Forma folder or the project)
 * and may use environment variables: "${RIPTIDE_HOME}", "${RIPTIDE_HOME:-../shooter}".
 *
 * Forma never executes game code here: it reads JSON and writes exported packs and the pinned revision.
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import { FormaError } from "../core/errors"

export const registryFile = () => process.env.FORMA_PROJECTS ?? "projects.json"
const pid = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "lowercase letters, digits and -")
const registrySchema = z.object({
    format: z.literal("forma.projects"),
    active: z.string().optional(),
    projects: z.array(z.object({ id: pid, name: z.string().max(80).optional(), path: z.string().min(1).max(400), env: z.string().max(64).optional() })),
})
export type Registry = z.infer<typeof registrySchema>
export type ProjectEntry = Registry["projects"][number]

/** "${VAR}" and "${VAR:-default}" from the environment. Unset without default → error naming the variable. */
export function expandPath(p: string, base = process.cwd()) {
    const out = p.replace(/\$\{(\w+)(?::-([^}]*))?\}/g, (_, name: string, def?: string) => {
        const v = process.env[name]
        if (v) return v
        if (def !== undefined) return def
        throw new FormaError("INVALID", "Environment variable " + name + " is not set (used in " + p + ")")
    })
    return path.resolve(base, out)
}

export function readRegistry(): Registry {
    const file = registryFile()
    if (!fs.existsSync(file)) return { format: "forma.projects", projects: [] }
    return registrySchema.parse(JSON.parse(fs.readFileSync(file, "utf8")))
}
function writeRegistry(r: Registry) {
    const file = registryFile()
    const tmp = file + ".tmp-" + process.pid
    fs.writeFileSync(tmp, JSON.stringify(registrySchema.parse(r), null, 2) + "\n")
    fs.renameSync(tmp, file)
}

export type MapConfig = {
    id: string
    name?: string
    status?: "legacy" | "migrated" | string
    world?: { id: string; revision: number }
    pack?: string
    kern?: boolean
    modules?: string[]
}
export type GameConfig = {
    format?: string
    projectId: string
    name?: string
    forma?: { minVersion?: string }
    runtime?: { packFormat?: string; supportedPackVersions?: number[] }
    directories?: { worlds?: string }
    dev?: { url?: string }
    maps: MapConfig[]
    runtimeExceptions?: { id: string; map?: string; target?: string }[]
}
export type Project = { entry: ProjectEntry; root: string; configFile: string; config: GameConfig }

/** Project root: entry.env overrides entry.path (a machine without the default layout sets one variable). */
export function projectRoot(e: ProjectEntry) {
    if (e.env && process.env[e.env]) return path.resolve(process.env[e.env]!)
    return expandPath(e.path)
}
export function openProject(id?: string): Project {
    const reg = readRegistry()
    const pick = id ?? reg.active ?? (reg.projects.length === 1 ? reg.projects[0].id : undefined)
    if (!pick) throw new FormaError("INVALID", "No project given and none active. Use game_list or game_register.")
    const entry = reg.projects.find((p) => p.id === pick)
    if (!entry) throw new FormaError("NOT_FOUND", "Unknown project " + pick + ". Registered: " + (reg.projects.map((p) => p.id).join(", ") || "none") + ". Use game_register.")
    const root = projectRoot(entry)
    const configFile = path.join(root, "forma.config.json")
    if (!fs.existsSync(configFile)) throw new FormaError("NOT_FOUND", "Project " + pick + ": no forma.config.json in " + root)
    const config = JSON.parse(fs.readFileSync(configFile, "utf8")) as GameConfig
    if (!Array.isArray(config.maps)) throw new FormaError("INVALID", configFile + " has no maps[]")
    return { entry, root, configFile, config }
}
export function mapOf(p: Project, map: string) {
    const m = p.config.maps.find((x) => x.id === map)
    if (!m) throw new FormaError("NOT_FOUND", "Project " + p.entry.id + " has no map " + map + ". Maps: " + p.config.maps.map((x) => x.id).join(", "))
    return m
}
/** Pack folder of a map inside the game project (maps[].pack, else directories.worlds/<map>). */
export function packDir(p: Project, m: MapConfig) {
    return path.resolve(p.root, m.pack ?? path.join(p.config.directories?.worlds ?? "public/worlds", m.id))
}

export function registerProject(i: { id: string; path: string; name?: string; env?: string; activate?: boolean }) {
    const reg = readRegistry()
    const entry: ProjectEntry = { id: pid.parse(i.id), path: i.path, ...(i.name ? { name: i.name } : {}), ...(i.env ? { env: i.env } : {}) }
    const root = projectRoot(entry)
    const cfg = path.join(root, "forma.config.json")
    if (!fs.existsSync(cfg)) throw new FormaError("NOT_FOUND", "No forma.config.json in " + root + ". Create it in the game project first (see docs/GAME-BRIDGE.md).")
    const config = JSON.parse(fs.readFileSync(cfg, "utf8")) as GameConfig
    if (config.projectId && config.projectId !== entry.id) throw new FormaError("INVALID", "forma.config.json says projectId " + config.projectId + ", not " + entry.id)
    const projects = reg.projects.filter((p) => p.id !== entry.id).concat(entry).sort((a, b) => a.id.localeCompare(b.id))
    writeRegistry({ ...reg, projects, active: i.activate || !reg.active ? entry.id : reg.active })
    return { id: entry.id, root: root.replaceAll("\\", "/"), maps: config.maps.length }
}
export function activateProject(id: string) {
    const reg = readRegistry()
    if (!reg.projects.some((p) => p.id === id)) throw new FormaError("NOT_FOUND", "Unknown project " + id)
    writeRegistry({ ...reg, active: id })
}

/**
 * Pin a map to a world revision in the game's forma.config.json. Only the one field changes; the file is replaced
 * atomically. expected guards against a concurrent change (another agent, a manual edit).
 */
export function pinRevision(p: Project, map: string, revision: number, expected: number | undefined) {
    const raw = fs.readFileSync(p.configFile, "utf8")
    const cfg = JSON.parse(raw) as GameConfig
    const m = cfg.maps.find((x) => x.id === map)
    if (!m?.world) throw new FormaError("INVALID", "Map " + map + " has no world {id, revision} in forma.config.json")
    if (expected !== undefined && m.world.revision !== expected) throw new FormaError("CONFLICT", "forma.config.json pins " + map + " to revision " + m.world.revision + ", expected " + expected + " (changed concurrently)", { current: m.world.revision })
    m.world.revision = revision
    const indent = /^\{\n( +)/.exec(raw)?.[1].length ?? 2
    const tmp = p.configFile + ".tmp-" + process.pid
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, indent) + "\n")
    fs.renameSync(tmp, p.configFile)
    p.config = cfg
}
