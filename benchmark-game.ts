/**
 * Game Bridge token benchmark: compact request and response payloads (o200k_base, minified like the Ultra MCP
 * transport, without envelopes or tool lists) for status, a single prop change, a map change, sync and validation.
 * Runs on a temp copy of the Riptide Momiji world and pack, so neither Forma's worlds nor the game change.
 *   npm run benchmark:game [-- --game ../shooter]
 */
import { encode } from "gpt-tokenizer/encoding/o200k_base"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const arg = (k: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : undefined)
const source = path.resolve(arg("--game") ?? process.env.RIPTIDE_HOME ?? "../shooter")
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-game-bench-"))
const worlds = path.join(tmp, "worlds")
const game = path.join(tmp, "game")
fs.mkdirSync(worlds, { recursive: true })
for (const f of fs.readdirSync("worlds").filter((f) => /^sh-momiji\.\d+\.json$/.test(f))) fs.copyFileSync(path.join("worlds", f), path.join(worlds, f))
const config = JSON.parse(fs.readFileSync(path.join(source, "forma.config.json"), "utf8"))
const momiji = config.maps.find((m: { id: string }) => m.id === "momiji")
fs.mkdirSync(path.join(game, momiji.pack), { recursive: true })
fs.cpSync(path.join(source, momiji.pack), path.join(game, momiji.pack), { recursive: true })
fs.writeFileSync(path.join(game, "forma.config.json"), JSON.stringify(config, null, 2) + "\n")
fs.writeFileSync(path.join(tmp, "projects.json"), JSON.stringify({ format: "forma.projects", active: "bench", projects: [{ id: "bench", path: game }] }))
process.env.FORMA_WORLDS = worlds
process.env.FORMA_OUTPUT = path.join(tmp, "out")
process.env.FORMA_PROJECTS = path.join(tmp, "projects.json")

const { call } = await import("./src/agents/ops")
const { minify } = await import("./src/agents/ultra")
const { get } = await import("./src/worlds/store")
const tokens = (o: unknown) => encode(JSON.stringify(o)).length
const rows: { step: string; input: number; output: number; ms: number }[] = []
async function step(name: string, calls: { op: string; a: unknown }[]) {
    let input = 0,
        output = 0
    const t = performance.now()
    for (const c of calls) {
        input += tokens(c)
        output += tokens(minify(await call(c.op, c.a)))
    }
    rows.push({ step: name, input, output, ms: Math.round(performance.now() - t) })
}
try {
    const w = get("sh-momiji")
    const prop = w.props.find((p) => p.id.startsWith("maple")) ?? w.props[0]
    await step("Status (project, 3 maps)", [{ op: "game_status", a: {} }])
    await step("Dependencies (momiji)", [{ op: "game_dependencies", a: { map: "momiji" } }])
    await step("Single prop change: edit + diff", [
        { op: "world_edit", a: { id: w.id, expectedRevision: w.revision, edits: [{ op: "update", coll: "props", id: prop.id, patch: { position: [prop.position[0] + 1, prop.position[1], prop.position[2]] } }] } },
        { op: "game_diff", a: { map: "momiji" } },
    ])
    await step("Sync after prop change", [{ op: "game_sync", a: { map: "momiji" } }])
    const w2 = get("sh-momiji")
    await step("Map change: environment, marker, collider + diff", [
        {
            op: "world_edit",
            a: {
                id: w.id,
                expectedRevision: w2.revision,
                edits: [
                    { op: "set_environment", environment: { fogDensity: 0.02 } },
                    { op: "add", coll: "markers", item: { id: "bench-spawn", kind: "spawn", position: [0, 0, 0] } },
                    { op: "remove", coll: "colliders", id: w2.colliders[0].id },
                ],
            },
        },
        { op: "game_diff", a: { map: "momiji" } },
    ])
    await step("Sync after map change", [{ op: "game_sync", a: { map: "momiji" } }])
    await step("Validate with re-export", [{ op: "game_validate", a: { map: "momiji", reexport: true } }])
    await step("Rollback", [{ op: "game_rollback", a: { map: "momiji" } }])
    const pack = path.join(game, momiji.pack)
    const reference = {
        "world.json of the pack": tokens(JSON.parse(fs.readFileSync(path.join(pack, "world.json"), "utf8"))),
        "manifest.json of the pack": tokens(JSON.parse(fs.readFileSync(path.join(pack, "manifest.json"), "utf8"))),
    }
    console.table(rows)
    console.log("For comparison, reading files instead (tokens):", reference)
} finally {
    fs.rmSync(tmp, { recursive: true, force: true })
}
