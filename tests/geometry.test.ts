/**
 * Modelling kernel (src/geometry): mesh edit operations, booleans, modifiers, curves, constraints and hierarchy.
 * Geometry checks use watertightness (every edge shared by two opposite faces) and signed volume.
 */
import assert from "node:assert/strict"
import test from "node:test"
import * as T from "three"
import { schema } from "../catalog"
import { build, stats } from "../model"
import * as M from "../src/geometry/mesh"
import { boolean } from "../src/geometry/csg"
import { subdivide, decimate, solidify, mirror, smooth } from "../src/geometry/surface"
import { bevelEdges, sharpEdges } from "../src/geometry/bevel"
import { bezier, tube, sweep, lathe, loft, circle } from "../src/geometry/curves"
import { applyStack, resolveConstraints, convertToMesh, sourceMesh } from "../src/geometry/stack"

const cube = (s = 1, c: M.V3 = [0, 0, 0]) => M.fromGeometry(new T.BoxGeometry(s, s, s).translate(...c))
const near = (a: number, b: number, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`)

test("cube converts to a closed quad mesh", () => {
    const m = cube()
    assert.equal(m.v.length, 8)
    assert.equal(m.f.length, 6)
    assert.ok(m.f.every((f) => f.length === 4))
    assert.ok(M.isClosed(m))
    near(M.volume(m), 1)
})
test("extrude a face region keeps the mesh closed and adds volume", () => {
    const m = cube()
    const top = m.f.findIndex((f) => M.faceNormal(m, f)[1] > 0.9)
    const { mesh, faces } = M.extrude(m, [top], 0.5)
    assert.ok(M.isClosed(mesh))
    near(M.volume(mesh), 1.5)
    assert.deepEqual(faces, [top])
    near(M.faceCenter(mesh, mesh.f[top])[1], 1)
})
test("inset then extrude makes a raised panel", () => {
    const m = cube()
    const top = m.f.findIndex((f) => M.faceNormal(m, f)[1] > 0.9)
    const ins = M.inset(m, [top], 0.1)
    assert.ok(M.isClosed(ins.mesh))
    assert.equal(ins.mesh.f.length, 10)
    near(M.faceArea(ins.mesh, ins.mesh.f[top]), 0.64)
    const ex = M.extrude(ins.mesh, [top], -0.2)
    assert.ok(M.isClosed(ex.mesh))
    near(M.volume(ex.mesh), 1 - 0.64 * 0.2)
})
test("loop cut splits a ring of quads and stays watertight", () => {
    const m = cube()
    const e = M.edges(m).find(([a, b]) => Math.abs(m.v[a][1] - m.v[b][1]) > 0.9)! // vertical edge
    const { mesh, loops, closed } = M.loopCut(m, e, 2)
    assert.ok(closed)
    assert.ok(M.isClosed(mesh))
    assert.equal(loops.length, 2)
    assert.equal(loops[0].length, 4)
    assert.equal(mesh.f.length, 6 + 4 * 2)
    near(M.volume(mesh), 1)
    const ys = loops[0].map((v) => mesh.v[v][1])
    assert.ok(
        ys.every((y) => Math.abs(y - ys[0]) < 1e-9),
        "loop is planar"
    )
})
test("bridge joins two faces of separate cubes into a closed tube", () => {
    const a = cube(1),
        b = cube(1, [3, 0, 0])
    const m: M.PolyMesh = { v: [...a.v, ...b.v], f: [...a.f, ...b.f.map((f) => f.map((i) => i + a.v.length))] }
    const fa = m.f.findIndex((f, i) => i < 6 && M.faceNormal(m, f)[0] > 0.9)
    const fb = m.f.findIndex((f, i) => i >= 6 && M.faceNormal(m, f)[0] < -0.9)
    const out = M.bridge(m, fa, fb, 2)
    assert.ok(M.isClosed(out))
    near(M.volume(out), 4)
})
test("merge, dissolve and proportional move", () => {
    const m = cube()
    const top = M.vertsOfFaces(m, [m.f.findIndex((f) => M.faceNormal(m, f)[1] > 0.9)])
    const merged = M.merge(m, top, "center")
    assert.equal(merged.v.length, 5) // pyramid
    assert.ok(M.isClosed(merged))
    const cut = M.loopCut(
        m,
        M.edges(m).find(([a, b]) => Math.abs(m.v[a][1] - m.v[b][1]) > 0.9)!,
        1
    ).mesh
    const ring = M.edges(cut).filter(([a, b]) => Math.abs(cut.v[a][1]) < 1e-9 && Math.abs(cut.v[b][1]) < 1e-9)
    const dissolved = M.dissolveEdges(cut, ring)
    assert.equal(dissolved.f.length, 6)
    assert.ok(M.isClosed(dissolved))
    const plane = M.fromGeometry(new T.PlaneGeometry(4, 4, 8, 8).rotateX(-Math.PI / 2))
    const centre = plane.v.findIndex((p) => Math.abs(p[0]) < 1e-9 && Math.abs(p[2]) < 1e-9)
    const moved = M.proportionalMove(plane, [centre], [0, 1, 0], 1.5)
    near(moved.v[centre][1], 1)
    const neighbour = plane.v.findIndex((p) => Math.abs(p[0] - 0.5) < 1e-9 && Math.abs(p[2]) < 1e-9)
    assert.ok(moved.v[neighbour][1] > 0.3 && moved.v[neighbour][1] < 1)
    const far = plane.v.findIndex((p) => Math.abs(p[0] - 2) < 1e-9)
    assert.equal(moved.v[far][1], plane.v[far][1])
    const dv = M.dissolveVerts(plane, [centre])
    assert.equal(dv.f.length, plane.f.length - 3)
})
test("booleans: union, difference, intersection with clean closed results", () => {
    const a = cube(1),
        b = cube(1, [0.5, 0.5, 0.5])
    const u = boolean(a, b, "union"),
        d = boolean(a, b, "difference"),
        i = boolean(a, b, "intersect")
    near(M.volume(u), 2 - 0.125)
    near(M.volume(d), 1 - 0.125)
    near(M.volume(i), 0.125)
    for (const m of [u, d, i]) assert.ok(M.isClosed(m), "watertight after cleanup")
    // Coplanar fragments are merged back: the intersection is a plain cube.
    assert.equal(i.f.length, 6)
    const hole = boolean(cube(2), M.fromGeometry(new T.CylinderGeometry(0.4, 0.4, 3, 16)), "difference")
    assert.ok(M.isClosed(hole))
    assert.ok(M.volume(hole) < 8 && M.volume(hole) > 8 - Math.PI * 0.16 * 2 - 0.05)
})
test("subdivision, decimate, solidify, mirror, smooth", () => {
    const s1 = subdivide(cube(), 1)
    assert.equal(s1.f.length, 24)
    assert.ok(M.isClosed(s1))
    assert.ok(M.volume(s1) < 1 && M.volume(s1) > 0.4, "Catmull-Clark shrinks the cube")
    const simple = subdivide(cube(), 2, true)
    near(M.volume(simple), 1)
    const dense = M.fromGeometry(new T.SphereGeometry(1, 32, 16), { quads: false })
    const low = decimate(dense, 0.25)
    assert.ok(low.f.length <= dense.f.length * 0.3, `${low.f.length} of ${dense.f.length}`)
    assert.ok(M.volume(low) > 3.4, "shape survives")
    const sheet = M.fromGeometry(new T.PlaneGeometry(2, 2, 2, 2).rotateX(-Math.PI / 2))
    const solid = solidify(sheet, 0.1, -1)
    assert.ok(M.isClosed(solid))
    near(M.volume(solid), 0.4)
    const half = M.fromGeometry(new T.BoxGeometry(1, 1, 1).translate(0.5, 0, 0))
    const opened = M.deleteFaces(half, [half.f.findIndex((f) => M.faceNormal(half, f)[0] < -0.9)])
    const full = mirror(opened, 0, 0)
    assert.ok(M.isClosed(full))
    near(M.volume(full), 2)
    const sm = smooth(s1, 0.5, 2)
    assert.equal(sm.v.length, s1.v.length)
})
test("bevel: individual edges, variable widths, segments and profile", () => {
    const m = cube()
    const one = M.edges(m)[0]
    const single = bevelEdges(m, [one], { width: 0.1 })
    assert.ok(M.isClosed(single.mesh))
    assert.equal(single.mesh.f.length, 7)
    near(M.volume(single.mesh), 1 - 0.005)
    const all = bevelEdges(m, sharpEdges(m), { width: 0.1, segments: 3, profile: 0.5 })
    assert.ok(M.isClosed(all.mesh))
    // Exact rounded cube (r = 0.1): 0.976. Three segments approximate the arc from inside.
    assert.ok(M.volume(all.mesh) < 0.976 && M.volume(all.mesh) > 0.96)
    const chamfer = bevelEdges(m, sharpEdges(m), { width: 0.1, segments: 1 })
    assert.ok(M.isClosed(chamfer.mesh))
    assert.equal(chamfer.mesh.f.length, 6 + 12 + 8)
    // Edge loop (two beveled edges per corner, third edge plain): strips share one seam profile.
    const t = m.f.findIndex((f) => f.every((v) => m.v[v][1] > 0.4))
    const loop = M.edges(m).filter(([a, b]) => m.f[t].includes(a) && m.f[t].includes(b))
    for (const segments of [1, 2, 4]) assert.ok(M.isClosed(bevelEdges(m, loop, { width: 0.1, segments }).mesh), "loop bevel " + segments)
    const variable = bevelEdges(
        m,
        [
            { a: one[0], b: one[1], width: 0.2 },
            ...M.edges(m)
                .slice(1, 3)
                .map(([a, b]) => ({ a, b, width: 0.05 })),
        ],
        { width: 0.1 }
    )
    assert.ok(M.isClosed(variable.mesh))
})
test("curves: bezier, tube, sweep, lathe and loft produce closed solids", () => {
    const pts = bezier(
        [
            [0, 0, 0],
            [1, 1, 0],
            [2, 0, 0],
        ],
        { resolution: 8 }
    )
    assert.equal(pts.length, 17)
    near(pts[8][1], 1)
    const t = tube(
        [
            [0, 0, 0],
            [1, 1, 0],
            [2, 0, 1],
        ],
        0.1,
        8
    )
    assert.ok(M.isClosed(t))
    assert.ok(M.volume(t) > 0)
    const ring = tube(
        [
            [1, 0, 0],
            [0, 0, 1],
            [-1, 0, 0],
            [0, 0, -1],
        ],
        0.1,
        8,
        { closed: true }
    )
    assert.ok(M.isClosed(ring))
    const sq = sweep(
        [
            [0, 0, 0],
            [0, 2, 0],
        ],
        [
            [-0.5, -0.5],
            [0.5, -0.5],
            [0.5, 0.5],
            [-0.5, 0.5],
        ]
    )
    assert.ok(M.isClosed(sq))
    near(M.volume(sq), 2)
    const vase = lathe(
        [
            [0, 0],
            [0.5, 0],
            [0.6, 0.5],
            [0.3, 1],
            [0, 1],
        ],
        24
    )
    assert.ok(M.isClosed(vase))
    assert.ok(M.volume(vase) > 0)
    const bottle = loft([
        circle(0.5, 16).map(([x, z]) => [x, 0, z] as M.V3),
        [
            [-0.4, 1, -0.4],
            [0.4, 1, -0.4],
            [0.4, 1, 0.4],
            [-0.4, 1, 0.4],
        ],
    ])
    assert.ok(M.isClosed(bottle))
    assert.ok(M.volume(bottle) > 0)
})
test("modifier stack is non-destructive, ordered and reports errors per entry", () => {
    const src = cube()
    const stack = [
        { type: "bevel" as const, width: 0.05, segments: 2 },
        { type: "subdivision" as const, levels: 1, enabled: false },
        { type: "boolean" as const, op: "difference" as const, target: "missing" },
        { type: "solidify" as const, thickness: 0.02 },
    ]
    const { mesh, report } = applyStack(src, stack)
    assert.equal(src.f.length, 6, "source untouched")
    assert.deepEqual(
        report.map((r) => r.type),
        ["bevel", "boolean", "solidify"]
    )
    assert.match(report[1].error!, /not found/)
    assert.ok(mesh.f.length > 6)
})
test("recipes: mesh/curve/sweep/loft parts, modifiers, booleans and old recipes unchanged", () => {
    const legacy = schema.parse({
        kind: "assembly",
        name: "Legacy",
        width: 1,
        height: 1,
        depth: 1,
        count: 4,
        seed: 1,
        colors: ["#ff0000", "#00ff00", "#0000ff"],
        parts: [{ type: "box", at: [0, 0.5, 0] }],
    })
    assert.equal(stats(build(legacy)).triangles, 12)
    const a = schema.parse({
        ...legacy,
        name: "Kernel",
        parts: [
            {
                id: "body",
                type: "box",
                at: [0, 0.5, 0],
                size: [1, 1, 1],
                modifiers: [
                    { type: "boolean", op: "difference", target: "hole" },
                    { type: "bevel", width: 0.03, angle: 30 },
                ],
            },
            { id: "hole", type: "cylinder", at: [0, 0.5, 0], size: [0.4, 2, 0.4], sides: 16 },
            {
                id: "cable",
                type: "curve",
                at: [0, 1, 0],
                path: [
                    [0, 0, 0],
                    [0.5, 0.4, 0],
                    [1, 0, 0.3],
                ],
                radius: 0.03,
                sides: 6,
            },
            {
                id: "rail",
                type: "sweep",
                at: [0, 0, 1],
                path: [
                    [0, 0, 0],
                    [1, 0, 0],
                ],
                profile: [
                    [-0.05, -0.02],
                    [0.05, -0.02],
                    [0.05, 0.02],
                    [-0.05, 0.02],
                ],
            },
            {
                id: "vase",
                type: "loft",
                at: [2, 0, 0],
                sections: [
                    {
                        y: 0,
                        points: [
                            [-0.2, -0.2],
                            [0.2, -0.2],
                            [0.2, 0.2],
                            [-0.2, 0.2],
                        ],
                    },
                    {
                        y: 0.6,
                        points: [
                            [-0.1, -0.1],
                            [0.1, -0.1],
                            [0.1, 0.1],
                            [-0.1, 0.1],
                        ],
                        scale: 1.5,
                    },
                ],
            },
            {
                id: "m",
                type: "mesh",
                at: [-2, 0, 0],
                mesh: {
                    v: [
                        [0, 0, 0],
                        [1, 0, 0],
                        [0, 1, 0],
                        [0, 0, 1],
                    ],
                    f: [
                        [0, 2, 1],
                        [0, 1, 3],
                        [0, 3, 2],
                        [1, 2, 3],
                    ],
                },
                modifiers: [{ type: "subdivision", levels: 2 }],
            },
        ],
    })
    const mesh = build(a)
    assert.equal(mesh.userData.kernel, undefined, JSON.stringify(mesh.userData.kernel))
    const ranges = mesh.userData.ranges as { part: string }[]
    assert.ok(!ranges.some((r) => r.part === "hole"), "boolean cutter is consumed")
    for (const id of ["body", "cable", "rail", "vase", "m"])
        assert.ok(
            ranges.some((r) => r.part === id),
            id
        )
    // Converting the evaluated body to an editable mesh keeps the shape.
    const baked = convertToMesh(a, 0)
    assert.equal(baked.type, "mesh")
    assert.equal(baked.modifiers, undefined)
    assert.ok(M.isClosed(sourceMesh(baked)))
})
test("constraints: copy, attach, limit, between and cycle detection", () => {
    const parts = [
        { id: "table", type: "box" as const, at: [1, 0.4, 0] as M.V3, size: [2, 0.1, 1] as M.V3, yaw: 0.3 },
        {
            id: "lamp",
            type: "box" as const,
            at: [0, 0, 0] as M.V3,
            size: [0.2, 0.5, 0.2] as M.V3,
            constraints: [{ type: "attach" as const, target: "table", side: "+y" as const, offset: [0.5, 0, 0] as M.V3 }],
        },
        {
            id: "twin",
            type: "box" as const,
            at: [0, 0, 0] as M.V3,
            constraints: [
                { type: "copyLocation" as const, target: "lamp", axes: "xz", offset: [0, 0, 0.3] as M.V3 },
                { type: "copyRotation" as const, target: "table" },
            ],
        },
        {
            id: "mid",
            type: "box" as const,
            at: [0, 0, 0] as M.V3,
            constraints: [
                { type: "between" as const, target: "table", second: "lamp", t: 0.5 },
                { type: "limitLocation" as const, max: [9, 0.5, 9] as M.V3 },
            ],
        },
        { id: "a", type: "box" as const, at: [0, 0, 0] as M.V3, constraints: [{ type: "copyLocation" as const, target: "b" }] },
        { id: "b", type: "box" as const, at: [0, 0, 0] as M.V3, constraints: [{ type: "copyLocation" as const, target: "a" }] },
    ]
    const { parts: out, errors } = resolveConstraints(parts)
    assert.deepEqual(out[1].at, [1.5, 0.4 + 0.05 + 0.25, 0])
    assert.deepEqual(out[2].at, [1.5, 0, 0.3])
    assert.equal(out[2].yaw, 0.3)
    near(out[3].at[1], 0.5)
    assert.equal(parts[1].at[0], 0, "input not mutated")
    assert.ok(errors.some((e) => /cycle/.test(e)))
})
test("group transforms are inherited by nested groups and parts", () => {
    const base = {
        kind: "assembly",
        name: "Tree",
        width: 1,
        height: 1,
        depth: 1,
        count: 4,
        seed: 1,
        colors: ["#ff0000", "#00ff00", "#0000ff"],
    }
    const flat = build(
        schema.parse({
            ...base,
            parts: [
                { type: "box", at: [0, 0.5, 0] },
                { type: "box", at: [3, 0.5, 0] },
            ],
        })
    )
    const nested = build(
        schema.parse({
            ...base,
            groups: [
                { id: "outer", name: "Outer", at: [1, 0, 0] },
                { id: "inner", name: "Inner", parent: "outer", at: [1, 0, 0], yaw: Math.PI / 2 },
            ],
            parts: [
                { type: "box", at: [0, 0.5, 0] },
                { type: "box", at: [1, 0.5, 0], group: "inner" },
            ],
        })
    )
    // Inner group sits at x=2 and is turned 90°: its child at local x=1 lands at world (2, 0.5, -1).
    nested.geometry.computeBoundingBox()
    const size = nested.geometry.boundingBox!.getSize(new T.Vector3())
    near(size.x, 3)
    near(size.z, 2)
    assert.equal(stats(flat).triangles, stats(nested).triangles)
})

test("meshops: edit-mode operations on a recipe and the modifier stack helpers", async () => {
    const { addMeshPart, meshOp, addModifier, moveModifier, applyModifierAt, removeModifier, convertPart, stackReport } = await import("../src/core/meshops")
    const base = schema.parse({
        kind: "assembly",
        name: "Ops",
        width: 1,
        height: 1,
        depth: 1,
        count: 4,
        seed: 1,
        colors: ["#ff0000", "#00ff00", "#0000ff"],
        parts: [{ id: "a", type: "box", at: [3, 0.5, 0] }],
    })
    const { asset, id } = addMeshPart(base, "cube")
    const mesh = () => r.asset.parts!.find((p) => p.id === id)!.mesh as M.PolyMesh
    const top = asset.parts!.find((p) => p.id === id)!.mesh!.f.findIndex((f) => f.every((v) => asset.parts!.find((p) => p.id === id)!.mesh!.v[v][1] > 0.4))
    let r = meshOp(asset, id, "face", { verts: [], edges: [], faces: [top] }, { op: "inset", thickness: 0.1 })
    r = meshOp(r.asset, id, r.mode, r.selection, { op: "extrude", distance: 0.3 })
    assert.ok(M.isClosed(mesh()))
    near(M.volume(mesh()), 1 + 0.64 * 0.3)
    r = meshOp(r.asset, id, "face", r.selection, { op: "bevel", width: 0.02, segments: 2 })
    assert.ok(M.isClosed(mesh()))
    r = meshOp(r.asset, id, "vertex", { verts: [0], edges: [], faces: [] }, { op: "move", delta: [0, 0.1, 0], radius: 0.5 })
    assert.throws(() => meshOp(r.asset, id, "edge", { verts: [], edges: [], faces: [] }, { op: "loopcut" }), /Select one edge/)
    {
        const cm = asset.parts!.find((p) => p.id === id)!.mesh as M.PolyMesh
        const ve = M.edges(cm).find(([a, b]) => Math.abs(cm.v[a][1] - cm.v[b][1]) > 0.9)!
        const lc = meshOp(asset, id, "edge", { verts: [], edges: [ve], faces: [] }, { op: "loopcut" })
        assert.equal(lc.selection.edges.length, 4) // the whole closed loop, including the closing edge
    }
    let b = addModifier(r.asset, id, { type: "subdivision", levels: 1 })
    b = addModifier(b, id, { type: "solidify", thickness: 0.01 })
    b = moveModifier(b, id, 1, 0)
    assert.deepEqual(
        b.parts!.find((p) => p.id === id)!.modifiers!.map((m) => m.type),
        ["solidify", "subdivision"]
    )
    assert.equal(stackReport(b, id).length, 2)
    const applied = applyModifierAt(b, id, 0)
    assert.deepEqual(
        applied.parts!.find((p) => p.id === id)!.modifiers!.map((m) => m.type),
        ["subdivision"]
    )
    assert.equal(removeModifier(applied, id, 0).parts!.find((p) => p.id === id)!.modifiers, undefined)
    // Converting a part with a boolean removes the cutter that only it used.
    const withCut = addModifier(base, "a", { type: "boolean", op: "difference", target: id })
    const merged = { ...withCut, parts: [...withCut.parts!, asset.parts!.find((p) => p.id === id)!] }
    const conv = convertPart(merged, "a")
    assert.equal(conv.parts!.length, 1)
    assert.equal(conv.parts![0].type, "mesh")
})
test("assets_model op runs mesh, modifier, constraint and group steps without saving", async () => {
    const { call } = await import("../src/agents/ops")
    const r = (await call("assets_model", {
        asset: {
            kind: "assembly",
            name: "Agent",
            width: 1,
            height: 1,
            depth: 1,
            count: 4,
            seed: 1,
            colors: ["#ff0000", "#00ff00", "#0000ff"],
            parts: [{ id: "base", type: "box", at: [0, 0.05, 0], size: [1, 0.1, 1] }],
        },
        steps: [
            { do: "addMesh", shape: "cylinder", at: [0, 0.5, 0] },
            { do: "mesh", part: "m1", mode: "face", select: "all", op: { op: "inset", thickness: 0.02 } },
            { do: "addModifier", part: "m1", modifier: { type: "subdivision", levels: 1 } },
            { do: "constraints", part: "m1", constraints: [{ type: "attach", target: "base", side: "+y" }] },
        ],
    })) as { triangles: number; kernel?: unknown; parts: { id: string; constraints?: unknown[] }[]; asset: { parts: unknown[] } }
    assert.equal(r.kernel, undefined)
    assert.ok(r.triangles > 100)
    assert.equal(r.asset.parts.length, 2)
    assert.ok(r.parts.some((p) => p.id === "m1" && p.constraints?.length === 1))
    await assert.rejects(
        call("assets_model", {
            asset: {
                kind: "assembly",
                name: "x",
                width: 1,
                height: 1,
                depth: 1,
                count: 4,
                seed: 1,
                colors: ["#ff0000", "#00ff00", "#0000ff"],
                parts: [{ type: "box", at: [0, 0, 0] }],
            },
            steps: [{ do: "mesh", part: "p0", op: { op: "extrude", distance: 1 } }],
        }),
        /not a mesh/
    )
})
