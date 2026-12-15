/**
 * Import mapping candidates from the library's Racing-*.md notes (tables "Modell | Quelle | ID | ...").
 *
 * Every candidate gets status "imported" and a confidence that only reflects what can be checked here:
 *   high    asset exists, the track follows from the source AND from the asset name and both agree,
 *           and the source file contains the variant key (needs the racing game folder, read-only)
 *   medium  asset exists and the track follows from one side only, or the source could not be checked
 *           (no racing folder, or a line range that may have shifted since the note was written)
 *   low     asset missing, tracks disagree, no track at all, or the source file is missing
 * Nothing is ever imported as verified. Existing mappings are never overwritten.
 */
import fs from "node:fs"
import path from "node:path"
import { libraryDir, list } from "../../library"
import { deriveTrack } from "../core/meta"
import { suggestAlias } from "../core/alias"
import { aliasIndex } from "../library/store"
import { mappingId, readMappings, type Mapping } from "./mappings"

/** Variant keys and file stems used by the racing game -> track names used in Forma metadata. */
const TRACK_TOKENS: Record<string, string> = {
    rio: "Rio",
    coast: "Coast",
    coast2: "Coast",
    alpine: "Alpine",
    mesa: "Mesa",
    port: "Port",
    dubai: "Dubai",
    sakura: "Sakura",
    lava: "Lava",
    hawaii: "Hawaii",
    savanna: "Safari",
    safari: "Safari",
    moon: "Moon",
    sole: "Monte Sole",
    santorini: "Santorini",
    vegas: "Vegas",
    jungle: "Jungle",
    atlantis: "Atlantis",
    pirate: "Pirate",
    factory: "Factory",
    medieval: "Medieval",
    leipzig: "Leipzig",
}
export const racingDir = () => process.env.FORMA_RACING_DIR ?? path.join("..", "racing")

export type SourceRef = { file: string; fn?: string; lines?: [number, number]; track?: string; tokens: string[] }
/** "breakables.js · rio / fruit", "districts/leipzig-centre.js · 418–432", "sole-streets.js · scooter". */
export function parseSource(raw: string): SourceRef | undefined {
    const [file, rest] = raw.split("·").map((s) => s.trim())
    if (!file || !/\.m?js$/.test(file)) return undefined
    const fn = rest || undefined
    const range = fn ? (/^(\d+)\s*[–-]\s*(\d+)/.exec(fn) ?? /^(\d+)\b/.exec(fn)) : null
    const lines = range ? ([Number(range[1]), Number(range[2] ?? range[1])] as [number, number]) : undefined
    const tokens = fn && !lines ? fn.split(/[\s/]+/).filter(Boolean) : []
    // Track from a variant key ("rio / fruit") or from the file stem ("districts/leipzig-park.js", "sole-streets.js").
    const stem = path
        .basename(file)
        .replace(/\.m?js$/, "")
        .split("-")[0]
    const track = (tokens.length > 1 ? TRACK_TOKENS[tokens[0]] : undefined) ?? TRACK_TOKENS[stem]
    return { file, fn, lines, track, tokens }
}

export type Candidate = Mapping & { exists: boolean }
type Row = { name: string; source: string; id: string; origin: string }
export function readRows(dir = libraryDir()): Row[] {
    const rows: Row[] = []
    const files = fs
        .readdirSync(dir)
        .filter((f) => /^Racing-.*\.md$/.test(f))
        .sort()
    for (const f of files) {
        let cols: string[] | undefined
        for (const line of fs.readFileSync(path.join(dir, f), "utf8").split(/\r?\n/)) {
            if (!line.startsWith("|")) {
                cols = undefined
                continue
            }
            const cells = line
                .split("|")
                .slice(1, -1)
                .map((c) => c.trim())
            if (cells.every((c) => /^:?-+:?$/.test(c))) continue
            if (!cols) {
                cols = cells.map((c) => c.toLowerCase())
                continue
            }
            const at = (name: string) => cells[cols!.indexOf(name)]
            const id = at("id")
            if (!id || !at("modell") || !at("quelle")) continue
            rows.push({ name: at("modell"), source: at("quelle"), id, origin: f })
        }
    }
    return rows
}

