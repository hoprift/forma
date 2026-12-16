import { z } from "zod"
import { Vector3 } from "three"
import { TERRAIN_FORMAT, TERRAIN_VERSION } from "../../forma-terrain.js"
import { gridOf } from "../terrain/schema"
import { blobHash } from "../terrain/tiles"
import { worldRefs, COLLECTIONS, markerZone, parseWorld, WORLD_VERSION } from "./schema"
import { hierarchyIssues } from "./transform"
import { roomFloors } from "./kern"
import { navGraph } from "./analyze"

const finite = z.number().finite()
const xyz = z.tuple([finite, finite, finite])
const solid = z.object({
    id: z.string().min(1),
    src: z.string().min(1),
    trigger: z.boolean(),
    shape: z.enum(["box", "sphere", "cylinder", "capsule", "convex"]),
    c: xyz,
    s: xyz,
    yaw: finite,
    tilt: finite.optional(),
    q: z.tuple([finite, finite, finite, finite]).optional(),
    points: z.array(xyz).optional(),
})
function volume(points: number[][]) {
    const p = points.map((v) => new Vector3().fromArray(v))
    const offsets = p.slice(1).map((v) => v.sub(p[0]))
    const a = offsets.find((v) => v.lengthSq() > 0)
    const normal = a && offsets.map((v) => v.clone().cross(a)).find((v) => v.lengthSq() > 1e-20)
    return normal && offsets.some((v) => Math.abs(v.dot(normal)) > 1e-12)
}
function check(ok: unknown, message: string): asserts ok {
    if (!ok) throw new Error(message)
}
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function ids(items: { id: string }[], label: string) {
    const set = new Set<string>()
    for (const { id } of items) {
        check(typeof id === "string" && id && !set.has(id), label + " invalid or duplicate ID " + id)
        set.add(id)
    }
    return set
}
export const safePackPath = (name: string) => typeof name === "string" && name.split("/").every((p) => /^[\w.-]+$/.test(p) && p !== "." && p !== "..")

