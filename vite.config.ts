import { observeApi } from "./src/agents/telemetry"
import { defineConfig } from "vite"
import { list, save } from "./library.ts"
export default defineConfig({
    server: { host: "127.0.0.1", watch: { ignored: ["**/library/**", "**/output/**", "**/scenes/**", "**/worlds/**"] } },
    plugins: [
        {
            name: "library",
            configureServer(server) {
                // Live Sync (Game Bridge): watched maps are re-exported on new revisions; games in dev mode listen.
                let live: { handle: (req: unknown, res: unknown) => boolean } | undefined
                server.middlewares.use(async (req, res, next) => {
                    if (!req.url?.startsWith("/api/forma-live/")) return next()
                    observeApi(req, res, "live")
                    live ??= (await server.ssrLoadModule("/src/game/live.ts")).createLiveHub({ log: (s: string) => server.config.logger.info(s) })
                    if (!live!.handle(req, res)) next()
                })
                // Shared business layer. Ops are loaded per request through Vite's SSR loader, so edits apply without restart.
                server.middlewares.use("/api/forma/", async (req, res) => {
                    const traceparent = observeApi(req, res, "forma")
                    res.setHeader("Content-Type", "application/json")
                    try {
                        if (req.method !== "POST" || req.headers["content-type"] !== "application/json" || req.headers.origin !== "http://" + req.headers.host)
                            throw Error("Invalid request")
                        const name = (req.url ?? "").replace(/^\//, "").split("?")[0]
                        let body = ""
                        for await (const part of req) {
                            body += part
                            // Captures of large maps (forma.capture) are several MB.
                            if (body.length > 67108864) throw Error("Too large")
                        }
                        const { ops, call } = await server.ssrLoadModule("/src/agents/ops.ts")
                        if (!ops[name]?.browser) throw Error("Operation not available in the editor: " + name)
                        res.end(JSON.stringify(await call(name, body ? JSON.parse(body) : {}, traceparent)))
                    } catch (e) {
                        const { toErrorPayload } = await server.ssrLoadModule("/src/core/errors.ts")
                        const payload = toErrorPayload(e)
                        res.statusCode = payload.error.code === "CONFLICT" ? 409 : payload.error.code === "NOT_FOUND" ? 404 : 400
                        res.end(JSON.stringify(payload))
                    }
                })
                // Texture assets for the viewport (Forma 1.3): PNG by content hash, read-only.
                server.middlewares.use("/api/forma-textures/", async (req, res, next) => {
                    observeApi(req, res, "textures")
                    const id = (req.url ?? "").replace(/^\//, "").replace(/\.png(\?.*)?$/, "")
                    if (req.method !== "GET" || !/^[0-9a-f]{64}$/.test(id)) return next()
                    const { getTexture } = await server.ssrLoadModule("/src/textures/store.ts")
                    const png = getTexture(id)
                    if (!png) return next()
                    res.setHeader("Content-Type", "image/png")
                    res.setHeader("Cache-Control", "public, max-age=31536000, immutable")
                    res.end(Buffer.from(png))
                })
                server.middlewares.use("/api/library", async (req, res) => {
                    observeApi(req, res, "library")
                    res.setHeader("Content-Type", "application/json")
                    try {
                        if (req.method === "GET") return void res.end(JSON.stringify(list()))
                        if (req.method !== "POST" || req.headers["content-type"] !== "application/json" || req.headers.origin !== "http://" + req.headers.host)
                            throw Error("Invalid request")
                        let body = ""
                        for await (const part of req) {
                            body += part
                            if (body.length > 524288) throw Error("Too large")
                        }
                        const { asset, id, base } = JSON.parse(body)
                        res.end(JSON.stringify(save(asset, id, base)))
                    } catch (e) {
                        res.statusCode = 400
                        res.end(JSON.stringify({ error: String(e) }))
                    }
                })
            },
        },
    ],
})
