import { chromium } from "playwright"
import assert from "node:assert/strict"
import fs from "node:fs"
process.chdir(import.meta.dirname)
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"] })
const errors = []
try {
    const open = async (kid) => {
        const page = await browser.newPage({ viewport: { width: 1080, height: 640 } })
        page.on("pageerror", (e) => {
            errors.push(e.message)
            console.log(e)
        })
        page.on("console", (m) => {
            if (m.type() === "error") console.log(m.text())
        })
        await page.goto("http://127.0.0.1:4321/")
        await page.waitForSelector("#go:enabled", { timeout: 12000 })
        await page.click("#soloMode")
        if (kid) {
            await page.click("#kid")
            await page.waitForTimeout(400)
            await page.screenshot({ path: "media/Rollenwechsel.png" })
        } else {
            await page.waitForTimeout(600)
            await page.screenshot({ path: "media/Rollenwahl.png" })
        }
        await page.click("#go")
        await page.waitForSelector("#mission:not(:empty)", { timeout: 10000 })
        await page.waitForTimeout(1000)
        return page
    }
    const a = await open(false)
    await a.keyboard.down("w")
    await a.waitForTimeout(650)
    await a.keyboard.up("w")
    await a.screenshot({ path: "media/Spielzeug.png" })
    const b = await open(true)
    await b.screenshot({ path: "media/Kind.png" })
    assert.match(await a.locator("#online").textContent(), /1 online/)
    await b.close()
    await a.bringToFront()
    if (await a.isVisible("#resume")) await a.click("#resume")
    await a.keyboard.down("f")
    await a.waitForTimeout(500)
    assert.match(await a.locator("#notice").textContent(), /Totgestellt/)
    await a.keyboard.up("f")
    assert.equal(await a.locator("#save").count(), 0)
    assert.deepEqual(errors, [])
    console.log("OK: 2 isolierte Solo-Spiele, Totstellen, kein Clipmenü")
} finally {
    await browser.close()
}
