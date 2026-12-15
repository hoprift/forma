/**
 * Geometry audit. Runs in Node (CLI/MCP) and in the browser. Pure geometry, no WebGL.
 *
 * Every finding states whether it is exact or heuristic. Intentionally separate, overlapping or open parts are
 * common in low-poly kits, so the corresponding checks report "info" instead of errors.
 */
import * as T from "three"
import type { Range } from "../../model"
import { BASE } from "../../model"
import type { Budget } from "../core/budgets"

export type Severity = "error" | "warning" | "info" | "passed"
export type Finding = {
    id: string
    title: string
    severity: Severity
    detail: string
    heuristic: boolean
    value?: number
    /** Affected part IDs (stable). Base generator geometry is "base". */
    parts?: string[]
    /** Sample of affected triangle indices (max 256) for viewport highlighting. */
    triangles?: number[]
}
export type GeometryStats = {
    triangles: number
    vertices: number
    uniqueVertices: number
    drawCalls: number
    materials: number
    size: [number, number, number]
    min: [number, number, number]
    max: [number, number, number]
    geometryBytes: number
}
export type MeshLike = { geometry: T.BufferGeometry; userData: { ranges?: Range[]; shapes?: number[]; stale?: number } }
/** Index of the source primitive a triangle came from (binary search over shape start triangles). */
function shapeOf(shapes: number[] | undefined, tri: number) {
    if (!shapes?.length) return -1
    let lo = 0,
        hi = shapes.length - 1
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (shapes[mid] <= tri) lo = mid
        else hi = mid - 1
    }
    return lo
}

const SAMPLE = 256
const r5 = (v: number) => Math.round(v * 1e5)
function partOf(ranges: Range[] | undefined, tri: number) {
    if (!ranges?.length) return BASE
    let lo = 0,
        hi = ranges.length - 1
    while (lo <= hi) {
        const mid = (lo + hi) >> 1,
            r = ranges[mid]
        if (tri < r.start) hi = mid - 1
        else if (tri >= r.start + r.count) lo = mid + 1
        else return r.part
    }
    return BASE
}
export { partOf }

export function measure(m: MeshLike): GeometryStats {
    const g = m.geometry
    const p = g.attributes.position
    g.computeBoundingBox()
    const b = g.boundingBox!
    const welded = new Set<string>()
    for (let i = 0; i < p.count; i++) welded.add(r5(p.getX(i)) + "," + r5(p.getY(i)) + "," + r5(p.getZ(i)))
    let bytes = 0
    for (const a of Object.values(g.attributes)) bytes += (a as T.BufferAttribute).array.byteLength
    if (g.index) bytes += g.index.array.byteLength
    const fx = (v: number) => +v.toFixed(3)
    return {
        triangles: (g.index ? g.index.count : p.count) / 3,
        vertices: p.count,
        uniqueVertices: welded.size,
        drawCalls: 1,
        materials: 1,
        size: b.getSize(new T.Vector3()).toArray().map(fx) as [number, number, number],
        min: b.min.toArray().map(fx) as [number, number, number],
        max: b.max.toArray().map(fx) as [number, number, number],
        geometryBytes: bytes,
    }
}

type Tri = { a: T.Vector3; b: T.Vector3; c: T.Vector3 }
function triangle(p: T.BufferAttribute | T.InterleavedBufferAttribute, i: number, out: Tri) {
    out.a.fromBufferAttribute(p, i * 3)
    out.b.fromBufferAttribute(p, i * 3 + 1)
    out.c.fromBufferAttribute(p, i * 3 + 2)
    return out
}
function sample(list: number[]) {
    return list.length > SAMPLE ? list.filter((_, i) => i % Math.ceil(list.length / SAMPLE) === 0).slice(0, SAMPLE) : list
}
const plural = (n: number, w: string) => n + " " + w + (n === 1 ? "" : "s")

/**
 * Full geometry audit of a built model (LOD0 with part ranges, or a simplified LOD without them).
 * `budget` and `lod` add the budget check.
 */
