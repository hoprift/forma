import { chromium } from "playwright"
import { Game } from "./sim.mjs"
import { starSpawns } from "./room.js"
import fs from "node:fs"
import assert from "node:assert/strict"
process.chdir(import.meta.dirname)
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 640 } })
    const errors = []
    page.on("pageerror", (e) => errors.push(e.message))
    const game = new Game(JSON.parse(fs.readFileSync("room-data.json")))
    game.join("tester", "teddy", "Mika")
    let socket
    await page.routeWebSocket("**/*", (ws) => {
        socket = ws
        ws.onMessage((raw) => {
            if (JSON.parse(raw).type === "join") {
                ws.send(JSON.stringify({ type: "joined", id: "tester", code: "TEST" }))
                ws.send(JSON.stringify(game.snapshot()))
            }
        })
    })
    await page.goto("http://127.0.0.1:4321/")
    await page.click("#go")
    await page.waitForSelector("#mission:not(:empty)")
    for (const [i, [x, y, z]] of starSpawns.entries()) {
        Object.assign(game.find("tester"), { x, y, z })
        socket.send(JSON.stringify(game.snapshot()))
        await page.waitForFunction((t) => document.querySelector("#toast").textContent.includes(t), i === 4 ? "Alle fünf" : i + 1 + " / 5", { timeout: 3500 })
        if (i === 1) {
            await page.waitForTimeout(500)
            await page.screenshot({ path: "media/Aussicht.png" })
        }
    }
    await page.keyboard.press("Escape")
    await page.waitForSelector("#pause", { timeout: 3000 })
    await page.screenshot({ path: "media/Spielmenue.png" })
    assert.deepEqual(errors, [])
    console.log("5/5 collectibles, Escape OK")
} finally {
    await browser.close()
}
