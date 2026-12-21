import assert from "node:assert/strict"
import test from "node:test"
import { Scene, Box3 } from "three"
import { createTrain, getTrain, rail } from "./train.js"

test("Lok fährt tangential, wiederholt die Runde und folgt bei Reset dem Server", () => {
    const scene = new Scene()
    const update = createTrain(scene)
    const train = scene.getObjectByName("Quak-Express")
    const period = (2 * Math.PI * rail.radius) / rail.speed
    const near = (a, b) => assert.ok(Math.abs(a - b) < 0.00001)
    for (const time of [0, period / 4, period / 2, (period * 3) / 4, period, 81, 0]) {
        const p = getTrain(time),
            q = getTrain(time + 0.00001)
        near(Math.hypot(p.x - rail.x, p.z - rail.z), rail.radius)
        near((q.x - p.x) * 1e5, rail.speed * Math.sin(p.yaw))
        near((q.z - p.z) * 1e5, rail.speed * Math.cos(p.yaw))
        update({ elapsed: time }, 1 / 60)
        near(train.position.x, p.x)
        near(train.position.z, p.z)
        near(train.rotation.y, p.yaw)
        const bounds = new Box3().setFromObject(train, true)
        // The 32-sided rim deviates by at most 0.342 mm from a true circle.
        assert.ok(Math.abs(bounds.min.y - rail.y) < 0.00035)
        assert.ok(bounds.max.y <= rail.y + Math.max(...rail.boxes.map((b) => b.y + b.h)))
    }
})

