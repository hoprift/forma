/**
 * Forma CLI.
 *   npm run studio                              list original commands (unchanged output)
 *   npm run studio -- help                      list original commands and all registry ops as JSON
 *   npm run studio -- <command> <id> [json|@file]  original commands: search, describe, validate, variant, export, preview
 *   npm run studio -- <op> [json|@file]          any registry op, e.g. assets_audit '{"id":"bench","format":"html"}'
 * Output is compact JSON on stdout; errors are structured JSON on stderr with exit code 1 (2 for conflicts).
 */
import { run, tools } from "./agent"
import { ops, call } from "./src/agents/ops"
import { toErrorPayload } from "./src/core/errors"
import fs from "node:fs"
const [op, a, b] = process.argv.slice(2)
const json = (s?: string) => (s ? JSON.parse(s.startsWith("@") ? fs.readFileSync(s.slice(1), "utf8") : s) : {})
try {
    if (!op) console.log(tools)
    else if (op === "help")
        console.log(
            JSON.stringify({
                commands: tools,
                ops: Object.fromEntries(Object.entries(ops).filter(([, o]) => o.mcp || o.browser).map(([n, o]) => [n, o.description])),
            })
        )
    else if (op in tools) console.log(JSON.stringify(await run(op, { id: a, ...json(b) })))
    else if (op in ops) console.log(JSON.stringify(await call(op, json(a))))
    else throw new Error("Unknown command " + op + ". Run without arguments for the list.")
} catch (e) {
    const payload = toErrorPayload(e)
    console.error(JSON.stringify(payload))
    process.exitCode = payload.error.code === "CONFLICT" ? 2 : 1
}
