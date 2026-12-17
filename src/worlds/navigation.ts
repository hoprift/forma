import { Box3, Ray, Vector3 } from "three"
import { compile, solidBounds, type CompileOptions } from "./kit"
import type { World, Vec3 } from "./schema"
import type { TerrainState } from "../terrain/compose"
export function walkSurface(w: World, t: TerrainState) {
    const sea = w.terrain?.water.sea
    return (x: number, z: number) =>
        t.data.inside(x, z) && !t.data.isHole(x, z) && t.data.slopeAt(x, z) <= 40 && (!sea?.enabled || t.data.heightAt(x, z) > sea.level)
}
export type Options = CompileOptions & { walkable?: (x: number, z: number) => boolean; height?: (x: number, z: number) => number }
export type Area = { center: [number, number]; size: [number, number]; cell: number }
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const key = (x: number, z: number) => x + "," + z
export function bakeNav(w: World, area: Area, opts: Options = {}) {
    const { cell, size, center } = area,
        [nx, nz] = size.map((x) => Math.ceil(x / cell))
    if (!Number.isFinite(nx * nz) || nx * nz > 160000 || nx < 1 || nz < 1 || cell <= 0)
        throw Error("Choose a smaller area or larger cell (160000 cells maximum)")
    const X = center[0] - (nx * cell) / 2,
        Z = center[1] - (nz * cell) / 2
    const pl = w.settings.player
    const compiled = compile(w, { ...opts, ground: false })
    const bodies = compiled.colliders
        .filter((c) => !c.trigger)
        .map((c) => {
            const s: Vec3 = c.shape === "sphere" ? (c.s.map((v) => 2 * v) as Vec3) : c.shape === "capsule" ? [2 * c.s[0], c.s[1], 2 * c.s[2]] : c.s
            const b = solidBounds({ ...c, s })
            return { c, b, s, box: new Box3(new Vector3(...b.min), new Vector3(...b.max)) }
        })
    const regions = new Map<string, number[]>()
    const heat = new Map<string, { center: number[]; colliders: number; solids: number }>()
    function tile(x: number, z: number) {
        const i = Math.floor(x / 16),
            j = Math.floor(z / 16),
            id = key(i, j)
        if (!heat.has(id)) heat.set(id, { center: [i * 16 + 8, j * 16 + 8], colliders: 0, solids: 0 })
        return heat.get(id)!
    }
    for (const s of compiled.solids) tile(s.c[0], s.c[2]).solids++
    let load = 0
    for (const [i, { b, c }] of bodies.entries()) {
        tile(c.c[0], c.c[2]).colliders++
        for (let x = Math.floor((b.min[0] - pl.radius) / 8); x <= Math.floor((b.max[0] + pl.radius) / 8); x++)
            for (let z = Math.floor((b.min[2] - pl.radius) / 8); z <= Math.floor((b.max[2] + pl.radius) / 8); z++) {
                if (++load > 2000000) throw Error("Collider index exceeds budget")
                const k = key(x, z)
                if (!regions.has(k)) regions.set(k, [])
                regions.get(k)!.push(i)
            }
    }
    // Check edges of coarse cells to avoid stepping over thin walls.
    function clear(a: Vec3, b: Vec3) {
        if (cell <= pl.radius * 2) return true
        const step = Math.max(0.08, pl.radius)
        for (let t = step / cell; t < 1; t += step / cell) {
            const x = a[0] + (b[0] - a[0]) * t,
                z = a[2] + (b[2] - a[2]) * t,
                y = a[1] + (b[1] - a[1]) * t
            for (const n of regions.get(key(Math.floor(x / 8), Math.floor(z / 8))) ?? []) {
                const { b: box, c } = bodies[n]
                if (c.shape === "convex" && c.points?.length === 6) continue
                if (
                    y + pl.step < box.max[1] &&
                    y + pl.height > box.min[1] &&
                    x >= box.min[0] - pl.radius &&
                    x <= box.max[0] + pl.radius &&
                    z >= box.min[2] - pl.radius &&
                    z <= box.max[2] + pl.radius
                )
                    return false
            }
        }
        return true
    }
    const points: Vec3[] = [],
        links: number[][] = [],
        columns: number[][] = []
    let checks = 0
    for (let j = 0; j < nz; j++)
        for (let i = 0; i < nx; i++) {
            const x = X + (i + 0.5) * cell,
                z = Z + (j + 0.5) * cell,
                idx = j * nx + i,
                col: number[] = (columns[idx] = [])
            const floors: number[] = [],
                intervals: number[][] = []
            if (opts.height) {
                const y = opts.height(x, z)
                if (Number.isFinite(y) && opts.walkable?.(x, z) !== false) floors.push(y)
            } else if (Math.abs(x - w.ground.center[0]) <= w.ground.size[0] / 2 && Math.abs(z - w.ground.center[1]) <= w.ground.size[1] / 2)
                floors.push(0)
            for (const n of regions.get(key(Math.floor(x / 8), Math.floor(z / 8))) ?? []) {
                if (++checks > 24000000) throw Error("Navigation budget exceeded. Reduce scan area.")
                const { c, b, s } = bodies[n],
                    dx = x - c.c[0],
                    dz = z - c.c[2],
                    cos = Math.cos(c.yaw),
                    sin = Math.sin(c.yaw)
                const u = dx * cos - dz * sin,
                    v = dz * cos + dx * sin
                const d =
                    c.q || c.tilt
                        ? Math.max(b.min[0] - x, x - b.max[0], b.min[2] - z, z - b.max[2])
                        : Math.max(Math.abs(u) - s[0] / 2, Math.abs(v) - s[2] / 2)
                if (d > pl.radius) continue
                const ramp = c.shape === "convex" && c.points?.length === 6
                const top = ramp ? c.c[1] + Math.min(0.5, Math.max(-0.5, -v / s[2])) * s[1] : b.max[1]
                intervals.push([b.min[1], top])
                if (d <= 0 && (ramp || c.role === "floor" || c.role === "block" || !c.auto) && (!ramp || s[1] / s[2] <= 1)) floors.push(top)
            }
            for (const y of new Set(floors)) {
                if (intervals.some(([lo, hi]) => lo < y + pl.height - 0.001 && hi > y + pl.step + 0.001)) continue
                if (points.length >= 240000) throw Error("Too many walkable surfaces")
                const id = points.length
                points.push([x, +y.toFixed(4), z])
                col.push(id)
                links.push([])
                for (const adj of [i ? idx - 1 : -1, idx - nx])
                    for (const a of columns[adj] ?? [])
                        if (Math.abs(points[a][1] - y) <= Math.max(pl.step, cell * 0.65) + 0.001) {
                            if (clear(points[a], points[id])) {
                                links[id].push(a)
                                links[a].push(id)
                            }
                        }
            }
        }
    const components = new Int32Array(points.length).fill(-1),
        sizes: number[] = []
    for (let i = 0; i < points.length; i++)
        if (components[i] < 0) {
            const q = [i]
            components[i] = sizes.length
            for (const n of q)
                for (const m of links[n])
                    if (components[m] < 0) {
                        components[m] = sizes.length
                        q.push(m)
                    }
            sizes.push(q.length)
        }
    function nearest(p: Vec3) {
        let best = -1,
            d = cell * 1.6
        const i = Math.floor((p[0] - X) / cell),
            j = Math.floor((p[2] - Z) / cell)
        for (let x = i - 2; x <= i + 2; x++)
            for (let z = j - 2; z <= j + 2; z++)
                if (x >= 0 && x < nx)
                    for (const n of columns[z * nx + x] ?? []) {
                        const l = dist(p, points[n])
                        if (l < d && Math.abs(p[1] - points[n][1]) <= Math.max(0.5, pl.step)) {
                            best = n
                            d = l
                        }
                    }
        return best
    }
    function route(start: Vec3, end: Vec3) {
        const a = nearest(start),
            b = nearest(end)
        if (a < 0 || b < 0 || components[a] !== components[b]) return null
        const prev = new Int32Array(points.length).fill(-1),
            q = [a]
        prev[a] = a
        for (const n of q) {
            if (n === b) break
            for (const m of links[n])
                if (prev[m] < 0) {
                    prev[m] = n
                    q.push(m)
                }
        }
        const path = [points[b]]
        let length = 0
        for (let n = b; n !== a; n = prev[n]) {
            const p = points[prev[n]],
                t = points[n],
                last = path.at(-2)
            length += dist(p, t)
            if (last && p.every((v, k) => Math.abs(last[k] + v - 2 * t[k]) < 0.0001)) path.pop()
            path.push(p)
        }
        return { length: +length.toFixed(2), path: path.reverse() }
    }
    function sight(a: Vec3, b: Vec3) {
        const from = new Vector3(...a),
            ray = new Ray(from, new Vector3(...b).sub(from).normalize()),
            hit = new Vector3(),
            length = dist(a, b)
        return !bodies.some(({ box }) => ray.intersectBox(box, hit) && hit.distanceTo(from) < length - 0.001)
    }
    const spawns = w.markers
        .filter((m) => m.kind === "spawn" && Math.abs(m.position[0] - center[0]) <= size[0] / 2 && Math.abs(m.position[2] - center[1]) <= size[1] / 2)
        .slice(0, 32)
    const eye = (v: Vec3, h = pl.eye): Vec3 => [v[0], v[1] + h, v[2]]
    const report = spawns.map((s) => {
        const n = nearest(s.position)
        let cover = 0
        for (let k = 0; k < 8; k++)
            if (
                !sight(
                    eye(s.position, 0.9),
                    eye([s.position[0] + Math.cos((k * Math.PI) / 4) * 4, s.position[1], s.position[2] + Math.sin((k * Math.PI) / 4) * 4], 0.9)
                )
            )
                cover++
        return {
            id: s.id,
            walkable: n >= 0,
            component: components[n] ?? -1,
            cover,
            visible: spawns.filter((t) => t !== s && sight(eye(s.position), eye(t.position))).map((t) => t.id),
        }
    })
    const pairs = spawns.slice(1, 9).map((m) => {
        const start = spawns[0],
            r = route(start.position, m.position)
        return { from: start.id, to: m.id, meters: r?.length ?? null, seconds: r ? +(r.length / 5).toFixed(2) : null }
    })
    const bottlenecks = points.filter(
        (p, i) =>
            links[i].length === 2 &&
            links[i].every((n) => points[n][0] === p[0] || points[n][2] === p[2]) &&
            points[links[i][0]].some((x, k) => k !== 1 && Math.abs(x - points[links[i][1]][k]) > cell * 1.8)
    )
    return {
        points,
        links,
        cell,
        route,
        sight,
        summary: {
            pairs,
            cells: points.length,
            components: sizes.length,
            largest: Math.max(0, ...sizes),
            spawns: report,
            bottlenecks: bottlenecks.slice(0, 24),
            heat: [...heat.values()].sort((a, b) => b.solids - a.solids).slice(0, 24),
        },
    }
}
// Polygon cells use shared graph adjacency, including steps between storeys.
export function navData(nav: ReturnType<typeof bakeNav>) {
    return { format: "forma.nav.cells.1", cell: nav.cell, centers: nav.points, neighbors: nav.links }
}
