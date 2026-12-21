import { chromium } from "playwright"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
try {
    const page = await browser.newPage({ viewport: { width: 840, height: 540 } })
    page.on("pageerror", console.error)
    await page.route("http://preview.local/**", async (route) => {
        const path = new URL(route.request().url()).pathname
        if (path === "/")
            return route.fulfill({
                contentType: "text/html",
                body: '<style>body{margin:0}</style><script type=importmap>{"imports":{"three":"/build/three.module.js","three/addons/":"/examples/jsm/"}}</script>',
            })
        const src =
            ["/train.js", "/rail-data.json", "/room.js", "/objects.js", "/room-data.json"].includes(path) || path === "/bedroom/world.glb"
                ? "." + path
                : "../../node_modules/three" + path
        await route.fulfill({
            contentType: path.endsWith("json") ? "application/json" : "text/javascript",
            body: await readFile(new URL(src, import.meta.url)),
        })
    })
    await page.goto("http://preview.local/")
    await page.evaluate(async () => {
        const T = await import("three")
        const { loadRoom } = await import("/room.js")
        const r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
        r.setSize(840, 540)
        document.body.appendChild(r.domElement)
        const scene = new T.Scene()
        const cam = new T.PerspectiveCamera(76, 840 / 540, 0.01, 100)
        const lamp = new T.PointLight(0xffaa44, 14, 9)
        lamp.position.set(-4.9, 1.9, -1.4)
        const night = new T.PointLight(0x84baff, 19, 10)
        night.position.set(5, 2.77, 0)
        scene.add(lamp, night, new T.HemisphereLight(0xffeeee, 0xb7beff, 1.75))
        await loadRoom(scene)
        const { createObjects } = await import("/objects.js")
        createObjects(scene)({ players: [], batteries: [], delivered: 0, open: 0, phase: "play" }, 0)
        const { createTrain } = await import("/train.js")
        createTrain(scene)({ elapsed: (Math.PI * 1.57) / 0.9 })
        const debug = new T.Group()
        scene.add(debug)
        const material = new T.LineBasicMaterial({ color: 0x7affff, depthTest: false, transparent: true, opacity: 0.8 })
        for (const box of await (await fetch("/room-data.json")).json()) {
            if (!box.dynamic) continue
            const lines = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(box.w, box.h, box.d)), material)
            lines.position.set(box.x, box.y + box.h / 2, box.z)
            debug.add(lines)
        }
        window.show = (x, y, z, a, b, c, collider = false) => {
            debug.visible = collider
            cam.position.set(x, y, z)
            cam.lookAt(a, b, c)
            r.render(scene, cam)
        }
    })
    for (const [name, ...args] of [
        ["Lok-Kollision", 5.54, 1.04, -3.95, 4, 0.465, -3, true],
        ["Kiste-Kollision", -2.93, 1.02, -1.92, -4, 0.59, -3, true],
        ["Startrampe", -1.32, 2.52, -3.8, -2.62, 1.42, -6.64],
        ["Rutschpassage", 1.58, 0.51, -4.23, 2, 0.34, -5.38],
        ["Rennbahn", -1.71, 1.37, 7.44, 2.42, 0.51, 7.33],
        ["Sonnenbahn", 2.57, 3.54, 3.12, -0.33, 0, 0.2],
        ["Fahrkartenschalter", -0.68, 0.71, 1.08, -2.61, 0.38, 0.3],
        ["Planetenmobile", -0.51, 2.1, 2.81, 0.06, 3.95, 0.16],
        ["Mondzimmer", -5.95, 4.4, 4.54, 1, 1, -1.25],
        ["Puppenhaus", -3.5, 2.1, 1.3, -5.3, 1.43, 5.75],
        ["Buecherfort", 3.9, 1.2, 1.7, 5.1, 1.6, 5.3],
        ["Bruecken", 0, 3.8, -1.85, 0, 1.38, 5.55],
        ["Geheimgang", -5.68, 0.37, -4.55, -5.8, 0.29, -5.73],
        ["Rangierhof", 2.7, 3.1, -1.97, 5, 0.65, -5.63],
        ["Bett", 2, 1.1, -3, -4.8, 1, 0.6],
        ["Teppich", -2, 0.67, 2.85, 2, 1, -2],
    ]) {
        await page.evaluate((a) => window.show(...a), args)
        await page.screenshot({ path: fileURLToPath(new URL("./media/" + name + ".png", import.meta.url)) })
    }
} finally {
    await browser.close()
}
