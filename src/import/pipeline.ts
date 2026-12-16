/**
 * Node side of the Three.js map importer: loads captures (data files only), runs matching and conversion, stores
 * import reports and mapping decisions next to the worlds:
 *
 *   worlds/imports/<worldId>/<importId>.json     import report (immutable, one per import or reimport)
 *   worlds/imports/mappings/<source>.json         manual asset mapping decisions per source (file -> id@rev|skip)
 */
import fs from "node:fs"
import path from "node:path"
import { FormaError } from "../core/errors"
import { list as libraryList } from "../../library"
import { worldsDir } from "../worlds/store"
import type { World } from "../worlds/schema"
import { parseCapture, captureHash, sourceKey, type Capture } from "./capture"
import { matchAssets, type AssetMatch, type MappingOverrides } from "./match"
import { convertCapture, type ImportReport } from "./convert"
import { stampHashes } from "./reimport"

const importsDir = () => path.join(worldsDir(), "imports")
const safe = (s: string) => s.replace(/[^A-Za-z0-9_.-]+/g, "_").slice(0, 120)

export function loadCapture(input: unknown): Capture {
    if (typeof input === "string") {
        const file = path.resolve(input)
        if (!/\.json$/i.test(file)) throw new FormaError("INVALID", "Capture must be a .json file (forma.capture)")
        if (!fs.existsSync(file)) throw new FormaError("NOT_FOUND", "Capture file " + input + " not found. Create it with npm run capture.")
        return parseCapture(JSON.parse(fs.readFileSync(file, "utf8")))
    }
    return parseCapture(input)
}
export function readMappings(source: string): MappingOverrides {
    const f = path.join(importsDir(), "mappings", safe(source) + ".json")
    try {
        return JSON.parse(fs.readFileSync(f, "utf8")).overrides ?? {}
    } catch {
        return {}
    }
}
export function writeMappings(source: string, overrides: MappingOverrides) {
    const dir = path.join(importsDir(), "mappings")
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, safe(source) + ".json"), JSON.stringify({ format: "forma.import.mapping", source, overrides }, null, 1))
}
export async function prepare(cap: Capture, mapping?: MappingOverrides): Promise<{ matches: AssetMatch[]; hash: string; overrides: MappingOverrides }> {
    const overrides = { ...readMappings(sourceKey(cap)), ...(mapping ?? {}) }
    const matches = await matchAssets(cap, { entries: libraryList(), overrides })
    return { matches, hash: await captureHash(cap), overrides }
}
export function newImportId() {
    return "imp_" + new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14) + "_" + Math.random().toString(36).slice(2, 6)
}
export async function convert(cap: Capture, opts: { id: string; name: string; mapping?: MappingOverrides; base?: World }) {
    const { matches, hash } = await prepare(cap, opts.mapping)
    const importId = newImportId()
    const r = convertCapture(cap, matches, { id: opts.id, name: opts.name, importId, at: new Date().toISOString(), captureHash: hash, base: opts.base })
    stampHashes(r.world)
    return { ...r, matches, importId, hash }
}
export function saveReport(worldId: string, report: ImportReport) {
    const dir = path.join(importsDir(), safe(worldId))
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, report.importId + ".json")
    fs.writeFileSync(file, JSON.stringify(report), { flag: "wx" })
    return file.replaceAll("\\", "/")
}
export function listReports(worldId: string): ImportReport[] {
    const dir = path.join(importsDir(), safe(worldId))
    if (!fs.existsSync(dir)) return []
    return fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".json"))
        .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as ImportReport)
        .sort((a, b) => a.at.localeCompare(b.at))
}
export function readReport(worldId: string, importId?: string): ImportReport {
    const all = listReports(worldId)
    const r = importId ? all.find((x) => x.importId === importId) : all.at(-1)
    if (!r) throw new FormaError("NOT_FOUND", "No import report" + (importId ? " " + importId : "") + " for world " + worldId)
    return r
}
