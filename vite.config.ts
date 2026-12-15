import { defineConfig } from "vite"
import { list, save } from "./library.ts"
export default defineConfig({
    server: { host: "127.0.0.1", watch: { ignored: ["**/library/**", "**/output/**", "**/scenes/**", "**/worlds/**"] } },
    plugins: [
        {
            name: "library",
            configureServer(server) {
                // Shared business layer. Ops are loaded per request through Vite's SSR loader, so edits apply without restart.
                server.middlewares.use("/api/forma/", async (req, res) => {
                    res.setHeader("Content-Type", "application/json")
                    try {
                        if (req.method !== "POST" || req.headers["content-type"] !== "application/json" || req.headers.origin !== "http://" + req.headers.host)
                            throw Error("Invalid request")
                        const name = (req.url ?? "").replace(/^\//, "").split("?")[0]
                        let body = ""
                        for await (const part of req) {
                            body += part
                            if (body.length > 4194304) throw Error("Too large")
                        }
                        const { ops, call } = await server.ssrLoadModule("/src/agents/ops.ts")
                        if (!ops[name]?.browser) throw Error("Operation not available in the editor: " + name)
                        res.end(JSON.stringify(await call(name, body ? JSON.parse(body) : {})))
                    } catch (e) {
                        const { toErrorPayload } = await server.ssrLoadModule("/src/core/errors.ts")
                        const payload = toErrorPayload(e)
                        res.statusCode = payload.error.code === "CONFLICT" ? 409 : payload.error.code === "NOT_FOUND" ? 404 : 400
                        res.end(JSON.stringify(payload))
                    }
                })
                server.middlewares.use("/api/library", async (req, res) => {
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
