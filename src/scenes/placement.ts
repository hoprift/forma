/**
 * Rule-based placement. Pure and deterministic: the same scene (and the same bounds) always produces the same
 * instances. Nothing here touches the DOM or the GPU, so it runs in the editor, in Node ops and in tests.
 *
 * Generated instances are derived from the stored path and scatter rules every time. bake() turns them into regular
 * instances and removes the rule.
 */
import * as T from "three"
import { refString, newId, type AssetRef, type Exclusion, type Instance, type PathRule, type ScatterRule, type Scene, type Vec3 } from "./schema"

// ---------- Random numbers ----------

/** mulberry32. Small, fast, good enough for placement. Returns [0, 1). */
export function prng(seed: number) {
    let a = seed >>> 0 || 0x9e3779b9
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}
/** Combine seeds and strings into one 32 bit seed (FNV-1a). */
export function hashSeed(...parts: (string | number)[]) {
    let h = 0x811c9dc5
    for (const p of parts) {
        const s = String(p)
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i)
            h = Math.imul(h, 0x01000193)
        }
        h ^= 0x2c
        h = Math.imul(h, 0x01000193)
    }
    return h >>> 0
}
export function pickWeighted<T extends { weight: number }>(items: T[], r: number): T {
    const total = items.reduce((t, i) => t + Math.max(0, i.weight), 0)
    if (!(total > 0)) return items[Math.min(items.length - 1, Math.floor(r * items.length))]
    let x = r * total
    for (const i of items) {
        x -= Math.max(0, i.weight)
        if (x < 0) return i
    }
    return items[items.length - 1]
}

// ---------- Bounds ----------

/** Local axis-aligned bounds of an asset (metres, model frame). */
export type LocalBounds = { min: Vec3; max: Vec3 }
export type BoundsOf = (ref: AssetRef) => LocalBounds | undefined
const DEFAULT_BOUNDS: LocalBounds = { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] }
/** World AABB of a transformed local box (8 corners). Returns [minX, minY, minZ, maxX, maxY, maxZ]. */
export function worldBox(b: LocalBounds, position: Vec3, rotation: Vec3, scale: Vec3) {
    const m = new T.Matrix4().compose(new T.Vector3(...position), new T.Quaternion().setFromEuler(new T.Euler(...rotation)), new T.Vector3(...scale))
    const box = new T.Box3(new T.Vector3(...b.min), new T.Vector3(...b.max)).applyMatrix4(m)
    return [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z] as const
}
export type Box6 = readonly [number, number, number, number, number, number]
export function boxesOverlap(a: Box6, b: Box6, margin = 0) {
    return a[0] < b[3] - margin && a[3] > b[0] + margin && a[1] < b[4] - margin && a[4] > b[1] + margin && a[2] < b[5] - margin && a[5] > b[2] + margin
}

// ---------- Zones ----------

export function inZone(z: Exclusion, x: number, zz: number) {
    if ("radius" in z) return (x - z.center[0]) ** 2 + (zz - z.center[1]) ** 2 <= z.radius ** 2
    return x >= Math.min(z.min[0], z.max[0]) && x <= Math.max(z.min[0], z.max[0]) && zz >= Math.min(z.min[1], z.max[1]) && zz <= Math.max(z.min[1], z.max[1])
}
export const excluded = (zones: Exclusion[], x: number, z: number) => zones.some((zone) => inZone(zone, x, z))

/** Uniform 2D hash grid for minimum-distance queries. */
class PointGrid {
    private cells = new Map<string, [number, number][]>()
    constructor(private size: number) {}
    private key(x: number, z: number) {
        return Math.floor(x / this.size) + "," + Math.floor(z / this.size)
    }
    add(x: number, z: number) {
        const k = this.key(x, z)
        let l = this.cells.get(k)
        if (!l) this.cells.set(k, (l = []))
        l.push([x, z])
    }
    near(x: number, z: number, d: number) {
        if (!(d > 0)) return false
        const r = Math.ceil(d / this.size),
            cx = Math.floor(x / this.size),
            cz = Math.floor(z / this.size),
            d2 = d * d
        for (let i = cx - r; i <= cx + r; i++)
            for (let j = cz - r; j <= cz + r; j++) for (const [px, pz] of this.cells.get(i + "," + j) ?? []) if ((px - x) ** 2 + (pz - z) ** 2 < d2) return true
        return false
    }
}
/** Hash grid over boxes in XZ for collision tests against regular instances. */
class BoxGrid {
    private cells = new Map<string, Box6[]>()
    constructor(private size = 4) {}
    add(b: Box6) {
        for (let i = Math.floor(b[0] / this.size); i <= Math.floor(b[3] / this.size); i++)
            for (let j = Math.floor(b[2] / this.size); j <= Math.floor(b[5] / this.size); j++) {
                const k = i + "," + j
                let l = this.cells.get(k)
                if (!l) this.cells.set(k, (l = []))
                l.push(b)
            }
    }
    hits(b: Box6) {
        for (let i = Math.floor(b[0] / this.size); i <= Math.floor(b[3] / this.size); i++)
            for (let j = Math.floor(b[2] / this.size); j <= Math.floor(b[5] / this.size); j++) for (const o of this.cells.get(i + "," + j) ?? []) if (boxesOverlap(o, b, 0.01)) return true
        return false
    }
}

