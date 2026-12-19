import { AsyncLocalStorage } from "node:async_hooks"
import type { IncomingMessage, ServerResponse } from "node:http"
import { createEmitter } from "./emitter.mjs"

const emitter = createEmitter("Forma")
const active = new AsyncLocalStorage<string>()
const context = (parent?: unknown) => ({
    traceparent: typeof parent === "string" ? parent : active.getStore() ?? process.env.OPS_TRACEPARENT ?? process.env.TRACEPARENT,
    gameId: process.env.OPS_GAME_ID,
    playerId: process.env.OPS_PLAYER_ID,
    sessionId: process.env.OPS_SESSION_ID,
})

// Short-lived CLI and stdio processes can finish before the unref'd batch timer fires.
if (emitter.enabled) process.once("beforeExit", () => void emitter.flush())

export function observeApi(req: IncomingMessage, res: ServerResponse, route: "forma" | "library" | "textures" | "live") {
    if (emitter.enabled) return emitter.observe(req, res, "http." + route, context(req.headers.traceparent)).traceparent
}

// Keep synchronous validation failures and rejected operations inside the same span.
async function measure<T>(label: string, parent: unknown, fn: () => T, tool = false): Promise<Awaited<T>> {
    if (!emitter.enabled) return await fn()
    const span = emitter.start(label, context(parent))
    try {
        const value = await active.run(span.traceparent, fn)
        span.end(tool && (value as { isError?: boolean })?.isError ? { level: "error" } : {})
        return value
    } catch (error) {
        span.end({ error: error ?? true })
        throw error
    }
}

export function dispatch<T>(registry: object, name: string, fn: () => T, parent?: string) {
    return measure("function." + (Object.hasOwn(registry, name) ? name : "unknown"), parent, fn)
}

// name comes from registerTool, never the caller's ultra mode op or arguments.
export function mcpTool<T>(name: string, meta: Record<string, unknown> | undefined, fn: () => Promise<T>) {
    return measure("mcp." + name, meta?.traceparent, fn, true)
}
