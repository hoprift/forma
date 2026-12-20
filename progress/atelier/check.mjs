import { chromium } from "playwright"
import { pathToFileURL } from "node:url"
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
try {
    const page = await browser.newPage({ viewport: { width: 960, height: 720 } })
    page.on("pageerror", console.error)
    page.setDefaultTimeout(6000)
    await page.goto(pathToFileURL("progress/atelier/Modelle.html").href)
    await page.waitForSelector("canvas")
    for (const [i, n] of ["palme", "fass", "truhe", "laterne"].entries()) {
        await page.locator("nav button").nth(i).click()
        for (const k of [0, 2, 3, 1]) await page.locator("aside button").nth(k).click()
        console.log(n, await page.locator("output").innerText())
        await page.screenshot({ path: "progress/atelier/" + n + ".png" })
    }
} finally {
    await browser.close()
}