// ---------- Paths ----------

export function pathCurve(p: Pick<PathRule, "points" | "closed" | "tension">) {
    return new T.CatmullRomCurve3(
        p.points.map((q) => new T.Vector3(...q)),
        p.closed,
        "centripetal",
        p.tension
    )
}
/** Polyline for drawing a path (segments per control span). */
export function pathPolyline(p: Pick<PathRule, "points" | "closed" | "tension">, perSpan = 16) {
    const c = pathCurve(p)
    return c.getSpacedPoints(Math.max(8, (p.points.length - (p.closed ? 0 : 1)) * perSpan)).map((v) => v.toArray() as Vec3)
}

export type Generated = Instance & { source: { kind: "path" | "scatter"; id: string } }
export type PlacementOptions = {
    /** Local asset bounds for collision tests. Missing bounds use a 1 m box. */
    boundsOf?: BoundsOf
    /** Ground height function. Default: flat plane y = 0. */
    ground?: (x: number, z: number) => number
}
type Ctx = {
    zones: Exclusion[]
    collision: boolean
    groundAlign: boolean
    minDistance: number
    boxes: BoxGrid
    spacing: PointGrid
    boundsOf: BoundsOf
    ground: (x: number, z: number) => number
}

/** global: distance to all generated instances (rules.minDistance), local: distance inside one scatter rule. */
function accept(ctx: Ctx, ref: AssetRef, pos: Vec3, rot: Vec3, scl: Vec3, global: number, local?: { grid: PointGrid; distance: number }) {
    if (excluded(ctx.zones, pos[0], pos[2])) return false
    if (global > 0 && ctx.spacing.near(pos[0], pos[2], global)) return false
    if (local && local.grid.near(pos[0], pos[2], local.distance)) return false
    if (ctx.collision) {
        const b = worldBox(ctx.boundsOf(ref) ?? DEFAULT_BOUNDS, pos, rot, scl)
        if (ctx.boxes.hits(b)) return false
    }
    return true
}

export function placePath(p: PathRule, ctx: Ctx): Generated[] {
    const out: Generated[] = []
    if (p.hidden || p.points.length < 2) return out
    const curve = pathCurve(p)
    const length = curve.getLength()
    if (!(length > 0)) return out
    const rand = prng(hashSeed("path", p.id, p.seed))
    const sides = p.bothSides ? [1, -1] : [1]
    const t = new T.Vector3()
    let n = 0
    for (let d = p.start; d <= length + 1e-6; d += p.spacing) {
        if (p.closed && d >= length - 1e-6 && d > p.start) break
        const u = Math.min(1, d / length)
        const at = curve.getPointAt(u)
        curve.getTangentAt(u, t)
        t.y = 0
        if (t.lengthSq() < 1e-12) t.set(0, 0, 1)
        t.normalize()
        for (const side of sides) {
            // Random numbers are drawn in a fixed order per slot, so editing one parameter does not reshuffle others.
            const r = [rand(), rand(), rand(), rand(), rand()]
            const choice = pickWeighted(p.assets, r[0])
            const off = p.offset * side
            let x = at.x - t.z * off + (r[1] * 2 - 1) * p.jitter.position
            let z = at.z + t.x * off + (r[2] * 2 - 1) * p.jitter.position
            const yaw = (p.alignToTangent ? Math.atan2(t.x, t.z) : 0) + p.yaw + (side < 0 ? Math.PI : 0) + (r[3] * 2 - 1) * p.jitter.rotation
            const s = 1 + (r[4] * 2 - 1) * p.jitter.scale
            x = +x.toFixed(4)
            z = +z.toFixed(4)
            const y = ctx.groundAlign ? ctx.ground(x, z) : at.y
            const pos: Vec3 = [x, +y.toFixed(4), z],
                rot: Vec3 = [0, +yaw.toFixed(5), 0],
                scl: Vec3 = [s, s, s]
            const slot = n++
            if (!accept(ctx, choice.ref, pos, rot, scl, ctx.minDistance)) continue
            ctx.spacing.add(x, z)
            out.push({
                id: p.id + "~" + slot,
                ref: choice.ref,
                position: pos,
                rotation: rot,
                scale: scl,
                layer: p.layer,
                group: p.group,
                source: { kind: "path", id: p.id },
            })
        }
        if (n > 50000) break
    }
    return out
}

