import { chromium } from "playwright"
import assert from "node:assert/strict"
import { startServer } from "./server.mjs"

if (process.env.FORMA_CHECK_URL) throw Error("Run in isolation")
const server = await startServer(5258, undefined, { emptyLibrary: true })
let browser
try {
    browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
    const page = await browser.newPage({ viewport: { width: 1500, height: 940 } })
    page.setDefaultTimeout(50000)
    const errors = []
    page.on("pageerror", e => { errors.push(e.message); console.error(e.message) })
    page.on("console", e => { if (e.type() === "error" && /shader|WebGL/i.test(e.text())) errors.push(e.text()) })
    await page.goto(server.url)
    await page.getByText("World", { exact: true }).first().click()
    const click = (name) => page.locator(".wd-root").getByRole("button", { name, exact: true }).first().click()
    const panel = page.locator(".wd-env")
    const style = () => JSON.parse(localStorage.getItem("forma.worldDraft"))?.world.environment.style
    await click("Terrain editor")
    await page.locator(".tr-body select").filter({ has: page.locator('option[value="64"]') }).first().selectOption("64")
    await page.getByText("Create terrain", { exact: true }).click()
    await page.locator(".tr-minimap").waitFor()
    await click("Select and move")
    console.log("Terrain ready")
    await click("Environment & Lighting")
    await panel.getByText("Golden", { exact: true }).click()
    await panel.getByText("Tropical", { exact: true }).click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("forma.worldDraft"))?.world.environment.style?.preset === "tropical")
    assert.deepEqual(await page.evaluate(style), { preset: "tropical" })
    const ocean = panel.getByLabel("Preview dynamic ocean")
    if (await ocean.count()) await ocean.check()
    const wind = panel.getByLabel("Wind", { exact: true })
    await wind.press("End")
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("forma.worldDraft"))?.world.environment.style?.wind === 2)
    for (const tier of ["low", "medium", "high", "ultra"]) await panel.locator('[title="Preview quality"]').selectOption(tier)
    await panel.getByLabel("Show FPS, draw calls and triangles").check()
    await page.getByText(/fps · .* draws · .* tris/).first().waitFor()
    await panel.getByLabel("Shallows").evaluate(node => {
        node.value = "#10afcd"
        node.dispatchEvent(new Event("input", { bubbles: true }))
        node.dispatchEvent(new Event("change", { bubbles: true }))
    })
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("forma.worldDraft"))?.world.environment.style?.shallowColor === "#10afcd")
    assert.deepEqual(await page.evaluate(style), { preset: "tropical", wind: 2, shallowColor: "#10afcd" })
    if (process.env.FORMA_ENV_CAPTURE) await page.screenshot({path: process.env.FORMA_ENV_CAPTURE})
    await click("Reset adjustments")
    assert.notEqual(await wind.inputValue(), "2")
    await click("Undo")
    assert.equal(await wind.inputValue(), "2")
    await click("Remove style")
    await panel.getByText(/Using the original world lighting/).waitFor()
    await click("Close environment")
    assert.deepEqual(errors, [])
    console.log("Environment editing, preview, reset, undo and draft persistence passed")
} finally {
    await browser?.close()
    await server.close()
}
