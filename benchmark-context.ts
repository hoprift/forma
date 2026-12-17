/** Read-only benchmark against the shipped Cala Sol revisions. */
import { encode } from "gpt-tokenizer/encoding/o200k_base"
import { call } from "./src/agents/ops"
import { performance } from "node:perf_hooks"
import assert from "node:assert/strict"
const cases = [
    ["world_outline", { id: "sh-hafen", revision: 2, limit: 12 }],
    ["world_context", { id: "sh-hafen", revision: 2, q: "Licht", since: 1 }],
    ["world_context", { id: "sh-hafen", revision: 2, center: [0, 0], radius: 8, limit: 8 }],
    ["asset_match", { query: "Sole Scooter", limit: 2 }],
] as const
const tokens = (x: unknown) => encode(JSON.stringify(x)).length
for (const [op, args] of cases) {
    const t = performance.now()
    const result = await call(op, args)
    const ms = Math.round(performance.now() - t)
    if ("since" in args) {
        const { rows } = result as { rows: string[][] }
        assert.deepEqual(rows.map((row) => row[1]).sort(), ["lights:sky", "lights:sun"])
    }
    if ("center" in args) assert.equal((result as { rows: unknown[] }).rows.length, args.limit)
    const output = tokens(result)
    assert.ok(output < 600, "Unexpectedly long answer from " + op)
    console.log(JSON.stringify({ op, args, encoding: "o200k_base", input: tokens({ op, args }), output, ms }))
}
