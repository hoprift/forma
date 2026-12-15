/**
 * Game-ready world package ("forma.world.pack"). Works in Node (world_export op) and in the browser (editor export).
 *
 *   manifest.json   format, units (m), up axis (+y), bounds, levels, files, stats, source world id/revision
 *   world.json      editable source (forma.world)
 *   world.glb       merged geometry: one node per level and material ("L0_plaster"), point lights
 *                   (KHR_lights_punctual) and marker nodes ("marker:<id>", glTF extras = marker data)
 *   props.glb       library props with GPU instancing (only if the world uses library assets)
 *   colliders.json  boxes, cylinders and convex hulls (stairs as ramps) for physics engines such as Rapier
 *   markers.json    spawn, NPC, checkpoint, interaction, item, waypoint and trigger markers
 *   lights.json     generated room lights and the environment preset
 *   nav.json        room graph: rooms with floor rectangles and portals (doors, arches, stairs) between them;
 *                   with terrain also the walkability raster (terrain/walkable.bin)
 *   terrain/...     heightfield, materials, chunks, meshes, vegetation, roads, water (see terrain/pack.ts)
 * Worlds without terrain export exactly as before (pack version 1); terrain adds files and manifest fields only.
 */
import * as T from "three"
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js"
import { zipSync, strToU8 } from "three/addons/libs/fflate.module.js"
import type { Entry } from "../../catalog"
import { sceneGlb } from "../scenes/export"
import type { Approvals } from "../scenes/validate"
import { navGraph, statsOf, worldBounds } from "./analyze"
import { compile, type CompileOptions, type Compiled } from "./kit"
import { buildSolids, propsScene } from "./mesh"
import type { World } from "./schema"
import type { TerrainState } from "../terrain/compose"
import { terrainPack } from "../terrain/pack"

export const PACK_FORMAT = "forma.world.pack"
export const PACK_VERSION = 1

