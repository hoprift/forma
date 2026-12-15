/**
 * Terrain part of the world package (folder terrain/ inside forma.world.pack). Node and browser.
 *
 *   terrain/manifest.json      format "forma.terrain" v1: grid (nx, nz, cell, origin), height range, chunk size,
 *                              LOD distances, style, material palette, sea level, files, chunk hashes
 *   terrain/heights.bin        Float32 LE heights, row-major (z rows, x columns), nx * nz
 *   terrain/holes.bin          Uint8 per cell ((nx-1) * (nz-1)), 1 = opening (only if the terrain has holes)
 *   terrain/materials.bin      Uint8 x 3 planes: dominant material, second material, blend weight (0..255)
 *   terrain/walkable.bin       Uint8 per vertex: 1 = walkable (slope <= limit, no hole, above the sea)
 *   terrain/heights.png        16-bit greyscale heightmap (manifest.png16 = {min, max})
 *   terrain/splat_<n>.png      RGBA splatmaps, 4 material slots each
 *   terrain/chunks/<x>_<z>.bin streaming chunks: heights, materials, holes of one chunk (+1 border row)
 *   terrain/terrain.glb        chunk meshes in 2 LODs ("chunk_x_z_L0", "_L1") for engines without forma-terrain.js
 *   terrain/features.glb       roads, kerbs, guardrails, fences, rails, bridges, river and sea/lake surfaces
 *   terrain/vegetation.glb     instanced vegetation and road props (EXT_mesh_gpu_instancing via the scene export)
 *   terrain/vegetation.json    instance list per asset (position, yaw/rotation, scale, tint)
 *   terrain/roads.json         road centre lines with width and height (every 2 m), bridges, junctions
 *   terrain/water.json         sea level, lakes and ponds (outline + level), rivers (centre line)
 *   terrain/biomes.json        vegetation rules and biome presets (editable source)
 * Colliders: colliders.json gets heightfield colliders (one for the whole grid, or per chunk when the terrain has
 * holes, with trimeshes for the chunks with openings).
 * Incremental export: pass the chunk hashes of a previous export (manifest.chunks); only changed chunk files are
 * written and the manifest lists them in "patch".
 */
import * as T from "three"
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js"
import { strToU8 } from "three/addons/libs/fflate.module.js"
import { chunkGeometry, TERRAIN_FORMAT, TERRAIN_VERSION } from "../../forma-terrain.js"
import type { TerrainState } from "./compose"
import { exportHeightmap, exportSplats } from "./maps"
import { buildRoads, buildWater } from "./meshes"
import { blobHash } from "./tiles"
import { foliageScene } from "./foliage"
import type { World } from "../worlds/schema"

export type TerrainPackFile = { name: string; data: Uint8Array }
export type TerrainColliders = Record<string, unknown>[]
export type TerrainPack = { files: TerrainPackFile[]; manifest: Record<string, unknown>; colliders: TerrainColliders; vegetation?: ReturnType<typeof foliageScene>; stats: Record<string, number> }

const bytesOf = (a: ArrayBufferView) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength)

/** Chunk payload: heights (Float32), matA, matB, matT (Uint8) for (s+1)^2 vertices, holes (Uint8) for s^2 cells. */
export function chunkBytes(st: TerrainState, cx: number, cz: number, s: number) {
    const g = st.grid
    const n = s + 1
    const H = new Float32Array(n * n),
        A = new Uint8Array(n * n),
        B = new Uint8Array(n * n),
        W = new Uint8Array(n * n),
        O = new Uint8Array(s * s)
    for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
            const gi = Math.min(g.nx - 1, cx * s + i),
                gj = Math.min(g.nz - 1, cz * s + j)
            const k = gj * g.nx + gi
            H[j * n + i] = st.heights[k]
            A[j * n + i] = st.matA[k]
            B[j * n + i] = st.matB[k]
            W[j * n + i] = st.matT[k]
        }
    for (let j = 0; j < s; j++)
        for (let i = 0; i < s; i++) {
            const gi = cx * s + i,
                gj = cz * s + j
            if (gi < g.nx - 1 && gj < g.nz - 1) O[j * s + i] = st.holes[gj * (g.nx - 1) + gi]
        }
    const out = new Uint8Array(H.byteLength + 3 * n * n + s * s)
    out.set(bytesOf(H), 0)
    out.set(A, H.byteLength)
    out.set(B, H.byteLength + n * n)
    out.set(W, H.byteLength + 2 * n * n)
    out.set(O, H.byteLength + 3 * n * n)
    return out
}

