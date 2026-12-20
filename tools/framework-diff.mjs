// Run from any working directory with the eight sibling repositories checked out.
// Physical source lines via Git, excluding exported copies, declarations, tests and tooling.
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const js = ["*.js", ":!*.test.js", ":!vendor/**", ":!tools/**"]
const projects = [
    ["racing", "fd9f528", "df89ecb", js],
    ["castaway", "2bf9cdf", "110485a", ["src", "server"]],
    ["shooter", "1c7d8aa", "c5b79b9", js],
    ["Studio", "604ea2c", "dc6835a", ["player", "src"]],
    ["agent-threejs-os", "95a6204", "031299f", ["src"]],
    ["gameengine", "59d8742", "00d4a6a", ["packages/engine-runtime/src"]],
    ["hoprift-sdk", "9b34fda", "ceffff1", js],
    ["Sandbox", "b8aa7bf", "abac70f", ["worker", ":!worker/build.mjs", "src/agent.rs", "src/worker.rs"]],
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
        if (path === "src/agent.rs") {
            // Inline Rust tests share the same source file, remove the test module from both ends.
            const count = (ref) =>
                git("show", ref + ":" + path)
                    .split("#[cfg(test)]")[0]
                    .split("\n").length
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
    console.log(cumulative ? "Both migrations" : "Second migration")
    console.table(rows)
    console.log({ games: total(rows.slice(0, 3)), studio: rows[3].delta, shared: total(rows.slice(4)), all: total(rows) })
}
