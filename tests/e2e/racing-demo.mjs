/**
 * Checks the standalone racing integration demo (demo/racing) in a real browser, served by its own Vite instance
 * rooted at the demo folder (no editor, no API). Verifies per-track loading with preloadTrack, multiple instances
 * per asset, track switching with release of the previous track's GPU memory, a failed GLB with retry, and the
 * absence of page errors. Prints load times. Screenshot: output/demo/racing.png
 *   npm run demo:racing:build && node tests/e2e/racing-demo.mjs
 */
import { chromium } from "playwright"
import { spawn } from "node:child_process"
import assert from "node:assert/strict"
import fs from "node:fs"

const manifest = JSON.parse(fs.readFileSync("demo/racing/pack/forma.json", "utf8"))
const tracks = Object.keys(manifest.tracks)
assert.ok(tracks.length >= 2, "demo pack has two tracks (npm run demo:racing:build)")
const port = 5198
const vite = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "demo/racing", "--port", String(port), "--strictPort", "--host", "127.0.0.1"], {
    stdio: "pipe",
})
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
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
    let requests = []
    page.on("request", (r) => requests.push(new URL(r.url()).pathname))
    await page.goto(url)
    await page.waitForFunction(() => window.__racing, null, { timeout: 60000 })
    const read = () =>
        page.evaluate(() => {
            window.__racing.render()
            const f = window.__racing.forma
            return {
                track: f.track,
                props: window.__racing.props(),
                keys: f.props().length,
                loadMs: Math.round(window.__racing.loadMs()),
                error: window.__racing.error(),
                ...f.stats(),
            }
        })
    const times = {}
    const first = await read()
    console.log("track", JSON.stringify(first))
    times[first.track] = first.loadMs
    const expectAssets = (t) => new Set(manifest.tracks[t].assets).size
    assert.equal(first.track, tracks[0])
    assert.equal(first.assets, expectAssets(tracks[0]), "only the track's assets are loaded")
    assert.equal(first.files, first.assets * 3)
    assert.equal(first.instances, first.props, "every spawned prop is an instance")
    assert.ok(first.props >= 60 && first.props === first.keys * 3, "three instances per prop key")
    assert.ok(first.drawCalls > 0 && first.drawCalls <= first.assets * 3)
    let glbs = requests.filter((p) => p.endsWith(".glb"))
    assert.equal(new Set(glbs).size, glbs.length, "no GLB requested twice")
    assert.ok(!requests.some((p) => p.startsWith("/api/")), "no editor API calls")

    // Track switch: the old track's assets are released, the new one is preloaded.
    requests = []
    await page.click("#tracks button:nth-child(2)")
    await page.waitForFunction((t) => window.__racing.forma.track === t && !document.querySelector("#tracks button:disabled"), tracks[1])
    const second = await read()
    console.log("track", JSON.stringify(second))
    times[second.track] = second.loadMs
    assert.equal(second.assets, expectAssets(tracks[1]))
    assert.equal(second.files, second.assets * 3, "previous track released")
    assert.equal(second.instances, second.props)
    glbs = requests.filter((p) => p.endsWith(".glb"))
    assert.equal(glbs.length, second.files, "each file of the new track loaded once")

    // A GLB that fails: the track still loads, the error is reported, retry() recovers.
    const broken = "/pack/" + manifest.assets[manifest.tracks[tracks[0]].assets[0]].lods[1]
    await page.route("**" + broken, (r) => r.abort())
    await page.click("#tracks button:nth-child(1)")
    await page.waitForFunction(() => !document.querySelector("#tracks button:disabled") && window.__racing.error(), null, { timeout: 60000 })
    const failed = await read()
    assert.match(failed.error, /LOAD_FAILED/)
    assert.equal(failed.failed, 1)
    await page.unroute("**" + broken)
    await page.evaluate(() => window.__racing.forma.retry())
    const recovered = await read()
    assert.equal(recovered.failed, 0)
    assert.equal(recovered.files, recovered.assets * 3)
    // Switching back and forth repeatedly does not grow GPU state.
    for (let i = 0; i < 3; i++)
        for (const n of [2, 1]) {
            await page.click("#tracks button:nth-child(" + n + ")")
            await page.waitForFunction((t) => window.__racing.forma.track === t && !document.querySelector("#tracks button:disabled"), tracks[n - 1])
        }
    const again = await read()
    assert.equal(again.files, again.assets * 3)
    assert.equal(again.instances, again.props)
    const memory = await page.evaluate(() => {
        let geometries = 0
        window.__racing.forma.root?.traverse?.((o) => o.geometry && geometries++)
        return geometries
    })
    assert.equal(memory, again.assets * 3, "only the active track's LOD meshes are in the scene after repeated switches")
    fs.mkdirSync("output/demo", { recursive: true })
    await page.screenshot({ path: "output/demo/racing.png" })
    // Aborted requests are logged by the browser as console errors; those are the expected ones.
    const unexpected = errors.filter((e) => !e.includes("ERR_FAILED") && !e.includes("Failed to load resource"))
    assert.deepEqual(unexpected, [])
    console.log("load ms (first visit, includes GLB parse):", JSON.stringify(times), "meshes in scene:", memory)
    console.log("racing demo check passed")
} finally {
    await browser.close()
    vite.kill()
}
