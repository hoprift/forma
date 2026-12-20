import * as T from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { build, stats } from "../../model.ts"
import { ready, level, dispose } from "../../quality.ts"
import { items } from "../../output/prop-qa/all.json"

async function start() {
    await ready
    const stage = document.querySelector("main")
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    stage.append(renderer.domElement)
    const scene = new T.Scene(),
        camera = new T.PerspectiveCamera(32, 1, 0.005, 500)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.maxPolarAngle = Math.PI * 0.5
    const sun = new T.DirectionalLight(0xfff2d9, 2.24),
        fill = new T.DirectionalLight(0xd0eaff, 1.22)
    sun.position.set(5, 9, 5)
    fill.position.set(-4, 5, -4)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.normalBias = 0.006
    sun.shadow.bias = -0.00032
    Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 6, far: 18 })
    sun.shadow.camera.updateProjectionMatrix()
    const floor = new T.Mesh(new T.PlaneGeometry(200, 200), new T.ShadowMaterial({ opacity: 0.32 }))
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.003
    floor.receiveShadow = true
    scene.add(sun, fill, new T.HemisphereLight(0xfffaff, 0xffe6de, 1.64), floor)
    let active = 2,
        variant = 1,
        mesh
    const draw = () => renderer.render(scene, camera)
    function reset() {
        const s = items[active].originalStats.size
        const factor = 3 / Math.max(...s)
        controls.target.set(0, s[1] * factor * 0.5, 0)
        camera.position
            .copy(controls.target)
            .addScaledVector(
                new T.Vector3(0.58, active === 0 ? 0.12 : 0.42, 1).normalize(),
                7.2 * Math.max(1, 1 / camera.aspect)
            )
        controls.update()
        draw()
    }
    function display(fit) {
        const item = items[active]
        if (mesh) {
            scene.remove(mesh)
            dispose(mesh)
        }
        const base = build(variant ? item.asset : item.original)
        mesh = variant > 1 ? level(base, variant - 1) : base
        if (mesh !== base) dispose(base)
        mesh.scale.setScalar(3 / Math.max(...item.originalStats.size))
        mesh.castShadow = mesh.receiveShadow = true
        scene.add(mesh)
        document.querySelector("h1").textContent = item.asset.name
        document.querySelector("output").textContent =
            stats(mesh).triangles.toLocaleString("de-DE") + " Dreiecke   ·   " + stats(mesh).size.join(" × ") + " m"
        for (const [name, id] of [
            ["nav", active],
            ["aside", variant],
        ])
            document.querySelectorAll(name + " button").forEach((el, k) => el.setAttribute("aria-pressed", String(k === id)))
        if (fit) reset()
        draw()
    }
    const select = document.querySelector("select")
    for (const [label, group] of Object.entries({ Insel: "island", Lager: "camp", Ausrüstung: "gear", Fundstücke: "items" })) {
        const opt = document.createElement("optgroup")
        opt.label = label
        items.forEach((item, i) => {
            if (item.group === group) opt.append(new Option(item.asset.name, String(i)))
        })
        select.append(opt)
    }
    function choose(i) {
        active = (i + items.length) % items.length
        select.value = String(active)
        display(true)
    }
    select.onchange = () => choose(Number(select.value))
    document.querySelector("#prev").onclick = () => choose(active - 1)
    document.querySelector("#next").onclick = () => choose(active + 1)
    document.querySelectorAll("aside button").forEach(
        (e, i) =>
            (e.onclick = () => {
                variant = i
                display(false)
            })
    )
    document.querySelector("#reset").onclick = reset
    controls.addEventListener("change", draw)
    new ResizeObserver(() => {
        renderer.setSize(stage.clientWidth, stage.clientHeight)
        camera.aspect = stage.clientWidth / stage.clientHeight
        camera.updateProjectionMatrix()
        reset()
    }).observe(stage)
    choose(active)
}
start()
