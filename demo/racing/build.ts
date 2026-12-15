/**
 * Builds the racing integration demo: a track pack for two tracks in demo/racing/pack/.
 *
 * Works on a temporary copy of the library: the mapping candidates from the Racing-*.md notes are imported there,
 * so the real library gets no mappings. The racing game folder is only read (FORMA_RACING_DIR, default ../racing).
 * The pack is a review pack (latest revisions): nothing in the library is approved, and production packs only take
 * approved revisions. A second run is incremental: unchanged GLBs are skipped.
 *
 *   npm run demo:racing:build
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const TRACKS = ["Monte Sole", "Coast"]
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-racing-demo-"))
fs.cpSync("library", path.join(temp, "library"), { recursive: true, filter: (src) => !src.endsWith(path.sep + "racing") })
process.env.FORMA_LIBRARY = path.join(temp, "library")
process.env.FORMA_OUTPUT = "demo/racing"
const { call } = await import("../../src/agents/ops")
try {
    const imported = (await call("racing_import", { apply: true })) as { added: number }
    const out = await call("runtime_track_pack", { tracks: TRACKS, dir: "pack", prune: true })
    console.log(JSON.stringify({ imported: imported.added, ...(out as object) }))
} finally {
    fs.rmSync(temp, { recursive: true, force: true })
}
