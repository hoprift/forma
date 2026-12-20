// Read tracked module sources only. A candidate is never proof of equivalent behaviour.
// Use the compiler API from Castaway (Forma uses the native TS 7 CLI).
import ts from "../../castaway/node_modules/typescript/lib/typescript.js"
import { execFileSync } from "node:child_process"
import { readFileSync, mkdirSync, writeFileSync } from "node:fs"
import { resolve, dirname } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createHash } from "node:crypto"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const games = ["racing", "shooter", "castaway", "Studio"]
const shared = ["hoprift-sdk", "gameengine"]
const ignored =
    /(^|\/)(forma-collections|forma-environments|vendor|tests?|scripts|public|tools|benchmarks|progress|output|dist|fixtures|node_modules|generated)\/|\.(test|spec|d)\.[jt]sx?$|^(browser-|check-|vite\.|demo\.)/
const read = (project, path) => readFileSync(resolve(root, project, path), "utf8")
const hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 24)

export function analyzeModule(file, source) {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
    if (ast.parseDiagnostics.length) return { invalid: true, functions: [], unused: [] }
    const counts = new Map(),
        functions = [],
        unused = []
    function collect(node) {
        if (ts.isIdentifier(node)) counts.set(node.text, (counts.get(node.text) ?? 0) + 1)
        ts.forEachChild(node, collect)
    }
    collect(ast)
    const dynamic = counts.has("eval") || !ts.isExternalModule(ast)
    function inspect(fn, name, decl) {
        if (!fn.body) return
        const begin = decl.getStart(ast),
            end = decl.end
        const line = ast.getLineAndCharacterOfPosition(begin).line + 1
        const lines = ast.getLineAndCharacterOfPosition(end).line + 2 - line
        const location = { file, name, line, lines }
        const exposed = decl.modifiers?.some(
            (m) => m.kind === ts.SyntaxKind.ExportKeyword || m.kind === ts.SyntaxKind.DefaultKeyword
        )
        if (!dynamic && !exposed && counts.get(name) === 1 && ts.isFunctionDeclaration(fn) && fn.parent === ast)
            unused.push({ ...location, begin, end })
        const tokens = [],
            normalized = []
        const map = new Map()
        // Keep member names, literals and operators. Normalize only identifiers
        // in the comparison pass. A second hash distinguishes exact bodies.
        function walk(node) {
            const children = node.getChildren(ast)
            if (children.length) {
                children.forEach(walk)
                return
            }
            const value = node.getText(ast)
            tokens.push(value)
            if (
                ts.isIdentifier(node) &&
                !(
                    node.parent?.name === node &&
                    (ts.isPropertyAccessExpression(node.parent) || ts.isPropertyAssignment(node.parent))
                )
            ) {
                if (!map.has(value)) map.set(value, "#" + map.size)
                normalized.push(map.get(value))
            } else normalized.push(value)
        }
        fn.parameters.forEach(walk)
        walk(fn.body)
        if (tokens.length >= 36)
            functions.push({ ...location, body: hash(JSON.stringify(tokens)), shape: hash(JSON.stringify(normalized)) })
    }
    for (const n of ast.statements) {
        if (ts.isFunctionDeclaration(n) && n.name) inspect(n, n.name.text, n)
        if (ts.isVariableStatement(n))
            for (const d of n.declarationList.declarations) {
                if (
                    ts.isIdentifier(d.name) &&
                    d.initializer &&
                    (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))
                )
                    inspect(d.initializer, d.name.text, n)
            }
    }
    return { functions, unused }
}

export function scan() {
    const groups = new Map(),
        unused = [],
        skipped = [],
        versions = []
    let files = 0,
        functions = 0
    const sdk = JSON.parse(read("hoprift-sdk", "package.json")).version
    const kern = JSON.parse(read("agent-threejs-os", "package.json")).dependencies["@kern/runtime"]
    for (const project of [...games, ...shared]) {
        const paths = execFileSync("git", ["ls-files", "-z", "--", "*.js", "*.ts", "*.tsx", "*.mjs"], {
            cwd: resolve(root, project),
            encoding: "utf8",
            maxBuffer: 8e6,
        }).split("\0")
        for (const path of paths) {
            if (!path || ignored.test(path)) continue
            if (project === "gameengine" && !path.startsWith("packages/engine-runtime/src/")) continue
            if (project === "Studio" && !/^(src|player)\//.test(path)) continue
            if (project === "castaway" && !/^(src|server)\//.test(path)) continue
            const file = project + "/" + path
            const source = read(project, path)
            if (source.length > 600000) {
                skipped.push(file)
                continue
            }
            const result = analyzeModule(file, source)
            if (result.invalid) {
                skipped.push(file)
                continue
            }
            files++
            if (games.includes(project)) unused.push(...result.unused)
            for (const fn of result.functions) {
                functions++
                if (!groups.has(fn.shape)) groups.set(fn.shape, [])
                groups.get(fn.shape).push(fn)
            }
        }
        if (games.includes(project)) {
            const installed = read(
                project,
                project === "Studio" ? "vendor/hoprift-controls/VERSION" : "vendor/hoprift-sdk/VERSION"
            )
                .split(/\r?\n/)[0]
                .split(" ")
                .at(-1)
            const dependency = JSON.parse(read(project, "package.json")).dependencies?.["@kern/runtime"]
            versions.push({
                project,
                sdk: installed,
                kern: dependency,
                sdkDiffers: installed !== sdk,
                kernDiffers: dependency !== kern,
            })
        }
    }
    const matches = []
    for (const list of groups.values()) {
        const projects = new Set(list.map((f) => f.file.split("/")[0]))
        if (list.length < 2 || !games.some((g) => projects.has(g))) continue
        const exact = new Set(list.map((f) => f.body)).size === 1
        const action = shared.some((g) => projects.has(g))
            ? "check shared API"
            : projects.size > 1
              ? "extract common implementation"
              : "consolidate within game"
        matches.push({
            action,
            exact,
            lines: list.reduce((n, f) => n + f.lines, 0),
            locations: list.map(({ file, line, name }) => ({ file, line, name })),
        })
    }
    matches.sort((a, b) => b.lines - a.lines)
    unused.sort((a, b) => b.lines - a.lines)
    return { files, functions, versions, skipped, matches, unused }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    const result = scan()
    const out = resolve(root, "agent-threejs-os/output/framework-audit.json")
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, JSON.stringify(result, null, 2) + "\n")
    console.log({
        files: result.files,
        functions: result.functions,
        groups: result.matches.length,
        unused: result.unused.length,
        skipped: result.skipped.length,
        out,
    })
    console.table(result.versions)
}
