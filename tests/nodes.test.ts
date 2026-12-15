import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { schema } from "../catalog"
import { build, stats } from "../model"
import { evaluate, references } from "../src/nodes/expr"
import { BUILTIN_GRAPHS } from "../src/nodes/builtins"
import { run, validate, MAX_PARTS } from "../src/nodes/evaluate"
import { applyEdits } from "../src/nodes/edit"
import { graphSchema, type Graph } from "../src/nodes/schema"
import { readGraph, listGraphs } from "../src/nodes/store"
import { NODES } from "../src/nodes/registry"
import { ops } from "../src/agents/ops"

type Any = Record<string, any>

function sandbox() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-nodes-"))
    const lib = path.join(dir, "library")
    fs.mkdirSync(path.join(lib, "meta"), { recursive: true })
    const keys = ["FORMA_LIBRARY", "FORMA_GENERATOR_PATH"] as const
    const prev = Object.fromEntries(keys.map((k) => [k, process.env[k]]))
    process.env.FORMA_LIBRARY = lib
    delete process.env.FORMA_GENERATOR_PATH
    return {
        dir,
        lib,
        close() {
            for (const k of keys) prev[k] === undefined ? delete process.env[k] : (process.env[k] = prev[k])
            fs.rmSync(dir, { recursive: true, force: true })
        },
    }
}

const blank = (): Graph =>
    graphSchema.parse({ format: "forma.graph", name: "test.blank", version: 0, nodes: [{ id: "out", type: "output" }], output: "out" })

test("expressions: arithmetic, logic, functions, seeded rand, no access to globals", () => {
    assert.equal(evaluate("1 + 2 * 3 ^ 2", {}), 19)
    assert.equal(evaluate("floors > 3 && shop ? 'flat' : 'gable'", { floors: 4, shop: true }), "flat")
    assert.equal(evaluate("clamp(x, 0, 1) + min(2, 3)", { x: 5 }), 3)
    assert.equal(evaluate("rand(1)", { seed: 7 }), evaluate("rand(1)", { seed: 7 }))
    assert.notEqual(evaluate("rand(1)", { seed: 7 }), evaluate("rand(1)", { seed: 8 }))
    assert.deepEqual(references("a + max(b, pi)").sort(), ["a", "b"])
    assert.throws(() => evaluate("constructor", {}))
    assert.throws(() => evaluate("process.exit(1)", {}))
    assert.throws(() => evaluate("toString", {}))
    const odd = applyEdits(blank(), [{ op: "add", type: "constructor", id: "c" }])
    assert.ok(validate(odd).some((i) => /constructor/.test(i.message)))
})

test("built-in generators validate and build within the recipe budget", () => {
    assert.ok(BUILTIN_GRAPHS.length >= 13)
    for (const raw of BUILTIN_GRAPHS) {
        const g = graphSchema.parse(raw)
        assert.deepEqual(validate(g), [], g.name)
        for (const t of g.nodes) assert.ok(NODES[t.type] || t.type === "subgraph", t.type)
        const r = run(g, { resolve: readGraph, seed: 42 })
        assert.ok(r.asset.parts!.length > 0 && r.asset.parts!.length <= MAX_PARTS, g.name)
        schema.parse(r.asset)
        const m = build(r.asset)
        assert.ok(stats(m).triangles > 0, g.name)
        m.geometry.dispose()
    }
    const cats = new Set(BUILTIN_GRAPHS.map((g) => g.category))
    for (const c of ["building", "vehicle", "vegetation", "infrastructure", "detail"]) assert.ok(cats.has(c as any), c)
})

test("generators stay within budget at parameter extremes", () => {
    for (const raw of BUILTIN_GRAPHS) {
        const g = graphSchema.parse(raw)
        for (const pick of ["min", "max"] as const) {
            const params: Any = {}
            for (const p of g.params) {
                if (p.type === "bool") params[p.id] = pick === "max"
                else if (p.type === "enum") params[p.id] = pick === "max" ? p.options!.at(-1) : p.options![0]
                else if ((p.type === "number" || p.type === "int") && p[pick] !== undefined) params[p.id] = p[pick]
            }
            for (const seed of [1, 99]) {
                const r = run(g, { params, seed, resolve: readGraph })
                assert.ok(r.asset.parts!.length <= MAX_PARTS, `${g.name} ${pick}`)
                build(r.asset).geometry.dispose()
            }
        }
    }
})

test("seeds are deterministic and change vegetation", () => {
    const tree = readGraph("vegetation.tree")
    const a = JSON.stringify(run(tree, { seed: 3 }).asset)
    assert.equal(a, JSON.stringify(run(tree, { seed: 3 }).asset))
    assert.notEqual(a, JSON.stringify(run(tree, { seed: 4 }).asset))
})

