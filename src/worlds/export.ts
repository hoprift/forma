import { gameModule } from "./game-module"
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
 *
 * Pack version 2 (1.1.0) adds to manifest.json: hashes (SHA-256 per file), dependencies.assets with the resolved
 * revision, LOD triangles and instance counts, colliders summary, source.worldHash and export settings. With
 * reproducible: true the export omits exportedAt, so the same world revision always produces identical bytes.
 * Library props are written with their exact world matrices (groups, pivots, quaternions, per-axis scale); mirrored
 * instances get their own instanced mesh with reversed winding, sheared ones a baked mesh node. Authored lights
 * (world.lights) and the environment (background, fog) are written to lights.json for the runtime.
 */
import * as T from "three"
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js"
import { zipSync, strToU8 } from "three/addons/libs/fflate.module.js"
import type { Entry } from "../../catalog"
import { sceneGlb } from "../scenes/export"
import type { Approvals } from "../scenes/validate"
import { checkPackage } from "./verify"
import { navigation, surfaces, roomFloors } from "./kern"
import { navGraph, statsOf, worldBounds } from "./analyze"
import { compile, type CompileOptions, type Compiled } from "./kit"
import {streamPack} from "./stream-pack"
import {bakeNav,navData,walkSurface} from "./navigation"
import {runtimeExtension,interactiveData} from "./runtime-extension"
import {buildingLevels,buildingLoader} from "./building-lod"
import { buildEditableMeshes, buildSolids, materialFor } from "./mesh"
import { planBatches, buildMeshBatch, type BatchPlan, type BatchMode } from "./batch"
import { embedTextures } from "./glb"
import { mat as materialOf, worldRefs } from "./schema"
import { optimized } from "../../quality"
import { resolveAll, type ResolvedAsset } from "../scenes/validate"
import { interactions } from "./interactions"
import { refString } from "../scenes/schema"
import { TransformResolver, decompose, SHEAR_TOLERANCE } from "./transform"
import type { World } from "./schema"
import type { TerrainState } from "../terrain/compose"
import { terrainPack } from "../terrain/pack"

