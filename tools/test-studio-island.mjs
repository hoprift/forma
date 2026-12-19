import { localIslands } from "./studio-local.ts"
import { init } from "../../Studio/node_modules/@kern/runtime/index.js"
import fs from "node:fs"
import assert from "node:assert/strict"
import os from "node:os"
import path from "node:path"
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-island-"))
try {
    const request = localIslands(dir)
    const session = { project: crypto.randomUUID(), key: crypto.randomUUID() }
    const kern = await init(fs.readFileSync(new URL("../../Studio/node_modules/@kern/runtime/engine_wasm_bg.wasm", import.meta.url)))
    for (const revision of [1, 2]) {
        const { pin } = await request({
            ...session,
            ...(revision === 1 ? { action: "create" } : { action: "edit", revision: 1, base: 1, extra: true }),
        })
        assert.equal(pin.world.revision, revision)
        const restored = await localIslands(dir)({ ...session, action: "read", revision })
        assert.deepEqual(restored.pin, pin)
        const files = restored.files
        const doc = JSON.parse(Buffer.from(files["world.json"], "base64").toString("utf8"))
        assert.equal(doc.revision, revision)
        assert.equal(doc.props.filter((p) => p.id.includes("lamp")).length, revision === 1 ? 6 : 10)
        assert.equal(doc.props.filter((p) => p.id.startsWith("house")).length, 6)
        assert.deepEqual(doc.markers.map((m) => m.kind), ["spawn", "goal", "goal", "goal"])
        await assert.rejects(request({ ...session, key: crypto.randomUUID(), action: "read", revision }), /unavailable/i)
        const world = await kern.loadForma("/marea/", pin, {
            spawnId: "start",
            fetch: async (url) => new Response(Buffer.from(files[url.slice(7)], "base64")),
        })
        const game = kern.open({
            scene: "forma",
            world,
            tickRate: 60,
            markerRound: {
                countdownTicks: 0,
                limitTicks: 3600,
                targetPoints: 3,
                ordered: true,
                bindings: [{ role: "spawn", id: "start" }, ...[1, 2, 3].map((i) => ({ role: "goal", id: "gate" + i, points: 1 }))],
            },
        })
        game.start()
        for (let i = 0; i < 600 && game.round.phase === "running"; i++) game.frame(1 / 60, { x: 0, y: 1, actions: 0 })
        console.log(pin, game.round, game.actorPosition())
        assert.equal(game.round.phase, "won")
        assert.equal(game.round.score, 3)
        game.dispose()
    }
    await assert.rejects(request({ ...session, action: "edit", revision: 1, base: 1, extra: true }), /conflict/i)
} finally {
    fs.rmSync(dir, { recursive: true, force: true })
}
