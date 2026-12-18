/**
 * End-to-end tests of Forma Studio in Edge (Playwright) against an isolated dev server with a temp copy of the library.
 * Run: node tests/e2e/studio.e2e.mjs   (writes output/e2e/report.json and screenshots)
 * Each step is independent where possible; the run continues after a failure and exits 1 if any step failed.
 */
import { chromium } from "playwright"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { startServer } from "./server.mjs"

const OUT = "output/e2e"
fs.mkdirSync(OUT, { recursive: true })
const server = await startServer(5193)
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: server.url })
const results = []
const pageErrors = []
let p = await newPage()
async function newPage() {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    page.on("pageerror", (e) => pageErrors.push(String(e)))
    page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && pageErrors.push(m.text()))
    return page
}
async function step(name, fn) {
    const t0 = Date.now()
    try {
        await fn()
        results.push({ name, ok: true, ms: Date.now() - t0 })
        console.log("✔", name)
    } catch (e) {
        results.push({ name, ok: false, ms: Date.now() - t0, error: String(e.message ?? e).split("\n").slice(0, 6).join("\n") })
        console.log("✖", name, "\n ", String(e.message ?? e).split("\n").slice(0, 4).join("\n  "))
        await p.screenshot({ path: path.join(OUT, "fail-" + name.replace(/\W+/g, "_") + ".png") }).catch(() => {})
        await p.keyboard.press("Escape").catch(() => {})
    }
}
const api = async (op, input = {}) => {
    const r = await fetch(server.url + "/api/forma/" + op, { method: "POST", headers: { "Content-Type": "application/json", Origin: server.url }, body: JSON.stringify(input) })
    const j = await r.json()
    if (!r.ok) throw new Error(op + ": " + JSON.stringify(j))
    return j
}
const num = async (label) => Number(await p.getByLabel(label, { exact: true }).inputValue())
const setNum = async (label, v) => {
    const f = p.getByLabel(label, { exact: true })
    await f.fill(String(v))
    await f.press("Enter")
}
const ws = (name) => p.locator(".wsnav button", { hasText: name }).click()
const canvasBox = async () => (await p.locator(".mv-canvas canvas").boundingBox())
const SCOOTER = "97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed"

