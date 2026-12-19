import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import { libraryDir } from "../../library"
import { FormaError } from "../core/errors"
import type { Op } from "./ops"
import { exportPack, isSample, packKeys, readPack, samplePath, verifyPack, modulePath, moduleFiles, moduleFunctions } from "../library/media-packs"

const id = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/)
const ref = z.string().regex(/^[a-z][a-z0-9-]{0,47}@[1-9]\d{0,8}$/)
const mediaRef = z.union([ref, z.string().regex(/^[a-z][a-z0-9-]{0,47}@[1-9]\d{0,8}\/(?:[\w-]+\/)*[\w-]+\.(wav|flac|ogg)$/)])
const dir = () => path.join(libraryDir(), "media")
const keys = () =>
    fs.existsSync(dir())
        ? fs
              .readdirSync(dir())
              .filter((f) => f.endsWith(".json"))
              .map((f) => f.slice(0, -5))
              .filter((k) => ref.safeParse(k).success)
              .sort()
        : []
const file = (key: string) => path.join(dir(), ref.parse(key) + ".json")
const angles = z.array(z.number().min(-180).max(180)).min(2).max(240)
const motion = z
    .object({
        duration: z.number().min(0.1).max(60),
        thigh: angles,
        shin: angles,
        arm: angles,
        forearm: angles,
        cues: z
            .array(z.object({ phase: z.number().min(0).lt(1), sound: mediaRef, side: z.enum(["left", "right"]) }))
            .max(32)
            .default([]),
    })
    .strict()
    .refine((m) => [m.arm, m.forearm, m.shin].every((a) => a.length === m.thigh.length), "Use equal sample counts")
