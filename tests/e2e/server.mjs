/**
 * Starts an isolated Forma dev server for browser tests: the library is copied into a temp folder
 * (FORMA_LIBRARY), scenes and outputs go there too, so production library files are never modified.
 * Set FORMA_CHECK_URL to test against an already running server instead (it must use a test library).
 */
import { spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
export async function startServer(port = 5191, prepare, { emptyLibrary = false } = {}) {
    if (process.env.FORMA_CHECK_URL) return { url: process.env.FORMA_CHECK_URL.replace(/\/$/, ""), dir: undefined, close: async () => {} }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-e2e-"))
    if (emptyLibrary) fs.mkdirSync(path.join(dir, "library"))
    else fs.cpSync(path.join(root, "library"), path.join(dir, "library"), { recursive: true })
    if (prepare) prepare(path.join(dir, "library"))
    const env = { ...process.env, FORMA_LIBRARY: path.join(dir, "library"), FORMA_WORLDS: path.join(dir,"worlds"), FORMA_SCENES: path.join(dir, "scenes"), FORMA_OUTPUT: path.join(dir, "output") }
    const vite = path.join(root, "node_modules", "vite", "bin", "vite.js")
    const child = spawn(process.execPath, [vite, "--port", String(port), "--strictPort", "--host", "127.0.0.1", "--bypass-lock"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] })
    let log = ""
    child.stdout.on("data", (d) => (log += d))
    child.stderr.on("data", (d) => (log += d))
    const url = "http://127.0.0.1:" + port
    const until = Date.now() + 90000
    let last = ""
    for (;;) {
        if (child.exitCode !== null) throw new Error("Dev server exited:\n" + log)
        try {
            const r = await fetch(url + "/api/forma/library_state", { method: "POST", headers: { "Content-Type": "application/json", Origin: url }, body: "{}" })
            if (r.ok) break
            last = r.status + " " + (await r.text()).slice(0, 300)
        } catch (e) {
            last = String(e)
        }
        if (Date.now() > until) {
            child.kill()
            throw new Error("Dev server did not start (" + last + "):\n" + log)
        }
        await new Promise((r) => setTimeout(r, 300))
    }
    return {
        url,
        dir,
        log: () => log,
        async close() {
            child.kill()
            await new Promise((r) => (child.exitCode !== null ? r() : child.once("exit", r)))
            fs.rmSync(dir, { recursive: true, force: true })
        },
    }
}