// ---------- Scatter ----------

export function placeScatter(sc: ScatterRule, ctx: Ctx): Generated[] {
    const out: Generated[] = []
    if (sc.hidden) return out
    const minD = Math.max(sc.minDistance, ctx.minDistance)
    const local = new PointGrid(Math.max(0.5, minD || 1))
    sc.stamps.forEach((st, index) => {
        if (st.erase) return
        // Points of this stamp are removed by erase stamps painted after it.
        const erasers = sc.stamps.slice(index + 1).filter((e) => e.erase)
        const rand = prng(hashSeed("scatter", sc.id, sc.seed, st.seed, index))
        const area = Math.PI * st.radius * st.radius
        const want = Math.round((area * st.density) / 100)
        let placed = 0
        // Dart throwing: a bounded number of attempts per wanted instance gives a Poisson-disc like distribution.
        for (let attempt = 0; attempt < want * 12 && placed < want && out.length < sc.maxCount; attempt++) {
            const a = rand() * Math.PI * 2,
                rr = st.radius * Math.sqrt(rand())
            const r = [rand(), rand(), rand()]
            const x = +(st.center[0] + Math.cos(a) * rr).toFixed(4),
                z = +(st.center[1] + Math.sin(a) * rr).toFixed(4)
            if (erasers.some((e) => (e.center[0] - x) ** 2 + (e.center[1] - z) ** 2 <= e.radius * e.radius)) continue
            const choice = pickWeighted(sc.assets, r[0])
            const yaw = sc.rotation[0] + (sc.rotation[1] - sc.rotation[0]) * r[1]
            const s = sc.scale[0] + (sc.scale[1] - sc.scale[0]) * r[2]
            const pos: Vec3 = [x, +(ctx.groundAlign ? ctx.ground(x, z) : 0).toFixed(4), z],
                rot: Vec3 = [0, +yaw.toFixed(5), 0],
                scl: Vec3 = [+s.toFixed(4), +s.toFixed(4), +s.toFixed(4)]
            if (!accept(ctx, choice.ref, pos, rot, scl, ctx.minDistance, minD > 0 ? { grid: local, distance: minD } : undefined)) continue
            local.add(x, z)
            ctx.spacing.add(x, z)
            out.push({
                id: sc.id + "~" + index + "." + attempt,
                ref: choice.ref,
                position: pos,
                rotation: rot,
                scale: scl,
                layer: sc.layer,
                group: sc.group,
                source: { kind: "scatter", id: sc.id },
            })
            placed++
        }
    })
    return out
}

/** All instances generated by the scene's path and scatter rules, in rule order. */
export function derive(scene: Scene, opts: PlacementOptions = {}): Generated[] {
    const boundsOf = opts.boundsOf ?? (() => undefined)
    const boxes = new BoxGrid(4)
    if (scene.rules.collision)
        for (const i of scene.instances) if (!i.hidden) boxes.add(worldBox(boundsOf(i.ref) ?? DEFAULT_BOUNDS, i.position, i.rotation, i.scale))
    const ctx: Ctx = {
        zones: scene.rules.exclusions,
        collision: scene.rules.collision,
        groundAlign: scene.rules.groundAlign,
        minDistance: scene.rules.minDistance,
        boxes,
        spacing: new PointGrid(Math.max(0.5, scene.rules.minDistance || 2)),
        boundsOf,
        ground: opts.ground ?? (() => 0),
    }
    return [...scene.paths.flatMap((p) => placePath(p, ctx)), ...scene.scatters.flatMap((s) => placeScatter(s, ctx))]
}
/** Regular instances plus generated ones (generated carry a source). */
export function allInstances(scene: Scene, opts: PlacementOptions = {}): (Instance & { source?: Generated["source"] })[] {
    return [...scene.instances, ...derive(scene, opts)]
}
/**
 * Turn generated instances into regular, independently editable instances. Without ids all rules are baked.
 * The rules are removed so the instances are not generated twice.
 */
export function bake(scene: Scene, ruleIds?: string[], opts: PlacementOptions = {}): Scene {
    const all = !ruleIds
    const ids = new Set(ruleIds ?? [...scene.paths.map((p) => p.id), ...scene.scatters.map((s) => s.id)])
    const generated = derive(scene, opts).filter((g) => ids.has(g.source.id))
    const baked: Instance[] = generated.map(({ source: _s, id: _i, ...rest }) => ({ ...rest, id: newId("inst") }))
    return {
        ...scene,
        instances: [...scene.instances, ...baked],
        paths: all ? [] : scene.paths.filter((p) => !ids.has(p.id)),
        scatters: all ? [] : scene.scatters.filter((s) => !ids.has(s.id)),
    }
}
/** Key used for geometry caches and batching: one entry per distinct asset reference. */
export const refKey = (r: AssetRef) => refString(r)