export const PACK_FORMAT = "forma.world.pack"
export const PACK_VERSION = 2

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
/** textures: PNG bytes of a texture asset by ID (textured material slots); missing ones export untextured. */
export async function worldGlb(w: World, c: Compiled = compile(w), plan: BatchPlan = planBatches(w, c), textures?: (id: string) => Uint8Array | undefined): Promise<ArrayBuffer> {
    ensureFileReader()
    const root = new T.Group()
    root.name = w.name
    const geo = buildSolids(w, c, { part: plan.solidPart, shadows: true })
    // Dynamic groups (1.3.0): their blocks and meshes hang under one node "group:<id>" at the group's transform, so
    // the game moves them as one (world.group(id)).
    const tr = new TransformResolver(w.groups)
    const groupNodes = new Map<string, T.Group>()
    const toGroup: [T.Object3D, string][] = []
    const groupNode = (gid: string) => {
        let n = groupNodes.get(gid)
        if (!n) {
            n = new T.Group()
            n.name = "group:" + gid
            tr.group(gid).decompose(n.position, n.quaternion, n.scale)
            n.userData = { group: gid, dynamic: true }
            groupNodes.set(gid, n)
        }
        return n
    }
    // glTF extras: level and material only (the picking tables stay in the editor); chunks and dynamic blocks say so.
    for (const m of geo.children) {
        const info = m.userData.world as { level: number; material: string; cover: boolean; part?: string; sh?: string }
        const dyn = info.part?.startsWith("block:") ? info.part.slice(6) : undefined
        const grp = info.part?.startsWith("group:") ? info.part.slice(6) : undefined
        const mesh = m as T.Mesh
        const sh = info.sh ? { cast: mesh.castShadow, receive: mesh.receiveShadow } : {}
        m.userData = { level: info.level, material: info.material, ...(info.cover ? { cover: true } : {}), ...(dyn ? { block: dyn, dynamic: true } : grp ? { group: grp, dynamic: true } : info.part?.startsWith("architecture:")?{buildingLod:info.part.slice(13)}: info.part ? { chunk: Number(info.part.slice(1)) } : {}), ...sh }
        if (grp) {
            m.name = "group:" + grp + "/" + info.material + (info.cover ? "_cover" : "")
            toGroup.push([m, grp])
        }
    }
    root.add(geo)
    if (w.meshes.length) {
        const singles = new Set(plan.meshes.flatMap((b) => (b.kind === "single" ? [b.id] : [])))
        const dynamic = new Set(plan.dynamic.meshes)
        const em = buildEditableMeshes({ ...w, meshes: w.meshes.filter((m) => singles.has(m.id)) }, { shadows: true })
        for (const b of plan.meshes) if (b.kind !== "single") em.add(buildMeshBatch(w, b, materialFor))
        for (const m of em.children as T.Mesh[]) {
            if (m.userData.batch) continue
            const id = m.userData.worldMesh as string
            const src = w.meshes.find((x) => x.id === id)!
            m.name = "mesh:" + id
            m.userData = { mesh: id, kind: src.kind, ...(src.draft ? { draft: true } : {}), ...(dynamic.has(id) ? { dynamic: true } : {}), cast: src.shadow?.cast !== false, receive: src.shadow?.receive !== false }
            // GLTFExporter reads matrix only through position/quaternion/scale.
            m.matrix.decompose(m.position, m.quaternion, m.scale)
            m.matrixAutoUpdate = true
            const grp = plan.dynamic.groups?.[id]
            if (grp) toGroup.push([m, grp])
        }
        root.add(em)
    }
    if (toGroup.length) {
        const holder = new T.Group()
        holder.name = "Dynamic groups"
        for (const [, gid] of toGroup) holder.add(groupNode(gid))
        root.add(holder)
        root.updateMatrixWorld(true)
        for (const [o, gid] of toGroup) groupNodes.get(gid)!.attach(o)
    }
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
    // Render state glTF cannot express directly (1.3.0): back faces become front faces with reversed winding;
    // fog and depthWrite travel as material extras that forma-world.js applies. Materials are cloned, never mutated.
    const states = new Map<T.Material, T.Material>()
    const flippedGeo = new Set<T.BufferGeometry>()
    root.traverse((o) => {
        const mesh = o as T.Mesh
        const mat = mesh.material as (T.Material & { fog?: boolean }) | undefined
        if (!mesh.isMesh || !mat || Array.isArray(mat) || (mat.side !== T.BackSide && mat.fog !== false && !(mat.depthWrite === false && !mat.transparent))) return
        if (mat.side === T.BackSide && !flippedGeo.has(mesh.geometry)) flippedGeo.add(reverseWinding(mesh.geometry))
        let out = states.get(mat)
        if (!out) {
            out = mat.clone()
            out.side = mat.side === T.BackSide ? T.FrontSide : mat.side
            out.userData = { ...(mat.fog === false ? { fog: false } : {}), ...(mat.depthWrite === false && !mat.transparent ? { depthWrite: false } : {}) }
            states.set(mat, out)
        }
        mesh.material = out
    })
    // glTF images are not flipped (v down); the world projection follows Three.js (v up).
    root.traverse((o) => {
        const uv = (o as T.Mesh).geometry?.getAttribute("uv") as T.BufferAttribute | undefined
        if (uv) for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
    })
    try {
        const glb = new Uint8Array((await new GLTFExporter().parseAsync(root, { binary: true })) as ArrayBuffer)
        const slots = Object.keys(w.materials).filter((n) => materialOf(w, n).texture)
        if (!slots.length) return glb.buffer as ArrayBuffer
        const embed = slots.flatMap((n) => {
            const t = materialOf(w, n).texture!
            const png = textures?.(t.id)
            return png ? [{ material: n, id: t.id, png, wrap: t.wrap }] : []
        })
        const out = embedTextures(glb, embed)
        return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer
    } finally {
        root.traverse((o) => (o as T.Mesh).geometry?.dispose())
    }
}
/** Same surface seen from the other side: reversed triangle order and negated normals (instancing is kept). */
function reverseWinding(g: T.BufferGeometry): T.BufferGeometry {
    const out = g
    if (out.index) {
        const ix = out.index.array
        for (let i = 0; i < ix.length; i += 3) {
            const t = ix[i + 1]
            ix[i + 1] = ix[i + 2]
            ix[i + 2] = t
        }
        out.index.needsUpdate = true
    } else {
        for (const attr of Object.values(out.attributes) as T.BufferAttribute[]) {
            const n = attr.itemSize,
                a = attr.array
            for (let v = 0; v + 2 < attr.count; v += 3)
                for (let k = 0; k < n; k++) {
                    const t = a[(v + 1) * n + k]
                    a[(v + 1) * n + k] = a[(v + 2) * n + k]
                    a[(v + 2) * n + k] = t
                }
            attr.needsUpdate = true
        }
    }
    const nor = out.getAttribute("normal") as T.BufferAttribute | undefined
    if (nor) {
        for (let i = 0; i < nor.array.length; i++) nor.array[i] = -nor.array[i]
        nor.needsUpdate = true
    }
    return out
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
    /** Omit exportedAt so equal revisions export byte-identical packages (game pipelines). */
    kern?: boolean
    reproducible?: boolean
    /** LOD triangles per asset key (manifest). */
    lodTriangles?: (key: string) => [number, number, number] | undefined
    /** Game map this pack is exported for (manifest.target): project ID and map ID of the game's forma.config.json. */
    target?: { project: string; map: string }
    /** Override world.settings.export.batching (comparisons; "off" = one node per block bucket and per mesh). */
    batching?: BatchMode
    /** PNG bytes of texture assets by ID (textured materials, Forma 1.3). */
    textures?: (id: string) => Uint8Array | undefined
}
export type PackFile = { name: string; data: Uint8Array }

