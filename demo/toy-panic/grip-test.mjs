import { chromium } from "playwright"
import { Game } from "./sim.mjs"
import fs from "node:fs"
import assert from "node:assert/strict"
process.chdir(import.meta.dirname)
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
const errors = []
try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 640 } })
    page.on("pageerror", (e) => {
        errors.push(e)
        console.log(e.message)
    })
    const game = new Game(JSON.parse(fs.readFileSync("room-data.json")))
    game.join("tester", "kid", "Mika")
    game.phase = "hunt"
    game.remaining = 240
    const [kid, toy] = game.players
    game.grab(kid, toy)
    let timer
    await page.routeWebSocket("**/*", (ws) => {
        ws.onMessage((raw) => {
            const msg = JSON.parse(raw)
            if (msg.type === "join") {
                ws.send(JSON.stringify({ type: "joined", id: "tester", code: "TEST" }))
                timer = setInterval(() => {
                    game.tick(0.025)
                    game.tick(0.025)
                    ws.send(JSON.stringify(game.snapshot()))
                }, 50)
            } else if (msg.type === "input") game.input("tester", msg)
        })
        ws.onClose(() => clearInterval(timer))
    })
    await page.goto("http://127.0.0.1:4321/")
    await page.click("#soloMode")
    await page.click("#kid")
    await page.click("#go")
    await page.waitForSelector("#action:not(:empty)", { timeout: 8000 })
    await page.waitForTimeout(1000)
    await page.screenshot({ path: "media/Greifen.png" })
    await page.keyboard.down("t")
    await page.waitForTimeout(700)
    await page.screenshot({ path: "media/Ziehen.png" })
    for (let i = 0; i < 60 && !toy.torn; i++) await page.waitForTimeout(50)
    console.log("tear", kid.tear, toy.torn, kid.holding)
    await page.keyboard.up("t")
    assert.ok(toy.torn > 0)
    await page.screenshot({ path: "media/Einzelteile.png" })
    await page.waitForTimeout(900)
    assert.equal(await page.locator("#save").count(), 0)
    assert.deepEqual(errors, [])
    console.log("Griff und Zerreißen OK")
    clearInterval(timer)
} finally {
    await browser.close()
}

