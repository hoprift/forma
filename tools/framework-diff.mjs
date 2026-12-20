// Run from any working directory with the eight sibling repositories checked out.
// Physical source lines via Git, excluding exported copies, declarations, tests and tooling.
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const js = ["*.js", ":!*.test.js", ":!vendor/**", ":!tools/**"]
const projects = [
    ["racing", "e92f87c", "df89ecb", js],
    ["castaway", "6a7eb74", "110485a", ["src", "server"]],
    ["shooter", "d007ef2", "c5b79b9", js],
    ["Studio", "5e9430e", "dc6835a", ["player", "src", "scripts/dev.ts", "scripts/local-rooms.ts", "room.html"]],
    ["agent-threejs-os", "2af0e95", "031299f", ["src", "mcp.ts"]],
    ["gameengine", "9afb6e2", "00d4a6a", ["packages/engine-runtime/src"]],
    ["hoprift-sdk", "dd00202", "ceffff1", js],
    [
        "Sandbox",
        "1298660",
        "abac70f",
        [
            "worker",
            "src/agent.rs",
            "src/worker.rs",
            "src/repair.rs",
            "src/main.rs",
            ":!worker/build.mjs",
            "src/schema.sql",
            "src/instructions.txt",
        ],
    ],
]

function measure([project, previous, initial, paths], cumulative) {
    const cwd = fileURLToPath(new URL("../../" + project + "/", import.meta.url))
    const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trimEnd()
    const base = cumulative ? initial : previous
    const head = git("rev-parse", "--short", "HEAD")
    const changes = git("diff", "--numstat", base, head, "--", ...paths)
    let added = 0,
        removed = 0
    for (const line of changes.split("\n").filter(Boolean)) {
        const [plus, minus, path] = line.split("\t")
        if (path === "src/agent.rs" || path === "src/repair.rs") {
            // Inline Rust tests share the same source file, remove the test module from both ends.
            const count = (ref) =>
                !git("ls-tree", ref, "--", path)
                    ? 0
                    : git("show", ref + ":" + path)
                          .split("#[cfg(test)]")[0]
                          .split("\n")
                          .filter((line, i, lines) => i < lines.length - 1 || line !== "").length
            const delta = count(head) - count(base)
            added += Math.max(0, delta)
            removed += Math.max(0, -delta)
        } else {
            if (plus === "-" || minus === "-") throw Error("Unexpected binary: " + path)
            added += Number(plus)
            removed += Number(minus)
        }
    }
    return { project, base, head, delta: added - removed }
}

for (const cumulative of [false, true]) {
    const rows = projects.map((project) => measure(project, cumulative))
    const total = (list) => list.reduce((sum, r) => sum + r.delta, 0)
    console.log(cumulative ? "All migrations" : "Phases 13, 14 and 16-30")
    console.table(rows)
    console.log({ games: total(rows.slice(0, 3)), studio: rows[3].delta, shared: total(rows.slice(4)), all: total(rows) })
}
