import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { call } from "../src/agents/ops"
import { verifyPack, savePack, isSample } from "../src/library/media-packs"

test("game exports and individual sample reuse", async (t) => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-pack-test-"))
    const old = { ...process.env }
    t.after(() => {
        for (const k of ["FORMA_OUTPUT", "FORMA_LIBRARY"])
            if (old[k] === undefined) delete process.env[k]
            else process.env[k] = old[k]
        fs.rmSync(temp, { recursive: true, force: true })
    })
    process.env.FORMA_LIBRARY = "library"
    process.env.FORMA_OUTPUT = temp
    const games = ["riptide@1", "apex-rush@1", "apex-motion@1", "riptide-motion@1"]
    const { folder } = (await call("media_export", { refs: games })) as { folder: string }
    const all = games.flatMap((key) => Object.keys(verifyPack(key, path.join(folder, key)).files).filter(isSample))
    assert.equal(all.length, 41)
    for (const key of games.slice(2)) {
        for (const file of Object.keys(verifyPack(key).files)) {
            const motion = await import(pathToFileURL(path.join(folder, key, file)).href)
            assert.ok(
                Object.values(motion).some((fn) => typeof fn === "function"),
                file
            )
        }
    }
    const springbok = "apex-motion@1/safari-springbok.js"
    assert.deepEqual(await call("media_list", { query: "gallop" }), [[springbok, "module", "gallop"]])
    const clips = (await call("media_export", { refs: [springbok, "riptide@1/avatar-motion.js"] })) as { folder: string; refs: string[] }
    assert.deepEqual(clips.refs, [springbok, "riptide@1/avatar-motion.js", "riptide@1/emote.js"])
    const { gallop } = await import(pathToFileURL(path.join(clips.folder, springbok)).href)
    const buck = { position: { y: 0 }, rotation: { x: 0 } }
    gallop(Math.PI / 10, () => {}, buck)
    assert.equal(buck.position.y, 0.47)
    const shot = "riptide@1/sounds/ak-47.wav"
    assert.ok(((await call("media_list", { query: "ak-47" })) as string[][]).some(([key]) => key === shot))
    const refs = [shot, "apex-rush@1/samples/emotes/disco.flac", "apex-rush@1/samples/impacts/impactGlass_medium_001.ogg"]
    const single = (await call("media_export", { refs })) as { folder: string }
    const manifest = JSON.parse(fs.readFileSync(path.join(single.folder, "media.json"), "utf8"))
    for (const key of refs) assert.deepEqual(fs.readFileSync(path.join(single.folder, manifest[key])), fs.readFileSync(path.join(folder, key)))
    assert.equal(fs.existsSync(path.join(single.folder, "riptide@1/audio.js")), false)
    await assert.rejects(call("media_export", { refs: ["riptide@1/../secret.wav"] }))
    const copy = path.join(folder, "riptide@1")
    fs.appendFileSync(path.join(copy, "audio.js"), " ")
    assert.throws(() => verifyPack("riptide@1", copy), /Changed/)
    process.env.FORMA_LIBRARY = path.join(temp, "isolated")
    savePack("demo", 0, "fixture", copy)
    assert.throws(() => savePack("demo", 0, "fixture", copy), /revision/)
})
