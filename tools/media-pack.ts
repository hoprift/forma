import fs from "node:fs"
import path from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { exportPack, savePack, verifyPack, readPack } from "../src/library/media-packs"
const [op, key, dir, arg, source] = process.argv.slice(2)
// Windows sync and indexing services can briefly hold newly copied files.
async function rename(from: string, to: string) {
    for (let i = 0; ; i++) {
        try {
            fs.renameSync(from, to)
            return
        } catch (e) {
            if (i >= 8 || !["EPERM", "EBUSY", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e
            await delay(100 * (i + 1))
        }
    }
}
if (op === "save") {
    const data = savePack(key, Number(arg), source, dir)
    console.log(data.key, Object.keys(data.files).length)
} else if (op === "check") {
    console.log(verifyPack(key, dir).key, "verified")
} else if (op === "sync") {
    if (!arg || !["forma-media", "forma-motion"].includes(path.basename(dir)))
        throw Error("Specify a forma-media or forma-motion folder and expected pin (or new)")
    const present = fs.existsSync(dir)
    if (present) {
        if (readPack(arg, dir).key.split("@")[0] !== key.split("@")[0]) throw Error("Wrong game")
        verifyPack(arg, dir)
    } else if (arg !== "new") throw Error("Missing previous export")
    const stage = fs.mkdtempSync(path.join(path.dirname(dir), ".media-sync-"))
    const next = path.join(stage, "next"),
        previous = path.join(stage, "previous")
    exportPack(key, next)
    if (present) await rename(dir, previous)
    try {
        await rename(next, dir)
    } catch (e) {
        if (present) await rename(previous, dir)
        throw e
    }
    if (present) {
        if (fs.realpathSync(previous) !== path.join(fs.realpathSync(stage), "previous")) throw Error("Unexpected backup path")
        verifyPack(arg, previous)
        fs.rmSync(previous, { recursive: true, maxRetries: 4 })
    }
    fs.rmdirSync(stage)
    console.log(key, dir)
} else throw Error("media-pack save ID DIR BASE SOURCE | check KEY [DIR] | sync KEY DIR PRIOR_KEY")
