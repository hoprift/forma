// Studio smoke test with Edge against an isolated dev server (copy of library/ in a temp folder).
import { chromium } from "playwright"
import fs from "node:fs"
import { startServer } from "./tests/e2e/server.mjs"
fs.mkdirSync("output", { recursive: true })
const server = await startServer(5191)
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
try {
    const p = await browser.newPage({ viewport: { width: 1366, height: 840 } })
    p.on("console", (m) => {
        if (m.type() === "error") console.log(m.text())
    })
    p.setDefaultTimeout(8000)
    const errors = []
    p.on("pageerror", (err) => {
        errors.push(err)
        console.log(err.message)
    })
    await p.goto(server.url + "/")
    await p.getByText("Asset Library").waitFor()
    await p.waitForTimeout(1500)
    await p.screenshot({ path: "output/studio.png" })
    await p.getByRole("button", { name: /^Scene/ }).first().click()
    await p.waitForTimeout(1200)
    await p.screenshot({ path: "output/scene.png" })
    await p.getByRole("button", { name: /^Model/ }).first().click()
    await p.getByLabel("Search sidebar").fill("Park Bench")
    await p.getByTitle(/^Park Bench · preset/).click()
    await p.getByLabel("Width", { exact: true }).press("ArrowUp")
    await p.locator(".topbar .outlined").click()
    await p.getByLabel("Save as name").fill("Example")
    await p.getByRole("button", { name: "Save to library" }).click()
    await p.locator(".identity").getByText("Example").waitFor()
    await p.reload()
    await p.getByLabel("Search sidebar").fill("Example")
    await p.getByTitle(/^Example · v1/).click()
    await p.locator(".topbar .primary").click()
    const download = p.waitForEvent("download")
    await p.getByText(/GLB ·/).click()
    console.log((await download).suggestedFilename())
    await p.setViewportSize({ width: 1280, height: 720 })
    await p.waitForTimeout(500)
    await p.screenshot({ path: "output/narrow.png" })
    await p.getByLabel("Search sidebar").fill("")
    await p.getByLabel("New custom model").click()
    await p.getByLabel("Add part").selectOption("cone")
    await p.getByLabel("Position Y").fill("1.5")
    await p.getByLabel("Position Y").press("Enter")
    await p.getByLabel("Search sidebar").fill("Riviera")
    await p.getByTitle(/^Riviera Stop/).first().click({ modifiers: ["Control"] })
    await p.setViewportSize({ width: 1366, height: 840 })
    await p.waitForTimeout(800)
    await p.screenshot({ path: "output/riviera.png" })
    if (errors.length) throw errors[0]
    console.log("check.mjs passed")
} finally {
    await browser.close()
    await server.close()
}
