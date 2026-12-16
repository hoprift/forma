/**
 * Standalone Live Sync server for game development without the Studio: `npm run live [-- --port 5199]`.
 * Serves /api/forma-live/* on 127.0.0.1 (see src/game/live.ts). Maps are watched with game_watch {map, on:true}.
 */
import http from "node:http"
import { createLiveHub } from "./src/game/live"
import { readWatch } from "./src/game/live"

const arg = process.argv.indexOf("--port")
const port = arg > 0 ? Number(process.argv[arg + 1]) : Number(process.env.FORMA_LIVE_PORT ?? 5199)
const hub = createLiveHub({ log: (s) => console.log(s) })
http.createServer((req, res) => {
    if (!hub.handle(req, res)) res.writeHead(404).end()
}).listen(port, "127.0.0.1", () => console.log("Forma Live Sync on http://127.0.0.1:" + port + "/api/forma-live/ · watching " + (readWatch().map((w) => w.project + "/" + w.map).join(", ") || "nothing (game_watch {map, on:true})")))
