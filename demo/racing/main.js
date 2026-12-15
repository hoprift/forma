// Standalone racing integration demo. It uses only the exported track pack in ./pack (forma.json, per-track
// manifests, GLBs, forma-runtime.js), the way the racing game will: preloadTrack before the race, spawn prop keys,
// clear + release + preloadTrack to switch tracks. Nothing here talks to the Forma editor.
import * as THREE from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { createForma, FormaError } from "./pack/forma-runtime.js"

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
document.body.prepend(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color("#9fc3d9")
scene.fog = new THREE.Fog("#9fc3d9", 160, 520)
scene.add(new THREE.HemisphereLight("#fff6e6", "#5d6b52", 2.2))
const sun = new THREE.DirectionalLight("#ffffff", 2)
sun.position.set(40, 80, 30)
scene.add(sun)
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshLambertMaterial({ color: "#b9ad8c" }))
ground.rotation.x = -Math.PI / 2
scene.add(ground)
const road = new THREE.Mesh(new THREE.PlaneGeometry(12, 1000), new THREE.MeshLambertMaterial({ color: "#4a4d52" }))
road.rotation.x = -Math.PI / 2
road.position.y = 0.02
scene.add(road)

const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 1400)
camera.position.set(70, 60, -40)
const controls = new OrbitControls(camera, renderer.domElement)
controls.target.set(0, 0, 60)
controls.update()

const $ = (id) => document.getElementById(id)
const manifest = await (await fetch("./pack/forma.json")).json()
const forma = await createForma(scene, manifest, {
    baseUrl: "./pack/",
    fade: 20,
    onError: (e) => console.warn("Forma:", e.code, e.message),
})

const COPIES = 3 // every prop key placed on both sides of the road, three times: multiple instances per asset
let handles = []
let loadMs = 0
let lastError = ""

// The game owns the layout. This demo lines every prop of the track up along a straight road, spaced by size.
function layout(track) {
    const out = []
    let z = 0
    for (let copy = 0; copy < COPIES; copy++)
        for (const { key } of forma.props(track)) {
            const ref = manifest.tracks[track].props[key]
            const size = ref.asset ? (manifest.assets[ref.asset]?.size ?? [4, 4, 4]) : [8, 4, 8]
            const depth = Math.max(size[0], size[2])
            const side = out.length % 2 ? 1 : -1
            out.push([key, [side * (8 + depth / 2), 0, z + depth / 2], side > 0 ? -Math.PI / 2 : Math.PI / 2])
            if (side > 0) z += depth + 3
        }
    return out
}

async function show(track) {
    for (const b of document.querySelectorAll("#tracks button")) {
        b.disabled = true
        b.setAttribute("aria-pressed", String(b.textContent === track))
    }
    lastError = ""
    forma.clear()
    handles = []
    forma.release() // free GPU memory of the previous track
    const t0 = performance.now()
    try {
        await forma.preloadTrack(track, {
            onProgress: (p) => ($("progress").firstElementChild.style.width = Math.round(((p.loaded + p.failed) / p.total) * 100) + "%"),
        })
    } catch (e) {
        // Missing GLBs stay visible as errors; the rest of the track still works. forma.retry() tries again.
        lastError = e instanceof FormaError ? e.code + ": " + e.message : String(e)
    }
    loadMs = performance.now() - t0
    for (const [key, position, rotation] of layout(track)) if (forma.has(key)) handles.push(forma.spawn(key, position, { rotation }))
    for (const b of document.querySelectorAll("#tracks button")) b.disabled = false
    hud()
}

function hud() {
    const s = forma.stats()
    $("stats").textContent =
        "track       " +
        (forma.track ?? "–") +
        "\n" +
        "props       " +
        handles.length +
        " (" +
        forma.props().length +
        " keys × " +
        COPIES +
        ")\n" +
        "assets      " +
        s.assets +
        " · files " +
        s.files +
        "\n" +
        "instances   " +
        s.instances +
        "\n" +
        "draw calls  " +
        s.drawCalls +
        "\n" +
        "load        " +
        Math.round(loadMs) +
        " ms" +
        (s.failed ? "\nfailed      " + s.failed : "") +
        (lastError ? "\n" + lastError.slice(0, 120) : "")
}

for (const t of forma.tracks()) {
    const b = document.createElement("button")
    b.textContent = t
    b.onclick = () => show(t)
    $("tracks").append(b)
}

function render() {
    forma.update(camera)
    renderer.render(scene, camera)
}
renderer.setAnimationLoop(() => {
    controls.update()
    render()
    hud()
})
addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(innerWidth, innerHeight)
})

await show(forma.tracks()[0])
// Hooks for the automated check (tests/e2e/racing-demo.mjs).
window.__racing = { forma, show, render, props: () => handles.length, loadMs: () => loadMs, error: () => lastError }