try {
    await step("open studio", async () => {
        await p.goto(server.url + "/")
        await p.getByText("Asset Library").waitFor()
        await p.locator(".sb-row").first().waitFor()
    })
    await step("switch sidebar layout without losing the search", async () => {
        await p.getByLabel("Search sidebar").fill("Sole Scooter")
        await p.locator(".sb-gallery").getByTitle(/^Sole Scooter · v2/).waitFor()
        await p.getByLabel("Show asset list").click()
        assert.equal(await p.locator(".sb-gallery").count(), 0)
        assert.equal(await p.getByLabel("Search sidebar").inputValue(), "Sole Scooter")
        await p.getByLabel("Show asset gallery").click()
        await p.locator(".sb-gallery").getByTitle(/^Sole Scooter · v2/).waitFor()
    })
    await step("open saved asset", async () => {
        await p.getByTitle(/^Sole Scooter · v2/).click()
        await p.locator(".identity").getByText("Sole Scooter").waitFor()
        assert.match(await p.locator(".identity").innerText(), /v2/)
    })
    await step("select part in outliner and viewport", async () => {
        await p.locator(".sb-tabs button", { hasText: "Outliner" }).click()
        await p.locator(".ol-row").nth(1).click()
        await p.getByLabel("Position X", { exact: true }).waitFor()
        const box = await canvasBox()
        await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
        await p.waitForTimeout(200)
        await p.locator(".ol-row").nth(1).click()
        assert.ok((await p.locator(".ol-row[aria-selected=true]").count()) >= 1)
    })
    await step("move numerically, undo and redo", async () => {
        const x0 = await num("Position X")
        await setNum("Position X", +(x0 + 0.5).toFixed(3))
        assert.ok(Math.abs((await num("Position X")) - (x0 + 0.5)) < 1e-6)
        await p.locator(".mv-canvas").click({ position: { x: 5, y: 5 }, button: "middle" }).catch(() => {})
        await p.keyboard.press("Control+z")
        await p.waitForTimeout(100)
        assert.ok(Math.abs((await num("Position X")) - x0) < 1e-6, "undo restores")
        await p.keyboard.press("Control+Shift+z")
        await p.waitForTimeout(100)
        assert.ok(Math.abs((await num("Position X")) - (x0 + 0.5)) < 1e-6, "redo reapplies")
        await p.keyboard.press("Control+z")
    })
    await step("rotate and scale numerically", async () => {
        const r0 = await num("Rotation Y")
        await setNum("Rotation Y", r0 + 30)
        assert.ok(Math.abs((await num("Rotation Y")) - (r0 + 30)) < 0.05)
        const sizeLabel = (await p.getByLabel("Size X", { exact: true }).count()) ? "Size X" : "Scale X"
        const s0 = await num(sizeLabel)
        await setNum(sizeLabel, +(s0 * 1.5).toFixed(3))
        assert.ok(Math.abs((await num(sizeLabel)) - s0 * 1.5) < 1e-3)
        await p.evaluate(() => document.activeElement?.blur())
        await p.keyboard.press("Control+z")
        await p.keyboard.press("Control+z")
    })
    await step("gizmo drag is one undo step; W/E/R/Q shortcuts", async () => {
        await p.evaluate(() => document.activeElement?.blur())
        for (const [k, label] of [["e", "Rotate"], ["r", "Scale"], ["q", "Select"], ["w", "Move"]]) {
            await p.keyboard.press(k)
            assert.equal(await p.locator(".mv-tools").getByLabel(label, { exact: true }).getAttribute("aria-pressed"), "true", label)
        }
        await p.keyboard.press("f")
        await p.waitForTimeout(400)
        const x0 = await num("Position X"),
            z0 = await num("Position Z")
        const box = await canvasBox()
        const cx = box.x + box.width / 2,
            cy = box.y + box.height / 2
        await p.mouse.move(cx, cy)
        await p.mouse.down()
        for (let i = 1; i <= 10; i++) await p.mouse.move(cx + i * 8, cy + i * 3)
        await p.mouse.up()
        await p.waitForTimeout(200)
        const moved = Math.abs((await num("Position X")) - x0) + Math.abs((await num("Position Z")) - z0)
        assert.ok(moved > 0.01, "drag moved the part")
        await p.keyboard.press("Control+z")
        await p.waitForTimeout(100)
        assert.ok(Math.abs((await num("Position X")) - x0) < 1e-6 && Math.abs((await num("Position Z")) - z0) < 1e-6, "single undo restores the whole drag")
    })
    await step("snapping to grid while dragging", async () => {
        await p.locator(".ol-row").nth(1).click()
        await p.locator(".mv-caret").click()
        await p.locator(".mv-pop").getByRole("radio", { name: "0.5", exact: true }).first().click()
        await p.locator(".mv-caret").click()
        if ((await p.getByLabel("Snapping", { exact: true }).getAttribute("aria-pressed")) !== "true") await p.getByLabel("Snapping", { exact: true }).click()
        await p.keyboard.press("f")
        await p.waitForTimeout(300)
        const box = await canvasBox()
        const cx = box.x + box.width / 2,
            cy = box.y + box.height / 2
        await p.mouse.move(cx, cy)
        await p.mouse.down()
        for (let i = 1; i <= 12; i++) await p.mouse.move(cx + i * 12, cy + i * 2)
        await p.mouse.up()
        await p.waitForTimeout(200)
        const x = await num("Position X"),
            z = await num("Position Z")
        const onGrid = (v) => Math.abs(v / 0.5 - Math.round(v / 0.5)) < 1e-3
        assert.ok(onGrid(x) || onGrid(z), "snapped coordinate on 0.5 m grid: " + x + ", " + z)
        await p.keyboard.press("Control+z")
    })
    await step("group, context menu, duplicate and delete", async () => {
        await p.locator(".ol-row").nth(1).click()
        await p.locator(".ol-row").nth(2).click({ modifiers: ["Control"] })
        const before = await p.locator(".ol-row").count()
        await p.evaluate(() => document.activeElement?.blur())
        await p.keyboard.press("Control+g")
        await p.waitForTimeout(150)
        assert.equal(await p.locator(".ol-row").count(), before + 1, "group row added")
        await p.keyboard.press("Control+z")
        await p.waitForTimeout(150)
        assert.equal(await p.locator(".ol-row").count(), before)
        const box = await canvasBox()
        await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: "right" })
        await p.locator(".ui-menu").waitFor()
        await p.locator(".ui-menu").getByRole("menuitem", { name: /Duplicate/ }).click()
        await p.waitForTimeout(150)
        assert.ok((await p.locator(".ol-row").count()) > before, "duplicate added a part")
        await p.evaluate(() => document.activeElement?.blur())
        await p.keyboard.press("Delete")
        await p.waitForTimeout(150)
        assert.equal(await p.locator(".ol-row").count(), before, "delete removed the copy")
    })
    await step("command palette and shortcut overview", async () => {
        await p.keyboard.press("Control+k")
        await p.getByLabel("Command", { exact: true }).fill("library work")
        await p.keyboard.press("Enter")
        await p.locator(".lib").waitFor()
        await ws("Model")
        await p.evaluate(() => document.activeElement?.blur())
        await p.keyboard.press("Shift+?")
        await p.getByRole("dialog", { name: "Keyboard shortcuts" }).waitFor()
        await p.keyboard.press("Escape")
    })
    await step("save new revision with base revision", async () => {
        await p.locator(".sb-tabs button", { hasText: "Outliner" }).click()
        await p.locator(".ol-row").nth(1).click()
        await setNum("Position Y", (await num("Position Y")) + 0.01)
        await p.locator(".topbar .outlined").click()
        await p.getByRole("button", { name: /Save revision v3/ }).click()
        await p.locator(".identity").getByText(/v3/).waitFor()
        const h = await api("assets_history", { id: SCOOTER })
        assert.equal(h.latest, 3)
    })
    await step("CLI and MCP-layer ops see the editor's revision", async () => {
        const env = { ...process.env, FORMA_LIBRARY: path.join(server.dir, "library"), FORMA_OUTPUT: path.join(server.dir, "output"), FORMA_SCENES: path.join(server.dir, "scenes") }
        const out = execFileSync(process.execPath, ["--import", "tsx", "cli.ts", "assets_history", JSON.stringify({ id: SCOOTER, limit: 1 })], { env, encoding: "utf8" })
        assert.equal(JSON.parse(out).latest, 3)
        let code = 0
        try {
            execFileSync(process.execPath, ["--import", "tsx", "cli.ts", "assets_revise", JSON.stringify({ id: SCOOTER, expectedRevision: 2, patch: { seed: 9 } })], { env, encoding: "utf8", stdio: "pipe" })
        } catch (e) {
            code = e.status
        }
        assert.equal(code, 2, "stale base revision is a conflict")
    })
    await step("GLB export and re-import", async () => {
        await p.locator(".topbar .primary").click()
        const dl = p.waitForEvent("download")
        await p.getByText(/GLB ·/).click()
        const file = path.join(OUT, "scooter.glb")
        await (await dl).saveAs(file)
        const buf = fs.readFileSync(file)
        const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js")
        const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "")
        let tris = 0
        gltf.scene.traverse((o) => o.isMesh && (tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3))
        assert.ok(tris > 500, "re-imported triangles " + tris)
    })
    await step("draft recovery after crash", async () => {
        await p.locator(".ol-row").nth(1).click()
        await setNum("Position Y", (await num("Position Y")) + 0.02)
        await p.waitForTimeout(1200)
        await p.close({ runBeforeUnload: false })
        p = await newPage()
        await p.addInitScript(() => {
            // Simulate a crash of the previous window: its heartbeat is older than the stale limit.
            for (const k of Object.keys(localStorage)) if (k.startsWith("forma.alive.")) localStorage.setItem(k, "1")
        })
        await p.goto(server.url + "/")
        await p.getByRole("dialog", { name: "Recover unsaved work" }).waitFor({ timeout: 15000 })
        await p.getByRole("button", { name: "Restore", exact: true }).first().click()
        await p.locator(".doctab", { hasText: "Sole Scooter" }).locator(".dot").first().waitFor()
    })
    await step("library: multi-select, batch tags, collection, archive", async () => {
        await ws("Library")
        await p.getByLabel("Search library").fill("Sole Cafe")
        await p.locator(".lib-item").nth(0).click()
        await p.locator(".lib-item").nth(1).click({ modifiers: ["Shift"] })
        await p.getByText(/2 selected/).waitFor()
        await p.getByLabel("Batch tagging", { exact: true }).click()
        await p.getByLabel(/Add tags/).fill("e2e-tag")
        await p.getByRole("button", { name: "Apply" }).click()
        await p.waitForTimeout(800)
        const ids = (await p.locator(".lib-item.selected").evaluateAll((els) => els.map((e) => e.getAttribute("title").split("\n")[1]))).filter((k) => /^[0-9a-f-]{36}$/.test(k))
        assert.ok(ids.length >= 1, "saved assets selected")
        const m = await api("assets_meta", { ids })
        assert.ok(m.meta.every((x) => x.tags.includes("e2e-tag")))
        const single = p.locator(".lib-item", { hasText: "Sole Cafe Chair" }).first()
        await single.click()
        await single.click({ button: "right" })
        await p.locator(".ui-menu").getByRole("menuitem", { name: "Copy asset ID" }).click()
        assert.match(await p.evaluate(() => navigator.clipboard.readText()), /^[0-9a-f-]{36}$/)
        await p.locator(".sb-tabs button", { hasText: "Collections" }).click()
        await p.getByLabel("New collection", { exact: true }).click()
        await p.getByLabel("Collection name").fill("E2E Picks")
        await p.getByRole("button", { name: "Create" }).click()
        const target = p.locator(".col-row", { hasText: "E2E Picks" })
        await target.waitFor()
        await single.dragTo(target)
        await target.locator("small", { hasText: /^[1-9]/ }).waitFor()
        await target.click()
        assert.ok((await p.locator(".lib-item").count()) >= 1)
        await p.locator(".lib-item").first().click({ button: "right" })
        await p.locator(".ui-menu").getByRole("menuitem", { name: "Archive" }).click()
        await p.waitForTimeout(600)
        const col = (await api("assets_collection", { action: "list" })).collections.find((c) => c.name === "E2E Picks")
        assert.ok(col && col.count >= 1)
        await p.locator(".col-row", { hasText: "Archive" }).click()
        assert.ok((await p.locator(".lib-item.archived").count()) >= 1)
    })
    await step("variants: generate, select, compare", async () => {
        await ws("Variants")
        await p.getByLabel("Select variant").first().waitFor({ timeout: 30000 })
        assert.ok((await p.getByLabel("Select variant").count()) >= 4)
        await p.getByLabel("Select variant").nth(0).click()
        await p.getByLabel("Select variant").nth(1).click()
        await p.getByTitle("Compare 2–4 selected variants").click()
        await p.getByLabel("Compare variants").waitFor()
        await p.screenshot({ path: path.join(OUT, "variants-compare.png") })
        await p.keyboard.press("Escape")
    })
    await step("quality: audit and JSON report", async () => {
        await ws("Quality")
        await p.locator(".labcanvas canvas").waitFor()
        await p.getByText("Report", { exact: true }).first().click()
        const btn = p.getByRole("button", { name: /Export JSON/ })
        await btn.waitFor()
        await p.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /Export JSON/.test(b.textContent) && !b.disabled), null, { timeout: 30000 })
        const dl = p.waitForEvent("download")
        await btn.click()
        const file = path.join(OUT, "quality-report.json")
        await (await dl).saveAs(file)
        const report = JSON.parse(fs.readFileSync(file, "utf8"))
        assert.ok(report.lods?.length === 3 || report.levels?.length === 3 || JSON.stringify(report).includes("lod"))
        await p.screenshot({ path: path.join(OUT, "quality-report.png") })
    })
    await step("scene: create, place by drag & drop, save, reload", async () => {
        await ws("Scene")
        await p.locator(".sc-root").waitFor()
        await p.waitForTimeout(1500)
        const asset = p.locator("[draggable=true]", { hasText: "Park Bench" }).first()
        const search = p.getByPlaceholder(/Search assets/).last()
        await search.fill("Park Bench")
        await asset.waitFor()
        const vp = p.locator(".sc-root canvas").first()
        const box = await vp.boundingBox()
        await asset.dragTo(vp, { targetPosition: { x: box.width / 2, y: box.height / 2 } })
        await p.getByText(/1 instance/).first().waitFor({ timeout: 8000 })
        await p.getByLabel("Save scene").click()
        await p.waitForFunction(async () => {
            const r = await fetch("/api/forma/scene_list", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
            return (await r.json()).scenes.length > 0
        }, null, { timeout: 10000 })
        const list = await api("scene_list")
        const s = list.scenes[0]
        const saved = await api("scene_get", { id: s.id })
        const instances = saved.scene?.instances ?? saved.instances
        assert.ok(Array.isArray(instances) && instances.length >= 1, "saved scene has the placed instance: " + JSON.stringify(saved).slice(0, 200))
        await p.reload()
        await p.locator(".sc-root").waitFor()
        await p.getByText(s.name).first().waitFor()
        await p.screenshot({ path: path.join(OUT, "scene.png") })
    })
} finally {
    const ok = results.every((r) => r.ok) && !pageErrors.length
    fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ at: new Date().toISOString(), ok, results, pageErrors }, null, 2))
    console.log(results.filter((r) => r.ok).length + "/" + results.length + " steps passed" + (pageErrors.length ? " · page errors: " + pageErrors.length + "\n  " + pageErrors.slice(0, 5).join("\n  ") : ""))
    const viteLog = server.log?.() ?? ""
    if (/optimiz|reload/i.test(viteLog)) console.log("vite:", viteLog.split("\n").filter((l) => /optimiz|reload/i.test(l)).join("\n"))
    await browser.close()
    await server.close()
    process.exitCode = ok ? 0 : 1
}
