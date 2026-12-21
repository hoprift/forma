import { test } from "node:test"
import assert from "node:assert/strict"
import { Box3, Vector3 } from "three"
import { createActor, createDecoy, createHand, gripHand, gripPose, createScraps, pose } from "./actors.js"

const bounds = (g) => new Box3().setFromObject(g, true)

for (const kind of ["teddy", "robot", "kid", "monkey", "car", "clown", "soldier", "bunny", "dino"]) {
    test(kind + " rests on the floor and matches its decoy", () => {
        const actor = createActor(kind)
        const upright = bounds(actor)
        assert.ok(Math.abs(upright.min.y) < 1e-6)
        const size = upright.getSize(new Vector3())
        assert.ok(Math.abs((kind === "car" ? size.z : size.y) - (kind === "kid" ? 1.85 : 0.32)) < 0.012)
        pose(actor, { time: 3.567, speed: 2, shake: true, held: true })
        pose(actor, { time: 3.74, dead: true })
        const limp = bounds(actor)
        assert.ok(Math.abs(limp.min.y) < 1e-6)
        const decoy = createDecoy(kind)
        const still = bounds(decoy)
        assert.ok(limp.min.distanceTo(still.min) < 1e-6)
        assert.ok(limp.max.distanceTo(still.max) < 1e-6)
        assert.equal(decoy.children.length, 1)
        assert.equal(decoy.children[0].geometry, createDecoy(kind).children[0].geometry)
    })
}

test("first-person fingers extend in negative Z and the sleeves in positive Z", () => {
    for (const side of [-1, 1]) {
        const b = bounds(createHand(side))
        assert.ok(b.min.z < -0.16 && b.min.z > -0.22)
        assert.ok(b.max.z > 0.33)
    }
})

test("stance offsets cancel forward travel at walking and running speeds", () => {
    for (const kind of ["kid", "teddy"])
        for (const speed of [0.25, 1.3, 2.4]) {
            const a = createActor(kind)
            const foot = a.children[0].children[4]
            pose(a, { dt: 0, speed })
            const start = foot.getWorldPosition(new Vector3())
            const dt = 0.015
            a.position.z += speed * dt
            pose(a, { dt, speed })
            assert.ok(foot.getWorldPosition(new Vector3()).distanceTo(start) < 1e-6)
        }
})

test("step phase independent of frame rate and wheel roll does not reset at rest", () => {
    for (const kind of ["kid", "teddy", "car"]) {
        const slow = createActor(kind),
            fast = createActor(kind)
        for (let i = 0; i < 30; i++) pose(slow, { speed: 1.55, dt: 1 / 30 })
        for (let i = 0; i < 144; i++) pose(fast, { speed: 1.55, dt: 1 / 144 })
        assert.ok(Math.abs(slow.userData.steps - fast.userData.steps) < 1e-8)
        if (kind === "car") {
            const wheel = fast.getObjectByName("limb0")
            const angle = wheel.rotation.x
            pose(fast, { speed: 0, dt: 1 / 60 })
            assert.equal(wheel.rotation.x, angle)
        }
    }
})

test("stretch releases to identical rest pose, scraps reconstruct each model in metres", () => {
    for (const kind of ["teddy", "robot", "monkey", "car", "clown", "soldier", "bunny", "dino"]) {
        const a = createActor(kind),
            scraps = createScraps(kind)
        const initial = bounds(a)
        assert.equal(scraps.children.filter((m) => !m.name.startsWith("detail")).length, kind === "car" ? 5 : 6)
        assert.ok(scraps.children.filter((m) => m.name.startsWith("detail")).length >= 7)
        assert.equal(new Set(scraps.children.map((m) => m.name)).size, scraps.children.length)
        for (const piece of scraps.children) {
            assert.ok(piece.isMesh)
            assert.ok(piece.geometry.boundingBox.getCenter(new Vector3()).length() < 1e-6)
            if (!piece.name.startsWith("detail"))
                assert.equal(piece.material, a.getObjectByName(piece.name).children[0].material)
        }
        const assembled = bounds(scraps)
        assert.ok(assembled.min.distanceTo(initial.min) < 1e-6)
        assert.ok(assembled.max.distanceTo(initial.max) < 1e-6)
        pose(a, { held: true, tear: 1 })
        assert.ok(bounds(a).max.x > initial.max.x)
        pose(a, {})
        assert.ok(bounds(a).max.distanceTo(initial.max) < 1e-6)
    }
})

