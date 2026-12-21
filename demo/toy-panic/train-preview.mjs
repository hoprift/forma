import { chromium } from "playwright"
import { readFile, writeFile } from "node:fs/promises"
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
            ["/room.js", "/objects.js", "/rail-data.json", "/train.js"].includes(path) ||
            path === "/bedroom/world.glb"
                ? "." + path
                : "../../node_modules/three" + path
        await route.fulfill({
            contentType: path.endsWith(".json") ? "application/json" : "text/javascript",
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
        const cam = new T.PerspectiveCamera(39, 840 / 540, 0.01, 100)
        const lamp = new T.PointLight(0xffaa44, 14, 9)
        lamp.position.set(-4.9, 1.9, -1.4)
        const night = new T.PointLight(0x84baff, 19, 10)
        night.position.set(5, 2.77, 0)
        scene.add(lamp, night, new T.HemisphereLight(0xffeeee, 0xb7beff, 1.75))
        await loadRoom(scene)
        const { createObjects } = await import("/objects.js")
        createObjects(scene)({ players: [], batteries: [], delivered: 0, open: 0, phase: "play" }, 0)

        const { createTrain, getTrain } = await import("/train.js")
        const update = createTrain(scene)
        const sun = new T.DirectionalLight(0xffecc9, 1.35)
        sun.position.set(1, 4, 2)
        scene.add(sun)
        window.show = (t) => {
            update({ elapsed: t }, 0)
            const { x, y, z, yaw } = getTrain(t)
            const angle = yaw - 1.12 + 0.63 * Math.sin(t * 0.94)
            const zoom = 1 + 0.37 * Math.max(0, t - 3.5)
            cam.position.set(
                x + Math.sin(angle) * zoom,
                y + 0.51 + 0.09 * Math.sin(t * 2) + 0.48 * (zoom - 1),
                z + Math.cos(angle) * zoom
            )
            cam.lookAt(x, y + 0.265, z)
            r.render(scene, cam)
        }
        window.show(0)
    })
    await page.screenshot({ path: fileURLToPath(new URL("./media/Quak-Express.png", import.meta.url)) })
    const encoded = await page.evaluate(async () => {
        const canvas = document.querySelector("canvas")
        const chunks = []
        const stream = canvas.captureStream(30)
        const recorder = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp8", videoBitsPerSecond: 5000000 })
        recorder.ondataavailable = (e) => chunks.push(e.data)
        const stopped = new Promise((resolve) => (recorder.onstop = resolve))
        recorder.start()
        const start = performance.now()
        for (;;) {
            await new Promise(requestAnimationFrame)
            const t = (performance.now() - start) / 1000
            window.show(t)
            if (t > 5.5) break
        }
        recorder.stop()
        await stopped
        const blob = new Blob(chunks, { type: "video/webm" })
        const reader = new FileReader()
        const result = new Promise((resolve) => (reader.onload = () => resolve(reader.result)))
        reader.readAsDataURL(blob)
        return result
    })
    await writeFile(
        new URL("./media/Quak-Express.webm", import.meta.url),
        Buffer.from(encoded.split(",")[1], "base64")
    )
} finally {
    await browser.close()
}