/** Structural checks over the serialized bytes. Disk verification also recomputes SHA-256. */
export function checkPackage(read: (path: string) => Uint8Array | undefined) {
    const warnings: string[] = []
    function bytes(path: string) {
        const data = read(path)
        check(data && data.length, "Missing or empty " + path)
        return data
    }
    function json(path: string) {
        try {
            return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes(path)))
        } catch {
            throw new Error("Missing or invalid JSON: " + path)
        }
    }
    const m = json("manifest.json")
    check(m.format === "forma.world.pack" && [1, 2].includes(m.version ?? 1), "Unsupported pack format/version")
    if ((m.version ?? 1) === 1) {
        check(m.kern === undefined, "Kern requires pack v2")
        return warnings
    }
    const strict = m.kern !== undefined
    check(!strict || (m.kern?.version === 1 && m.export.reproducible && !m.terrain?.patch), "Unsupported or incomplete Kern profile")
    check(m.units === "m" && m.up === "y" && m.export.packVersion === 2, "Invalid units, axes or export version")
    const listed = new Set<string>(m.files)
    check(listed.size === m.files.length && listed.has("manifest.json"), "Duplicate or incomplete manifest.files")
    for (const name of listed) {
        check(safePackPath(name), "Invalid file path")
        if (name !== "manifest.json") check(/^[a-f0-9]{64}$/.test(m.hashes[name]), "Missing SHA-256 for " + name)
        if (name.endsWith(".glb")) {
            const b = bytes(name),
                v = new DataView(b.buffer, b.byteOffset, b.byteLength)
            check(
                b.length >= 20 && v.getUint32(0, true) === 0x46546c67 && v.getUint32(4, true) === 2 && v.getUint32(8, true) === b.length,
                "Invalid GLB header " + name
            )
            const length = v.getUint32(12, true)
            check(
                v.getUint32(16, true) === 0x4e4f534a &&
                    length + 20 <= b.length &&
                    JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + length))).asset.version === "2.0",
                "Invalid glTF " + name
            )
        }
    }
    for (const name of Object.keys(m.hashes)) check(listed.has(name) && name !== "manifest.json", "Unexpected hash " + name)
    for (const name of ["world.glb", "world.json", "markers.json", "colliders.json", "nav.json", "lights.json", ...m.dependencies.runtime])
        check(listed.has(name), "Missing manifest entry " + name)
    const w = parseWorld(json("world.json"))
    check(
        w.version === WORLD_VERSION &&
            w.id === m.world.id &&
            w.revision === m.world.revision &&
            m.source.world === w.id &&
            m.source.revision === w.revision &&
            m.source.worldHash === m.hashes["world.json"],
        "Inconsistent world version, identity or hash"
    )
    check(Array.isArray(json("lights.json").lights), "Invalid lights.json")
    const assets = ids(m.dependencies.assets, "asset")
    for (const a of m.dependencies.assets)
        if (a.revision !== undefined)
            check(Number.isSafeInteger(a.revision) && a.revision > 0 && a.key === a.id + "@" + a.revision, "Invalid asset key " + a.id)
    for (const p of w.props) if (p.ref) check(assets.has(p.ref.asset) && listed.has("props.glb"), "Missing prop dependency " + p.id)
    const collisions = json("colliders.json"),
        markers = json("markers.json"),
        nav = json("nav.json")
    check(collisions.units === "m" && collisions.up === "y" && markers.units === "m" && nav.units === "m", "Inconsistent sidecar units")
    const all = collisions.colliders
    check(all.length === (strict ? m.colliders.total : m.colliders.count), "Collider count mismatch")
    if (!strict) {
        check(!listed.has("surfaces.json"), "Missing Kern profile version")
        return warnings
    }

    for (const ref of worldRefs(w)) {
        const a = m.dependencies.assets.find((a: { id: string }) => a.id === ref.asset)
        check(a && (a.key === "preset:" + a.id || a.revision > 0) && (ref.mode !== "pinned" || ref.revision === a.revision), "Unresolved asset " + ref.asset)
    }
    const sources = ids(
        COLLECTIONS.flatMap((k) => w[k].map((x) => ({ id: x.id }))),
        "world"
    )
    sources.add("ground")
    const transforms = [...w.blocks, ...w.props, ...w.meshes, ...w.colliders]
    for (const issue of hierarchyIssues(w.groups, transforms)) throw new Error(issue.message)
    for (const e of [...w.groups, ...transforms]) if (e.quaternion) check(Math.hypot(...e.quaternion) > 0, "Zero quaternion " + e.id)
    ids(all, "collider")
    const solids = new Set<string>()
    const declared = new Set(all.map((k: { id: string }) => k.id))
    for (const k of w.colliders) check(declared.has(k.id), "Missing manual collider " + k.id)
    for (const p of w.props)
        if (p.ref && p.collider !== "none")
            check(
                all.some((k: { src: string; manual?: boolean }) => !k.manual && k.src === p.id),
                "Missing asset bounds for " + p.id
            )
    for (const k of all) {
        if (k.shape === "heightfield") continue
        const parsed = solid.safeParse(k)
        check(parsed.success && sources.has(k.src), "Invalid collider or source " + k.id)
        const { s, q, points, shape } = parsed.data
        check(s.every((v) => v > 0) && (!q || Math.abs(Math.hypot(...q) - 1) < 1e-5), "Invalid dimensions or rotation " + k.id)
        if (shape === "convex") check(points && volume(points), "Degenerate hull " + k.id)
        if (shape === "sphere")
            check(
                s.every((v) => v === s[0]),
                "Inconsistent radius " + k.id
            )
        if (shape === "capsule") {
            check(s[1] >= 2 * s[0] && s[2] === s[0], "Invalid capsule " + k.id)
            if (!k.trigger) warnings.push("Kern adapter skips capsule " + k.id)
        }
        if (shape === "cylinder" && s[0] !== s[2]) warnings.push("Kern uses larger diameter for " + k.id)
        if (!k.trigger) solids.add(k.id)
    }
    check(m.colliders.count === all.length - Number(!!w.terrain) && m.colliders.auto + m.colliders.manual === m.colliders.count, "Kern collider count mismatch")
    check(equal(markers.markers, w.markers), "Markers differ from world.json")
    const graph = navGraph(w)
    check(
        new Set(graph.nodes).size === graph.nodes.length && equal(nav.nodes, graph.nodes) && equal(nav.edges, graph.edges) && equal(nav.rooms, roomFloors(w)),
        "Invalid navigation graph"
    )
    for (const marker of w.markers) {
        check(!marker.room || w.rooms.some((r) => r.id === marker.room), "Unknown marker room " + marker.id)
        const size = markerZone(marker)
        if (!size) continue
        const zone = all.find((k: { id: string }) => k.id === marker.id)
        const [x, y, z] = marker.position
        check(
            zone?.trigger && zone.shape === "box" && equal(zone.s, size) && equal(zone.c, [x, y + size[1] / 2, z]) && zone.yaw === marker.yaw,
            "Invalid zone " + marker.id
        )
    }
    for (const key of Object.keys(w.settings.navigation ?? {})) check(sources.has(key), "Unknown navigation source " + key)
    for (const list of [nav.walkable, nav.drivable, nav.obstacles])
        check(Array.isArray(list) && list.length === new Set(list).size && list.every((id) => solids.has(id)), "Invalid navigation collider reference")
    const passable = new Set([...nav.walkable, ...nav.drivable])
    for (const id of nav.obstacles) check(!passable.has(id), "Conflicting obstacle " + id)
    check(listed.has("surfaces.json"), "Missing surfaces.json")
    const s = json("surfaces.json")
    check(s.version === 1, "Unsupported surfaces version")
    const materials = ids(s.materials, "surface")
    for (const mat of s.materials)
        for (const value of [mat.friction, mat.rollingResistance])
            check(value === undefined || (Number.isFinite(value) && value >= 0), "Invalid surface coefficient " + mat.id)
    check(ids(s.colliders, "surface collider").size === solids.size, "Incomplete surface bindings")
    for (const item of s.colliders) check(solids.has(item.id) && materials.has(item.surface), "Invalid surface reference " + item.id)
    const fields = all.filter((k: { shape: string }) => k.shape === "heightfield")
    check(fields.length === Number(!!w.terrain) && !!m.terrain === !!w.terrain, "Terrain presence mismatch")
    if (w.terrain) {
        const t = json("terrain/manifest.json"),
            h = fields[0],
            n = t.nx * t.nz
        check(
            t.format === TERRAIN_FORMAT &&
                t.version === TERRAIN_VERSION &&
                t.units === "m" &&
                t.up === "y" &&
                t.cell === w.terrain.cell &&
                m.terrain.manifest === "terrain/manifest.json",
            "Invalid terrain manifest"
        )
        const grid = gridOf(w.terrain)
        for (const key of ["nx", "nz", "cell", "origin"] as const)
            check(equal(grid[key], t[key]) && equal(h[key], t[key]) && equal(nav.terrain[key], t[key]), "Terrain grid mismatch " + key)
        check([t.nx, t.nz].every((v) => Number.isSafeInteger(v) && v > 1) && t.origin.length === 2 && t.origin.every(Number.isFinite), "Invalid terrain grid")
        for (const file of Object.values<string>(t.files)) if (!file.includes("<")) check(listed.has("terrain/" + file), "Missing terrain file " + file)
        const chunk = w.terrain.chunk
        const cols = Math.ceil((grid.nx - 1) / chunk),
            rows = Math.ceil((grid.nz - 1) / chunk)
        check(t.chunk === chunk && equal(t.grid, [cols, rows]) && Object.keys(t.chunks).length === cols * rows, "Invalid terrain chunk grid")
        for (let z = 0; z < rows; z++)
            for (let x = 0; x < cols; x++) {
                const key = x + "_" + z,
                    data = bytes("terrain/chunks/" + key + ".bin")
                check(data.length === 7 * (chunk + 1) ** 2 + chunk ** 2 && blobHash(data) === t.chunks[key], "Invalid terrain chunk " + key)
            }
        check(
            h.file === "terrain/heights.bin" &&
                h.holes === (t.files.holes ? "terrain/holes.bin" : undefined) &&
                nav.terrain.walkable === "terrain/walkable.bin" &&
                s.terrain.file === "terrain/materials.bin",
            "Invalid terrain file links"
        )
        const heights = bytes(h.file),
            walk = bytes(nav.terrain.walkable),
            mats = bytes(s.terrain.file)
        check(heights.length === 4 * n && walk.length === n && mats.length === 3 * n && walk.every((v) => v <= 1), "Invalid terrain raster")
        const view = new DataView(heights.buffer, heights.byteOffset, heights.length)
        for (let i = 0; i < n; i++) check(Number.isFinite(view.getFloat32(i * 4, true)), "Invalid terrain height")
        if (h.holes) {
            const mask = bytes(h.holes)
            check(mask.length === (t.nx - 1) * (t.nz - 1) && mask.every((v) => v <= 1), "Invalid hole mask")
        }
        const palette = [...ids(t.materials, "terrain palette")]
        check(
            equal(
                palette,
                w.terrain.materials.map((m) => m.id)
            ) && materials.has(s.terrain.water),
            "Invalid surface palette or water"
        )
        check(
            equal(palette, s.terrain.palette) && palette.every((id) => materials.has(id)) && mats.subarray(0, 2 * n).every((v) => v < palette.length),
            "Invalid terrain palette"
        )
        check(nav.corridors.file === "terrain/roads.json", "Invalid roads path")
        json("terrain/water.json")
        const roads = json(nav.corridors.file).roads
        const roadIds = ids(roads, "road")
        for (const road of roads)
            check(
                road.points.length >= 2 && road.points.every((p: number[]) => p.length === 5 && p.every(Number.isFinite) && p[3] > 0),
                "Invalid road geometry " + road.id
            )
        for (const list of [nav.corridors.roads, s.roads, w.terrain.roads])
            check(ids(list, "road bindings").size === roadIds.size && list.every((r: { id: string }) => roadIds.has(r.id)), "Invalid road reference")
        for (const r of s.roads) check(materials.has(r.surface), "Unknown road surface " + r.id)
    }
    return warnings
}