function ensureFileReader() {
    if (typeof FileReader === "undefined")
        Object.assign(globalThis, {
            FileReader: class {
                result?: ArrayBuffer
                onloadend?: () => void
                async readAsArrayBuffer(blob: Blob) {
                    this.result = await blob.arrayBuffer()
                    this.onloadend?.()
                }
            },
        })
}
/** World geometry, lights and marker nodes as one GLB. */
export async function worldGlb(w: World, c: Compiled = compile(w)): Promise<ArrayBuffer> {
    ensureFileReader()
    const root = new T.Group()
    root.name = w.name
    const geo = buildSolids(w, c)
    // glTF extras: level and material only (the picking tables stay in the editor).
    for (const m of geo.children) {
        const info = m.userData.world as { level: number; material: string; cover: boolean }
        m.userData = { level: info.level, material: info.material, ...(info.cover ? { cover: true } : {}) }
    }
    root.add(geo)
    const lights = new T.Group()
    lights.name = "Lights"
    for (const l of c.lights) {
        const p = new T.PointLight(l.color, l.intensity, l.range, 2)
        p.name = l.id
        p.position.set(...l.position)
        p.userData = { room: l.room, level: l.level }
        lights.add(p)
    }
    if (lights.children.length) root.add(lights)
    const markers = new T.Group()
    markers.name = "Markers"
    for (const m of w.markers) {
        const o = new T.Object3D()
        o.name = "marker:" + m.id
        o.position.set(...m.position)
        o.rotation.y = m.yaw
        o.userData = { kind: m.kind, ...(m.name ? { name: m.name } : {}), ...(m.size ? { size: m.size } : {}), ...(m.tags ? { tags: m.tags } : {}), ...(m.data ? { data: m.data } : {}) }
        markers.add(o)
    }
    if (markers.children.length) root.add(markers)
    try {
        return (await new GLTFExporter().parseAsync(root, { binary: true })) as ArrayBuffer
    } finally {
        root.traverse((o) => (o as T.Mesh).geometry?.dispose())
    }
}
export type PackOptions = CompileOptions & {
    entries: Entry[]
    approved: Approvals
    preview?: string
    /** Extra library-prop triangles for the stats (optional). */
    propTriangles?: (p: World["props"][number]) => number | undefined
    /** Composited terrain (required for worlds with terrain). */
    terrain?: TerrainState
    /** Chunk hashes of a previous export (incremental terrain export: only changed chunks are written). */
    previousChunks?: Record<string, string>
    /** Runtime sources shipped with terrain worlds: forma-terrain.js and forma-world.js (name -> text). */
    runtime?: Record<string, string>
}
export type PackFile = { name: string; data: Uint8Array }
/** All files of the package (caller writes them to a folder and/or zips them). */
export async function worldPack(w: World, opts: PackOptions): Promise<{ files: PackFile[]; manifest: Record<string, unknown> }> {
    const c = compile(w, opts)
    const files: PackFile[] = []
    const json = (name: string, v: unknown) => files.push({ name, data: strToU8(JSON.stringify(v, null, 1)) })
    json("world.json", w)
    files.push({ name: "world.glb", data: new Uint8Array(await worldGlb(w, c)) })
    if (w.props.some((p) => p.ref)) files.push({ name: "props.glb", data: new Uint8Array(await sceneGlb(propsScene(w), opts.entries, opts.approved)) })
    const tp = w.terrain && opts.terrain ? await terrainPack(w, opts.terrain, { previous: opts.previousChunks }) : undefined
    if (tp) {
        files.push(...tp.files)
        for (const [name, text] of Object.entries(opts.runtime ?? {})) files.push({ name, data: strToU8(text) })
        if (tp.vegetation && !opts.previousChunks) files.push({ name: "terrain/vegetation.glb", data: new Uint8Array(await sceneGlb(tp.vegetation, opts.entries, opts.approved)) })
    }
    json("colliders.json", {
        units: "m",
        up: "y",
        note: "c = centre, s = full size (box, cylinder), yaw around +y, tilt around local x before yaw (radians). convex: points in world space. heightfield/trimesh: terrain (see terrain/manifest.json).",
        colliders: [...c.colliders.map(({ auto, ...k }) => ({ ...k, ...(auto ? {} : { manual: true }) })), ...(tp?.colliders ?? [])],
    })
    json("markers.json", { units: "m", markers: w.markers })
    json("lights.json", { environment: w.environment, lights: c.lights })
    const g = navGraph(w)
    json("nav.json", {
        units: "m",
        note: "Room graph for NPC navigation. Rooms carry their floor rectangle; edges carry the portal position.",
        rooms: w.rooms.map((r) => ({ id: r.id, fn: r.fn, level: r.level, y: r.y, min: r.min, size: r.size, voids: r.voids.length ? r.voids : undefined })),
        edges: g.edges,
        ...(tp ? { terrain: { walkable: "terrain/walkable.bin", slopeLimit: tp.manifest.walkSlope, nx: tp.manifest.nx, nz: tp.manifest.nz, cell: tp.manifest.cell, origin: tp.manifest.origin } } : {}),
    })
    if (opts.preview) files.push({ name: "preview.png", data: dataUrlBytes(opts.preview) })
    const b = worldBounds(w, opts)
    const stats = statsOf(w, c, opts)
    const manifest = {
        format: PACK_FORMAT,
        version: PACK_VERSION,
        units: "m",
        up: "y",
        world: { id: w.id, name: w.name, revision: w.revision },
        bounds: b ? { min: b.min, max: b.max } : undefined,
        levels: [...new Set(w.rooms.map((r) => r.level))].sort((a, b) => a - b).map((level) => ({ level, y: Math.min(...w.rooms.filter((r) => r.level === level).map((r) => r.y)) })),
        player: w.settings.player,
        files: [...files.map((f) => f.name), "manifest.json"],
        stats: tp ? { ...stats, terrain: tp.stats } : stats,
        ...(tp ? { terrain: { manifest: "terrain/manifest.json", size: w.terrain!.size, cell: w.terrain!.cell, chunks: tp.stats.chunks, ...(opts.previousChunks ? { patch: tp.manifest.patch } : {}) } } : {}),
        dependencies: {
            runtime: w.terrain ? ["forma-terrain.js", "forma-world.js"] : [],
            assets: [...new Set([...w.props.flatMap((p) => (p.ref ? [p.ref.asset] : [])), ...(w.terrain?.foliage.flatMap((l) => l.assets.map((a) => a.ref.asset)) ?? []), ...(w.terrain?.roads.flatMap((r) => r.props.map((p) => p.ref.asset)) ?? [])])].map((id) => ({ id, approved: opts.approved(id) })),
        },
        exportedAt: new Date().toISOString(),
    }
    json("manifest.json", manifest)
    return { files, manifest }
}
export function packZip(files: PackFile[]) {
    return zipSync(Object.fromEntries(files.map((f) => [f.name, f.data])), { level: 6 })
}
function dataUrlBytes(d: string) {
    const b64 = d.split(",")[1] ?? ""
    if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"))
    const bin = atob(b64)
    return Uint8Array.from(bin, (ch) => ch.charCodeAt(0))
}
