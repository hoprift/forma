import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

// Keep each game independently buildable. Only these standalone runtime files
// are distributed. Pinned world packs remain the responsibility of game_sync.
const targets = { racing: ["forma-game", "game-cache", "racing-build", "racing-codec"], shooter: ["forma-game", "game-cache"] }
const args = process.argv.slice(2)
if (args.length > 1 || args.some((a) => a !== "--sync")) throw Error("Use node tools/game-runtime.mjs [--sync]")
for (const [game, modules] of Object.entries(targets)) {
    for (const name of modules) {
        const src = new URL("../src/runtime/" + name + ".js", import.meta.url)
        const dest = new URL("../../" + game + "/" + name + ".js", import.meta.url)
        const expected = readFileSync(src, "utf8").replaceAll("\r\n", "\n")
        const actual = existsSync(dest) ? readFileSync(dest, "utf8").replaceAll("\r\n", "\n") : null
        if (expected === actual) continue
        if (args.includes("--sync")) writeFileSync(dest, expected)
        else process.exitCode = 1
        console.log(args.length ? "Updated" : "Different", fileURLToPath(dest))
    }
}
