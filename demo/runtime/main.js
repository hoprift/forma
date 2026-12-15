// Standalone Three.js scene. Every prop comes from the Forma runtime package in ./props through the helper API
// (createForma, spawn, remove, update, dispose). Nothing here talks to the Forma editor.
import * as THREE from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { createForma } from "./props/forma-runtime.js"

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
document.body.prepend(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color("#9fc3d9")
scene.fog = new THREE.Fog("#9fc3d9", 90, 240)
scene.add(new THREE.HemisphereLight("#fff6e6", "#5d6b52", 2.2))
const sun = new THREE.DirectionalLight("#ffffff", 2)
sun.position.set(30, 50, 20)
scene.add(sun)
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: "#c9b48f" }))
ground.rotation.x = -Math.PI / 2
scene.add(ground)
const promenade = new THREE.Mesh(new THREE.PlaneGeometry(12, 150), new THREE.MeshLambertMaterial({ color: "#e6dcc8" }))
promenade.rotation.x = -Math.PI / 2
promenade.position.y = 0.01
scene.add(promenade)

const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 600)
camera.position.set(34, 26, 58)
const controls = new OrbitControls(camera, renderer.domElement)
controls.target.set(0, 0, 10)
controls.update()

const forma = await createForma(scene, "./props/forma.json", { fade: 12 })

// Promenade: 150 m long, 25 sections of 6 m.
let props = 0
const spawn = (name, position, options) => (props++, forma.spawn(name, position, options))
for (let i = 0; i < 25; i++) {
    const z = -70 + i * 6
    const lamp = i % 2 ? "lamp" : "sole-piazza-lamp"
    spawn(lamp, [-6.5, 0, z])
    spawn(lamp, [6.5, 0, z], { rotation: Math.PI })
    if (i % 2 === 0) {
        spawn("bench", [-5.4, 0, z + 3], { rotation: Math.PI / 2 })
        spawn("bench", [5.4, 0, z + 3], { rotation: -Math.PI / 2 })
    }
    spawn(i % 3 ? "palm" : "oak", [-11, 0, z + 1.5], { rotation: i * 1.7, scale: 0.9 + ((i * 7) % 5) * 0.06 })
    spawn(i % 4 ? "palm" : "oak", [11, 0, z + 4], { rotation: i * 2.3, scale: 0.9 + ((i * 3) % 5) * 0.06 })
    spawn("fence", [-14, 0, z + 3], { rotation: Math.PI / 2 })
}
for (let i = 0; i < 8; i++) spawn("sole-scooter", [8.5, 0, -60 + i * 3.2], { rotation: Math.PI / 2 + (i % 2) * 0.15 })
for (let i = 0; i < 10; i++) spawn("pot", [-3.2 + (i % 2) * 6.4, 0, -66 + i * 14])
for (let i = 0; i < 6; i++) spawn("rio-fruit-crate", [3 + (i % 3) * 0.9, 0, 40 + Math.floor(i / 3) * 1.1], { rotation: i * 0.5 })

// Clusters: one call places a whole group with its relative transforms.
const corners = []
const places = [
    [24, 0, -20],
    [24, 0, 10],
    [-26, 0, 30],
]
for (const [x, y, z] of places) corners.push(forma.spawn("cafe-corner", [x, y, z], { rotation: x > 0 ? 0 : Math.PI }))

await forma.ready
document.querySelector("#add").onclick = () => {
    const a = Math.random() * Math.PI * 2
    const r = 30 + Math.random() * 40
    corners.push(forma.spawn("cafe-corner", [Math.cos(a) * r, 0, Math.sin(a) * r], { rotation: Math.random() * Math.PI * 2 }))
}
document.querySelector("#remove").onclick = () => forma.remove(corners.pop())

const statsEl = document.querySelector("#stats")
let frames = 0,
    last = performance.now(),
    fps = 0
function frame(now) {
    forma.update(camera)
    renderer.render(scene, camera)
    frames++
    if (now - last > 500) {
        fps = Math.round((frames * 1000) / (now - last))
        frames = 0
        last = now
        const s = forma.stats()
        statsEl.textContent =
            "props        " + props + "\n" + "clusters     " + corners.length + "\n" + "instances    " + s.instances + "\n" + "visible      " + s.visible + "\n" +
            "draw calls   " + s.drawCalls + "\n" + "GLB files    " + s.files + "\n" + "fps          " + fps
    }
}
renderer.setAnimationLoop(frame)
addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(innerWidth, innerHeight)
})
addEventListener("pagehide", () => forma.dispose())
// For the automated check (tests/e2e/demo.mjs).
window.__demo = { forma, props: () => props, clusters: () => corners.length, render: () => frame(performance.now()) }