test("rules keep variants consistent and report what they changed", () => {
    const g = applyEdits(blank(), [
        { op: "param", param: { id: "floors", type: "int", default: 2, min: 1, max: 8 } },
        { op: "param", param: { id: "roof", type: "enum", default: "gable", options: ["gable", "flat"] } },
        { op: "rule", rule: { if: "floors > 4", set: "roof", to: "'flat'", note: "tall buildings get flat roofs" } },
        { op: "add", type: "box", id: "b" },
        { op: "link", from: "b", to: "out.geo" },
    ])
    const low = run(g, { params: { floors: 2 } })
    assert.equal(low.params.roof, "gable")
    assert.equal(low.rules.length, 0)
    const high = run(g, { params: { floors: 6 } })
    assert.equal(high.params.roof, "flat")
    assert.equal(high.rules[0].param, "roof")
    assert.throws(() => run(g, { params: { stories: 3 } }), /stories/)
})

test("edits: add, link, expose, rename, remove; validation reports bad links", () => {
    let g = applyEdits(blank(), [
        { op: "param", param: { id: "n", type: "int", default: 3, min: 1, max: 10 } },
        { op: "add", type: "box", id: "b", in: { size: [1, 2, 1] } },
        { op: "add", type: "array", id: "row", in: { count: "=n", step: [1.5, 0, 0] } },
        { op: "link", from: "b.geo", to: "row.geo" },
        { op: "link", from: "row", to: "out.geo" },
    ])
    assert.deepEqual(validate(g), [])
    const r = run(g, { params: { n: 5 } })
    assert.equal(r.params.n, 5)
    const m = build(r.asset)
    assert.ok(stats(m).size[0] > 6.5)
    m.geometry.dispose()
    g = applyEdits(g, [{ op: "rename", node: "b", to: "block" }])
    assert.deepEqual(validate(g), [])
    assert.equal((g.nodes.find((n) => n.id === "row")!.in!.geo as Any).node, "block")
    const broken = applyEdits(g, [{ op: "set", node: "row", in: { geo: { node: "missing" } } }])
    assert.ok(validate(broken).some((i) => /missing/.test(i.message)))
    const cyc = applyEdits(g, [{ op: "link", from: "row", to: "block.size" }])
    assert.ok(validate(cyc).length > 0)
    g = applyEdits(g, [{ op: "remove", node: "block" }])
    assert.ok(!g.nodes.some((n) => n.id === "block"))
})

test("graph ops: edit → save versions → run → save asset; built-ins reserved", () => {
    const box = sandbox()
    try {
        const call = (op: string, input: Any) => (ops as Any)[op].run((ops as Any)[op].input.parse(input))
        assert.ok(call("graph_nodes", {}).nodes.length > 30)
        const made = call("graph_edit", {
            new: { name: "test.post", category: "infrastructure" },
            edits: [
                { op: "param", param: { id: "h", type: "number", default: 2, min: 1, max: 4 } },
                { op: "add", type: "cylinder", id: "pole", in: { h: "=h" } },
                { op: "link", from: "pole", to: "out.geo" },
            ],
            run: true,
        })
        assert.equal(made.valid, true, JSON.stringify(made.issues))
        const v1 = call("graph_save", { graph: made.graph, expectedVersion: 0 })
        assert.equal(v1.version, 1)
        assert.throws(() => call("graph_save", { graph: made.graph, expectedVersion: 0 }), /version|CONFLICT/i)
        const v2 = call("graph_save", { graph: made.graph, expectedVersion: 1 })
        assert.equal(v2.version, 2)
        assert.ok(fs.existsSync(path.join(box.lib, "generators", "test.post.1.json")))
        assert.ok(listGraphs().some((g) => g.name === "test.post" && g.source === "local" && g.versions.length === 2))
        assert.throws(() => call("graph_save", { graph: readGraph("vehicle.car") }))
        const fork = call("graph_save", { graph: readGraph("vehicle.car"), name: "test.car", expectedVersion: 0 })
        assert.equal(fork.basedOn, "vehicle.car@1")

        const res = call("graph_run", { name: "test.post", params: { h: 3 }, save: { name: "Test Post" } })
        assert.equal(res.params.h, 3)
        assert.ok(res.saved.id)
        const meta = fs.readdirSync(path.join(box.lib, "meta"))
        assert.ok(meta.length > 0)
        assert.match(fs.readFileSync(path.join(box.lib, "meta", meta[0]), "utf8"), /generator:test\.post@2/)
        const vars = call("graph_run", { name: "vegetation.tree", variants: 3 })
        assert.equal(vars.variants.length, 3)
    } finally {
        box.close()
    }
})
