/**
 * Builds the runtime package for the demo into demo/runtime/props/.
 *
 * Works on a temporary copy of the library: the aliases and the cluster used by the demo are created there, so the
 * real library gets no new metadata, clusters or revisions. In a project you would set aliases in the editor
 * (Inspector → Metadata → Alias) or with assets_meta, save clusters with cluster_save and run runtime_export.
 *
 *   npm run demo:build
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-demo-"))
fs.cpSync("library", path.join(temp, "library"), { recursive: true })
process.env.FORMA_LIBRARY = path.join(temp, "library")
process.env.FORMA_OUTPUT = "demo/runtime"
const { call } = await import("../../src/agents/ops")
try {
    const aliases: [string, string][] = [
        ["97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed", "sole-scooter"],
        ["e41b94f0-2ce3-4325-8015-3a781d64c895", "rio-fruit-crate"],
        ["86a048e8-2173-46e8-b1f9-38fbe833a7dd", "sole-piazza-lamp"],
    ]
    for (const [id, alias] of aliases) await call("assets_meta", { ids: [id], patch: { alias } })
    await call("cluster_save", {
        id: "cafe-corner",
        name: "Café corner",
        expectedRevision: 0,
        members: [
            { ref: { asset: "umbrella" }, position: [0, 0, 0] },
            { ref: { asset: "bench" }, position: [0, 0, 2.2] },
            { ref: { asset: "bench" }, position: [0, 0, -2.2], rotation: [0, Math.PI, 0] },
            { ref: { asset: "rio-fruit-crate" }, position: [2.2, 0, 0.6], rotation: [0, 0.4, 0] },
            { ref: { asset: "rio-fruit-crate" }, position: [2.5, 0, -0.5], rotation: [0, -0.3, 0], scale: [0.9, 0.9, 0.9] },
            { ref: { asset: "sole-scooter" }, position: [-2.6, 0, 1.2], rotation: [0, 1.2, 0] },
            { ref: { asset: "pot" }, position: [-2, 0, -1.8] },
        ],
    })
    fs.rmSync("demo/runtime/props", { recursive: true, force: true })
    const out = await call("runtime_export", {
        assets: ["sole-scooter", "rio-fruit-crate", "sole-piazza-lamp", "bench", "lamp", "palm", "oak", "fence", "pot"],
        clusters: ["cafe-corner"],
        dir: "props",
    })
    console.log(JSON.stringify(out))
} finally {
    fs.rmSync(temp, { recursive: true, force: true })
}
