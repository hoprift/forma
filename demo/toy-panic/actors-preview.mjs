import { chromium } from "playwright"
import { fileURLToPath } from "node:url"
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    page.on("pageerror", console.error)
    await page.route("http://preview.local/**", (route) => {
        const f = new URL(route.request().url()).pathname.slice(1)
        if (!f)
            return route.fulfill({
                contentType: "text/html",
                body: '<style>body{margin:0}</style><script type=importmap>{"imports":{"three":"./three.module.js"}}</script><body></body>',
            })
        return route.fulfill({
            contentType: "text/javascript",
            path: fileURLToPath(
                new URL(f === "actors.js" ? f : "../../node_modules/three/build/" + f, import.meta.url)
            ),
        })
    })
    await page.goto("http://preview.local/")
    await page.evaluate(async () => {
        const T = await import("three")
        const { createActor, pose, createDecoy, createScraps, createHand, gripHand, gripPose } =
            await import("./actors.js")
        const r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
        r.setSize(1280, 720)
        document.body.append(r.domElement)
        const scene = new T.Scene()
        scene.background = new T.Color(0x22244b)
        const camera = new T.OrthographicCamera(-1.05, 1.05, 0.59, -0.59, 0.01, 20)
        camera.position.z = 5
        const light = new T.DirectionalLight(0xffead9, 2.4)
        light.position.set(-4, 6, 5)
        const rim = new T.DirectionalLight(0xa6cfff, 3)
        rim.position.set(3, 3, -4)
        scene.add(light, rim, new T.HemisphereLight(0xffeeff, 0xd7b8ff, 1.69))
        const cast = []
        for (const [i, k] of [
            "teddy",
            "monkey",
            "robot",
            "bunny",
            "dino",
            "soldier",
            "clown",
            "car",
            "kid",
        ].entries()) {
            const a = createActor(k)
            scene.add(a)
            cast.push(a)
            a.position.set(i === 8 ? 0.732 : -0.899 + (i % 4) * 0.35, i === 8 ? -0.51 : i < 4 ? 0.06 : -0.42, 0)
            a.rotation.y = i === 8 ? -0.35 : 0.28
            if (i === 8) a.scale.multiplyScalar(0.49)
            else a.scale.multiplyScalar(1.12)
        }
        const render = () => r.render(scene, camera)
        render()
        window.changePose = () => {
            for (const [i, a] of cast.entries()) {
                pose(a, { time: 1, speed: 1, dead: i >= 4 && i < 8, grab: i === 8 })
                a.rotation.x = i >= 4 && i < 7 ? 0.96 : 0.17
                a.rotation.y = -0.6
                if (i === 7) a.scale.multiplyScalar(0.74)
            }
            render()
        }
        window.record = async ({ parkour, slide, grip }) => {
            const stream = r.domElement.captureStream(24)
            const recorder = new MediaRecorder(stream, { mimeType: "video/webm" })
            const chunks = []
            recorder.ondataavailable = (e) => chunks.push(e.data)
            const file = new Promise(
                (resolve) =>
                    (recorder.onstop = async () => {
                        const reader = new FileReader()
                        reader.onload = () => resolve(reader.result.split(",")[1])
                        reader.readAsDataURL(new Blob(chunks))
                    })
            )
            const teddy = createActor()
            const scraps = createScraps()
            const hands = [createHand(-1), createHand(1)]
            const demo = new T.Group()
            demo.scale.setScalar(2.4)
            demo.add(teddy, scraps, ...hands)
            scene.add(demo)
            demo.position.y = -0.34
            const offsets = scraps.children.map((m) => m.position.clone())
            const pair = new T.Group()
            if (parkour) {
                scene.add(pair)
                pair.add(cast[8], teddy)
                pair.position.set(0, -0.85, 0)
                cast[8].scale.divideScalar(0.49)
                cast[8].position.set(0, 0, 0)
                cast[8].rotation.y = 0
                teddy.position.set(0, 0.7, 0.596)
                demo.visible = false
                camera.zoom = 0.59
                camera.updateProjectionMatrix()
                for (let i = 0; i < 8; i++) {
                    cast[i].scale.multiplyScalar(1.64)
                    cast[i].rotation.y = 0.97
                }
            }
            window.poseDemo = (t, dt) => {
                pair.visible = t >= 5
                pair.rotation.y = 0.97 * Math.cos((t - 5) * 1.58)
                pose(cast[8], { dt, time: t, grab: true })
                pose(teddy, { dt, time: t, held: true })
                for (let i = 0; i < 8; i++) {
                    const a = cast[i]
                    a.visible = t < 5
                    const start = i < 4 ? 0 : -0.91
                    const motions = [
                        [0, "run"],
                        [0.5, "jump"],
                        [0.81, "double"],
                        [1.19, "fall"],
                        [1.55, "run"],
                        [1.91, "slide"],
                        [2.53, "run"],
                        [2.87, "jump"],
                        [3.1, "wall"],
                        [3.48, "fall"],
                        [3.82, "run"],
                        [4.13, "mantle"],
                        [4.36, "idle"],
                    ]
                    const [from, motion] = motions.filter(([from]) => from <= t).at(-1)
                    const phase = t - from
                    const u = t < 2 ? (t - 0.5) / 1.05 : (t - 2.87) / 0.95
                    const height = u >= 0 && u <= 1 ? 0.36 * Math.sin(u * Math.PI) : 0
                    a.position.set(
                        -1.35 + (i % 4) * 0.88,
                        start + height + 0.18 * T.MathUtils.smoothstep(t, 4.13, 4.36),
                        0
                    )
                    pose(a, {
                        dt,
                        time: t,
                        motion,
                        motionTime: phase,
                        vx: 2,
                        vy: 5 * Math.cos(Math.PI * u),
                        speed: motion === "idle" ? 0 : 1.55,
                    })
                }
            }
            if (slide) {
                const exploded = [createScraps("teddy"), createScraps("robot")]
                for (const [i, group] of exploded.entries()) {
                    scene.add(group)
                    group.scale.setScalar(2.94)
                    group.position.set(i ? 0.88 : -0.88, -0.43, 0)
                    for (const m of group.children) m.userData.base = m.position.clone()
                }
                window.slideShot = (t, dt) => {
                    pair.visible = false
                    const spread = T.MathUtils.smoothstep(t, 5.25, 6.9)
                    for (const group of exploded) {
                        group.visible = t >= 5
                        group.rotation.y = 0.35 * Math.sin(2 * t)
                        for (const [i, m] of group.children.entries()) {
                            const phi = i * 2.39
                            m.position.copy(m.userData.base)
                            if (m.name.startsWith("detail")) {
                                m.position.x += spread * 0.229 * Math.cos(phi)
                                m.position.y += spread * 0.251 * Math.sin(phi)
                                m.position.z += spread * 0.05
                                m.rotation.set(spread * 1.24, spread * phi, spread * phi)
                            } else {
                                m.position.x *= 1 + spread * 1.42
                                m.position.y += spread * (i === 1 ? 0.121 : i > 3 ? -0.104 : 0)
                                m.rotation.z = Math.sign(m.position.x) * spread * 0.53
                            }
                        }
                    }
                    const u = t % 2.5
                    for (let i = 0; i < 8; i++) {
                        const a = cast[i]
                        a.visible = t < 5
                        a.position.set(-1.35 + (i % 4) * 0.88, i < 4 ? 0.1 : -0.79, 0)
                        a.rotation.y = t >= 2.5 ? 0.24 : 0.91
                        const age = (u - 0.68) * 0.48
                        const moving = age >= 0 && age < 0.62
                        pose(a, {
                            dt: dt * 0.48,
                            time: t * 0.48,
                            motion: moving ? "slide" : "run",
                            motionTime: Math.max(age, 0),
                            lowClearance: t > 2.5 && age > 0.12 && age < 0.49,
                            speed: 2.55,
                            sprinting: true,
                        })
                    }
                    render()
                }
            }
            if (grip) {
                cast.forEach((a) => (a.visible = false))
                demo.visible = false
                const left = new T.Group(),
                    right = new T.Group(),
                    kid = createActor("kid")
                const held = ["teddy", "car", "robot", "bunny"].map((k) => [createActor(k), createActor(k)])
                scene.add(left, right)
                left.add(...hands)
                right.add(kid)
                for (const [a, b] of held) {
                    left.add(a)
                    right.add(b)
                    b.position.y = 0.7
                    b.position.z = 0.596
                    b.rotation.y = Math.PI
                }
                left.position.set(-0.515, 0.03, 0)
                left.scale.setScalar(1.38)
                right.scale.setScalar(0.9)
                window.gripShot = (t) => {
                    const i = Math.floor(t / 2) % 4
                    const [first, third] = held[i]
                    const kind = first.name
                    held.forEach(([a, b], n) => (a.visible = b.visible = i === n))
                    const u = t % 2
                    const tear = T.MathUtils.smoothstep(u, 0.45, 1.52)
                    const { width, height, depth } = gripPose(kind, tear)
                    first.position.y = kind === "car" ? -0.115 : -0.16
                    for (const a of held[i]) pose(a, { held: true, time: t, tear })
                    for (const [j, h] of hands.entries()) {
                        h.position.set((j ? 1 : -1) * width, first.position.y + height, depth)
                        gripHand(h, 1, kind, tear)
                    }
                    pose(kid, { grab: true, holdingKind: kind, time: t, tear })
                    right.rotation.y = -0.55 + 0.47 * Math.cos(2.4 * u)
                    right.position.set(0.5 - 0.535 * Math.sin(right.rotation.y), -0.86, 0)
                    render()
                }
            }
            recorder.start()
            const start = performance.now()
            let last = 0
            await new Promise((resolve) => {
                function step() {
                    const t = (performance.now() - start) / 1000
                    const dt = t - last
                    last = t
                    if (grip) window.gripShot(t)
                    else if (slide) window.slideShot(t, dt)
                    else if (parkour) window.poseDemo(t, dt)
                    else {
                        for (const [i, a] of cast.entries()) {
                            a.visible = t < 4
                            pose(a, { time: t, dt, speed: Math.min(t, 1) * (i === 8 ? 2.45 : 1.13) })
                            a.rotation.y = 0.72 * Math.sin(t * 1.52)
                        }
                        demo.visible = t >= 4
                        const tear = T.MathUtils.smoothstep(t, 5.1, 6.45),
                            free = Math.max(0, t - 6.45)
                        teddy.visible = !free
                        scraps.visible = !!free
                        pose(teddy, { time: t, dt, tear, held: true })
                        for (const [i, hand] of hands.entries()) {
                            const side = i * 2 - 1
                            gripHand(hand, 0.86 * T.MathUtils.smoothstep(t, 4.2, 5.1))
                            hand.rotation.y = side * 0.87
                            hand.position.set(
                                side * (0.3 - 0.1 * T.MathUtils.smoothstep(t, 4, 5) + 0.086 * tear),
                                0.137,
                                0.098
                            )
                        }
                        for (const [i, m] of scraps.children.entries()) {
                            const s = i % 2 ? 1 : -1
                            m.position.copy(offsets[i])
                            if (i === 2 || i === 3) m.position.set(0.15 * s, 0.143, 0.01)
                            else {
                                m.position.x += s * 0.127 * free
                                m.position.y += free * (0.15 + 0.04 * i - 0.62 * free)
                            }
                            m.rotation.z = s * (free * 1.87 + (i === 2 || i === 3 ? 1.54 : 0))
                        }
                    }
                    render()
                    if (t < 7.72) requestAnimationFrame(step)
                    else resolve()
                }
                step()
            })
            recorder.stop()
            return file
        }
        window.measure = () => {
            scene.children.filter((a) => a.isGroup).forEach((a) => scene.remove(a))
            for (let i = 0; i < 50; i++) {
                const d = createDecoy()
                d.position.set((i % 10) * 0.19 - 0.85, Math.floor(i / 10) * 0.2 - 0.44, 0)
                scene.add(d)
            }
            render()
            return r.info.render
        }
    })
    const grip = process.argv.includes("--grip")
    const slide = process.argv.includes("--slide")
    const parkour = slide || process.argv.includes("--parkour")
    if (grip || parkour || process.argv.includes("--video")) {
        const fs = await import("node:fs/promises")
        await fs.writeFile(
            new URL(
                grip
                    ? "./media/Greifen.webm"
                    : slide
                      ? "./media/Sprint.webm"
                      : parkour
                        ? "./media/Parkour.webm"
                        : "./media/Bewegung.webm",
                import.meta.url
            ),
            Buffer.from(await page.evaluate((p) => window.record(p), { parkour, slide, grip }), "base64")
        )
        if (grip) {
            for (const [n, t] of [
                ["Griff", 0.19],
                ["Ziehen", 1.56],
                ["Autogriff", 2.4],
            ]) {
                await page.evaluate((t) => window.gripShot(t), t)
                await page.screenshot({
                    path: fileURLToPath(new URL("./media/Handmodell-" + n + ".png", import.meta.url)),
                })
            }
        } else if (slide) {
            await page.screenshot({ path: fileURLToPath(new URL("./media/Einzelteile.png", import.meta.url)) })
            await page.evaluate(() => window.slideShot(1.3, 0))
            await page.screenshot({ path: fileURLToPath(new URL("./media/Rutschen.png", import.meta.url)) })
        } else if (parkour)
            await page.screenshot({ path: fileURLToPath(new URL("./media/Tragegriff.png", import.meta.url)) })
        await page.evaluate(() => window.changePose())
    } else
        for (const name of ["Figuren", "Posen"]) {
            if (name === "Posen") await page.evaluate(() => window.changePose())
            await page.screenshot({ path: fileURLToPath(new URL("./media/" + name + ".png", import.meta.url)) })
        }
    console.log(await page.evaluate(() => window.measure()))
} finally {
    await browser.close()
}
