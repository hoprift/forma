import * as THREE from "three"
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

// One vertex-coloured mesh per rigid moving part, plus separate emissive details.
export function part(parent, x = 0, y = 0, z = 0) {
    const node = new THREE.Group()
    node.position.set(x, y, z)
    parent.add(node)
    return node
}
const dark = 0x202041,
    red = 0xe63842,
    wine = 0x85243a,
    gold = 0xffac20,
    cream = 0xffebae,
    teal = 0x18b9ad,
    navy = 0x0d5577,
    plum = 0x582e4c,
    cherry = 0xf66b45
const lacquer = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56 })
const lamp = new THREE.MeshBasicMaterial({ color: 0xfff492 })
const live = new THREE.MeshBasicMaterial({ color: 0x73fff0 })
export function assemble(parent, build) {
    const pieces = []
    const glow = new Map()
    function add(g, c, x, y, z, axis) {
        if (axis === "z") g.rotateX(Math.PI / 2)
        if (axis === "x") g.rotateZ(-Math.PI / 2)
        g.translate(x, y, z)
        if (c.isMaterial) {
            if (!glow.has(c)) glow.set(c, [])
            glow.get(c).push(g.index ? g.toNonIndexed() : g)
            return
        }
        const a = g.index ? g.toNonIndexed() : g
        a.deleteAttribute("uv")
        const rgb = new THREE.Color(c)
        const colors = new Float32Array(a.attributes.position.count * 3)
        for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i)
        a.setAttribute("color", new THREE.BufferAttribute(colors, 3))
        pieces.push(a)
    }
    build(
        (c, x, y, z, w, h, d, r = 0) =>
            add(r ? new RoundedBoxGeometry(w, h, d, 1, r) : new THREE.BoxGeometry(w, h, d), c, x, y, z),
        (c, x, y, z, r, h, axis = "y", top = r, n = 16) =>
            add(new THREE.CylinderGeometry(top, r, h, n), c, x, y, z, axis),
        (c, x, y, z, r) => add(new THREE.SphereGeometry(r, 12, 8), c, x, y, z)
    )
    for (const [material, shapes] of glow) parent.add(new THREE.Mesh(mergeGeometries(shapes), material))
    const mesh = new THREE.Mesh(mergeGeometries(pieces), lacquer)
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
}
function toyChest(scene) {
    const root = part(scene, -4, 0, -3)
    assemble(root, (box, disc) => {
        box(plum, 0, 0.09, 0, 1.37, 0.13, 0.95, 0.04)
        for (const s of [-1, 1]) {
            box(wine, s * 0.64, 0.43, 0, 0.08, 0.67, 0.95)
            box(wine, 0, 0.43, s * 0.446, 1.23, 0.67, 0.07)
            for (let i = 0; i < 3; i++) {
                box(i === 1 ? cherry : red, 0, 0.235 + i * 0.202, s * 0.479, 1.23, 0.19, 0.05, 0.014)
                box(i === 1 ? cherry : red, s * 0.682, 0.235 + i * 0.202, 0, 0.05, 0.19, 0.8, 0.014)
            }
            for (const u of [-1, 1]) {
                box(plum, s * 0.598, 0.065, u * 0.397, 0.165, 0.13, 0.15, 0.025)
                box(gold, s * 0.646, 0.46, u * 0.44, 0.145, 0.69, 0.155, 0.026)
                for (const y of [0.24, 0.66]) disc(cream, s * 0.644, y, u * 0.517, 0.023, 0.012, "z")
            }
            box(plum, s * 0.713, 0.516, 0, 0.04, 0.16, 0.34, 0.018)
            box(gold, s * 0.744, 0.52, 0, 0.07, 0.07, 0.32, 0.022)
            disc(gold, s * 0.42, 0.797, -0.483, 0.045, 0.22, "x")
        }
        box(gold, 0, 0.15, 0, 1.425, 0.074, 1.01, 0.018)
        for (const s of [-1, 1]) {
            box(plum, 0, 0.754, s * 0.46, 1.425, 0.062, 0.098, 0.016)
            box(plum, s * 0.659, 0.754, 0, 0.104, 0.062, 0.827, 0.012)
        }
        box(plum, 0, 0.639, 0.511, 0.285, 0.28, 0.05, 0.025)
    })
    const lid = part(root, 0, 0.792, -0.49)
    assemble(lid, (box, disc) => {
        box(red, 0, 0.096, 0.49, 1.44, 0.19, 1.04, 0.068)
        box(gold, 0, 0.033, 0.49, 1.46, 0.06, 1.055, 0.019)
        box(wine, 0, 0.178, 0.49, 1.05, 0.038, 0.72, 0.017)
        disc(gold, 0, 0.2, 0.49, 0.204, 0.014)
        disc(cream, 0, 0.211, 0.49, 0.167, 0.012)
        disc(plum, 0, 0.221, 0.455, 0.072, 0.012)
        box(plum, 0, 0.221, 0.548, 0.079, 0.012, 0.122)
        for (const s of [-1, 1]) {
            box(gold, s * 0.564, 0.112, 0.49, 0.108, 0.174, 1.045, 0.04)
            disc(cream, s * 0.565, 0.2, 0.49, 0.024, 0.009)
        }
        box(gold, 0, -0.055, 1.03, 0.22, 0.33, 0.06, 0.029)
        disc(cream, 0, -0.134, 1.064, 0.119, 0.024, "z")
        disc(dark, 0, -0.114, 1.081, 0.04, 0.018, "z")
        box(dark, 0, -0.159, 1.081, 0.04, 0.066, 0.019)
    })
    let lastCount = 0,
        bounce = -1,
        last = 0
    return (state, t) => {
        const count = state.players.filter((p) => p.caged).length
        if (count > lastCount) bounce = t
        lastCount = count
        const target = state.open > 0 ? 1.96 : Math.max(0, 1 - 3 * (t - bounce)) * 0.42
        lid.rotation.x = THREE.MathUtils.damp(lid.rotation.x, -target, 14, Math.max(0, t - last))
        root.rotation.z = count ? Math.sin(38 * t) * Math.max(0, Math.sin(3 * t) - 0.87) * 0.085 : 0
        last = t
    }
}

