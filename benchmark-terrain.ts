/** CPU generation timings and compact operation payloads, excluding MCP envelopes and tool discovery. */
import { encode } from "gpt-tokenizer/encoding/o200k_base"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { call } from "./src/agents/ops"
import { minify } from "./src/agents/ultra"
import { terrainState } from "./src/agents/terrain-session"
import { get } from "./src/worlds/store"
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-terrain-bench-"))
process.env.FORMA_WORLDS = dir
const tokens = (o: unknown) => encode(JSON.stringify(o)).length
try {
    for (const size of [256, 1024, 4096]) {
        const world = "bench-" + size
        const a = { world, size, preset: "rolling_hills", seed: 41 }
        let t = performance.now()
        const generated = await call("terrain_generate", a)
        const ms = Math.round(performance.now() - t)
        const w = get(world)
        const st = terrainState(w)
        const batch = {
            world,
            expectedRevision: 1,
            ops: [
                { op: "terrain_flatten", a: { at: [0, 0], size: [16, 16], height: 3, blend: 4 } },
                { op: "terrain_paint", a: { at: [0, 0], size: [12, 12], material: "gravel" } },
                { op: "terrain_region", a: { action: "set", name: "Plaza", at: [0, 0], size: [32, 32] } },
            ],
        }
        t = performance.now()
        const edited = await call("terrain_batch", batch)
        const editMs = Math.round(performance.now() - t)
        const sample = await call("terrain_sample", { world, points: [[0, 0]] })
        const requests = [
            { op: "terrain_generate", a },
            { op: "terrain_batch", a: batch },
            { op: "terrain_sample", a: { world, points: [[0, 0]] } },
        ]
        console.log({
            size,
            cell: st.grid.cell,
            nx: st.grid.nx,
            ms,
            editMs,
            input: requests.reduce((n, r) => n + tokens(r), 0),
            output: [generated, edited, sample].reduce<number>((n, r) => n + tokens(minify(r)), 0),
            sample: JSON.stringify(sample),
        })
    }
} finally {
    fs.rmSync(dir, { recursive: true, force: true })
}
