import * as THREE from "three"
import { part, assemble } from "./objects.js"
import rail from "./rail-data.json" with { type: "json" }
export { rail }

// Local forward is +Z. This transform is also used for all server-side collisions.
export function getTrain(elapsed = 0) {
    const angle = (elapsed * rail.speed) / rail.radius
    return {
        x: rail.x + Math.cos(angle) * rail.radius,
        y: rail.y,
        z: rail.z + Math.sin(angle) * rail.radius,
        yaw: -angle,
    }
}

const ink = 0x23233b,
    plum = 0x442f58,
    ivory = 0xffedc4,
    gold = 0xffb426,
    orange = 0xf15f2b,
    violet = 0x8751bd,
    lilac = 0xc994ff,
    mint = 0x69dfc8
const glow = new THREE.MeshBasicMaterial({ color: 0xfff49e })

function engine(train) {
    assemble(train, (box, disc, orb) => {
        box(ink, 0, 0.123, 0, 0.248, 0.055, 0.668, 0.015)
        box(violet, 0, 0.155, 0, 0.323, 0.037, 0.692, 0.011)
        box(gold, 0, 0.174, 0, 0.326, 0.011, 0.692, 0.005)
        for (const s of [-1, 1]) {
            box(plum, 0, 0.108, s * 0.323, 0.314, 0.087, 0.033, 0.009)
            for (const x of [-0.104, 0.104]) {
                disc(ink, x, 0.115, s * 0.344, 0.031, 0.028, "z")
                disc(gold, x, 0.115, s * 0.357, 0.027, 0.009, "z")
            }
            for (let j = -2; j <= 2; j++) box(orange, j * 0.026, 0.105, s * 0.343, 0.013, 0.055, 0.01)
        }

        // Brass boiler, whistle, headlamp and flared smokestack.
        disc(gold, 0, 0.259, 0.137, 0.093, 0.34, "z")
        for (const z of [0.014, 0.107, 0.232, 0.298]) disc(orange, 0, 0.259, z, 0.096, 0.014, "z")
        disc(plum, 0, 0.259, 0.308, 0.085, 0.023, "z")
        disc(mint, 0, 0.259, 0.319, 0.073, 0.009, "z")
        disc(gold, 0, 0.259, 0.329, 0.057, 0.02, "z")
        disc(glow, 0, 0.259, 0.341, 0.044, 0.009, "z")
        disc(orange, 0, 0.347, 0.195, 0.041, 0.038)
        disc(ink, 0, 0.399, 0.195, 0.031, 0.084, "y", 0.048)
        disc(violet, 0, 0.447, 0.195, 0.054, 0.027)
        disc(gold, 0, 0.46, 0.195, 0.055, 0.011)
        disc(ink, 0, 0.466, 0.195, 0.042, 0.005)
        disc(orange, 0, 0.365, 0.058, 0.027, 0.05)
        orb(ivory, 0, 0.392, 0.058, 0.027)
        for (const s of [-1, 1]) {
            disc(ink, s * 0.108, 0.212, 0.147, 0.024, 0.273, "z")
            disc(ivory, s * 0.108, 0.212, 0.278, 0.026, 0.014, "z")
            for (const z of [0.037, 0.26]) disc(mint, s * 0.108, 0.212, z, 0.026, 0.018, "z")
        }

        // Open cab with a striped canopy.
        box(violet, 0, 0.229, -0.18, 0.298, 0.103, 0.293, 0.012)
        box(mint, 0, 0.272, -0.18, 0.307, 0.022, 0.298, 0.006)
        for (const s of [-1, 1]) {
            for (const z of [-0.307, -0.054]) {
                box(gold, s * 0.13, 0.346, z, 0.024, 0.177, 0.024, 0.007)
            }
            disc(plum, s * 0.15, 0.224, -0.18, 0.039, 0.013, "x")
            disc(ivory, s * 0.158, 0.224, -0.18, 0.029, 0.008, "x")
            disc(gold, s * 0.164, 0.224, -0.18, 0.02, 0.007, "x", 0.02, 6)
        }
        box(plum, 0, 0.436, -0.18, 0.35, 0.024, 0.32, 0.01)
        box(violet, 0, 0.449, -0.18, 0.347, 0.024, 0.317, 0.011)
        for (let i = -3; i <= 3; i++) box(i % 2 ? lilac : ivory, i * 0.046, 0.46, -0.18, 0.046, 0.017, 0.302, 0.007)
    })
}