const entry = z.discriminatedUnion("kind", [z.object({ kind: z.literal("motion"), motion }), z.object({ kind: z.literal("sound"), wav: z.string() })])
function read(key: string) {
    if (!fs.existsSync(file(key))) throw new FormaError("NOT_FOUND", "Unknown media " + key)
    return entry.parse(JSON.parse(fs.readFileSync(file(key), "utf8")))
}
const saveInput = z.object({
    id,
    expectedRevision: z.number().int().min(0).max(999999998),
    file: z.string().optional(),
    motion: z.record(z.string(), z.unknown()).optional(),
})
export function saveMedia(i: z.infer<typeof saveInput>) {
    if (packKeys().some((k) => k.startsWith(i.id + "@"))) throw new FormaError("CONFLICT", "ID belongs to a media pack")
    if ((i.file !== undefined) === (i.motion !== undefined)) throw new FormaError("INVALID", "Supply one WAV file or motion")
    const latest = Math.max(
        0,
        ...keys()
            .filter((k) => k.startsWith(i.id + "@"))
            .map((k) => Number(k.split("@")[1]))
    )
    if (latest !== i.expectedRevision) throw new FormaError("CONFLICT", "Current revision " + latest)
    let data: z.infer<typeof entry>
    if (i.file !== undefined) {
        if (fs.statSync(i.file).size > 16 * 1024 * 1024) throw new FormaError("INVALID", "Maximum 16 MiB")
        const wav = fs.readFileSync(i.file)
        if (
            wav.length < 45 ||
            wav.toString("latin1", 0, 4) !== "RIFF" ||
            wav.toString("latin1", 8, 12) !== "WAVE" ||
            wav.readUInt32LE(4) + 8 !== wav.length ||
            wav.indexOf("data", 12) < 0
        )
            throw new FormaError("INVALID", "Expected WAV")
        data = { kind: "sound", wav: wav.toString("base64") }
    } else {
        const m = motion.parse(i.motion)
        for (const c of m.cues) {
            if (c.sound.includes("/")) samplePath(...splitSample(c.sound))
            else if (read(c.sound).kind !== "sound") throw new FormaError("INVALID", "Expected sound " + c.sound)
        }
        data = { kind: "motion", motion: m }
    }
    if (latest && read(i.id + "@" + latest).kind !== data.kind) throw new FormaError("INVALID", "Cannot change media kind")
    const key = i.id + "@" + (latest + 1)
    fs.mkdirSync(dir(), { recursive: true })
    try {
        fs.writeFileSync(file(key), JSON.stringify(data) + "\n", { flag: "wx" })
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new FormaError("CONFLICT", "Revision exists")
        throw e
    }
    return { key, kind: data.kind }
}
function splitSample(key: string): [string, string] {
    const slash = key.indexOf("/")
    return [key.slice(0, slash), key.slice(slash + 1)]
}
function pack(refs: string[]) {
    const modules = new Set<string>()
    const available = new Set(packKeys())
    const packages = new Set<string>(),
        samples = new Set<string>(),
        checked = new Set<string>()
    const items = new Map<string, z.infer<typeof entry>>()
    function add(key: string) {
        if (available.has(key)) {
            packages.add(key)
            return
        }
        if (key.includes("/")) {
            const [parent, name] = splitSample(key)
            if (!checked.has(parent)) {
                verifyPack(parent)
                checked.add(parent)
            }
            if (name.endsWith(".js")) {
                const deps = moduleFiles(parent, name)
                if (!deps) packages.add(parent)
                else for (const file of deps) modules.add(parent + "/" + file)
                return
            }
            samplePath(parent, name)
            samples.add(key)
            return
        }
        if (items.has(key)) return
        const data = read(key)
        items.set(key, data)
        if (data.kind === "motion") for (const c of data.motion.cues) add(c.sound)
    }
    refs.forEach(add)
    const base = process.env.FORMA_OUTPUT ?? "output"
    fs.mkdirSync(base, { recursive: true })
    const folder = fs.mkdtempSync(path.join(base, "media-"))
    const manifest: Record<string, unknown> = {}
    for (const key of packages) {
        const info = exportPack(key, path.join(folder, key))
        for (const name of Object.keys(info.files).filter(isSample)) samples.add(key + "/" + name)
    }
    const separate: string[] = []
    for (const key of [...samples, ...modules]) {
        const [parent, name] = splitSample(key)
        if (!packages.has(parent)) {
            fs.mkdirSync(path.dirname(path.join(folder, key)), { recursive: true })
            separate.push(key)
            fs.copyFileSync(isSample(name) ? samplePath(parent, name) : modulePath(parent, name), path.join(folder, key))
        }
        if (isSample(name)) manifest[key] = key
    }
    for (const [key, d] of items) {
        if (d.kind === "motion") manifest[key] = d.motion
        else {
            const name = key.replace("@", "-v") + ".wav"
            fs.writeFileSync(path.join(folder, name), Buffer.from(d.wav, "base64"))
            manifest[key] = name
        }
    }
    fs.writeFileSync(path.join(folder, "media.json"), JSON.stringify(manifest))
    fs.copyFileSync(new URL("../../forma-media.js", import.meta.url), path.join(folder, "forma-media.js"))
    return { folder, refs: [...items.keys(), ...packages, ...separate] }
}
export const mediaOps: Record<string, Op> = {
    media_list: {
        description: "Find motions, sounds and game packs. A query also searches pack members.",
        input: z.object({ query: z.string().optional() }),
        mcp: true,
        browser: true,
        run: ({ query = "" }: { query?: string }) => {
            const rows = keys()
                .filter((k) => k.includes(query))
                .map((k) => [k, read(k).kind])
            for (const key of packKeys()) {
                if (key.includes(query)) rows.push([key, "pack"])
                if (query)
                    for (const name of Object.keys(readPack(key).files)) {
                        const full = key + "/" + name
                        const matches = name.endsWith(".js") ? moduleFunctions(key, name).filter((n) => n.toLowerCase().includes(query.toLowerCase())) : []
                        if (full.toLowerCase().includes(query.toLowerCase()) || matches.length)
                            rows.push([full, isSample(name) ? "sound" : name.endsWith(".js") ? "module" : "pack-file", ...matches])
                    }
            }
            return rows
        },
    },
    media_save: {
        description: "Add WAV file or humanoid motion. expectedRevision 0 for new. See docs/MEDIA.md.",
        input: saveInput,
        mcp: true,
        run: saveMedia,
    },
    media_export: {
        description: "Export pinned motions, sounds or game packs with dependencies. Use the parent pack for pack-file entries.",
        input: z.object({
            refs: z
                .array(z.union([mediaRef, z.string().regex(/^[a-z][a-z0-9-]{0,47}@[1-9]\d{0,8}\/(?:[\w-]+\/)*[\w-]+\.js$/)]))
                .min(1)
                .max(128),
        }),
        mcp: true,
        browser: true,
        run: ({ refs }: { refs: string[] }) => pack(refs),
    },
}
