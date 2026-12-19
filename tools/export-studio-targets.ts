import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fixture, makeWorld, exportWorld } from "./studio-targets"

const root = fs.mkdtempSync(path.join(os.tmpdir(), "forma-targets-"))
process.env.FORMA_WORLDS = path.join(root, "worlds")
try {
    const { a } = fixture(root)
    await makeWorld(a)
    console.log(await exportWorld(a, "output/studio-targets"))
} finally {
    fs.rmSync(root, { recursive: true, force: true })
}
