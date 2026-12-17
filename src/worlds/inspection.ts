import { Vector3, Ray, Quaternion, Euler, Matrix4, Box3 as Bounds } from "three"
import { elementBounds, navGraph, validateWorld, roomAt, type Box3 } from "./analyze"
import { compile, solidBounds, type CompileOptions, type Solid } from "./kit"
import { localTris } from "./mesh"
import { meshGeometry } from "./meshdata"
import { TransformResolver } from "./transform"
import { intersections, splineCurve } from "./workshop"
import type { World, WorldEdit, Vec3 } from "./schema"

export type Finding = { code: string; key: string; at: Vec3; hint: string; other?: string; fix?: WorldEdit; to?: Vec3 }
const center = (b: Box3) => b.min.map((x, j) => (x + b.max[j]) / 2) as Vec3
type Tri = [Vector3, Vector3, Vector3]
type GeometryOf = (p: World["props"][number]) => import("three").BufferGeometry | undefined
function triangles(w: World, solids: Solid[], geometryOf?: GeometryOf) {
    let remaining = 120000
    const cache = new Map<string, Tri[]>(),
        tr = new TransformResolver(w.groups)
    return (id: string) => {
        if (cache.has(id)) return cache.get(id)!
        const ts: Tri[] = []
        function add(p: ArrayLike<number>, m: Matrix4) {
            const v = (j: number) => new Vector3().fromArray(p, j).applyMatrix4(m)
            for (let j = 0; j < p.length; j += 9) ts.push([v(j), v(j + 3), v(j + 6)])
        }
        if (remaining <= 0) return ts
        const prop = w.props.find((p) => p.id === id && p.ref)
        if (prop) {
            const geo = geometryOf?.(prop)
            if (geo && (geo.index?.count ?? geo.attributes.position.count) <= remaining * 3)
                add((geo.index ? geo.toNonIndexed() : geo).attributes.position.array, tr.world(prop))
        }
        const mesh = w.meshes.find((m) => m.id === id)
        if (mesh) {
            const g = meshGeometry(mesh.data)
            add((g.index ? g.toNonIndexed() : g).getAttribute("position").array, tr.world(mesh))
            g.dispose()
        }
        for (const s of solids)
            if (s.src === id) {
                const p: number[] = []
                localTris(s, p, [])
                add(
                    p,
                    new Matrix4().compose(
                        new Vector3(...s.c),
                        s.q ? new Quaternion(...s.q) : new Quaternion().setFromEuler(new Euler(s.tilt ?? 0, s.yaw, 0, "YXZ")),
                        new Vector3(1, 1, 1)
                    )
                )
            }
        remaining -= ts.length
        cache.set(id, ts)
        return ts
    }
}
// Strict edge crossings exclude mere face contacts. A parity test covers enclosed solids.
function crosses(a: Tri[], b: Tri[]) {
    const ray = new Ray(),
        hit = new Vector3()
    const bounds = b.map((t) => new Bounds().setFromPoints(t))
    for (const t of a) {
        const box = new Bounds().setFromPoints(t)
        for (let j = 0; j < b.length; j++) {
            if (!box.intersectsBox(bounds[j])) continue
            for (let k = 0; k < 3; k++) {
                const p = t[k],
                    q = t[(k + 1) % 3]
                ray.origin.copy(p)
                ray.direction.subVectors(q, p).normalize()
                if (
                    ray.intersectTriangle(...b[j], false, hit) &&
                    hit.distanceToSquared(p) > 1e-12 &&
                    hit.distanceToSquared(p) < q.distanceToSquared(p) - 1e-12
                )
                    return true
            }
        }
    }
    ray.direction.set(0.513, 1, 0.237).normalize()
    return a.slice(0, 12).some((t) => {
        ray.origin
            .copy(t[0])
            .add(t[1])
            .add(t[2])
            .multiplyScalar(1 / 3)
        const hits = new Set<number>()
        for (const f of b) if (ray.intersectTriangle(...f, false, hit)) hits.add(Math.round(hit.distanceTo(ray.origin) * 1e6))
        return !hits.has(0) && hits.size % 2 === 1
    })
}
export function inspectWorld(
    w: World,
    opts: CompileOptions & { geometryOf?: GeometryOf; height?: (x: number, z: number) => number } = {},
    limit = 30,
    epsilon = 0.005,
    region?: { min: number[]; max: number[] }
) {
    const issues: Finding[] = [],
        boxes = elementBounds(w, opts),
        c = compile(w, opts),
        tris = triangles(w, c.solids, opts.geometryOf)
    const keys = new Map([...boxes.keys()].map((k) => [k.split(":")[1], k]))
    const within = (p: Vec3) => !region || (p[0] >= region.min[0] && p[0] <= region.max[0] && p[2] >= region.min[1] && p[2] <= region.max[1])
    const report = (i: Finding) => {
        if (within(i.at)) issues.push(i)
    }
    const validation = validateWorld(w, opts, c)
    for (const i of [...validation.errors, ...validation.warnings]) {
        const key = keys.get(i.id?.split(":")[0] ?? "")
        if (key && /DOOR|HEADROOM|MARKER_BLOCKED|STAIRS_|UNREACHABLE/.test(i.code))
            report({ key, code: i.code, at: center(boxes.get(key)!), hint: i.message })
    }
    const obstacles = c.colliders
        .filter((k) => !k.trigger && (!k.auto || !w.rooms.some((r) => r.id === k.src)))
        .map((k) => {
            const s =
                k.shape === "sphere" ? (k.s.map((x) => 2 * x) as Vec3) : k.shape === "capsule" ? ([2 * k.s[0], k.s[1], 2 * k.s[2]] as Vec3) : k.s
            return { key: keys.get(k.auto ? k.src : k.id), box: solidBounds({ ...k, s }) }
        })
    const pl = w.settings.player
    function blocker([x, y, z]: Vec3, exclude?: string) {
        return obstacles.find(
            ({ key, box: { min, max } }) =>
                key &&
                (!exclude || !key.startsWith(exclude)) &&
                max[1] > y + pl.step &&
                min[1] < y + pl.height &&
                x > min[0] - pl.radius &&
                x < max[0] + pl.radius &&
                z > min[2] - pl.radius &&
                z < max[2] + pl.radius
        )?.key
    }
    const edges = navGraph(w).edges.filter((e) => {
        const key = ["door", "arch"].includes(e.kind) && blocker(e.at)
        if (key) report({ code: "BLOCKED_DOOR", key, at: e.at, other: "rooms:" + e.a, hint: "Clear opening " + e.via })
        return !key
    })
    const spawn = w.markers.find((m) => m.kind === "spawn")
    const reached = new Set([spawn ? roomAt(w, spawn.position) : "outside"])
    for (let n = -1; n !== reached.size;) {
        n = reached.size
        for (const e of edges)
            if (reached.has(e.a) || reached.has(e.b)) {
                reached.add(e.a)
                reached.add(e.b)
            }
    }
    for (const r of w.rooms)
        if (!reached.has(r.id) && !issues.some((i) => i.code === "UNREACHABLE" && i.key === "rooms:" + r.id))
            report({
                code: "UNREACHABLE",
                key: "rooms:" + r.id,
                at: center(boxes.get("rooms:" + r.id)!),
                hint: "Restore access from spawn or outside",
            })
    for (const [name, path] of Object.entries(w.paths ?? {})) {
        const curve = splineCurve(path.points, path.closed)
        for (const p of curve.getSpacedPoints(Math.min(2048, Math.ceil(curve.getLength() / pl.radius) + 1))) {
            const at = p.toArray() as Vec3,
                key = blocker(at, "blocks:path_" + name.length + "_" + name + "_")
            if (key && within(at)) {
                report({ code: "BLOCKED_PATH", key, at, hint: "Check player clearance on " + name })
                break
            }
        }
    }
    for (const k of w.colliders)
        if (k.for && !k.trigger) {
            const other = keys.get(k.for),
                b = other && boxes.get(other),
                key = "colliders:" + k.id
            const box = obstacles.find((o) => o.key === key)?.box
            if (box && (!b || b.min.some((v, j) => v >= box.max[j] || b.max[j] <= box.min[j] || box.max[j] - box.min[j] > 2 * (b.max[j] - v) + 0.1)))
                report({ code: "COLLIDER_MISMATCH", key, at: center(box), other, hint: "Check collider size and alignment with " + k.for })
        }
    const attached = new Set(w.blocks.filter((b) => b.decorative).map((b) => "blocks:" + b.id))
    const supports = [...boxes].filter(([key]) => !attached.has(key)).filter(([key]) => /^(blocks|props|modules|meshes):/.test(key))
    for (const e of [...w.props, ...w.blocks, ...w.meshes]) {
        if (/^path_\d+_/.test(e.id) || e.parent || ("decorative" in e && e.decorative) || ("building" in e && e.building) || ("room" in e && e.room))
            continue
        const key = keys.get(e.id)!,
            b = boxes.get(key)
        if (!b) continue
        const at = center(b),
            [x, , z] = at
        if (!within(at)) continue
        const ground =
            w.ground.visible && Math.abs(x - w.ground.center[0]) <= w.ground.size[0] / 2 && Math.abs(z - w.ground.center[1]) <= w.ground.size[1] / 2
        let floor = opts.height?.(x, z) ?? (ground ? 0 : -Infinity)
        for (const r of w.rooms)
            if (x >= r.min[0] && x <= r.min[0] + r.size[0] && z >= r.min[1] && z <= r.min[1] + r.size[1] && r.y <= b.min[1] + 0.2)
                floor = Math.max(floor, r.y)
        if (b.min[1] > floor + 0.05)
            for (const [id, s] of supports)
                if (
                    id !== key &&
                    s.max[1] <= b.min[1] + 0.05 &&
                    s.max[1] > floor &&
                    s.min[0] < b.max[0] &&
                    s.max[0] > b.min[0] &&
                    s.min[2] < b.max[2] &&
                    s.max[2] > b.min[2]
                )
                    floor = s.max[1]
        if (!Number.isFinite(floor)) {
            report({ code: "NO_SUPPORT", key, at, hint: "Check terrain, floor or support below object" })
            continue
        }
        const dy = floor - b.min[1]
        if (Math.abs(dy) > 0.05) {
            const position: Vec3 = [e.position[0], e.position[1] + dy, e.position[2]]
            report({
                code: dy > 0 ? "SUNKEN" : "FLOATING",
                key,
                at,
                to: [x, at[1] + dy, z],
                hint: "Move vertically " + dy.toFixed(3) + " m",
                fix: { op: "update", coll: key.split(":")[0] as "blocks" | "props" | "meshes", id: e.id, patch: { position } },
            })
        }
        if (issues.length >= limit) break
    }
    const pairs: ReturnType<typeof intersections> = []
    let budget = 2e6
    for (const pair of intersections(w, opts, limit * 5, epsilon, region, true)) {
        const [key, other] = pair,
            a = key.split(":")[1],
            b = other.split(":")[1]
        const one = w.blocks.find((e) => e.id === a),
            two = w.blocks.find((e) => e.id === b)

        const bothBoxes = one?.shape === "box" && two?.shape === "box"
        const A = bothBoxes ? [] : tris(a),
            B = bothBoxes ? [] : tris(b)
        const exact = bothBoxes || (A.length && B.length && A.length * B.length <= budget)
        if (exact && !bothBoxes) {
            budget -= A.length * B.length
            if (!crosses(A, B) && !crosses(B, A)) continue
        }
        pairs.push(pair)
        report({ code: exact ? "INTERSECTION" : "BOUNDS_ONLY", key, other, at: center(boxes.get(key)!), hint: "Check separation from " + other })
        if (pairs.length >= limit) break
    }
    return { pairs, issues: issues.slice(0, limit) }
}