function express(scene) {
    const train = part(scene, 4, 0, -3)
    const wheels = []
    assemble(train, (box, disc, orb) => {
        // Locomotive and open battery tender
        box(wine, 0, 0.25, -0.417, 0.74, 0.15, 1.43, 0.033)
        box(red, 0, 0.324, -0.417, 0.76, 0.072, 1.44, 0.02)
        box(gold, 0, 0.358, -0.417, 0.77, 0.024, 1.444)
        box(navy, 0, 0.246, 0.814, 0.74, 0.16, 0.82, 0.018)
        box(teal, 0, 0.356, 0.814, 0.76, 0.132, 0.836, 0.023)
        box(gold, 0, 0.434, 0.814, 0.78, 0.045, 0.84, 0.014)
        box(dark, 0, 0.213, 0.347, 0.13, 0.073, 0.27, 0.012)
        for (const z of [-0.89, -0.524, -0.055, 0.621, 1.028]) {
            const r = z === -0.055 ? 0.216 : 0.156
            disc(dark, 0, r, z, 0.039, 0.71, "x")
            const axle = part(train, 0, r, z)
            wheels.push({ axle, r })
            assemble(axle, (bar, cyl) => {
                for (const s of [-1, 1]) {
                    cyl(dark, s * 0.368, 0, 0, r, 0.088, "x")
                    cyl(cream, s * 0.414, 0, 0, r * 0.847, 0.014, "x")
                    cyl(red, s * 0.425, 0, 0, r * 0.746, 0.015, "x")
                    cyl(gold, s * 0.44, 0, 0, r * 0.32, 0.035, "x")
                    cyl(cream, s * 0.44, r * 0.54, 0, r * 0.096, 0.017, "x")
                }
            })
        }
        disc(teal, 0, 0.553, -0.697, 0.235, 0.77, "z")
        for (const z of [-1.068, -0.758, -0.392]) disc(gold, 0, 0.553, z, 0.244, 0.04, "z")
        disc(navy, 0, 0.553, -1.103, 0.218, 0.048, "z")
        disc(dark, 0, 0.553, -1.131, 0.177, 0.024, "z")
        disc(gold, 0, 0.553, -1.155, 0.125, 0.043, "z")
        disc(lamp, 0, 0.553, -1.181, 0.101, 0.024, "z")
        for (const s of [-1, 1]) {
            disc(dark, s * 0.248, 0.251, -1.166, 0.066, 0.094, "z")
            disc(gold, s * 0.248, 0.251, -1.219, 0.071, 0.033, "z")
        }
        disc(navy, 0, 0.866, -0.914, 0.087, 0.198, "y", 0.122)
        disc(red, 0, 0.982, -0.914, 0.147, 0.072)
        disc(dark, 0, 1.019, -0.914, 0.108, 0.008)
        disc(gold, 0, 0.814, -0.559, 0.076, 0.111)
        orb(cream, 0, 0.864, -0.559, 0.075)
        box(navy, 0, 0.621, -0.019, 0.686, 0.543, 0.594, 0.04)
        for (const s of [-1, 1]) {
            box(cream, s * 0.344, 0.726, -0.017, 0.026, 0.267, 0.452, 0.012)
            for (const z of [-0.115, 0.081]) {
                box(dark, s * 0.36, 0.727, z, 0.016, 0.217, 0.168, 0.007)
                box(teal, s * 0.37, 0.796, z, 0.006, 0.02, 0.132)
            }
            disc(gold, s * 0.357, 0.487, -0.016, 0.082, 0.042, "x")
            box(lamp, s * 0.19, 0.755, 0.287, 0.188, 0.186, 0.024, 0.012)
        }
        box(gold, 0, 0.907, -0.016, 0.79, 0.05, 0.704, 0.023)
        box(red, 0, 0.961, -0.016, 0.826, 0.091, 0.734, 0.04)
        box(cherry, 0, 1.006, -0.016, 0.68, 0.045, 0.61, 0.022)
        for (let i = 0; i < 3; i++) {
            const x = (i - 1) * 0.233
            disc(navy, x, 0.47, 0.813, 0.108, 0.055)
            disc(dark, x, 0.502, 0.813, 0.086, 0.013)
            box(dark, x, 0.361, 1.235, 0.187, 0.088, 0.024, 0.009)
        }
    })
    const slots = [0, 1, 2].map((i) => {
        const slot = part(train, (i - 1) * 0.233, 0.492, 0.813)
        slot.add(new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.076, 0.039, 16), live))
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.149, 0.055, 0.014), live)
        strip.position.set(0, -0.131, 0.434)
        slot.add(strip)
        return slot
    })
    const steamMat = new THREE.MeshBasicMaterial({
        color: 0xb6d9fc,
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
    })
    const puff = new THREE.IcosahedronGeometry(1, 1)
    const steam = Array.from({ length: 6 }, () => {
        const cloud = new THREE.Mesh(puff, steamMat)
        train.add(cloud)
        return cloud
    })
    let departure
    return (state, t) => {
        if (state.phase === "end" && state.winner === "toys") departure ??= t
        else departure = undefined
        const travel = departure === undefined ? 0 : Math.min(5, (t - departure) ** 2 * 1.9)
        train.position.z = -3 - travel
        train.visible = travel < 4
        for (const { axle, r } of wheels) axle.rotation.x = -travel / r
        slots.forEach((s, i) => (s.visible = i < state.delivered))
        const ready = state.phase === "panic" || travel > 0
        steam.forEach((s, i) => {
            const p = (t * (ready ? 1.4 : 0.64) + i / steam.length) % 1
            s.position.set(Math.sin(t * 5 + i) * p * 0.087, 1.023 + p * 0.78, -0.914 + p * p * (ready ? 0.82 : 0.31))
            s.scale.setScalar((0.065 + p * 0.13) * Math.min(1, (1 - p) * 4))
        })
    }
}

