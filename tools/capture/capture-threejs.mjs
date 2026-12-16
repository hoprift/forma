#!/usr/bin/env node
// Forma Three.js map capture (CLI). Runs a game's map modules in an isolated child process and writes forma.capture.
//
//   npm run --silent capture -- --project ../shooter --map momiji [--out output/capture-momiji.json] [--ref <git-ref>]
//
// Only modules listed for the map in <project>/forma.config.json (maps[].capture.steps) are executed. The child runs
// with Node's permission model: read access to the project (or the extracted git ref) and the recorder only; no file
// writes, child processes or workers. The Forma server (MCP, HTTP) never runs this: world_import reads the JSON.
//
// --ref extracts the project at a git ref (git archive) into a temporary folder that links the project's
// node_modules, so a legacy map can be captured after the game switched to the Forma export.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync, execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const args = Object.fromEntries(
    process.argv
        .slice(2)
        .join("\u0000")
        .split(/\u0000?--/)
        .filter(Boolean)
        .map((a) => {
            const [k, ...v] = a.split("\u0000")
            return [k, v.join(" ") || true]
        })
)
const fail = (msg, code = 1) => {
    process.stderr.write(JSON.stringify({ error: { code: "CAPTURE", message: msg } }) + "\n")
    process.exit(code)
}
if (!args.project || !args.map) fail("Usage: capture-threejs --project <game folder> --map <map id> [--out file] [--ref git-ref]")
const project = fs.realpathSync(path.resolve(String(args.project)))
const configFile = path.join(project, "forma.config.json")
if (!fs.existsSync(configFile)) fail("No forma.config.json in " + project)
const config = JSON.parse(fs.readFileSync(configFile, "utf8"))
const map = (config.maps ?? []).find((m) => m.id === args.map)
if (!map) fail("Map " + args.map + " is not listed in forma.config.json")
if (!map.capture?.steps?.length) fail("Map " + args.map + " has no capture.steps in forma.config.json")
for (const s of map.capture.steps) if (!/^[\w./-]+\.(m?js)$/.test(s.module) || s.module.includes("..")) fail("Invalid module path " + s.module)

// Source folder: the working tree or an extracted git ref.
let root = project
let commit
let tmp
const git = (...a) => execFileSync("git", a, { cwd: project, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
try {
    commit = git("rev-parse", args.ref ? String(args.ref) + "^{commit}" : "HEAD")
} catch {
    if (args.ref) fail("Unknown git ref " + args.ref)
}
if (args.ref) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-capture-"))
    const tar = path.join(tmp, "src.tar")
    execFileSync("git", ["archive", "--format=tar", "-o", tar, commit], { cwd: project })
    root = path.join(tmp, "src")
    fs.mkdirSync(root)
    // Relative paths: GNU tar (Git for Windows) reads "C:..." as a remote host.
    execFileSync("tar", ["-xf", "src.tar", "-C", "src"], { cwd: tmp })
    fs.symlinkSync(path.join(project, "node_modules"), path.join(root, "node_modules"), "junction")
    root = fs.realpathSync(root)
}

// Mapping hints from the project's own records (MOMIJI.md, FROSTWERK.md, props/sources.json ...).
const hints = []
for (const src of config.assetSources ?? []) {
    const file = path.join(root, src.file)
    if (!fs.existsSync(file)) continue
    const text = fs.readFileSync(file, "utf8")
    const folder = (src.folder ?? "").replace(/\/$/, "")
    if (src.type === "sources-json") {
        for (const [name, e] of Object.entries(JSON.parse(text))) if (e?.id) hints.push({ file: folder + "/" + name + ".glb", id: e.id, revision: e.revision, via: src.file, name })
        continue
    }
    // Markdown tables: | <name or alias> | <uuid>@<revision> | ...
    for (const m of text.matchAll(/^\|\s*([\w-]+)\s*\|\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})@(\d+)\s*\|/gim)) {
        const name = src.stripPrefix && m[1].startsWith(src.stripPrefix) ? m[1].slice(src.stripPrefix.length) : m[1]
        hints.push({ file: folder + "/" + name + ".glb", id: m[2], revision: Number(m[3]), via: src.file, name: m[1] })
    }
}

const spec = {
    project: root,
    projectId: config.projectId ?? path.basename(project),
    map: map.id,
    steps: map.capture.steps,
    assetRoot: map.capture.assetRoot ?? config.assetRoot ?? "public",
    samples: map.capture.samples,
    hints,
    commit: commit ? commit + (args.ref ? " (" + args.ref + ")" : "") : undefined,
}
// node_modules may be a link (junction, pnpm store): allow its real target too, read-only.
const modules = path.join(root, "node_modules")
const linked = fs.existsSync(modules) && fs.realpathSync(modules) !== modules ? [fs.realpathSync(modules)] : []
const allow = [root, here, ...(tmp ? [project] : []), ...linked].map((p) => "--allow-fs-read=" + p)
const r = spawnSync(process.execPath, ["--permission", ...allow, path.join(here, "recorder.mjs"), Buffer.from(JSON.stringify(spec)).toString("base64")], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot ?? "" },
})
if (tmp) fs.rmSync(tmp, { recursive: true, force: true })
if (r.status !== 0) fail("Recorder failed: " + (r.stderr || r.error?.message || "exit " + r.status).slice(0, 4000))
const doc = JSON.parse(r.stdout)
const out = path.resolve(String(args.out ?? path.join(process.env.FORMA_OUTPUT ?? "output", "capture-" + map.id + ".json")))
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, JSON.stringify(doc))
process.stdout.write(JSON.stringify({ file: out.replaceAll("\\", "/"), map: map.id, commit: spec.commit, stats: doc.stats, dynamic: doc.dynamic.length, warnings: doc.warnings.map((w) => w.code + ": " + w.message).slice(0, 8) }) + "\n")
