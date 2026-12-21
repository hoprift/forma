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
        const src = path === "/objects.js" ? "./objects.js" : "../../node_modules/three" + path
        await route.fulfill({ contentType: "text/javascript", body: await readFile(new URL(src, import.meta.url)) })
    })
    await page.goto("http://preview.local/")
    await page.evaluate(async () => {
        const T = await import("three")
        const { createObjects } = await import("/objects.js")
        const r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
        r.setSize(840, 540)
        r.shadowMap.enabled = true
        r.shadowMap.type = T.PCFShadowMap
        document.body.appendChild(r.domElement)
        const scene = new T.Scene()
        const cam = new T.PerspectiveCamera(33, 840 / 540, 0.01, 100)
        const light = new T.DirectionalLight(0xffe6be, 2.4)
        light.position.set(1.7, 5, 3)
        light.castShadow = true
        light.shadow.mapSize.set(2048, 2048)
        light.shadow.camera.left = light.shadow.camera.bottom = -9
        light.shadow.camera.right = light.shadow.camera.top = 9
        light.shadow.normalBias = 0.002
        const rim = new T.DirectionalLight(0x87caff, 2.5)
        rim.position.set(-1, 2, -3)
        const floor = new T.Mesh(new T.PlaneGeometry(200, 200), new T.MeshStandardMaterial({ color: 0x39315a }))
        floor.rotation.x = -Math.PI / 2
        floor.receiveShadow = true
        scene.add(floor, light, rim, new T.HemisphereLight(0xffeeee, 0xb7beff, 1.7))
        const update = createObjects(scene)
        window.show = (x, y, z, tx, ty, tz, time, open) => {
            update({ phase: "hunt", players: [], batteries: [{ x: 3.24, z: -3, y: 0 }], delivered: 2, open }, time)
            cam.position.set(x, y, z)
            cam.lookAt(tx, ty, tz)
            r.render(scene, cam)
        }
    })
    for (const [name, ...args] of [
        ["Express", 1, 2.14, -5.82, 4, 0.73, -3, 1, 0],
        ["Kiste", -2.95, 1.64, -0.51, -4, 0.48, -3, 2, 0],
        ["Batterie", 2.84, 0.77, -1.96, 3.24, 0.25, -3, 3, 0],
        ["Befreiung", -5.67, 2.92, 0.37, -4, 0.92, -3, 4, 1],
    ]) {
        await page.evaluate((a) => window.show(...a), args)
        await page.screenshot({ path: fileURLToPath(new URL("./media/" + name + ".png", import.meta.url)) })
    }
} finally {
    await browser.close()
}
