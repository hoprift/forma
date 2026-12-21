import http from "node:http"
import fs from "node:fs"
import path from "node:path"
import { WebSocketServer } from "ws"
import { Matchmaker } from "./party.mjs"
process.chdir(import.meta.dirname)
const boxes = JSON.parse(fs.readFileSync("room-data.json"))
const { HOPRIFT_BRIDGE: bridge, GAME_ORIGIN: origin } = process.env
if (bridge && !origin) throw Error("Hoprift gateway needs GAME_ORIGIN")
const identity = (req) => (bridge && req.headers["x-hoprift-bridge"] === bridge && req.headers.origin === origin ? req.headers["x-hoprift-player"] : null)
const tickets = new Map()
const types = {
    wasm: "application/wasm",
    html: "text/html",
    css: "text/css",
    js: "text/javascript",
    json: "application/json",
    glb: "model/gltf-binary",
    woff2: "font/woff2",
}
const server = http.createServer((req, res) => {
    let n = new URL(req.url, "http://localhost").pathname.slice(1) || "index.html"
    if (bridge && !identity(req)) return res.writeHead(403).end()
    if (n === "party-ticket" && bridge && req.method === "POST" && req.headers["x-kern"] === "45") {
        const token = crypto.randomUUID()
        tickets.set(token, identity(req))
        setTimeout(() => tickets.delete(token), 10000).unref()
        return res.writeHead(200, { "Cache-Control": "no-store", "Content-Type": "text/plain" }).end(token)
    }
    if (!["GET", "HEAD"].includes(req.method)) return res.writeHead(405).end()
    if (
        !/^(index.html|game.css|room-data.json|rail-data.json|bedroom\/world.glb|vendor\/hoprift-sdk\/(?!server\.)[\w-]+\.js|kern\/(?:[\w/-]+\.js|engine_wasm_bg\.wasm)|(kern|hoprift-session|game|actors|audio|objects|room|bindings|lineup|train)\.js|three\/(build|examples\/jsm)\/[\w./-]+\.js|font.woff2)$/.test(
            n
        ) ||
        n.includes("..")
    )
        return res.writeHead(404).end()
    const file = n.startsWith("kern/")
        ? "node_modules/@kern/runtime/" + n.slice(5)
        : n.startsWith("three/")
          ? "../../node_modules/" + n
          : n === "font.woff2"
            ? "../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"
            : n
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("Content-Type", types[path.extname(n).slice(1)])
    fs.createReadStream(file)
        .on("error", () => res.writeHead(404).end())
        .pipe(res)
})
const accounts = new Map()
const matchmaking = new Matchmaker(
    boxes,
    bridge
        ? (id, result) => {
              const player = accounts.get(id)
              if (player) console.log("TOYPANIC_RESULT " + JSON.stringify({ ...result, player }))
          }
        : undefined
)
const sockets = new WebSocketServer({
    server,
    maxPayload: 65536,
    verifyClient: ({ origin: source, req }) => {
        if (req.url !== "/party-ws" && (bridge || req.url !== "/")) return false
        if (!bridge) return source === "http://" + req.headers.host || source === "https://" + req.headers.host
        const ticket = req.headers["sec-websocket-protocol"]
        const owner = identity(req)
        return !!owner && tickets.get(ticket) === owner && tickets.delete(ticket)
    },
})
const online = new Map()
sockets.on("connection", (ws, req) => {
    const owner = identity(req)
    if (owner && online.has(owner)) return ws.close(4003, "Spiel bereits geöffnet")
    if (owner) online.set(owner, ws)
    const id = crypto.randomUUID()
    if (owner) accounts.set(id, owner)
    const client = matchmaking.connect(
        id,
        (msg) => ws.send(JSON.stringify(msg)),
        (state) => {
            if (ws.bufferedAmount < 64000) ws.send(state)
        }
    )
    ws.on("message", (buf) => {
        try {
            const msg = JSON.parse(buf)
            if (msg.type === "ping") return ws.send(JSON.stringify({ type: "pong", at: msg.at }))
            if (msg.type === "join" && bridge && msg.mode === "party" && !msg.social) return ws.close(4002)
            if (bridge && msg.type === "signal") return
            client.receive(msg)
        } catch {
            ws.close(4002)
        }
    })
    ws.on("error", () => ws.terminate())
    ws.on("close", () => {
        if (owner) online.delete(owner)
        accounts.delete(id)
        client.close()
    })
})
setInterval(() => matchmaking.tick(), 50)
server.listen(Number(process.env.PORT ?? 4321), bridge ? "127.0.0.1" : process.env.TOY_HOST || "127.0.0.1", () => {
    const port = server.address().port
    console.log(bridge ? "Toy Panic party on 127.0.0.1:" + port : "Toy Panic http://127.0.0.1:" + port + "/")
})
