/**
 * Visual QA: screenshots of every workspace at 1280×720, 1440×900, 1920×1080 and 2560×1440 (isolated server),
 * plus automatic layout checks: no horizontal page overflow, top bar controls not clipped, no page errors.
 * Run: node tests/e2e/visual.mjs   → output/visual/<width>/<workspace>.png and output/visual/report.json
 */
import { chromium } from "playwright"
import fs from "node:fs"
import path from "node:path"
import { startServer } from "./server.mjs"

const OUT = "output/visual"
const sizes = [
    [1280, 720],
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
]
const workspaces = ["Library", "Model", "Variants", "Quality", "Scene"]
const server = await startServer(5194)
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
const report = []
let failed = false
try {
    for (const [w, h] of sizes) {
        const page = await browser.newPage({ viewport: { width: w, height: h } })
        const errors = []
        page.on("pageerror", (e) => errors.push(String(e)))
        fs.mkdirSync(path.join(OUT, String(w)), { recursive: true })
        await page.goto(server.url + "/")
        await page.getByText("Asset Library").waitFor()
        await page.getByLabel("Search sidebar").fill("Sole Scooter")
        await page.getByTitle(/^Sole Scooter · v2/).click()
        for (const name of workspaces) {
            await page.locator(".wsnav button", { hasText: name }).click()
            await page.waitForTimeout(name === "Variants" || name === "Quality" || name === "Scene" ? 3500 : 1500)
            const layout = await page.evaluate(() => {
                const doc = document.documentElement
                const clipped = [...document.querySelectorAll(".topbar button, .statusbar > *, .tabbar > *")]
                    .filter((el) => {
                        const r = el.getBoundingClientRect()
                        return r.width > 0 && (r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
                    })
                    .map((el) => el.getAttribute("aria-label") || el.textContent.trim().slice(0, 30))
                const overflowX = doc.scrollWidth > innerWidth + 1
                const overflowY = doc.scrollHeight > innerHeight + 1
                return { overflowX, overflowY, clipped }
            })
            const file = path.join(OUT, String(w), name.toLowerCase() + ".png")
            await page.screenshot({ path: file })
            const ok = !layout.overflowX && !layout.overflowY && !layout.clipped.length
            if (!ok) failed = true
            report.push({ size: w + "x" + h, workspace: name, ok, ...layout })
            console.log((ok ? "✔ " : "✖ ") + w + "x" + h + " " + name + (ok ? "" : " " + JSON.stringify(layout)))
        }
        if (errors.length) {
            failed = true
            report.push({ size: w + "x" + h, errors })
            console.log("page errors", errors)
        }
        await page.close()
    }
} finally {
    fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2))
    await browser.close()
    await server.close()
    process.exitCode = failed ? 1 : 0
}