test("both hands close inward and reopen", () => {
    for (const side of [-1, 1]) {
        const h = createHand(side),
            before = bounds(h)
        gripHand(h, 1)
        assert.ok(bounds(h).min.z > before.min.z + 0.04)
        const tip = h.getObjectByName("finger1").getObjectByName("tip")
        assert.ok(tip.getWorldPosition(new Vector3()).x * side < -0.03)
        gripHand(h, 0)
        assert.ok(bounds(h).equals(before))
    }
})
test("stance offsets also compensate backward and lateral movement under arbitrary yaw", () => {
    for (const angle of [0, Math.PI, -Math.PI / 2, Math.PI / 2]) {
        const a = createActor("teddy"),
            speed = 0.8,
            dt = 0.01
        const foot = a.getObjectByName("limb2")
        a.rotation.y = 0.72
        const step = new Vector3(Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(speed * dt)
        a.position.add(step)
        pose(a, { dt, speed })
        const start = foot.getWorldPosition(new Vector3())
        a.position.add(step)
        pose(a, { dt, speed })
        assert.ok(foot.getWorldPosition(new Vector3()).distanceTo(start) < 1e-6)
    }
})
test("deep slides clear 23cm, including extended slides under an obstacle", () => {
    for (const kind of ["teddy", "robot", "monkey", "car", "clown", "soldier", "bunny", "dino"]) {
        const a = createActor(kind)
        for (const motionTime of [0.01, 0.4, 1.3]) {
            pose(a, { motion: "slide", lowClearance: true, motionTime, speed: 2, dt: 0.02 })
            const b = bounds(a)
            assert.ok(b.max.y <= 0.23, kind)
            assert.ok(Math.abs(b.min.y) < 0.001, kind)
        }
    }
})
test("parkour remains local and does not override held or limp poses", () => {
    for (const kind of ["teddy", "robot", "monkey", "car", "clown", "soldier", "bunny", "dino"]) {
        const a = createActor(kind)
        for (const motion of ["jump", "double", "fall", "wall", "wallrun", "mantle", "slide"]) {
            pose(a, { motion, motionTime: 0.17, vx: 3, vy: 1, vz: -1 })
            assert.ok(
                a.children[0].rotation
                    .toArray()
                    .slice(0, 3)
                    .some((x) => Math.abs(x) > 0.01)
            )
            assert.ok(a.position.length() === 0)
            for (const override of [{ held: true, tear: 0.83 }, { dead: true }]) {
                const ref = createActor(kind)
                pose(ref, override)
                pose(a, { motion, motionTime: 0.17, ...override })
                assert.ok(bounds(ref).min.distanceTo(bounds(a).min) < 1e-6)
                assert.ok(bounds(ref).max.distanceTo(bounds(a).max) < 1e-6)
            }
        }
    }
})
test("kid keeps wrists at the toy while moving and restores their size after release", () => {
    const a = createActor("kid"),
        baseline = bounds(a)
    for (const speed of [0, 2.4]) {
        pose(a, { grab: true, dt: 0.05, speed })
        for (const i of [0, 1]) {
            const wrist = a.getObjectByName("limb" + i).getObjectByName("wrist")
            const { width, height, depth } = gripPose()
            assert.ok(
                wrist
                    .getWorldPosition(new Vector3())
                    .distanceTo(new Vector3(i ? width : -width, 0.7 + height, 0.596 - depth)) < 1e-6
            )
            assert.ok(wrist.getWorldScale(new Vector3()).distanceTo(a.scale) < 1e-6)
        }
    }
    pose(a, {})
    assert.ok(bounds(a).max.distanceTo(baseline.max) < 1e-6)
})

test("open slides extend a leg and plant a hand, then recover without flattening", () => {
    for (const kind of ["teddy", "robot", "monkey", "clown", "soldier", "bunny", "dino"]) {
        const a = createActor(kind)
        const [body, head, arm, , leg] = a.children[0].children
        for (const motionTime of [0, 0.08, 0.28, 0.46, 0.54, 0.62]) {
            pose(a, { motion: "slide", motionTime })
            const b = bounds(a)
            assert.ok(b.max.y <= 0.301 && b.max.y > 0.23, kind)
            assert.ok(Math.abs(b.min.y) < 0.001, kind)
            if (motionTime === 0.28) {
                assert.ok(body.rotation.x < -0.4)
                assert.ok(Math.abs(head.rotation.x) < 0.2)
                assert.ok(leg.rotation.x < -1.2 && leg.position.z > 4)
                assert.ok(Math.abs(bounds(arm).min.y) < 0.001 && Math.abs(bounds(leg).min.y) < 0.001)
            } else if (motionTime === 0.62) assert.ok(Math.abs(body.rotation.x) < 1e-6)
        }
    }
})
test("sprinting changes the silhouette and cannot override dead poses", () => {
    for (const kind of ["kid", "teddy", "robot", "monkey", "car", "clown", "soldier", "bunny", "dino"]) {
        const a = createActor(kind)
        pose(a, { motion: "run", sprinting: true, speed: 2.5, dt: 0.05 })
        assert.ok(a.getObjectByName("body").rotation.x > 0.08)
        pose(a, { dead: true, sprinting: true, speed: 2.5 })
        const restored = bounds(a),
            decoy = bounds(createDecoy(kind))
        assert.ok(restored.max.distanceTo(decoy.max) < 1e-6 && restored.min.distanceTo(decoy.min) < 1e-6)
    }
})

test("first- and third-person fingertips align through the entire pull", () => {
    const kid = createActor("kid")
    for (const kind of ["teddy", "robot", "monkey", "clown", "soldier", "bunny", "dino", "car"]) {
        const toy = createActor(kind)
        const hands = [createHand(-1), createHand(1)]
        let previous = 0
        for (const tear of [0, 0.25, 0.5, 0.75, 1]) {
            pose(kid, { grab: true, holdingKind: kind, tear })
            pose(toy, { held: true, tear })
            const { width, height, depth } = gripPose(kind, tear)
            assert.ok(width > previous)
            previous = width
            for (const [i, hand] of hands.entries()) {
                hand.position.set(i ? width : -width, height, depth)
                gripHand(hand, 1, kind, tear)
                const external = kid.getObjectByName("limb" + (1 - i))
                for (const name of ["finger0", "finger1", "finger2", "finger3", "thumb"]) {
                    const target = hand
                        .getObjectByName(name)
                        .getObjectByName("tip")
                        .getWorldPosition(new Vector3())
                    target.set(-target.x, target.y + 0.7, 0.596 - target.z)
                    const observed = external
                        .getObjectByName(name)
                        .getObjectByName("tip")
                        .getWorldPosition(new Vector3())
                    assert.ok(observed.distanceTo(target) < 1e-6, kind + " " + name)
                }
                toy.updateMatrixWorld(true)
                hand.updateMatrixWorld(true)
                const flank = bounds(toy.getObjectByName(kind === "car" ? "body" : "limb" + i)).expandByScalar(
                    0.005
                )
                assert.ok(flank.intersectsBox(bounds(hand.getObjectByName("thumb"))), kind + " thumb at " + tear)
                assert.ok(
                    flank.intersectsBox(bounds(hand.getObjectByName("finger1"))),
                    kind + " finger at " + tear
                )
            }
        }
        pose(kid, { grab: true, holdingKind: kind, pullApart: 1 })
        assert.ok(kid.getObjectByName("wrist").getWorldPosition(new Vector3()).x < -previous - 0.2)
    }
})

test("wallrun alternates opposing limbs, turns the car upward and releases at 400 ms", () => {
    for (const kind of ["teddy", "robot", "monkey", "clown", "soldier", "bunny", "dino", "car"]) {
        const a = createActor(kind)
        const pivot = a.children[0]
        const [, , armL, armR, legL, legR] = pivot.children
        for (const motionTime of [0.1, 0.3]) {
            pose(a, { motion: "wallrun", motionTime, vy: 3 })
            assert.ok(pivot.rotation.x < (kind === "car" ? -1.4 : -0.4))
            if (kind !== "car") {
                const sign = motionTime < 0.2 ? 1 : -1
                assert.ok((armL.rotation.x - armR.rotation.x) * sign > 1)
                assert.ok((legR.rotation.x - legL.rotation.x) * sign > 1)
            }
        }
        pose(a, { motion: "wallrun", motionTime: 0.4 })
        assert.ok(Math.abs(pivot.rotation.x) < 1e-6)
        assert.ok(a.position.length() === 0)
    }
})
