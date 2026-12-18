import { chromium } from "playwright"
import { startServer } from "./server.mjs"
import assert from "node:assert/strict"
if (process.env.FORMA_CHECK_URL) throw Error("Run in isolation")
const server = await startServer(5247)
let browser
try {
    browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
    const page = await browser.newPage({ viewport: { width: 1500, height: 940 } })
    const errors = []
    page.on("pageerror", (e) => errors.push(e.message))
    await page.goto(server.url)
    await page.locator(".wsnav button", { hasText: "Variants" }).click()
    const first = page.locator(".vg-card img").first()
    await first.waitFor()
    const buffer = await first.screenshot()
    const button = (name) => page.getByRole("button", { name, exact: true })
    await page.getByLabel("Reference image").setInputFiles({ name: "asset.png", mimeType: "image/png", buffer })
    await page
        .locator(".vg-controls")
        .getByText(/Shape .*Color/)
        .waitFor()
    await page.getByLabel("Select variant").first().click()
    await button("Prefer").click()
    await page.getByText(/1 local ratings/).waitFor()
    await button("Evolve best in budget").click()
    await page
        .getByText(/Similar to/)
        .first()
        .waitFor()
    await page
        .locator(".vg-controls")
        .getByText(/Shape .*Color/)
        .waitFor()
    await page.locator(".vg-controls").getByRole("button", { name: "Reset", exact: true }).first().click()
    await page.getByText(/0 local ratings/).waitFor()
    assert.deepEqual(errors, [])
    console.log("Reference scoring, preference and next generation passed")
} finally {
    await browser?.close()
    await server.close()
}
