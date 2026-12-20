/**
 * Game Bridge: project registry with ${VAR} paths, status, dependencies, diff, incremental sync (changed files only,
 * validation before the swap, backups, pin update), conflicts (manipulated pack, concurrent pin, lock), failure keeps
 * the last good pack, rollback, asset upgrades and Live Sync (live pack, SSE event, file serving). Everything lives in
 * temp folders; the library holds copies of one real asset with two revisions.
 */
import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import http from "node:http"
import type { AddressInfo } from "node:net"
import { parseWorld, emptyWorld } from "../src/worlds/schema"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-game-"))
process.env.FORMA_WORLDS = path.join(tmp, "worlds")
process.env.FORMA_OUTPUT = path.join(tmp, "out")
process.env.FORMA_PROJECTS = path.join(tmp, "projects.json")
process.env.FORMA_LIBRARY = path.join(tmp, "library")
const ASSET = "1964f243-02a7-4e96-8429-62bd1cd14278"
fs.mkdirSync(process.env.FORMA_LIBRARY, { recursive: true })
for (const r of [1, 2]) fs.copyFileSync(path.join("library", ASSET + "." + r + ".json"), path.join(process.env.FORMA_LIBRARY, ASSET + "." + r + ".json"))
const game = path.join(tmp, "game")
const packDir = path.join(game, "public/worlds/yard")
const configFile = path.join(game, "forma.config.json")

async function call<T = Record<string, unknown>>(op: string, input: unknown): Promise<T> {
    const { call } = await import("../src/agents/ops")
    return (await call(op, input)) as T
}
const pin = () => JSON.parse(fs.readFileSync(configFile, "utf8")).maps[0].world.revision as number

test("setup: world r1 and a game project registered through an environment variable", async () => {
    const store = await import("../src/worlds/store")
    const w = parseWorld({
        ...emptyWorld("Yard", "yard-world"),
        blocks: [
            { id: "floor", shape: "box", position: [0, -0.5, 0], size: [20, 1, 20], color: "#99aabb" },
            { id: "wall", shape: "box", position: [0, 1, 5], size: [6, 2, 0.4], color: "#556677" },
        ],
        props: [{ id: "hall-1", ref: { asset: ASSET, mode: "pinned", revision: 1 }, position: [4, 0, -4] }],
        markers: [{ id: "spawn-a", kind: "spawn", position: [0, 0, 8] }],
        colliders: [{ id: "c-wall", shape: "box", position: [0, 1, 5], size: [6, 2, 0.4] }],
    })
    assert.equal(store.save(w, 0).revision, 1)
    fs.mkdirSync(game, { recursive: true })
    fs.writeFileSync(
        configFile,
        JSON.stringify(
            { format: "forma.project", projectId: "fixture-game", name: "Fixture", runtime: { supportedPackVersions: [2] }, maps: [{ id: "yard", status: "migrated", world: { id: "yard-world", revision: 1 }, pack: "public/worlds/yard" }, { id: "old", status: "legacy" }], runtimeExceptions: [{ id: "spawn-fx", map: "yard", target: "marker:spawn-a" }] },
            null,
            2
        ) + "\n"
    )
    process.env.FIXTURE_GAME = game
    const reg = await call<{ id: string; maps: number }>("game_register", { id: "fixture-game", path: "${FIXTURE_GAME:-../nowhere}", activate: true })
    assert.deepEqual([reg.id, reg.maps], ["fixture-game", 2])
    assert.match(fs.readFileSync(process.env.FORMA_PROJECTS!, "utf8"), /\$\{FIXTURE_GAME:-\.\.\/nowhere\}/, "registry keeps the portable path")
    const list = await call<{ active: string; projects: { id: string; connected: boolean }[] }>("game_list", {})
    assert.equal(list.active, "fixture-game")
    assert.equal(list.projects[0].connected, true)
    const st = await call<{ maps: { map: string; pack?: string; state?: string; status: string }[] }>("game_status", {})
    assert.equal(st.maps[0].pack, "missing")
    assert.equal(st.maps[0].state, "broken")
    assert.equal(st.maps[1].status, "legacy")
})

test("dependencies: pinned asset revision 1 is outdated by revision 2, reverse lookup finds the map", async () => {
    const d = await call<{ assets: unknown[][]; outdated: number }>("game_dependencies", { map: "yard" })
    assert.equal(d.outdated, 1)
    assert.deepEqual(d.assets[0].slice(1, 7), [ASSET, 1, 2, null, 1, "outdated"])
    const users = await call<{ users: { project: string; map: string }[] }>("game_dependencies", { asset: ASSET })
    assert.deepEqual(users.users.map((u) => u.project + "/" + u.map), ["fixture-game/yard"])
})

