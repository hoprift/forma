/**
 * Large-library performance check: the isolated test library is filled up to 1,000+ saved assets
 * (copies of existing revisions under new UUIDs) and the editor is measured in a real browser:
 * library_state latency, first paint of the library grid, search/filter latency, scroll smoothness, DOM size.
 * Run: node tests/e2e/perf.mjs   → output/perf/report.json
 */
import { chromium } from "playwright"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { startServer } from "./server.mjs"

const TARGET = Number(process.env.FORMA_PERF_ASSETS ?? 1000)
const fill = (lib) => {
    const files = fs.readdirSync(lib).filter((f) => /^[0-9a-f-]{36}\.\d+\.json$/.test(f))
    const latest = new Map()
    for (const f of files) {
        const [id, rev] = f.split(".")
        if (!latest.has(id) || Number(rev) > latest.get(id).rev) latest.set(id, { rev: Number(rev), file: f })
    }
    const sources = [...latest.values()]
    let n = latest.size
    for (let i = 0; n < TARGET; i++, n++) {
        const src = JSON.parse(fs.readFileSync(path.join(lib, sources[i % sources.length].file), "utf8"))
        const id = crypto.randomUUID()
        src.id = id
        src.revision = 1
        if (src.asset && typeof src.asset === "object") src.asset.name = (src.asset.name ?? "Asset") + " Perf " + i
        fs.writeFileSync(path.join(lib, id + ".1.json"), JSON.stringify(src))
    }
    return n
}
let count = 0
const server = await startServer(5195, (lib) => (count = fill(lib)))
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
const out = { assets: count, viewport: "1440x900" }
try {
    const t0 = performance.now()
    const r = await fetch(server.url + "/api/forma/library_state", { method: "POST", headers: { "Content-Type": "application/json", Origin: server.url }, body: "{}" })
    const state = await r.json()
    out.libraryStateMs = Math.round(performance.now() - t0)
    out.libraryStateKiB = Math.round(JSON.stringify(state).length / 1024)
    const t1 = performance.now()
    const r2 = await fetch(server.url + "/api/forma/library_state", { method: "POST", headers: { "Content-Type": "application/json", Origin: server.url }, body: "{}" })
    await r2.json()
    out.libraryStateWarmMs = Math.round(performance.now() - t1)

    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const errors = []
    page.on("pageerror", (e) => errors.push(String(e)))
    const t2 = performance.now()
    await page.goto(server.url + "/#library")
    await page.locator(".lib-item").first().waitFor()
    out.libraryFirstGridMs = Math.round(performance.now() - t2)
    await page.waitForFunction((n) => Number(/of ([\d,]+)/.exec(document.querySelector(".lib-foot")?.textContent ?? "")?.[1]?.replace(",", "") ?? 0) >= n, count, { timeout: 60000 })
    out.libraryAllListedMs = Math.round(performance.now() - t2)
    out.shownTotal = await page.locator(".lib-foot, .lib-status").first().textContent().catch(() => "")
    out.domTiles = await page.locator(".lib-item").count()
    out.domNodes = await page.evaluate(() => document.getElementsByTagName("*").length)

    const search = page.getByLabel("Search library")
    const measure = async (q) => {
        const t = performance.now()
        await search.fill(q)
        await page.waitForTimeout(0)
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
        return Math.round(performance.now() - t)
    }
    out.searchMs = { "perf 5": await measure("perf 5"), "tag:racing": await measure("tag:racing"), "tris:<800": await measure("tris:<800"), cleared: await measure("") }

    out.scroll = await page.evaluate(async () => {
        const el = document.querySelector(".lib-grid, .lib-scroll, .lib-body")
        if (!el) return { error: "no scroll container" }
        const frames = []
        let last = performance.now()
        const steps = 120
        for (let i = 0; i < steps; i++) {
            el.scrollTop += el.scrollHeight / steps
            await new Promise((r) => requestAnimationFrame(r))
            const now = performance.now()
            frames.push(now - last)
            last = now
        }
        frames.sort((a, b) => a - b)
        return {
            frames: steps,
            meanMs: +(frames.reduce((a, b) => a + b, 0) / steps).toFixed(1),
            p95Ms: +frames[Math.floor(steps * 0.95)].toFixed(1),
            maxMs: +frames[steps - 1].toFixed(1),
            tilesInDom: document.querySelectorAll(".lib-item").length,
        }
    })
    out.memoryMB = await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null))
    out.pageErrors = errors
} finally {
    fs.mkdirSync("output/perf", { recursive: true })
    fs.writeFileSync("output/perf/report.json", JSON.stringify(out, null, 2))
    console.log(JSON.stringify(out, null, 2))
    await browser.close()
    await server.close()
}