function battery(scene) {
    const cell = part(scene)
    assemble(cell, (box, disc) => {
        disc(dark, 0, 0.108, 0, 0.068, 0.216)
        disc(gold, 0, 0.168, 0, 0.069, 0.077)
        disc(cream, 0, 0.22, 0, 0.036, 0.03)
        disc(live, 0, 0.019, 0, 0.069, 0.015)
        disc(live, 0, 0.131, 0, 0.07, 0.012)
        for (const s of [-1, 1]) {
            box(dark, 0, 0.171, s * 0.069, 0.042, 0.01, 0.004)
            box(dark, 0, 0.171, s * 0.069, 0.01, 0.042, 0.004)
            for (let i = 0; i < 3; i++) box(lamp, 0, 0.048 + i * 0.028, s * 0.068, 0.058, 0.017, 0.007)
        }
    })
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.145, 0.158, 32), live)
    halo.rotation.x = -Math.PI / 2
    scene.add(halo)
    const arrow = part(scene)
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.104, 4), lamp)
    tip.rotation.x = Math.PI
    arrow.add(tip)
    return (b, t) => {
        cell.visible = !!b && !b.delivered
        halo.visible = arrow.visible = cell.visible && !b.heldBy
        if (!cell.visible) return
        cell.position.set(b.x, b.y + (b.heldBy ? 0 : 0.05 + 0.025 * Math.cos(4 * t)), b.z)
        cell.rotation.y = t * 1.7
        halo.position.set(b.x, b.y + 0.007, b.z)
        halo.scale.setScalar(1 + 0.15 * Math.sin(4 * t))
        arrow.position.copy(cell.position)
        arrow.position.y += 0.368
        arrow.rotation.y = t
    }
}
export function createObjects(scene) {
    const chest = toyChest(scene)
    const train = express(scene)
    const cells = Array.from({ length: 3 }, () => battery(scene))
    return function update(state, time) {
        chest(state, time)
        train(state, time)
        cells.forEach((cell, i) => cell(state.batteries[i], time + i * 1.8))
    }
}

