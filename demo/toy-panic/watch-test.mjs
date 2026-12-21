import { chromium } from "playwright"
import { Game } from "./sim.mjs"
import fs from "node:fs"
import assert from "node:assert/strict"
process.chdir(import.meta.dirname)
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 640 } })
    const errors = []
    page.on("pageerror", (e) => {
        errors.push(e.message)
        console.log(e.message)
    })
    const game = new Game(JSON.parse(fs.readFileSync("room-data.json")))
    game.join("tester", "teddy", "Mika")
    game.phase = "hunt"
    game.remaining = 210
    const [kid, toy] = game.players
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
    async function show(name) {
        socket.send(JSON.stringify(game.snapshot()))
        await page.waitForTimeout(700)
        if (name) await page.screenshot({ path: "media/" + name + ".png" })
    }
    await page.goto("http://127.0.0.1:4321/")
    await page.click("#go")
    await page.waitForSelector("#mission:not(:empty)", { timeout: 5000 })
    for (const k of ["Tab", "p", "c"]) await page.keyboard.press(k)
    assert.ok(await page.isHidden("#pause"))
    await page.keyboard.press("Escape")
    await page.waitForSelector("#pause", { timeout: 3000 })
    await page.click("#resume")
    await page.waitForTimeout(200)
    Object.assign(toy, { x: -2.56, z: -5.62 })
    for (let i = 0; i < 38; i++) {
        game.input("tester", { x: 1, jump: i === 0, yaw: -Math.PI / 2 })
        game.tick(0.025)
        if (i === 20 || i === 30) {
            assert.equal(toy.motion, i === 20 ? "wallrun" : "mantle")
            assert.equal(game.snapshot().players[1].climbYaw, -Math.PI / 2)
            await show(i === 20 ? "Wallrun" : "Kante")
        }
    }
    assert.ok(toy.ground && Math.abs(toy.y - 1.67) < 0.001)
    Object.assign(toy, { y: 0, driveX: 0 })
    Object.assign(toy, { x: 2, z: -4.6 })
    game.input("tester", { z: -1, slide: true })
    for (let i = 0; i < 10; i++) game.tick(0.025)
    assert.equal(toy.motion, "slide")
    await show("Rutschpassage")
    const passage = game.snapshot()
    Object.assign(passage.players[1], { x: 1.75, z: 2.1, y: 0, yaw: 0, motion: "slide", motionTime: 0.19, dead: false })
    socket.send(JSON.stringify(passage))
    await page.waitForTimeout(600)
    await page.screenshot({ path: "media/Slide.png" })
    for (let i = 0; i < 13; i++) game.tick(0.025)
    assert.ok(toy.z < -5.8)
    await show("Rutschausgang")
    Object.assign(toy, { x: 3, z: -3, slide: 0, low: false, driveX: 0, driveZ: 0 })
    game.input("tester", { x: 1 })
    for (let i = 0; i < 30; i++) game.tick(0.025)
    assert.ok(toy.x < 3.6)
    await show("Lok-Kollision")
    game.input("tester", {})
    Object.assign(kid, { x: 0, z: -2, yaw: Math.PI })
    game.grab(kid, toy)
    game.hold(kid)
    await show("Festgehalten")
    Object.assign(kid, { x: 0, z: -7.68, yaw: 0 })
    game.hold(kid)
    await show("Griff-an-Wand")
    game.drop(kid)
    toy.caged = true
    await show("Zuschauen")
    assert.ok(await page.isVisible("#spectate"))
    const whom = () => page.locator("#watchName").textContent()
    const first = await whom()
    await page.keyboard.press("ArrowRight")
    assert.notEqual(await whom(), first)
    await page.keyboard.press("ArrowLeft")
    assert.equal(await whom(), first)
    toy.caged = false
    await show()
    assert.ok(await page.isHidden("#spectate"))
    Object.assign(kid, { x: 0, z: -2, yaw: Math.PI })
    game.grab(kid, toy)
    for (let i = 0; i < 48; i++) game.tick(0.025)
    await show("Nahaufnahme")
    for (let i = 0; i < 12; i++) game.tick(0.025)
    assert.ok(toy.eliminated)
    await show("Zerreissen")
    await page.waitForSelector("#spectate", { timeout: 4500 })
    await page.screenshot({ path: "media/Ausgeschieden.png" })
    assert.ok(await page.isVisible("#spectate"))
    game.reset()
    await show()
    assert.ok(await page.isHidden("#spectate"))
    assert.deepEqual(errors, [])
    console.log("ESC, Tab, capture, cage, switch, rescue, bot elimination and new round OK")
} finally {
    await browser.close()
}