function passengers(train) {
    return [-1, 1].map((s) => {
        const duck = part(train, s * 0.089, 0.286, -0.174)
        duck.rotation.y = s * 1.14
        assemble(duck, (box, disc, orb) => {
            orb(gold, 0, -0.021, 0, 0.056)
            orb(gold, 0, 0.048, 0, 0.059)
            for (const side of [-1, 1]) {
                orb(ink, side * 0.025, 0.058, 0.051, 0.009)
                orb(ivory, side * 0.024, 0.061, 0.058, 0.003)
                orb(orange, side * 0.039, 0.036, 0.041, 0.008)
            }
            box(orange, 0, 0.036, 0.061, 0.047, 0.016, 0.028, 0.007)
            disc(plum, 0, 0.099, 0, 0.048, 0.028, "y", 0.052)
            disc(gold, 0, 0.093, 0, 0.049, 0.008)
            disc(mint, 0, 0.114, 0, 0.053, 0.008)
            box(ink, 0, 0.088, 0.044, 0.073, 0.007, 0.055, 0.003)
            orb(ivory, 0, 0.103, 0.048, 0.008)
        })
        const wing = part(duck, -s * 0.046, 0.004, 0.025)
        assemble(wing, (box, disc, orb) => {
            box(gold, 0, 0.028, 0.01, 0.024, 0.057, 0.033, 0.011)
            orb(ivory, 0, 0.06, 0.012, 0.021)
        })
        return { duck, wing, s }
    })
}

const wheelRadius = 0.071
function chassis(train) {
    const wheels = [],
        rods = []
    for (const z of [-0.219, -0.073, 0.073, 0.219]) {
        const axle = part(train, 0, wheelRadius, z)
        assemble(axle, (box, disc) => {
            disc(ink, 0, 0, 0, 0.024, rail.gauge, "x")
            for (const s of [-1, 1]) {
                const x = (s * rail.gauge) / 2
                disc(ink, x, 0, 0, wheelRadius, 0.041, "x", wheelRadius, 32)
                disc(ivory, x + s * 0.021, 0, 0, 0.061, 0.006, "x")
                disc(orange, x + s * 0.025, 0, 0, 0.052, 0.006, "x")
                disc(plum, x + s * 0.028, 0, 0, 0.04, 0.004, "x")
                for (let i = 0; i < 6; i++)
                    disc(
                        gold,
                        x + s * 0.03,
                        0.033 * Math.cos((i * Math.PI) / 3),
                        0.033 * Math.sin((i * Math.PI) / 3),
                        0.007,
                        0.003,
                        "x",
                        0.007,
                        8
                    )
                disc(mint, x + s * 0.031, 0, 0, 0.019, 0.006, "x")
            }
        })
        wheels.push(axle)
    }
    for (const s of [-1, 1]) {
        const rod = part(train, s * 0.174, 0, 0)
        assemble(rod, (box, disc) => {
            box(ivory, 0, 0, 0, 0.008, 0.017, 0.438, 0.003)
            for (const axle of wheels) {
                disc(gold, 0, 0, axle.position.z, 0.015, 0.017, "x")
                disc(ink, s * 0.008, 0, axle.position.z, 0.008, 0.006, "x", 0.008, 6)
            }
        })
        rods.push(rod)
    }
    return (angle) => {
        for (const axle of wheels) axle.rotation.x = angle
        for (const rod of rods) {
            rod.position.y = wheelRadius + 0.033 * Math.cos(angle)
            rod.position.z = 0.033 * Math.sin(angle)
        }
    }
}

export function createTrain(scene) {
    const train = part(scene)
    train.name = "Quak-Express"
    engine(train)
    const riders = passengers(train),
        spin = chassis(train)
    const smoke = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(1, 1),
        new THREE.MeshBasicMaterial({ color: 0xffecdf, transparent: true, opacity: 0.65, depthWrite: false }),
        8
    )
    smoke.frustumCulled = false
    scene.add(smoke)
    const puff = new THREE.Object3D()
    let t
    return function update(state, dt = 0) {
        // Interpolate packet cadence, but snap to a new round or after a long pause.
        const clock = state.elapsed ?? 0
        if (dt <= 0 || t == null || Math.abs(clock - t) > 0.16) t = clock
        else t = THREE.MathUtils.damp(t + dt, clock, 10, dt)
        const { x, y, z, yaw } = getTrain(t)
        train.position.set(x, y, z)
        train.rotation.y = yaw
        spin((t * rail.speed) / wheelRadius)
        for (const { duck, wing, s } of riders) {
            duck.rotation.z = s * 0.07 * Math.sin(6 * t)
            duck.position.y = 0.286 + 0.004 * Math.sin(11 * t + s)
            wing.rotation.z = s * (0.86 + 0.68 * Math.sin(10 * t + s))
        }
        for (let i = 0; i < smoke.count; i++) {
            const age = (t + i / smoke.count) % 1
            const p = getTrain(t - age * 0.74)
            puff.position.set(
                p.x + 0.195 * Math.sin(p.yaw) + 0.025 * Math.sin(i + t * 3) * age,
                p.y + 0.478 + 0.28 * age,
                p.z + 0.195 * Math.cos(p.yaw)
            )
            puff.scale.setScalar((0.024 + 0.046 * age) * Math.min(1, (1 - age) * 3.2))
            puff.updateMatrix()
            smoke.setMatrixAt(i, puff.matrix)
        }
        smoke.instanceMatrix.needsUpdate = true
    }
}

