import fs from "node:fs"
import path from "node:path"
import { createHash } from "node:crypto"
import { z } from "zod"
import { libraryDir } from "../../library"
import { FormaError } from "../core/errors"

// Trusted, reviewed ES modules. Forma copies them as bytes and never imports game code.
const root = () => path.join(libraryDir(), "media-packs")
const keySchema = z.string().regex(/^[a-z][a-z0-9-]{0,47}@[1-9]\d{0,8}$/)
const member = z.string().regex(/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(js|json|wav|flac|ogg)$/)
const schema = z.object({
    format: z.literal("forma.media-pack/1"),
    key: keySchema,
    source: z.string().min(1),
    files: z.record(member, z.string().regex(/^[a-f0-9]{64}$/)),
})
const packPath = (key: string) => path.join(root(), keySchema.parse(key))
export const packKeys = () =>
    fs.existsSync(root())
        ? fs
              .readdirSync(root())
              .filter((k) => keySchema.safeParse(k).success)
              .sort()
        : []
export const isSample = (name: string) => /\.(wav|flac|ogg)$/.test(name)
export function inventory(dir: string) {
    const files: Record<string, string> = {}
    for (const file of fs
        .readdirSync(dir, { recursive: true, encoding: "utf8" })
        .map((f) => f.replaceAll("\\", "/"))
        .sort()) {
        const full = path.join(dir, file),
            stat = fs.lstatSync(full)
        if (stat.isDirectory()) continue
        if (!stat.isFile()) throw Error("Non-regular file " + file)
        const name = file.replaceAll("\\", "/")
        if (name === "forma-pack.json") continue
        files[member.parse(name)] = createHash("sha256").update(fs.readFileSync(full)).digest("hex")
    }
    return files
}
export function readPack(key: string, dir = packPath(key)) {
    if (!fs.existsSync(path.join(dir, "forma-pack.json"))) throw new FormaError("NOT_FOUND", "Unknown pack " + key)
    const data = schema.parse(JSON.parse(fs.readFileSync(path.join(dir, "forma-pack.json"), "utf8")))
    if (data.key !== key) throw new FormaError("CONFLICT", "Wrong pack " + key)
    return data
}
export function verifyPack(key: string, dir = packPath(key)) {
    const expected = readPack(key),
        actual = inventory(dir)
    const local = readPack(key, dir)
    if (JSON.stringify(expected) !== JSON.stringify(local) || JSON.stringify(expected.files) !== JSON.stringify(actual))
        throw new FormaError("CONFLICT", "Changed media pack " + key)
    return expected
}
export function savePack(id: string, expectedRevision: number, source: string, dir: string) {
    const key = keySchema.parse(id + "@" + (expectedRevision + 1))
    const media = path.join(libraryDir(), "media")
    if (fs.existsSync(media) && fs.readdirSync(media).some((k) => k.startsWith(id + "@"))) throw new FormaError("CONFLICT", "Existing media ID")
    const latest = Math.max(
        0,
        ...packKeys()
            .filter((k) => k.startsWith(id + "@"))
            .map((k) => Number(k.split("@")[1]))
    )
    if (latest !== expectedRevision) throw new FormaError("CONFLICT", "Current pack revision " + latest)
    const data = schema.parse({ format: "forma.media-pack/1", key, source, files: inventory(dir) })
    if (!Object.keys(data.files).length) throw Error("Empty pack")
    fs.mkdirSync(root(), { recursive: true })
    const stage = fs.mkdtempSync(path.join(root(), ".draft-"))
    fs.cpSync(dir, stage, { recursive: true })
    fs.writeFileSync(path.join(stage, "forma-pack.json"), JSON.stringify(data, null, 2) + "\n")
    fs.renameSync(stage, packPath(key))
    return verifyPack(key)
}
export function exportPack(key: string, dir: string) {
    verifyPack(key)
    if (fs.existsSync(dir)) throw new FormaError("CONFLICT", "Destination exists")
    fs.cpSync(packPath(key), dir, { recursive: true, errorOnExist: true, force: false })
    return verifyPack(key, dir)
}
export function samplePath(key: string, name: string) {
    if (!isSample(name) || !Object.hasOwn(readPack(key).files, member.parse(name))) throw new FormaError("NOT_FOUND", "Unknown sample " + name)
    return path.join(packPath(key), name)
}
export function modulePath(key: string, name: string) {
    if (!name.endsWith(".js") || !Object.hasOwn(readPack(key).files, member.parse(name))) throw new FormaError("NOT_FOUND", "Unknown module " + name)
    return path.join(packPath(key), name)
}
export function moduleFunctions(key: string, name: string) {
    const code = fs.readFileSync(modulePath(key, name), "utf8")
    return Array.from(code.matchAll(/^export (?:async )?function (\w+)/gm), (m) => m[1])
}
// Standalone motion modules and simple local ES imports can travel independently.
// Vite globs, URL assets and game adapters require the complete original package layout.
export function moduleFiles(key: string, entry: string) {
    const found = new Set<string>()
    function collect(name: string): boolean {
        if (found.has(name)) return true
        found.add(name)
        const code = fs.readFileSync(modulePath(key, name), "utf8")
        if (/import\.meta|import\s*\(|['"]\.\.\//.test(code)) return false
        for (const [, dep] of code.matchAll(/['"]\.\/([^'"]+)['"]/g)) {
            if (!/^[\w-]+\.js$/.test(dep) || !collect(path.posix.join(path.posix.dirname(name), dep))) return false
        }
        return true
    }
    return collect(entry) ? [...found] : null
}
