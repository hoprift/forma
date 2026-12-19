import test from "node:test"
import assert from "node:assert/strict"
import { IncomingMessage, ServerResponse } from "node:http"
import { Socket } from "node:net"

test("Forma emits correlated API, MCP and nested function spans without payloads", async (t) => {
    const original = process.env
    t.after(() => { process.env = original })
    const traceId = "1".repeat(32)
    const traceparent = "00-" + traceId + "-" + "2".repeat(16) + "-01"
    process.env = {
        OPS_INGEST_URL: "https://example.invalid/api/ops/ingest", OPS_INGEST_TOKEN: "private-token",
        OPS_GAME_ID: "game1", OPS_PLAYER_ID: "player1", OPS_SESSION_ID: "session1",
        OPS_TRACEPARENT: traceparent.replace(traceId, "3".repeat(32)),
    }
    const bodies: string[] = []
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        bodies.push(String(init.body))
        return new Response(null, { status: 204 })
    })
    const { dispatch, mcpTool, observeApi } = await import("../src/agents/telemetry.ts")
    const registry = { search: true, nested: true }
    const request = new IncomingMessage(new Socket())
    request.headers.traceparent = traceparent
    const response = new ServerResponse(request)
    const parent = observeApi(request, response, "forma")
    await dispatch(registry, "search", () => "private-result", parent)
    response.emit("finish")
    response.emit("close")
    const error = new Error("private-exception")
    await mcpTool("forma", { traceparent, secret: "private-meta" }, async () => {
        await assert.rejects(dispatch(registry, "nested", async () =>
            dispatch(registry, "private-unknown", () => { throw error })), (e) => e === error)
        return { isError: true, content: "private-response" }
    })
    await dispatch(registry, "search", () => 1)
    await new Promise(resolve => setTimeout(resolve, 350))
    assert.doesNotMatch(bodies.join(""), /private-/)
    const logs = bodies.flatMap(body => JSON.parse(body).logs)
    assert.equal(logs.length, 6)
    for (const log of logs) {
        assert.equal(log.service, "Forma")
        assert.equal(log.gameId, "game1")
        assert.equal(log.playerId, "player1")
        assert.equal(log.sessionId, "session1")
        assert.ok(log.durationMs >= 0)
    }
    const [search, api, unknown, nested, tool, cli] = logs
    assert.equal(api.statusCode, 200)
    assert.equal(search.parentSpanId, api.spanId)
    assert.equal(search.traceId, traceId)
    assert.equal(search.level, "info")
    assert.equal(unknown.message, "function.unknown")
    assert.equal(unknown.parentSpanId, nested.spanId)
    assert.equal(nested.parentSpanId, tool.spanId)
    assert.equal(tool.message, "mcp.forma")
    assert.equal(tool.traceId, traceId)
    assert.ok([unknown, nested, tool].every(log => log.level === "error"))
    assert.equal(cli.traceId, "3".repeat(32))
})
