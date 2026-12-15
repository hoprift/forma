import { chromium } from "playwright"
import assert from "node:assert/strict"
import fs from "node:fs"
import { unzipSync } from "three/addons/libs/fflate.module.js"
import { startServer } from "./server.mjs"
if (process.env.FORMA_CHECK_URL) throw Error("Use an isolated test server")
const server = await startServer(5215)
let browser, p
try {
    browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
    p = await browser.newPage({ viewport: { width: 1440, height: 920 } })
    p.setDefaultTimeout(35000)
    const errors = []
    p.on("console", (m) => {
        if (m.type() === "error" && /shader|WebGL/i.test(m.text())) errors.push(m.text())
    })
    p.on("pageerror", (e) => {
        errors.push(e.message)
        console.error(e)
    })
    p.on("response", (r) => {
        if (r.status() >= 400) console.log(r.url(), r.status())
    })
    await p.goto(server.url)
    await p.getByText("World", { exact: true }).first().click()
    const button = (name) => p.locator('.wd-root [aria-label="' + name + '"]')
    await button("Terrain editor").click()
    await p
        .locator(".tr-body select")
        .filter({ has: p.locator('option[value="64"]') })
        .first()
        .selectOption("128")
    await p.getByText("Create terrain", { exact: true }).click()
    await p.locator(".tr-minimap").waitFor()
    const tab = (name) => p.locator(".tr-tabs button").filter({ hasText: name }).click()
    for (const name of ["paint", "layers", "roads", "water", "biomes", "foliage", "settings", "sculpt"]) await tab(name)
    const box = await p.locator(".wd-canvas").boundingBox()
    const x = box.x + box.width / 2,
        y = box.y + box.height / 2
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.mouse.move(x + 55, y + 20, { steps: 5 })
    await p.mouse.up()
    await button("Undo").click()
    await button("Redo").click()
    await p.locator(".tr-minimap").waitFor()
    await tab("paint")
    const png = await p.evaluate(() => {
        const c = document.createElement("canvas")
        c.width = 8
        c.height = 8
        const g = c.getContext("2d")
        g.fillStyle = "#689440"
        g.fillRect(0, 0, 8, 8)
        return c.toDataURL().split(",")[1]
    })
    await p.getByLabel("Texture grass", { exact: true }).setInputFiles({ name: "grass.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") })
    await button("Remove texture grass").waitFor()
    await p.locator(".tr-minimap").waitFor()
    const [response] = await Promise.all([p.waitForResponse((r) => r.url().endsWith("/world_save")), button("Save revision").click({ timeout: 8000 })])
    assert(response.ok(), await response.text())
    await p.locator(".wd-root .sc-tree-row.is-selected").first().waitFor()
    await p.reload()
    await p.locator(".wd-root .sc-tree-row").first().click()
    await button("Terrain editor").click()
    await p.locator(".tr-minimap").waitFor()
    await p.screenshot({ path: "output/terrain-panel.png" })
    await button("Walk on terrain").click()
    await p.keyboard.press("Escape")
    await p.screenshot({ path: "output/terrain-studio.png" })
    const download = p.waitForEvent("download")
    await button("Export game package (ZIP)").click()
    const files = unzipSync(fs.readFileSync(await (await download).path()))
    for (const name of ["terrain/manifest.json", "world.json", "forma-world.js", "forma-terrain.js"]) assert(files[name], name)
    const w = JSON.parse(new TextDecoder().decode(files["world.json"]))
    assert(Object.keys(files).some((name) => name.startsWith("terrain/textures/")))
    assert(
        w.terrain.layers.some((l) => Object.keys(l.tiles ?? {}).length),
        "No sculpt tiles after reload"
    )
    // Serve the downloaded files and exercise the real game loader in both modes.
    await p.route("**/terrain-test-pack/**", (route) => {
        const name = new URL(route.request().url()).pathname.slice("/terrain-test-pack/".length)
        const file = files[name]
        return file ? route.fulfill({ body: Buffer.from(file), contentType: name.endsWith(".json") ? "application/json" : "application/octet-stream" }) : route.fulfill({ status: 404 })
    })
    const loaded = await p.evaluate(async () => {
        const { loadWorld } = await import("/forma-world.js")
        const { Scene, PerspectiveCamera } = await import("/node_modules/three/build/three.module.js")
        const scene = new Scene()
        const cam = new PerspectiveCamera()
        cam.position.set(1, 10, 1)
        const result = []
        for (const streaming of [false, true]) {
            const game = await loadWorld(scene, "/terrain-test-pack/", { streaming, streamDistance: 80 })
            for (let i = 0; i < 60; i++) {
                game.update(cam)
                if (game.readyAt(1, 1)) break
                await new Promise((resolve) => requestAnimationFrame(resolve))
            }
            if (!game.readyAt(1, 1)) throw Error("Chunk never loaded")
            result.push([game.heightAt(1, 1), game.materialAt(1, 1).id, game.walkable(1, 1)])
            game.dispose()
            if (scene.children.length) throw Error("World still mounted")
        }
        return result
    })
    assert.deepEqual(loaded[0], loaded[1])
    assert.deepEqual(errors, [])
    console.log("Terrain editor, sculpt, undo/redo, save, reload, walk and ZIP passed")
} catch (e) {
    if (p) {
        await p.screenshot({ path: "output/terrain-error.png" }).catch(() => {})
        console.error((await p.locator("body").innerText()).slice(-400))
    }
    throw e
} finally {
    await browser?.close()
    await server.close()
}