type OkAsset = Extract<ResolvedAsset, { ok: true }>
export type PropGroupInfo = { key: string; asset: string; revision?: number; name: string; instances: number; mirrored: boolean; cast: boolean; receive: boolean; triangles: number }
/**
 * Library props of a world as one GLB with exact matrices. One InstancedMesh per (asset revision, mirrored, shadow
 * flags); glTF extras: asset key, prop IDs in instance order, cast/receive. Sheared matrices (not representable as
 * glTF TRS) become baked mesh nodes "prop:<id>".
 */
export async function worldPropsGlb(w: World, entries: Entry[], approved: Approvals,lod=0): Promise<{ glb: ArrayBuffer; groups: PropGroupInfo[]; skipped: { id: string; message: string }[] }> {
    ensureFileReader()
    const props = w.props.filter((p) => p.ref)
    const resolved = resolveAll(props.map((p) => p.ref!), entries, approved)
    const tr = new TransformResolver(w.groups)
    type G = { r: OkAsset; mirrored: boolean; cast: boolean; receive: boolean; ids: string[]; matrices: T.Matrix4[] }
    const groups = new Map<string, G>()
    const sheared: { id: string; r: OkAsset; m: T.Matrix4; cast: boolean; receive: boolean }[] = []
    const skipped: { id: string; message: string }[] = []
    for (const p of props) {
        const r = resolved.get(refString(p.ref!))!
        if (!r.ok) {
            skipped.push({ id: p.id, message: r.message })
            continue
        }
        const m = tr.world(p)
        const cast = p.shadow?.cast !== false,
            receive = p.shadow?.receive !== false
        if (decompose(m).shear > SHEAR_TOLERANCE) {
            sheared.push({ id: p.id, r, m, cast, receive })
            continue
        }
        const mirrored = m.determinant() < 0
        const key = r.key + (mirrored ? "|mirror" : "") + "|" + (cast ? 1 : 0) + (receive ? 1 : 0)
        let g = groups.get(key)
        if (!g) groups.set(key, (g = { r, mirrored, cast, receive, ids: [], matrices: [] }))
        g.ids.push(p.id)
        g.matrices.push(m)
    }
    const root = new T.Group()
    root.name = w.name + " props"
    const dispose: (T.BufferGeometry | T.Material)[] = []
    const infos: PropGroupInfo[] = []
    const base = new Map<string, T.Mesh>()
    const meshOf = async (r: OkAsset) => {
        let m = base.get(r.key)
        if (!m) {
            base.set(r.key, (m = await optimized(r.asset, lod)))
            dispose.push(m.geometry, m.material as T.Material)
        }
        return m
    }
    try {
        for (const g of groups.values()) {
            const m = await meshOf(g.r)
            let geometry = m.geometry
            if (g.mirrored) {
                geometry = flipWinding(m.geometry)
                dispose.push(geometry)
            }
            const inst = new T.InstancedMesh(geometry, m.material, g.matrices.length)
            g.matrices.forEach((mat, i) => inst.setMatrixAt(i, mat))
            inst.name = g.r.asset.name + " [" + g.r.key + "]" + (g.mirrored ? " mirrored" : "")
            inst.userData = { asset: g.r.key, instances: g.ids.length, ids: g.ids, cast: g.cast, receive: g.receive, ...(g.mirrored ? { mirrored: true } : {}) }
            root.add(inst)
            const tris = (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3
            infos.push({ key: g.r.key, asset: g.r.id, revision: g.r.revision, name: g.r.asset.name, instances: g.ids.length, mirrored: g.mirrored, cast: g.cast, receive: g.receive, triangles: tris })
        }
        for (const x of sheared) {
            const m = await meshOf(x.r)
            const geometry = m.geometry.clone().applyMatrix4(x.m)
            if (x.m.determinant() < 0) flipInPlace(geometry)
            dispose.push(geometry)
            const mesh = new T.Mesh(geometry, m.material)
            mesh.name = "prop:" + x.id
            mesh.userData = { asset: x.r.key, ids: [x.id], cast: x.cast, receive: x.receive, baked: "shear" }
            root.add(mesh)
            infos.push({ key: x.r.key, asset: x.r.id, revision: x.r.revision, name: x.r.asset.name, instances: 1, mirrored: x.m.determinant() < 0, cast: x.cast, receive: x.receive, triangles: (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3 })
        }
        // No revision here: props.glb stays byte-identical across world revisions that leave the props unchanged, so a
        // Game Bridge sync skips it (the revision is in manifest.json).
        root.userData = { format: "forma.world.props", worldId: w.id }
        const glb = (await new GLTFExporter().parseAsync(root, { binary: true })) as ArrayBuffer
        return { glb, groups: infos, skipped }
    } finally {
        for (const d of dispose) d.dispose()
    }
}
/** Copy with reversed triangle winding (mirrored instances stay front-facing). */
export function flipWinding(g: T.BufferGeometry): T.BufferGeometry {
    const c = g.clone()
    flipInPlace(c)
    return c
}
function flipInPlace(c: T.BufferGeometry) {
    if (c.index) {
        const a = c.index.array
        for (let i = 0; i + 2 < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]]
        c.index.needsUpdate = true
        return
    }
    for (const attr of Object.values(c.attributes) as T.BufferAttribute[]) {
        const a = attr.array,
            n = attr.itemSize
        for (let t = 0; t + 3 * n <= a.length; t += 3 * n)
            for (let k = 0; k < n; k++) [a[t + n + k], a[t + 2 * n + k]] = [a[t + 2 * n + k], a[t + n + k]]
        attr.needsUpdate = true
    }
}
/** SHA-256 (hex) of a buffer, in Node and the browser. */
export async function sha256(data: Uint8Array): Promise<string> {
    const d = await globalThis.crypto.subtle.digest("SHA-256", data as unknown as ArrayBuffer)
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("")
}
/** All files of the package (caller writes them to a folder and/or zips them). */
export async function worldPack(w: World, opts: PackOptions): Promise<{ files: PackFile[]; manifest: Record<string, unknown>; warnings?: string[] }> {
    if (opts.kern) {
        if (opts.previousChunks || (w.terrain && !opts.terrain)) throw new Error("Kern requires a complete terrain export")
        opts = { ...opts, reproducible: true, preview: undefined }
    }
    const c = compile(w, opts)
    const files: PackFile[] = []
    const json = (name: string, v: unknown) => files.push({ name, data: strToU8(JSON.stringify(v, null, 1)) })
    json("world.json", w)
    const plan = planBatches(w, c, { batching: opts.batching })
    const levels=buildingLevels(w,c)
    function partition(scene:Compiled,batch:BatchPlan){
     if(!levels)return batch
     return {...batch,solidPart:scene.solids.map((s,i)=>levels.owner.has(s.src)&&!w.bodies?.[s.src]?"architecture:"+levels.owner.get(s.src):batch.solidPart[i])}
    }
    files.push({ name:"world.glb",data:new Uint8Array(await worldGlb(w,c,partition(c,plan),opts.textures))})
    if(levels){
     const bare={...w,props:[],meshes:[],markers:[],lights:[],groups:[]}
     for(const [i,solids] of [levels.mid,levels.far].entries()){
      const scene={...c,solids,lights:[],colliders:[]}
      files.push({name:"buildings-"+(i+1)+".glb",data:new Uint8Array(await worldGlb(bare,scene,partition(scene,planBatches(bare,scene)),opts.textures))})
     }
     if(opts.runtime?.["forma-world.js"])opts={...opts,runtime:{...opts.runtime,"forma-world-core.js":opts.runtime["forma-world.js"],"forma-world.js":buildingLoader}}
    }
    let propGroups: PropGroupInfo[] = []
    if (w.props.some((p) => p.ref)) {
        const pg = await worldPropsGlb(w, opts.entries, opts.approved)
        const instances = interactions(w)
        if (instances.length) {
            const missing = new Map(pg.skipped.map(item => [item.id, item.message]))
            for (const instance of instances) if (missing.has(instance.id)) throw Error(missing.get(instance.id))
            json("interactions.json", { version: 1, instances })
            if (opts.runtime) files.push({ name: "forma-game.js", data: strToU8(gameModule) })
        }
        propGroups = pg.groups
        files.push({ name: "props.glb", data: new Uint8Array(pg.glb) })
    }
    const tp = w.terrain && opts.terrain ? await terrainPack(w, opts.terrain, { previous: opts.previousChunks }) : undefined
    if(w.navigation){
     const nav=bakeNav(w,w.navigation,{walkable:opts.terrain?walkSurface(w,opts.terrain):undefined,boundsOf:opts.boundsOf,height:opts.terrain?(x,z)=>opts.terrain!.data.heightAt(x,z):undefined})
     json("navmesh.json",navData(nav))
    }
    const extended=!!(w.streaming||w.audioZones||w.bodies||w.atmosphere)
    if(extended){
     const tiles=await streamPack(w,c,plan,levels?.owner,opts,files,
      (world,scene)=>worldGlb(world,scene,partition(scene,planBatches(world,scene,{batching:opts.batching})),opts.textures),
      async(world,lod)=>(await worldPropsGlb(world,opts.entries,opts.approved,lod)).glb)
     json("studio.json",{...interactiveData(w,c),streaming:w.streaming,...tiles})
     if(opts.runtime?.["forma-world.js"]){
       const runtime={...opts.runtime}
       const name=levels?"forma-world-core.js":"forma-base.js"
       runtime["forma-base.js"]=runtime["forma-world.js"]
       if(w.streaming){
        const source=runtime[name]
        if(!source.includes('glb("world.glb")')||!source.includes('if (has("props.glb"))'))throw Error("Streaming requires the Forma runtime")
        runtime[name]=source.replace('glb("world.glb")','glb(options.streaming?"resident.glb":"world.glb")').replace('if (has("props.glb"))','if (!options.streaming && has("props.glb"))')
       }
       runtime["forma-world.js"]=runtimeExtension(w.streaming?.adaptive === true)
       opts={...opts,runtime}
     }
    }
    // Three.js runtime (forma-world.js imports forma-terrain.js): terrain worlds and game exports with runtime: true.
    for (const [name, text] of Object.entries(opts.runtime ?? {})) files.push({ name, data: strToU8(text) })
    if (tp) {
        files.push(...tp.files)
        if (tp.vegetation && !opts.previousChunks) files.push({ name: "terrain/vegetation.glb", data: new Uint8Array(await sceneGlb(tp.vegetation, opts.entries, opts.approved)) })
    }
    const terrainShapes = opts.kern && tp ? [{
        id: "terrain", shape: "heightfield", file: "terrain/heights.bin",
        nx: tp.manifest.nx, nz: tp.manifest.nz, cell: tp.manifest.cell, origin: tp.manifest.origin,
        ...(files.some(f => f.name === "terrain/holes.bin") ? { holes: "terrain/holes.bin" } : {}),
    }] : tp?.colliders ?? []
    json("colliders.json", {
        units: "m",
        up: "y",
        note: "c = centre, s = full size (box, cylinder), yaw around +y, tilt around local x before yaw (radians). convex: points in world space. heightfield/trimesh: terrain (see terrain/manifest.json).",
        colliders: [...c.colliders.map(({ auto, role, surface, ...k }) => ({ ...k, ...(auto ? {} : { manual: true }) })), ...terrainShapes],
    })
    if (opts.kern) json("surfaces.json", surfaces(w, c))
    json("markers.json", { units: "m", markers: w.markers })
    json("lights.json", { environment: w.environment, lights: c.lights, ...(w.lights.length ? { authored: w.lights } : {}) })
    const g = navGraph(w)
    json("nav.json", {
        units: "m",
        note: "Room graph for NPC navigation. Rooms carry their floor rectangle; edges carry the portal position.",
        rooms: roomFloors(w),
        edges: g.edges,
        ...(opts.kern ? navigation(w, c, g.nodes) : {}),
        ...(tp ? { terrain: { walkable: "terrain/walkable.bin", slopeLimit: tp.manifest.walkSlope, nx: tp.manifest.nx, nz: tp.manifest.nz, cell: tp.manifest.cell, origin: tp.manifest.origin } } : {}),
    })
    if (opts.preview) files.push({ name: "preview.png", data: dataUrlBytes(opts.preview) })
    const b = worldBounds(w, opts)
    const stats = statsOf(w, c, { ...opts, plan })
    const hashes: Record<string, string> = {}
    for (const f of files) hashes[f.name] = await sha256(f.data)
    const instancesOf = new Map<string, number>()
    for (const g of propGroups) instancesOf.set(g.key, (instancesOf.get(g.key) ?? 0) + g.instances)
    const keyOf = new Map(propGroups.map((g) => [g.asset, g]))
    const refs = worldRefs(w)
    const resolved = new Map<string, OkAsset>()
    if (opts.kern) for (const asset of resolveAll(refs, opts.entries, opts.approved).values()) {
        if (!asset.ok) throw new Error(asset.message)
        const previous = resolved.get(asset.id)
        if (previous && previous.key !== asset.key) throw new Error("Ambiguous asset revisions: " + asset.id)
        resolved.set(asset.id,asset)
    }
    const manifest = {
        format: PACK_FORMAT,
        version: PACK_VERSION,
        ...(opts.kern ? { kern: { version: 1 } } : {}),
        units: "m",
        up: "y",
        world: { id: w.id, name: w.name, revision: w.revision },
        ...(extended?{studio:"studio.json"}:{}),
        ...(w.navigation?{navmesh:"navmesh.json"}:{}),
        ...(levels?{buildingLods:levels.ranges}:{}),
        ...(opts.target ? { target: opts.target } : {}),
        source: { world: w.id, revision: w.revision, worldHash: hashes["world.json"] },
        export: {
            packVersion: PACK_VERSION,
            reproducible: !!opts.reproducible,
            props: "props.glb: LOD0, one instanced mesh per asset revision, exact matrices",
            // Only when batching changed world.glb, so packs of unchanged worlds stay byte-identical to Forma 1.2.
            ...(plan.batched ? { batching: { mode: plan.mode, worldDrawCalls: plan.drawCalls, ...plan.stats, dynamic: plan.dynamic.blocks.length + plan.dynamic.meshes.length } } : {}),
        },
        bounds: b ? { min: b.min, max: b.max } : undefined,
        levels: [...new Set(w.rooms.map((r) => r.level))].sort((a, b) => a - b).map((level) => ({ level, y: Math.min(...w.rooms.filter((r) => r.level === level).map((r) => r.y)) })),
        player: w.settings.player,
        files: [...files.map((f) => f.name), "manifest.json"],
        hashes,
        stats: tp ? { ...stats, terrain: tp.stats } : stats,
        ...(tp ? { terrain: { manifest: "terrain/manifest.json", size: w.terrain!.size, cell: w.terrain!.cell, chunks: tp.stats.chunks, ...(opts.previousChunks ? { patch: tp.manifest.patch } : {}) } } : {}),
        dependencies: {
            runtime: Object.keys(opts.runtime ?? {}).sort(),
            assets: [...new Set(refs.map(r => r.asset))].map((id) => {
                const g = keyOf.get(id)
                const r = resolved.get(id)
                const lods = g ? opts.lodTriangles?.(g.key) : undefined
                return { id, approved: opts.approved(id), ...(r ? {key:r.key, revision:r.revision} : {}), ...(g ? { revision: g.revision, key: g.key, name: g.name, instances: instancesOf.get(g.key) ?? 0, ...(lods ? { lods } : {}) } : {}) }
            }),
        },
        colliders: {
            file: "colliders.json",
            count: c.colliders.length + (opts.kern ? 0 : terrainShapes.length),
            ...(opts.kern ? { total: c.colliders.length + terrainShapes.length } : {}),
            manual: c.colliders.filter((k) => !k.auto).length,
            auto: c.colliders.filter((k) => k.auto).length,
        },
        lods: { props: "lod0", note: "Pack props use LOD0. dependencies.assets[].lods lists the triangles of LOD0/1/2 per asset revision." },
        ...(opts.reproducible ? {} : { exportedAt: new Date().toISOString() }),
    }
    json("manifest.json", manifest)
    if (opts.kern) {
        const index = new Map(files.map(f => [f.name, f.data]))
        const warnings = checkPackage(name => index.get(name))
        return { files, manifest, warnings }
    }
    return { files, manifest }
}
export function packZip(files: PackFile[]) {
    // ZIP stores local calendar fields. A fixed local date also survives timezone changes.
    const manifest = files.find(f => f.name === "manifest.json")
    const fixed = manifest && JSON.parse(new TextDecoder().decode(manifest.data)).export?.reproducible
    return zipSync(Object.fromEntries(files.map((f) => [f.name, f.data])), { level: 6, ...(fixed ? { mtime: new Date(2000, 0, 1) } : {}) })
}
function dataUrlBytes(d: string) {
    const b64 = d.split(",")[1] ?? ""
    if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"))
    const bin = atob(b64)
    return Uint8Array.from(bin, (ch) => ch.charCodeAt(0))
}