test("sync: first export writes the pack, a second sync skips every file, validate passes", async () => {
    const r = await call<{ changed: number; skipped: number; revision: number; errors: number }>("game_sync", { map: "yard", revision: 1 })
    assert.equal(r.revision, 1)
    assert.ok(r.changed >= 6, "all files written")
    assert.equal(r.skipped, 0)
    const again = await call<{ unchanged?: boolean; changed: number; skipped: number }>("game_sync", { map: "yard", revision: 1 })
    assert.equal(again.unchanged, true)
    assert.equal(again.changed, 0)
    const v = await call<{ ok: boolean; maps: { reexport?: string }[] }>("game_validate", { map: "yard", reexport: true })
    assert.equal(v.ok, true)
    assert.equal(v.maps[0].reexport, "byte-identical")
    assert.equal((await call<{ maps: { state: string }[] }>("game_status", {})).maps[0].state, "update-available", "outdated asset is an available update")
})

test("diff and incremental sync of one changed block: props.glb is not rewritten, pin moves, config stays intact", async () => {
    const store = await import("../src/worlds/store")
    const w = store.get("yard-world")
    const next = { ...w, blocks: w.blocks.map((b) => (b.id === "wall" ? { ...b, position: [1, 1, 5] as [number, number, number] } : b)) }
    assert.equal(store.save(next, 1).revision, 2)
    const diff = await call<{ collections: Record<string, { changed: string[] }>; files: { changed: string[]; skipped: number } }>("game_diff", { map: "yard" })
    assert.deepEqual(diff.collections.blocks.changed, ["wall"])
    assert.ok(diff.files.changed.includes("world.glb"))
    assert.ok(!diff.files.changed.includes("props.glb"))
    const propsBefore = fs.statSync(path.join(packDir, "props.glb")).mtimeMs
    const before = fs.readFileSync(path.join(packDir, "props.glb"))
    const r = await call<{ changed: number; skipped: number; from: number; revision: number; backup: string }>("game_sync", { map: "yard" })
    assert.deepEqual([r.from, r.revision], [1, 2])
    assert.ok(r.skipped >= 2 && r.changed <= 4, "only affected files: " + JSON.stringify(r))
    assert.ok(fs.readFileSync(path.join(packDir, "props.glb")).equals(before))
    assert.ok(propsBefore > 0)
    assert.equal(pin(), 2)
    const cfg = JSON.parse(fs.readFileSync(configFile, "utf8"))
    assert.equal(cfg.runtimeExceptions[0].id, "spawn-fx", "other fields kept")
    assert.ok(r.backup, "previous pack backed up")
})

test("conflicts: manipulated pack, expectedPinned, running sync; failures keep the last good pack", async () => {
    fs.appendFileSync(path.join(packDir, "colliders.json"), " ")
    await assert.rejects(call("game_sync", { map: "yard", revision: 1 }), /changed outside Forma/)
    assert.equal((await call<{ maps: { pack: string }[] }>("game_status", {})).maps[0].pack, "modified")
    const forced = await call<{ revision: number }>("game_sync", { map: "yard", revision: 2, force: true })
    assert.equal(forced.revision, 2)
    assert.equal((await call<{ ok: boolean }>("game_validate", { map: "yard" })).ok, true)
    await assert.rejects(call("game_sync", { map: "yard", expectedPinned: 1 }), /pinned to 2/)
    const lock = path.join(process.env.FORMA_OUTPUT!, "bridge", "fixture-game", "yard", "sync.lock")
    fs.writeFileSync(lock, "{}")
    await assert.rejects(call("game_sync", { map: "yard", revision: 1 }), /Another sync/)
    fs.rmSync(lock)
    // A revision with a missing asset fails before anything is written.
    const store = await import("../src/worlds/store")
    const w = store.get("yard-world")
    store.save({ ...w, props: [...w.props, { ...w.props[0], id: "ghost", ref: { asset: "00000000-0000-4000-8000-000000000000", mode: "pinned", revision: 1 } }] }, 2)
    const snapshot = fs.readdirSync(packDir).map((f) => f + ":" + fs.statSync(path.join(packDir, f)).size)
    await assert.rejects(call("game_sync", { map: "yard", revision: 3 }), /missing assets/)
    assert.deepEqual(fs.readdirSync(packDir).map((f) => f + ":" + fs.statSync(path.join(packDir, f)).size), snapshot)
    assert.equal(pin(), 2)
    assert.equal((await call<{ ok: boolean }>("game_validate", { map: "yard" })).ok, true)
    store.save(w, 3) // r4 = r2 content again
})

test("rollback restores the previous pack and pin; a rollback can itself be rolled back", async () => {
    const list = await call<{ backups: { id: string; revision: number; valid: boolean }[]; log: unknown[] }>("game_rollback", { map: "yard", list: true })
    assert.ok(list.backups.length >= 2)
    assert.ok(list.log.length >= 2)
    assert.equal(list.backups.at(-1)!.valid, false, "backup of the manipulated pack is kept but marked")
    const r = await call<{ revision: number; from: number; restored: string; backupOfCurrent: string; skippedInvalid?: string[] }>("game_rollback", { map: "yard" })
    assert.equal(r.from, 2)
    assert.deepEqual(r.skippedInvalid, [list.backups.at(-1)!.id])
    assert.equal(pin(), r.revision)
    assert.equal((await call<{ ok: boolean }>("game_validate", { map: "yard" })).ok, true)
    const back = await call<{ revision: number }>("game_rollback", { map: "yard", backup: r.backupOfCurrent })
    assert.equal(back.revision, 2)
    assert.equal(pin(), 2)
})

