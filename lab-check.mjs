// Quality workspace (legacy #lab route), Monte Sole drive, game link and vertex editing, against an isolated server.
import { chromium } from "playwright"
import assert from "node:assert/strict"
import fs from "node:fs"
import { startServer } from "./tests/e2e/server.mjs"
fs.mkdirSync("output", { recursive: true })
const server = await startServer(5192)
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
try {
    const p = await browser.newPage({ viewport: { width: 1366, height: 840 } })
    p.setDefaultTimeout(9000)
    const errors = []
    p.on("pageerror", (e) => {
        errors.push(e)
        console.log(String(e))
    })
    p.on("console", (m) => {
        if (m.type() === "error") console.log(m.text())
    })
    await p.goto(server.url + "/#lab")
    await p.locator(".labcanvas canvas").waitFor()
    await p.waitForTimeout(800)
    await p.screenshot({ path: "output/compare.png" })
    await p.getByText("LOD 2", { exact: true }).click()
    await p.waitForTimeout(300)
    await p.screenshot({ path: "output/far.png" })
    await p.getByText("Monte Sole", { exact: true }).click()
    await p.locator(".caption").filter({ hasText: "instances" }).waitFor()
    await p.waitForTimeout(1200)
    await p.screenshot({ path: "output/drive.png" })
    const popup = p.waitForEvent("popup")
    await p.locator(".game").click()
    const game = await popup
    game.on("pageerror", (e) => console.log("Game", e.message))
    game.on("console", (m) => {
        if (m.type() === "error") console.log(m.text())
    })
    await game.locator("#meter[data-ready]").waitFor({ timeout: 30000 })
    await game.waitForTimeout(1400)
    await game.screenshot({ path: "output/game.png" })
    await game.close()
    await p.getByLabel("Close lab").click()
    await p.getByPlaceholder("Search assets…", { exact: true }).fill("brunnen")
    await p.getByTitle(/^Piazza Fountain/).first().click()
    await p.getByLabel("Clear", { exact: true }).click()
    await p.getByLabel("Style", { exact: true }).selectOption("Alpine")
    await p.getByLabel("Vertex", { exact: true }).click()
    await p.locator(".canvas canvas").click({ position: { x: 420, y: 360 } })
    await p.getByLabel("Vertex Y").fill("2")
    await p.getByText("Move", { exact: true }).click()
    await p.getByLabel("Undo").click()
    await p.getByLabel("Vertex", { exact: true }).click()
    await p.screenshot({ path: "output/fountain.png" })
    await p.locator(".topbar .primary").click()
    const zip = p.waitForEvent("download")
    await p.locator(".option").filter({ hasText: "ZIP" }).click()
    await (await zip).saveAs("output/fountain.zip")
    assert.equal(errors.length, 0)
    console.log("lab-check.mjs passed")
} finally {
    await browser.close()
    await server.close()
}