const fileCache = new Map<string, string | null>()
function sourceText(file: string) {
    if (!fileCache.has(file)) {
        try {
            fileCache.set(file, fs.readFileSync(path.join(racingDir(), file), "utf8"))
        } catch {
            fileCache.set(file, null)
        }
    }
    return fileCache.get(file)!
}

export function importCandidates() {
    fileCache.clear()
    const rows = readRows()
    const ids = new Set(list().map((e) => e.id))
    const aliases = new Map([...aliasIndex()].map(([a, id]) => [id, a]))
    const haveRacing = fs.existsSync(racingDir())
    const out: Candidate[] = []
    const problems: { origin: string; name: string; problem: string }[] = []
    for (const r of rows) {
        const src = parseSource(r.source)
        if (!src) {
            problems.push({ origin: r.origin, name: r.name, problem: "Unreadable source " + r.source })
            continue
        }
        const exists = ids.has(r.id)
        const nameTrack = deriveTrack(r.name)
        const notes: string[] = []
        let confidence: Mapping["confidence"] = "medium"
        if (!exists) {
            confidence = "low"
            notes.push("asset not in library")
        }
        if (src.track && nameTrack && src.track !== nameTrack) {
            confidence = "low"
            notes.push("track from source (" + src.track + ") differs from name (" + nameTrack + ")")
        }
        const track = src.track ?? nameTrack
        if (!track) {
            confidence = "low"
            notes.push("track unknown")
        }
        let sourceChecked = false
        if (haveRacing) {
            const text = sourceText(src.file)
            if (text === null) {
                confidence = "low"
                notes.push("source file not found in racing game")
            } else if (src.lines) {
                const n = text.split("\n").length
                if (src.lines[1] > n) {
                    confidence = "low"
                    notes.push("line range beyond end of file (" + n + " lines)")
                } else notes.push("line range not verifiable")
            } else if (src.tokens.length) {
                sourceChecked = src.tokens.every((t) => text.includes(t))
                if (!sourceChecked) notes.push("variant key not found in source")
            }
        } else notes.push("racing game folder not available, source unchecked")
        if (confidence === "medium" && exists && sourceChecked && src.track && nameTrack === src.track) confidence = "high"
        const key = suggestAlias(r.name)
        // Breakables are hit and destroyed by cars; that much follows from the source file alone.
        const classes: Mapping["classes"] = src.file === "breakables.js" ? ["interactive", "collision"] : []
        out.push({
            id: mappingId(key, track),
            key,
            sourceFile: src.file,
            ...(src.fn ? { sourceFunction: src.fn } : {}),
            ...(src.lines ? { sourceLines: src.lines } : {}),
            ...(track ? { track } : {}),
            ...(exists ? { asset: r.id } : {}),
            ...(exists && aliases.get(r.id) ? { alias: aliases.get(r.id) } : {}),
            classes,
            status: "imported",
            confidence,
            origin: r.origin,
            ...(notes.length ? { notes: notes.join("; ") } : {}),
            exists,
        })
    }
    // Same key on one track: a later note about the same asset (e.g. "Revision 2") adds its file to origin;
    // a different asset under the same key is a real conflict, the first row wins and the rest is reported.
    const seen = new Map<string, Candidate>()
    const unique = out.filter((c) => {
        const first = seen.get(c.id)
        if (!first) {
            seen.set(c.id, c)
            return true
        }
        if (first.asset && first.asset === c.asset) {
            if (c.origin && !first.origin?.split(", ").includes(c.origin)) first.origin = (first.origin ? first.origin + ", " : "") + c.origin
        } else problems.push({ origin: c.origin ?? "", name: c.key, problem: "key already used on track " + (c.track ?? "?") + " by another asset" })
        return false
    })
    const existing = new Set(readMappings().mappings.map((m) => m.id))
    return { rows: rows.length, candidates: unique, fresh: unique.filter((c) => !existing.has(c.id)), problems, racingFolder: haveRacing }
}