test("sync changed assets: outdated pins move to revision 2 in a new world revision, then sync", async () => {
    const r = await call<{ revision: number; assetsUpgraded: number; changed: number }>("game_sync", { map: "yard", assets: true })
    assert.equal(r.assetsUpgraded, 1)
    assert.equal(r.revision, 5)
    assert.equal(pin(), 5)
    const d = await call<{ outdated: number }>("game_dependencies", { map: "yard" })
    assert.equal(d.outdated, 0)
    assert.equal((await call<{ maps: { state: string }[] }>("game_status", {})).maps[0].state, "ok")
})

test("live sync: watched map is exported to output/live, served over HTTP and announced as an event; pins untouched", async () => {
    const { createLiveHub } = await import("../src/game/live")
    await call("game_watch", { map: "yard", on: true })
    const hub = createLiveHub({ interval: 60_000 })
    const server = http.createServer((req, res) => void (hub.handle(req, res) || res.writeHead(404).end()))
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
    const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/forma-live/"
    try {
        await hub.tick()
        const live = path.join(process.env.FORMA_OUTPUT!, "live", "fixture-game", "yard")
        assert.ok(fs.existsSync(path.join(live, "manifest.json")))
        const res = await fetch(base + "fixture-game/yard/manifest.json", { headers: { origin: "http://127.0.0.1:5218" } })
        assert.equal(res.status, 200)
        assert.equal(res.headers.get("access-control-allow-origin"), "http://127.0.0.1:5218")
        assert.equal(((await res.json()) as { world: { revision: number } }).world.revision, 5)
        assert.equal((await fetch(base + "fixture-game/yard/..%2F..%2Fprojects.json")).status, 400)
        // Subscribe, change the world, expect one event naming the changed files.
        const events: { type: string; map?: string; revision?: number; changed?: string[] }[] = []
        const ctl = new AbortController()
        const sse = await fetch(base + "events?project=fixture-game", { signal: ctl.signal })
        const reader = sse.body!.getReader()
        const read = (async () => {
            let buf = ""
            for (;;) {
                const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }))
                if (done) return
                buf += new TextDecoder().decode(value)
                for (const m of buf.split("\n\n").slice(0, -1)) events.push(JSON.parse(m.replace(/^data: /, "")))
                buf = buf.split("\n\n").at(-1)!
            }
        })()
        const store = await import("../src/worlds/store")
        const w = store.get("yard-world")
        store.save({ ...w, markers: [...w.markers, { id: "spawn-b", kind: "spawn", position: [0, 0, -8], yaw: 0 }] }, 5)
        await hub.tick()
        await new Promise((r) => setTimeout(r, 200))
        ctl.abort()
        await read
        const ev = events.find((e) => e.type === "world")
        assert.ok(ev, JSON.stringify(events))
        assert.equal(ev!.revision, 6)
        assert.ok(ev!.changed!.includes("markers.json"))
        assert.ok(!ev!.changed!.includes("props.glb"), "unchanged files are not rewritten")
        // A page opening now gets the live state right away.
        const late = new AbortController()
        const res2 = await fetch(base + "events?project=fixture-game", { signal: late.signal })
        const r2 = res2.body!.getReader()
        let text = ""
        while (!text.includes('"initial":true')) text += new TextDecoder().decode((await r2.read()).value)
        late.abort()
        assert.match(text, /"revision":6/)
        assert.equal(pin(), 5, "live sync never moves the pin")
        assert.equal((await call<{ maps: { pack: string }[] }>("game_status", {})).maps[0].pack, "ok", "committed pack untouched")
    } finally {
        hub.close()
        server.close()
        await call("game_watch", { map: "yard", on: false })
    }
})

test("Kern maps retain navigation and surface data through the bridge", async () => {
    const cfg = JSON.parse(fs.readFileSync(configFile, "utf8"))
    cfg.maps[0].kern = true
    fs.writeFileSync(configFile, JSON.stringify(cfg))
    const revision = pin()
    const diff = await call<{ files: { changed: string[] } }>("game_diff", { map: "yard", to: revision })
    assert.ok(diff.files.changed.includes("surfaces.json"))
    await call("game_sync", { map: "yard", revision, expectedPinned: revision })
    const manifest = JSON.parse(fs.readFileSync(path.join(packDir, "manifest.json"), "utf8"))
    assert.equal(manifest.kern.version, 1)
    assert.ok(manifest.files.includes("surfaces.json"))
    assert.ok((await call("game_validate", { map: "yard", reexport: true })).ok)
})
