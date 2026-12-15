/**
 * Checks the standalone runtime demo (demo/runtime) in a real browser: served by its own Vite instance rooted at the
 * demo folder, so neither the editor nor its API is involved. Verifies >= 100 props and the clusters, the draw call
 * count, spawn/remove through the HUD and the absence of page errors. Screenshot: output/demo/demo.png
 *   node tests/e2e/demo.mjs
 */
import { chromium } from "playwright"
import { spawn } from "node:child_process"
import assert from "node:assert/strict"
import fs from "node:fs"

const port = 5197
const vite = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "demo/runtime", "--port", String(port), "--strictPort", "--host", "127.0.0.1"], { stdio: "pipe" })
let log = ""
vite.stdout.on("data", (d) => (log += d))
vite.stderr.on("data", (d) => (log += d))
const url = "http://127.0.0.1:" + port + "/"
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
try {
    for (let i = 0; ; i++) {
        try {
            if ((await fetch(url)).ok) break
        } catch {}
        if (i > 200) throw new Error("Demo server did not start:\n" + log)
        await new Promise((r) => setTimeout(r, 150))
    }
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const errors = []
    page.on("pageerror", (e) => errors.push(String(e)))
    page.on("console", (m) => m.type() === "error" && errors.push(m.text() + " " + (m.location()?.url ?? "")))
    const requests = []
    page.on("request", (r) => requests.push(new URL(r.url()).pathname))
    page.on("response", (r) => r.status() >= 400 && errors.push(r.status() + " " + new URL(r.url()).pathname))
    await page.goto(url)
    await page.waitForFunction(() => window.__demo && document.querySelector("#stats").textContent.includes("draw calls"), null, { timeout: 60000 })
    const read = () =>
        page.evaluate(() => {
            window.__demo.render()
            return { props: window.__demo.props(), clusters: window.__demo.clusters(), ...window.__demo.forma.stats() }
        })
    const s = await read()
    console.log("demo", JSON.stringify(s))
    assert.ok(s.props >= 100, "at least 100 props")
    assert.ok(s.clusters >= 1, "at least one cluster")
    assert.equal(s.instances, s.props + s.clusters * 7, "cluster members are regular instances")
    assert.ok(s.drawCalls > 0 && s.drawCalls <= s.assets * 3, "one draw call per asset and visible LOD")
    assert.equal(s.files, s.assets * 3, "each GLB loaded once")
    const glbRequests = requests.filter((p) => p.endsWith(".glb"))
    assert.equal(new Set(glbRequests).size, glbRequests.length, "no GLB requested twice")
    assert.ok(!requests.some((p) => p.startsWith("/api/")), "no editor API calls")
    await page.click("#add")
    assert.equal((await read()).instances, s.instances + 7)
    await page.click("#remove")
    await page.click("#remove")
    assert.equal((await read()).instances, s.instances - 7)
    fs.mkdirSync("output/demo", { recursive: true })
    await page.screenshot({ path: "output/demo/demo.png" })
    assert.deepEqual(errors, [])
    console.log("demo check passed")
} finally {
    await browser.close()
    vite.kill()
}
