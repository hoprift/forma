import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { on, once } from "node:events"
import test from "node:test"
import WebSocket from "ws"

const origin = "http://127.0.0.1:5196"

test("Hoprift gateway and a four-player Toy Panic match", { timeout: 25000 }, async (t) => {
    const bridge = randomUUID()
    const server = spawn(process.execPath, ["server.mjs"], {
        cwd: import.meta.dirname,
        env: { ...process.env, PORT: "0", GAME_ORIGIN: origin, HOPRIFT_BRIDGE: bridge },
        windowsHide: true,
        stdio: ["ignore", "pipe", "inherit"],
    })
    const sockets = new Set()
    t.after(async () => {
        for (const ws of sockets) ws.terminate()
        if (server.exitCode === null && server.signalCode === null) {
            const exit = once(server, "exit")
            server.kill()
            await exit
        }
    })
    let stdout = ""
    for await (const chunk of server.stdout) {
        stdout += chunk
        if (stdout.includes("\n")) break
    }
    const host = stdout.match(/127\.0\.0\.1:\d+/)?.[0]
    assert.ok(host, "isolated party server did not start")
    const headers = (id) => ({ origin, "x-hoprift-player": id, "x-hoprift-bridge": bridge })
    const request = (path, h, method = "GET") => fetch("http://" + host + path, { headers: h, method, signal: t.signal })
    const players = Array.from({ length: 4 }, () => randomUUID())
    const auth = headers(players[0])

    await t.test("only gateway players can load the public game assets", async () => {
        for (const h of [
            {},
            { ...auth, origin: "http://example.invalid" },
            { ...auth, "x-hoprift-bridge": "wrong" },
            { ...auth, "x-hoprift-player": "" },
        ]) {
            assert.equal((await request("/", h)).status, 403)
            assert.equal((await request("/party-ticket", { ...h, "x-kern": "45" }, "POST")).status, 403)
        }
        for (const path of [
            "/server.mjs",
            "/party.mjs",
            "/vendor/hoprift-sdk/server.js",
            "/package.json",
            "/feed/Prompts.log",
            "/party-ticket",
        ])
            assert.equal((await request(path, auth)).status, 404, path)
        for (const [path, mime] of [
            ["/", "text/html"],
            ["/game.js", "text/javascript"],
            ["/vendor/hoprift-sdk/game.js", "text/javascript"],
            ["/kern/index.js", "text/javascript"],
            ["/kern/engine_wasm_bg.wasm", "application/wasm"],
            ["/room-data.json", "application/json"],
            ["/bedroom/world.glb", "model/gltf-binary"],
            ["/three/build/three.module.js", "text/javascript"],
        ]) {
            const res = await request(path, auth)
            assert.equal(res.status, 200, path)
            assert.equal(res.headers.get("content-type").split(";")[0], mime)
            assert.ok((await res.arrayBuffer()).byteLength > 0)
        }
        assert.equal((await request("/party-ticket", auth, "POST")).status, 405)
    })

    async function ticket(id) {
        const res = await request("/party-ticket", { ...headers(id), "x-kern": "45" }, "POST")
        assert.equal(res.status, 200)
        assert.equal(res.headers.get("cache-control"), "no-store")
        return res.text()
    }
    async function open(id, token, path = "/party-ws", h = headers(id)) {
        const ws = new WebSocket("ws://" + host + path, token, { headers: h, handshakeTimeout: 3000 })
        sockets.add(ws)
        await once(ws, "open", { signal: t.signal })
        const messages = on(ws, "message", { close: ["close"] })
        return {
            ws,
            send(msg) {
                ws.send(JSON.stringify(msg))
            },
            async next(type, allowSnapshots = false) {
                for (;;) {
                    const { value, done } = await messages.next()
                    assert.ok(!done, "socket closed before " + type)
                    const msg = JSON.parse(value[0])
                    if (msg.type === type) return msg
                    if (allowSnapshots && !msg.type && Array.isArray(msg.players)) continue
                    // Other members' ready and join notifications may precede the expected event.
                    assert.equal(msg.type, "lobby", "expected " + type + ", received " + msg.type)
                }
            },
        }
    }

    const token = await ticket(players[0])
    for (const attempt of [
        () => open(players[1], token),
        () => open(players[0], token, "/"),
        () => open(players[0], token, "/party-ws", { ...auth, origin: "http://example.invalid" }),
        () => open(players[0], randomUUID()),
    ])
        await assert.rejects(attempt, /Unexpected server response: 401/)
    const leader = await open(players[0], token)
    await assert.rejects(open(players[0], token), /Unexpected server response: 401/)
    const duplicate = await open(players[0], await ticket(players[0]))
    assert.equal((await once(duplicate.ws, "close"))[0], 4003)
    const members = [leader]
    const join = { type: "join", mode: "party", social: true, kind: "kid" }
    leader.send({ ...join, size: 3 })
    const { code, invite } = await leader.next("welcome")
    assert.ok(code && invite)
    const lobby = await leader.next("lobby")
    assert.equal(lobby.host, lobby.id)
    assert.equal(lobby.minimum, 4)
    assert.equal(lobby.players[0].kind, "teddy")

    // A pong is a deterministic processing barrier on the host socket.
    async function cannotStart() {
        leader.send({ type: "start" })
        leader.send({ type: "ping", at: 123 })
        assert.equal((await leader.next("pong")).at, 123)
    }
    for (const id of players.slice(1)) {
        const guest = await open(id, await ticket(id))
        if (members.length === 1) {
            for (const bad of [{ room: "MISSING", invite }, { room: code, invite: randomUUID() }, { room: code }]) {
                guest.send({ ...join, ...bad })
                assert.match((await guest.next("error")).message, /Einladung/)
            }
        }
        guest.send({ ...join, room: code, invite })
        const welcome = await guest.next("welcome")
        assert.equal(welcome.code, code)
        assert.equal(welcome.invite, undefined)
        members.push(guest)
        const update = await leader.next("lobby")
        assert.equal(update.players.length, members.length)
        if (members.length === 4) await cannotStart() // still waiting for the fourth ready flag
        guest.send({ type: "ready", ready: true })
        const ready = await leader.next("lobby")
        assert.ok(ready.players.slice(1).every((p) => p.ready && p.kind === "teddy"))
        if (members.length === 3) await cannotStart() // all ready, below minimum
    }
    leader.send({ type: "start" })
    const roster = await Promise.all(members.map((p) => p.next("joined")))
    assert.equal(new Set(roster.map((p) => p.id)).size, 4)
    assert.ok(roster.every((p) => p.code === code && p.solo === false))
    assert.equal(roster.filter((p) => p.kind === "kid").length, 1)
    assert.equal(roster.filter((p) => p.kind === "teddy").length, 3)
    const snapshot = await leader.next(undefined)
    for (const p of roster) assert.equal(snapshot.players.find((actor) => actor.id === p.id)?.kind, p.kind)
    members[3].ws.close()
    assert.equal((await leader.next("lobby", true)).players.length, 3)
})