export function geometryAudit(m: MeshLike, opts: { budget?: Budget; lod?: number } = {}) {
    const findings: Finding[] = []
    const add = (f: Finding) => findings.push(f)
    const g = m.geometry
    if (g.index) throw Error("Audit expects non-indexed triangle soup as produced by build()")
    const p = g.attributes.position,
        n = g.attributes.normal
    const ranges = m.userData.ranges,
        shapes = m.userData.shapes
    const triCount = p.count / 3
    const lod = opts.lod ?? 0

    // NaN / Infinity
    let bad = 0
    for (const attr of Object.values(g.attributes)) for (const v of (attr as T.BufferAttribute).array as Float32Array) if (!Number.isFinite(v)) bad++
    add({
        id: "finite",
        title: "NaN and Infinity",
        severity: bad ? "error" : "passed",
        detail: bad ? plural(bad, "non-finite value") + " in vertex attributes" : "All vertex attributes are finite",
        heuristic: false,
        value: bad,
    })
    if (bad) return { stats: undefined, findings }

    const s = measure(m)
    const sizeOk = s.size.every((v) => v > 0)
    add({
        id: "bounds",
        title: "Bounding box",
        severity: sizeOk ? "info" : "error",
        detail: s.size.join(" × ") + " m" + (sizeOk ? "" : " (zero extent)"),
        heuristic: false,
    })
    add({ id: "triangles", title: "Triangle count", severity: "info", detail: s.triangles.toLocaleString("en-US") + " triangles", heuristic: false, value: s.triangles })
    add({
        id: "vertices",
        title: "Vertex count",
        severity: "info",
        detail: s.vertices + " vertices, " + s.uniqueVertices + " unique positions",
        heuristic: false,
        value: s.vertices,
    })
    add({ id: "drawcalls", title: "Draw calls", severity: "info", detail: "1 merged mesh, 1 draw call per material pass", heuristic: false, value: 1 })
    add({ id: "materials", title: "Material count", severity: "info", detail: "1 vertex-colour material", heuristic: false, value: 1 })
    if (opts.budget) {
        const limit = opts.budget.triangles[Math.min(lod, 2)]
        add({
            id: "budget",
            title: "Triangle budget LOD " + lod,
            severity: s.triangles > limit ? "warning" : "passed",
            detail: s.triangles + " / " + limit + " (" + Math.round((s.triangles / limit) * 100) + " %)",
            heuristic: false,
            value: s.triangles / limit,
        })
    }

    // Ground contact and pivot
    const groundTris: number[] = []
    const t: Tri = { a: new T.Vector3(), b: new T.Vector3(), c: new T.Vector3() }
    for (let i = 0; i < triCount; i++) {
        triangle(p, i, t)
        if (Math.min(t.a.y, t.b.y, t.c.y) < s.min[1] + 0.005) groundTris.push(i)
    }
    const grounded = Math.abs(s.min[1]) <= 0.001
    add({
        id: "ground",
        title: "Ground contact",
        severity: grounded ? "passed" : "warning",
        detail: grounded ? plural(groundTris.length, "triangle") + " touch the ground plane" : "Lowest point at y = " + s.min[1] + " m",
        heuristic: false,
    })
    const cx = (s.min[0] + s.max[0]) / 2,
        cz = (s.min[2] + s.max[2]) / 2
    const centred = Math.abs(cx) < 0.01 && Math.abs(cz) < 0.01
    add({
        id: "pivot",
        title: "Pivot position",
        severity: centred && grounded ? "passed" : "warning",
        detail: centred && grounded ? "Bottom centre" : "Offset from bottom centre by " + [cx, s.min[1], cz].map((v) => v.toFixed(3)).join(", "),
        heuristic: false,
    })

    // Degenerate and duplicate triangles
    const degenerate: number[] = [],
        dupes: number[] = []
    const faces = new Map<string, number>()
    const e1 = new T.Vector3(),
        e2 = new T.Vector3()
    for (let i = 0; i < triCount; i++) {
        triangle(p, i, t)
        if (e1.subVectors(t.b, t.a).cross(e2.subVectors(t.c, t.a)).lengthSq() < 1e-16) degenerate.push(i)
        const key = [t.a, t.b, t.c]
            .map((v) => r5(v.x) + "," + r5(v.y) + "," + r5(v.z))
            .sort()
            .join("/")
        if (faces.has(key)) dupes.push(i)
        else faces.set(key, i)
    }
    const partsOf = (tris: number[]) => [...new Set(tris.map((i) => partOf(ranges, i)))]
    add({
        id: "degenerate",
        title: "Degenerate triangles",
        severity: degenerate.length ? "warning" : "passed",
        detail: degenerate.length ? plural(degenerate.length, "zero-area triangle") : "No zero-area triangles",
        heuristic: false,
        value: degenerate.length,
        parts: partsOf(degenerate),
        triangles: sample(degenerate),
    })
    add({
        id: "duplicates",
        title: "Duplicate geometry",
        severity: dupes.length ? "warning" : "passed",
        detail: dupes.length ? plural(dupes.length, "coincident face") + " incl. backfaces" : "No coincident faces",
        heuristic: false,
        value: dupes.length,
        parts: partsOf(dupes),
        triangles: sample(dupes),
    })

    // Normals
    let badNormals = 0
    const badNormalTris: number[] = []
    if (n)
        for (let i = 0; i < n.count; i++) {
            const l = Math.hypot(n.getX(i), n.getY(i), n.getZ(i))
            if (!(l > 0.5 && l < 1.5)) {
                badNormals++
                if (badNormalTris.at(-1) !== Math.floor(i / 3)) badNormalTris.push(Math.floor(i / 3))
            }
        }
    add({
        id: "normals",
        title: "Normals",
        severity: !n ? "warning" : badNormals ? "warning" : "passed",
        detail: !n ? "No normal attribute" : badNormals ? plural(badNormals, "normal") + " not unit length" : "All normals unit length",
        heuristic: false,
        value: badNormals,
        parts: partsOf(badNormalTris),
        triangles: sample(badNormalTris),
    })

    // Coplanar overlaps: same facing = z-fighting, opposite facing = hidden interior faces.
    const planes = new Map<string, number[]>()
    const nrm = new T.Vector3()
    for (let i = 0; i < triCount; i++) {
        triangle(p, i, t)
        nrm.subVectors(t.b, t.a).cross(e2.subVectors(t.c, t.a))
        const area = nrm.length()
        if (area < 1e-10) continue
        nrm.divideScalar(area)
        // Canonical orientation so opposite faces land in the same bucket.
        const flip = nrm.x < -1e-6 || (Math.abs(nrm.x) <= 1e-6 && (nrm.y < -1e-6 || (Math.abs(nrm.y) <= 1e-6 && nrm.z < 0))) ? -1 : 1
        const d = nrm.dot(t.a) * flip
        const key = [nrm.x * flip, nrm.y * flip, nrm.z * flip].map((v) => Math.round(v * 500)).join(",") + "|" + Math.round(d * 2000)
        let list = planes.get(key)
        if (!list) planes.set(key, (list = []))
        list.push(i * (flip > 0 ? 1 : -1) - (flip > 0 ? 0 : 1))
    }
    const zfight: number[] = [],
        interior: number[] = []
    const zParts = new Set<string>(),
        iParts = new Set<string>()
    const ta: Tri = { a: new T.Vector3(), b: new T.Vector3(), c: new T.Vector3() },
        tb: Tri = { a: new T.Vector3(), b: new T.Vector3(), c: new T.Vector3() }
    const centroid = new T.Vector3()
    const tri3 = new T.Triangle()
    const inside = (x: Tri, y: Tri) => {
        centroid.copy(x.a).add(x.b).add(x.c).divideScalar(3)
        tri3.set(y.a, y.b, y.c)
        // Shrink tolerance: a shared edge must not count as overlap.
        const bary = tri3.getBarycoord(centroid, new T.Vector3())
        return !!bary && bary.x > 0.02 && bary.y > 0.02 && bary.z > 0.02
    }
    for (const list of planes.values()) {
        if (list.length < 2) continue
        const capped = list.length > 600 ? list.slice(0, 600) : list
        for (let i = 0; i < capped.length; i++) {
            const ia = capped[i] >= 0 ? capped[i] : -capped[i] - 1,
                fa = capped[i] >= 0
            triangle(p, ia, ta)
            for (let j = i + 1; j < capped.length; j++) {
                const ib = capped[j] >= 0 ? capped[j] : -capped[j] - 1,
                    fb = capped[j] >= 0
                triangle(p, ib, tb)
                // Without primitive boundaries (simplified LODs) every pair counts; with them only pairs from different primitives.
                if (shapes && shapeOf(shapes, ia) === shapeOf(shapes, ib)) continue
                if (!(inside(ta, tb) || inside(tb, ta))) continue
                const same = fa === fb
                // Exact duplicates are reported by the duplicate check already.
                const key = (v: Tri) =>
                    [v.a, v.b, v.c]
                        .map((q) => r5(q.x) + "," + r5(q.y) + "," + r5(q.z))
                        .sort()
                        .join("/")
                if (key(ta) === key(tb)) continue
                ;(same ? zfight : interior).push(ia, ib)
                for (const k of [ia, ib]) (same ? zParts : iParts).add(partOf(ranges, k))
            }
        }
    }
    const uz = [...new Set(zfight)],
        ui = [...new Set(interior)]
    add({
        id: "zfighting",
        title: "Potential z-fighting",
        severity: uz.length ? "warning" : "passed",
        detail: uz.length ? plural(uz.length, "triangle") + " overlap coplanar faces with the same orientation" : "No coplanar overlaps with the same orientation",
        heuristic: true,
        value: uz.length,
        parts: [...zParts],
        triangles: sample(uz),
    })
    add({
        id: "interior",
        title: "Hidden interior faces",
        severity: ui.length ? "info" : "passed",
        detail: ui.length ? plural(ui.length, "triangle") + " face each other on the same plane (touching parts). Usually invisible, costs triangles." : "No facing coplanar pairs",
        heuristic: true,
        value: ui.length,
        parts: [...iParts],
        triangles: sample(ui),
    })

    // Part level: overlaps, floating parts
    if (ranges && ranges.some((r) => r.part !== BASE)) {
        const boxes = new Map<string, T.Box3>()
        for (const r of ranges) {
            const box = boxes.get(r.part) ?? new T.Box3()
            for (let i = r.start * 3; i < (r.start + r.count) * 3; i++) box.expandByPoint(t.a.fromBufferAttribute(p, i))
            boxes.set(r.part, box)
        }
        const ids = [...boxes.keys()]
        const overlaps: string[] = []
        const pairs: string[] = []
        for (let i = 0; i < ids.length; i++)
            for (let j = i + 1; j < ids.length; j++) {
                const A = boxes.get(ids[i])!,
                    B = boxes.get(ids[j])!
                if (!A.intersectsBox(B)) continue
                const I = A.clone().intersect(B).getSize(new T.Vector3())
                const vol = (b: T.Box3) => b.getSize(new T.Vector3()).toArray().reduce((x, y) => x * Math.max(y, 1e-4), 1)
                const share = (I.x * I.y * I.z) / Math.min(vol(A), vol(B))
                if (share > 0.6) {
                    overlaps.push(ids[i], ids[j])
                    pairs.push(ids[i] + "/" + ids[j])
                }
            }
        add({
            id: "overlap",
            title: "Visible geometry overlap",
            severity: pairs.length ? "info" : "passed",
            detail: pairs.length
                ? plural(pairs.length, "part pair") + " share more than 60 % of the smaller bounding box: " + pairs.slice(0, 6).join(", ")
                : "No strongly overlapping part bounds",
            heuristic: true,
            value: pairs.length,
            parts: [...new Set(overlaps)],
        })
        const floor = Math.min(...[...boxes.values()].map((b) => b.min.y))
        const connected = new Set(ids.filter((id) => boxes.get(id)!.min.y <= floor + 0.002))
        let grew = true
        while (grew) {
            grew = false
            for (const id of ids) {
                if (connected.has(id)) continue
                const test = boxes.get(id)!.clone().expandByScalar(0.005)
                for (const c of connected)
                    if (test.intersectsBox(boxes.get(c)!)) {
                        connected.add(id)
                        grew = true
                        break
                    }
            }
        }
        const floating = ids.filter((id) => !connected.has(id))
        add({
            id: "floating",
            title: "Floating parts",
            severity: floating.length ? "warning" : "passed",
            detail: floating.length
                ? plural(floating.length, "part") + " without bounding-box contact to the grounded structure"
                : "Every part touches the grounded structure (bounding-box test)",
            heuristic: true,
            value: floating.length,
            parts: floating,
        })
    }

    // Connectivity and manifoldness on welded positions
    const weld = new Map<string, number>()
    const vid = (i: number) => {
        const k = r5(p.getX(i)) + "," + r5(p.getY(i)) + "," + r5(p.getZ(i))
        let v = weld.get(k)
        if (v === undefined) weld.set(k, (v = weld.size))
        return v
    }
    const corner = new Int32Array(p.count)
    for (let i = 0; i < p.count; i++) corner[i] = vid(i)
    const parent = new Int32Array(weld.size).map((_, i) => i)
    const find = (x: number): number => {
        while (parent[x] !== x) x = parent[x] = parent[parent[x]]
        return x
    }
    const edges = new Map<string, number[]>()
    for (let i = 0; i < triCount; i++) {
        const v = [corner[i * 3], corner[i * 3 + 1], corner[i * 3 + 2]]
        if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue
        parent[find(v[1])] = find(v[0])
        parent[find(v[2])] = find(v[0])
        for (let e = 0; e < 3; e++) {
            const x = v[e],
                y = v[(e + 1) % 3]
            const key = x < y ? x + "_" + y : y + "_" + x
            let list = edges.get(key)
            if (!list) edges.set(key, (list = []))
            list.push(i)
        }
    }
    const roots = new Set<number>()
    for (let i = 0; i < p.count; i++) roots.add(find(corner[i]))
    add({
        id: "components",
        title: "Unconnected components",
        severity: "info",
        detail: plural(roots.size, "separate shell") + ". Separate shells are normal for low-poly kits.",
        heuristic: false,
        value: roots.size,
    })
    let open = 0
    const nonManifold: number[] = [],
        nmParts = new Set<string>()
    for (const tris of edges.values()) {
        if (tris.length === 1) open++
        else if (tris.length > 2) {
            // Only count edges where all faces belong to one primitive. Shared edges across primitives come from touching kits.
            const owners = new Set(tris.map((i) => (shapes ? shapeOf(shapes, i) : partOf(ranges, i))))
            if (owners.size === 1) {
                nonManifold.push(...tris)
                nmParts.add(partOf(ranges, tris[0]))
            }
        }
    }
    const unm = [...new Set(nonManifold)]
    add({
        id: "manifold",
        title: "Non-manifold geometry",
        severity: unm.length ? "warning" : "passed",
        detail:
            (unm.length ? plural(unm.length, "triangle") + " on edges with more than two faces inside one primitive. " : "No edges with more than two faces inside a primitive. ") +
            plural(open, "open edge") +
            " (open shells are allowed for planes and caps).",
        heuristic: true,
        value: unm.length,
        parts: [...nmParts],
        triangles: sample(unm),
    })
    if (m.userData.stale)
        add({
            id: "stale",
            title: "Unmatched vertex edits",
            severity: "warning",
            detail: plural(m.userData.stale, "vertex edit") + " no longer match a vertex",
            heuristic: false,
            value: m.userData.stale,
        })
    return { stats: s, findings }
}

export function summarize(findings: Finding[]) {
    const count = (sv: Severity) => findings.filter((f) => f.severity === sv).length
    const errors = count("error"),
        warnings = count("warning")
    return { errors, warnings, info: count("info"), passed: count("passed"), status: errors ? "error" : warnings ? "warning" : "passed" } as const
}
