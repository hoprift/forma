import { chromium } from "playwright"
import { account, call, origin } from "../../../gameengine/platform/test-account.mjs"
import assert from "node:assert/strict"

const game = "http://127.0.0.1:5196"
const user = await account("Teddy")
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    page.setDefaultTimeout(16000)
    const errors = []
    page.on("pageerror", (e) => {
        if (!errors.includes(e.message)) {
            errors.push(e.message)
            console.error(e.stack)
        }
    })
    page.on("response", (r) => {
        if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname)
    })
    await page.context().addCookies(
        user.cookie.split("; ").map((s) => {
            const i = s.indexOf("=")
            return { name: s.slice(0, i), value: s.slice(i + 1), url: origin }
        })
    )
    await page.goto(origin + "/?play=toypanic")
    await page.waitForSelector("#go:enabled")
    assert.equal(page.url(),game+"/")
    await page.waitForSelector("iframe#hoprift-social", { state: "attached" })
    await page.waitForFunction(() => window.hopriftGame?.player?.name)
    assert.equal(await page.evaluate(() => window.hopriftGame.manifest.maxPlayers), 9)
    await page.click("#next")
    await page.click("#soloMode")
    await page.click("#go")
    await page.waitForSelector('body[data-game-state="playing"] #mission:not(:empty)')
    await page.keyboard.press("Escape")
    await page.waitForSelector('body[data-game-state="paused"] #pause:visible')
    await page.click("#sound")
    await page.click("#openBindings")
    await page.click('button[data-id="jump"][data-slot="1"]')
    await page.keyboard.press("j")
    await page.waitForSelector("#listen", { state: "hidden" })
    await page.keyboard.press("Escape")
    await page.click("#exit")
    await page.waitForSelector("#go:enabled")
    await page.waitForFunction(() => window.hopriftGame.cloud.status === "synced")
    const data = await (await call("/api/games/toypanic", user.token)).json()
    const saved = JSON.parse(data.state["toypanic.settings.v2"])
    assert.equal(saved.skin, "robot")
    assert.equal(saved.muted, true)
    assert.equal(JSON.parse(data.state["toypanic.bindings.v1"]).jump[1], "KeyJ")
    assert.equal(data.stats.played, 0)
    await page.reload()
    await page.waitForSelector("#go:enabled")
    assert.equal(await page.textContent("#role"), "Roboter")
    await page.waitForFunction(() => window.hopriftGame?.player?.name)
    assert.equal(await page.textContent('button[data-id="jump"][data-slot="1"]'), "J")
    await page.click("#partyMode")
    await page.waitForFunction(() => document.querySelector("#hoprift-social").getBoundingClientRect().height > 230)
    await page.waitForTimeout(500)
    await page.screenshot({ path: "media/Hoprift.png" })
    const social = page.frameLocator("#hoprift-social")
    await social.getByRole("button", { name: "Create party" }).click()
    await social.getByRole("button", { name: "Play together" }).click()
    await page.waitForSelector("#party:visible")
    await page.waitForFunction(() => document.querySelector("#lineupLabels").textContent.includes("Teddy"))
    await page.waitForFunction(() => document.querySelector("#hoprift-social").getBoundingClientRect().height < 230)
    await page.screenshot({ path: "media/Hoprift-Party.png" })
    await page.click("#partySearch")
    await page.waitForSelector("#cancelSearch:visible")
    await page.click("#cancelSearch")
    await page.click("#leaveParty")
    await page.waitForSelector("#menu:visible")
    await page.click("#hopriftHome")
    await page.waitForURL((url) => url.origin === origin)
    assert.deepEqual(errors, [])
    console.log("OK Hoprift launch, identity, party menu, Kern, solo, pause, cloud sync and restore")
} finally {
    await browser.close()
    await call("/api/auth/sign-out",user.cookie,{})
}
