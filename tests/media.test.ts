import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import os from "node:os"
import { Bone, Group, Vector3 } from "three"
import { call } from "../src/agents/ops"
import { createMedia } from "../forma-media.js"

function rig(size: number, mix: boolean) {
    const root = new Group()
    root.rotation.y = 0.73
    for (const side of ["Left", "Right"]) {
        const sign = side === "Left" ? 1 : -1
        function chain(names: string[], arm: boolean) {
            let parent: Group | Bone = root
            for (const [i, name] of names.entries()) {
                const bone = new Bone()
                bone.name = (mix ? "mixamorig" : "") + side + name
                if (!i) bone.position.set(sign * 0.16, arm ? 1.5 : 1, 0)
                else bone.position.y = -size * (arm ? 0.7 : 1)
                if (!i && mix && arm) bone.rotation.z = (sign * Math.PI) / 2
                parent.add(bone)
                parent = bone
            }
        }
        chain(mix ? ["UpLeg", "Leg", "Foot"] : ["UpperLeg", "LowerLeg", "Foot"], false)
        chain(mix ? ["Arm", "ForeArm", "Hand"] : ["UpperArm", "LowerArm", "Hand"], true)
    }
    return root
}

test("pinned export, cross-rig motion, loop contacts, stop and revision guards", async (t) => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-media-test-"))
    const old = { ...process.env }
    t.after(() => {
        for (const k of ["FORMA_OUTPUT", "FORMA_LIBRARY"])
            if (old[k] === undefined) delete process.env[k]
            else process.env[k] = old[k]
        fs.rmSync(temp, { recursive: true, force: true })
    })
    process.env.FORMA_OUTPUT = temp
    process.env.FORMA_LIBRARY = path.join(temp, "library")
    fs.cpSync("library/media", path.join(temp, "library/media"), { recursive: true })
    const { folder, refs } = (await call("media_export", { refs: ["run@1"] })) as { folder: string; refs: string[] }
    assert.deepEqual(refs, ["run@1", "step-dry@1"])
    const manifest = JSON.parse(fs.readFileSync(path.join(folder, "media.json"), "utf8"))
    const media = createMedia(manifest, folder + "/")
    const file = media.soundURL("step-dry@1")
    assert.equal(fs.readFileSync(file).toString("ascii", 8, 12), "WAVE")
    assert.throws(() => media.bind(new Group(), "run@1"), /joint/)
    const poses = []
    for (const mix of [false, true]) {
        const size = mix ? 0.62 : 0.35
        const root = rig(size, mix)
        const events: string[] = []
        const rest = root.children.map((c) => c.quaternion.clone())
        const player = media.bind(root, "run@1", { onCue: ({ side }: { side: string }) => events.push(side) })
        player.update(0.08)
        const directions = root.children.map((c) => {
            const v = c.children[0].getWorldPosition(new Vector3()).sub(c.getWorldPosition(new Vector3()))
            assert.ok(Math.abs(v.length() - size * (c.name.includes("Arm") ? 0.7 : 1)) < 1e-6)
            return v.normalize()
        })
        poses.push(directions)
        player.update(0.24)
        player.update(0.17, 2)
        assert.deepEqual(events, ["left", "right", "left"])
        player.stop()
        root.children.forEach((c, i) => assert.ok(c.quaternion.angleTo(rest[i]) < 1e-6))
    }
    poses[0].forEach((v, i) => assert.ok(v.distanceTo(poses[1][i]) < 1e-6))
    await assert.rejects(call("media_save", { id: "step-dry", file, expectedRevision: 0 }), /revision/)
    await call("media_save", { id: "step-dry", file, expectedRevision: 1 })
    await assert.rejects(call("media_export", { refs: ["../run@1"] }))
    await assert.rejects(call("media_export", { refs: ["run@2"] }), /Unknown/)
    assert.deepEqual(((await call("media_export", { refs: ["run@1"] })) as any).refs, refs)
})