async function glb(root: T.Object3D): Promise<Uint8Array> {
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
    return new Uint8Array((await new GLTFExporter().parseAsync(root, { binary: true })) as ArrayBuffer)
}

/**
 * All terrain files. previous = chunk hashes of an earlier export of the same world (incremental export).
 * glb:false skips terrain.glb (the runtime builds meshes from the binary data).
 */
export async function terrainPack(w: World, st: TerrainState, opts: { previous?: Record<string, string>; glb?: boolean; slopeLimit?: number } = {}): Promise<TerrainPack> {
    const t = w.terrain!
    const g = st.grid
    const files: TerrainPackFile[] = []
    const put = (name: string, data: Uint8Array) => files.push({ name: "terrain/" + name, data })
    const json = (name: string, v: unknown) => put(name, strToU8(JSON.stringify(v)))
    const s = t.chunk
    const cols = Math.ceil((g.nx - 1) / s),
        rows = Math.ceil((g.nz - 1) / s)
    const n = g.nx * g.nz
    const hasHoles = st.holes.some((v) => v)
    const stats = st.stats(opts.slopeLimit ?? 40)
    const sea = t.water.sea.enabled ? t.water.sea.level : -Infinity
    const incremental = !!opts.previous
    // Chunk hashes (and chunk files).
    const chunks: Record<string, string> = {}
    const changed: string[] = []
    for (let cz = 0; cz < rows; cz++)
        for (let cx = 0; cx < cols; cx++) {
            const key = cx + "_" + cz
            const b = chunkBytes(st, cx, cz, s)
            const h = blobHash(b)
            chunks[key] = h
            if (!incremental || opts.previous![key] !== h) {
                put("chunks/" + key + ".bin", b)
                if (incremental) changed.push(key)
            }
        }
    if (!incremental) {
        put("heights.bin", bytesOf(st.heights))
        if (hasHoles) put("holes.bin", st.holes.slice())
        const mats = new Uint8Array(3 * n)
        mats.set(st.matA, 0)
        mats.set(st.matB, n)
        mats.set(st.matT, 2 * n)
        put("materials.bin", mats)
        const tan = Math.tan(((opts.slopeLimit ?? 40) * Math.PI) / 180)
        const walk = new Uint8Array(n)
        for (let j = 0; j < g.nz; j++)
            for (let i = 0; i < g.nx; i++) {
                const k = j * g.nx + i
                const dx = (st.data.h(i + 1, j) - st.data.h(i - 1, j)) / (2 * g.cell),
                    dz = (st.data.h(i, j + 1) - st.data.h(i, j - 1)) / (2 * g.cell)
                const hole = i < g.nx - 1 && j < g.nz - 1 && st.holes[j * (g.nx - 1) + i]
                walk[k] = Math.hypot(dx, dz) <= tan && !hole && st.heights[k] >= sea ? 1 : 0
            }
        put("walkable.bin", walk)
        const png = exportHeightmap(st, "png")
        put("heights.png", png.bytes)
        for (const sp of exportSplats(st)) put(sp.name, sp.bytes)
        json("roads.json", {
            units: "m",
            roads: st.roads.map((p) => ({
                id: p.id,
                kind: p.kind,
                length: +p.length.toFixed(2),
                width: +(p.half * 2).toFixed(2),
                junctions: p.junctions.map((j) => j.map((v) => +v.toFixed(2))),
                points: p.samples
                    .filter((_, k) => k % Math.max(1, Math.round(2 / Math.max(0.1, (p.samples[1]?.s ?? 1) - (p.samples[0]?.s ?? 0)))) === 0 || k === p.samples.length - 1)
                    .map((q) => [+q.x.toFixed(2), +(q.y + p.offset).toFixed(2), +q.z.toFixed(2), +q.w.toFixed(2), q.bridge ? 1 : 0]),
            })),
            note: "points: [x, y, z, width, bridge]",
        })
        json("water.json", {
            units: "m",
            sea: t.water.sea.enabled ? t.water.sea.level : null,
            bodies: t.water.bodies,
            rivers: st.roads.filter((p) => p.kind === "river").map((p) => p.id),
            style: { shallow: t.water.shallow, deep: t.water.deep, opacity: t.water.opacity, waves: t.water.waves },
        })
        json("biomes.json", { foliage: t.foliage, biomes: t.biomes, auto: t.auto, materials: t.materials })
    }
    // Colliders: one heightfield, or per chunk (heightfield / trimesh where openings are).
    const colliders: TerrainColliders = []
    if (!hasHoles)
        colliders.push({
            id: "terrain",
            shape: "heightfield",
            file: "terrain/heights.bin",
            nx: g.nx,
            nz: g.nz,
            cell: g.cell,
            origin: g.origin,
            note: "row-major z rows of x columns; vertex (i, j) at origin + (i, j) * cell",
        })
    else
        for (let cz = 0; cz < rows; cz++)
            for (let cx = 0; cx < cols; cx++) {
                const i0 = cx * s,
                    j0 = cz * s,
                    i1 = Math.min(i0 + s, g.nx - 1),
                    j1 = Math.min(j0 + s, g.nz - 1)
                let open = false
                for (let j = j0; j < j1 && !open; j++) for (let i = i0; i < i1; i++) if (st.holes[j * (g.nx - 1) + i]) ((open = true), (i = i1))
                const key = cx + "_" + cz
                if (!open)
                    colliders.push({
                        id: "terrain_" + key,
                        shape: "heightfield",
                        file: "terrain/chunks/" + key + ".bin",
                        nx: i1 - i0 + 1,
                        nz: j1 - j0 + 1,
                        stride: s + 1,
                        cell: g.cell,
                        origin: [g.origin[0] + i0 * g.cell, g.origin[1] + j0 * g.cell],
                    })
                else {
                    const geo = chunkGeometry(st.data, cx, cz, s, 1, {}, { style: "smooth" })
                    const tri = new Uint8Array(geo.position.byteLength + geo.index!.byteLength)
                    tri.set(bytesOf(geo.position), 0)
                    tri.set(bytesOf(geo.index!), geo.position.byteLength)
                    if (!incremental || changed.includes(key)) put("trimesh_" + key + ".bin", tri)
                    colliders.push({
                        id: "terrain_" + key,
                        shape: "trimesh",
                        file: "terrain/trimesh_" + key + ".bin",
                        vertices: geo.position.length / 3,
                        indices: geo.index!.length,
                        note: "Float32 xyz positions then Uint32 indices",
                    })
                }
            }
    // Meshes: chunk LODs, roads, water.
    let triangles = 0
    if (!incremental && opts.glb !== false) {
        const root = new T.Group()
        root.name = "terrain"
        const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: t.style !== "smooth" })
        mat.name = "terrain"
        // LOD0 step keeps the GLB below ~1.5 M vertices; LOD1 is 4x coarser.
        let step = 1
        while ((g.nx / step) * (g.nz / step) > 1.5e6 && step < s) step *= 2
        for (const [lod, st0] of [
            [0, step],
            [1, Math.min(s, step * 4)],
        ] as const)
            for (let cz = 0; cz < rows; cz++)
                for (let cx = 0; cx < cols; cx++) {
                    const geo = chunkGeometry(st.data, cx, cz, s, st0, { n: st0, e: st0, s: st0, w: st0 }, { style: "smooth" })
                    const bg = new T.BufferGeometry()
                    bg.setAttribute("position", new T.BufferAttribute(geo.position, 3))
                    bg.setAttribute("normal", new T.BufferAttribute(geo.normal, 3))
                    bg.setAttribute("color", new T.BufferAttribute(geo.color, 3))
                    if (geo.index) bg.setIndex(new T.BufferAttribute(geo.position.length / 3 < 65536 ? Uint16Array.from(geo.index) : geo.index, 1))
                    const m = new T.Mesh(bg, mat)
                    m.name = "chunk_" + cx + "_" + cz + "_L" + lod
                    m.userData = { chunk: [cx, cz], lod, step: st0 }
                    if (lod === 0) triangles += geo.triangles
                    root.add(m)
                }
        put("terrain.glb", await glb(root))
        root.traverse((o) => (o as T.Mesh).geometry?.dispose())
        mat.dispose()
    }
    if (!incremental) {
        const features = new T.Group()
        features.name = "terrain_features"
        features.add(buildRoads(st), buildWater(st))
        put("features.glb", await glb(features))
        features.traverse((o) => (o as T.Mesh).geometry?.dispose())
    }
    // Vegetation.
    const veg = foliageScene(w, st)
    if (!incremental && veg.instances.length) {
        const byAsset = new Map<string, number[][]>()
        for (const i of veg.instances) {
            const k = i.ref.asset + (i.ref.mode === "pinned" ? "@" + i.ref.revision : "")
            const l = byAsset.get(k) ?? []
            l.push([...i.position.map((v) => +v.toFixed(3)), ...i.rotation.map((v) => +v.toFixed(4)), +i.scale[0].toFixed(3), +(i.tint ?? 1).toFixed(3)])
            byAsset.set(k, l)
        }
        json("vegetation.json", { units: "m", note: "per asset: [x, y, z, rx, ry, rz (XYZ Euler), scale, tint]", assets: Object.fromEntries(byAsset) })
    }
    for (const hash of new Set(t.materials.flatMap((m) => (m.texture ? [m.texture] : [])))) put("textures/" + hash + ".png", st.store.bytes(hash))
    const manifest = {
        format: TERRAIN_FORMAT,
        version: TERRAIN_VERSION,
        units: "m",
        up: "y",
        nx: g.nx,
        nz: g.nz,
        cell: g.cell,
        origin: g.origin,
        range: [+stats.min.toFixed(3), +stats.max.toFixed(3)],
        chunk: s,
        chunks: chunks,
        grid: [cols, rows],
        lod: t.lod,
        style: t.style,
        materials: t.materials.map((m) => ({ id: m.id, name: m.name, color: m.color, roughness: m.roughness, scale: m.scale, texture: m.texture })),
        sea: t.water.sea.enabled ? t.water.sea.level : null,
        png16: { min: +stats.min.toFixed(3), max: +stats.max.toFixed(3) },
        files: incremental
            ? { chunks: "chunks/<x>_<z>.bin" }
            : {
                  heights: "heights.bin",
                  materials: "materials.bin",
                  walkable: "walkable.bin",
                  heightsPng: "heights.png",
                  chunks: "chunks/<x>_<z>.bin",
                  ...(hasHoles ? { holes: "holes.bin" } : {}),
                  ...(opts.glb !== false ? { glb: "terrain.glb" } : {}),
                  features: "features.glb",
                  ...(veg.instances.length ? { vegetation: "vegetation.json" } : {}),
                  roads: "roads.json",
                  water: "water.json",
                  biomes: "biomes.json",
              },
        chunkLayout: "Float32 heights (s+1)^2, Uint8 matA (s+1)^2, matB (s+1)^2, matT (s+1)^2, holes s^2",
        ...(incremental ? { patch: { changed } } : {}),
        walkSlope: opts.slopeLimit ?? 40,
    }
    put("manifest.json", strToU8(JSON.stringify(manifest, null, 1)))
    return {
        files,
        manifest,
        colliders,
        vegetation: veg.instances.length ? veg : undefined,
        stats: { chunks: cols * rows, changed: incremental ? changed.length : cols * rows, triangles, instances: veg.instances.length, bytes: files.reduce((a, f) => a + f.data.length, 0) },
    }
}
