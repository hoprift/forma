// Forma world runtime for Three.js games: loads an exported world package (forma.world.pack) with its terrain.
// Needs only three and forma-terrain.js (same folder); it never talks to the Forma editor.
//
//   import { loadWorld } from "./forma-world.js"
//   const world = await loadWorld(scene, "./worlds/valley/", { streaming: true })
//   renderer.setAnimationLoop(() => { world.update(camera); renderer.render(scene, camera) })
//   const y = world.heightAt(x, z)                    // exact terrain height (same maths as the editor and colliders)
//   const n = world.normalAt(x, z)                    // [nx, ny, nz]
//   const m = world.materialAt(x, z)                  // { id, name, weight }
//   const hit = world.raycast([x, y, z], [dx, dy, dz]) // { point, distance } or null
//   world.walkable(x, z)                              // slope and openings check (terrain/walkable.bin)
//   world.spawn("spawn")                              // first marker of a kind: { position, yaw }
//   world.prop("sky")                                 // { mesh, index, matrix } of a library prop by its world ID
//   world.mesh("rock-1a2b3c")                         // { mesh, index?, matrix, batch? } of an editable mesh or dynamic block
//   world.group("disc-1a2b3c")                        // Object3D of a dynamic group (markers kind "object" name it in data.group)
//   world.dispose()                                   // frees geometry, materials and textures
//
// Pack version 2 (Forma 1.1.0): props.glb carries per-group shadow flags and prop IDs (glTF extras), lights.json may
// hold authored lights ("authored") and an exact background and fog. They are applied unless options.lights or
// options.environment is false. options.verify checks every file against manifest.hashes (SHA-256) before use.
//
// Parts: world.glb (buildings, blockout, kit, lights, marker nodes), props.glb (instanced library props),
// terrain/ (heights, materials, LOD chunks built here, features.glb with roads/bridges/water, vegetation.glb).
// Old packages without terrain load too (only world.glb and props.glb).
// Streaming (options.streaming): terrain chunks are fetched from terrain/chunks/<x>_<z>.bin when they come within
// options.streamDistance (default: the terrain view distance) and built at a level of detail for their distance.
import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { terrainTextures, TerrainData, TerrainChunks, loadTerrain, TERRAIN_FORMAT } from "./forma-terrain.js"

const join = (base, name) => (base.endsWith("/") ? base : base + "/") + name

/** Water surfaces get gentle animated waves (vertex shader), as in the editor. */
function animateWater(root, uniforms) {
    root.traverse((o) => {
        if (!o.isMesh || !/^(sea|lk|river_|pond|lake)/.test(o.name) || !o.material) return
        const m = o.material
        m.transparent = true
        m.depthWrite = false
        m.onBeforeCompile = (sh) => {
            Object.assign(sh.uniforms, uniforms)
            sh.vertexShader = sh.vertexShader
                .replace("#include <common>", "#include <common>\nuniform float uTime; uniform float uWaves;")
                .replace(
                    "#include <begin_vertex>",
                    "#include <begin_vertex>\nvec4 wp = modelMatrix * vec4(transformed, 1.0);\ntransformed.y += uWaves * (sin(wp.x * 0.35 + uTime * 1.3) * cos(wp.z * 0.27 + uTime) + 0.5 * sin((wp.x + wp.z) * 0.6 - uTime * 1.7));"
                )
        }
        m.customProgramCacheKey = () => "forma-world-water"
        m.needsUpdate = true
    })
}

/** Terrain whose chunks are fetched on demand (streaming). */
async function streamTerrain(base, manifest, fetchFn) {
    const { nx, nz, chunk: s } = manifest
    const heights = new Float32Array(nx * nz),
        matA = new Uint8Array(nx * nz),
        matB = new Uint8Array(nx * nz),
        matT = new Uint8Array(nx * nz),
        holes = new Uint8Array((nx - 1) * (nz - 1))
    const data = new TerrainData({ nx, nz, cell: manifest.cell, origin: manifest.origin, heights, holes, matA, matB, matT, palette: manifest.materials })
    data.manifest = manifest
    const loaded = new Set(),
        loading = new Map()
    const cols = manifest.grid[0]
    const load = (cx, cz) => {
        const key = cx + "_" + cz
        if (loaded.has(key) || loading.has(key)) return loading.get(key)
        const p = fetchFn(join(base, "chunks/" + key + ".bin"))
            .then((r) => {
                if (!r.ok) throw new Error("Cannot load terrain chunk " + key + " (" + r.status + ")")
                return r.arrayBuffer()
            })
            .then((buf) => {
                const n = s + 1
                const H = new Float32Array(buf, 0, n * n)
                const u = new Uint8Array(buf, n * n * 4)
                for (let j = 0; j < n; j++)
                    for (let i = 0; i < n; i++) {
                        const gi = cx * s + i,
                            gj = cz * s + j
                        if (gi >= nx || gj >= nz) continue
                        const k = gj * nx + gi,
                            q = j * n + i
                        heights[k] = H[q]
                        matA[k] = u[q]
                        matB[k] = u[n * n + q]
                        matT[k] = u[2 * n * n + q]
                    }
                for (let j = 0; j < s; j++)
                    for (let i = 0; i < s; i++) {
                        const gi = cx * s + i,
                            gj = cz * s + j
                        if (gi < nx - 1 && gj < nz - 1) holes[gj * (nx - 1) + gi] = u[3 * n * n + j * s + i]
                    }
                loaded.add(key)
                loading.delete(key)
                return key
            })
        p.catch(() => loading.delete(key))
        loading.set(key, p)
        return p
    }
    return { data, loaded, loading, load, cols }
}

/**
 * Load a world package folder (URL ending in "/" or not). Options: streaming, streamDistance, style ("lowpoly" |
 * "smooth", default from the manifest), shadows (default true), fetch (custom fetch), onProgress({ loaded, total }).
 */
export async function loadWorld(scene, base, options = {}) {
    const fetchFn = options.fetch ?? globalThis.fetch.bind(globalThis)
    const loader = new GLTFLoader()
    const root = new T.Group()
    root.name = "Forma world"

    const res = await fetchFn(join(base, "manifest.json"))
    if (!res.ok) throw new Error("Cannot load " + join(base, "manifest.json") + " (" + res.status + ")")
    const manifest = await res.json()
    if (options.verify && manifest.hashes) await verifyPack(base, manifest, fetchFn)
    if (manifest.terrain?.patch) throw Error("A terrain patch needs its base package. Load a full world export.")
    const has = (name) => manifest.files?.includes(name)
    const tasks = []
    const progress = { loaded: 0, total: 0 }
    const step = (p) => {
        progress.total++
        return p.then((v) => (progress.loaded++, options.onProgress?.({ ...progress }), v))
    }
    const glb = (name) => step(loader.loadAsync(join(base, name)).then((g) => g.scene))
    let geo, props, features, vegetation
    if (has("world.glb")) tasks.push(glb("world.glb").then((s) => ((geo = s), root.add(s))))
    if (has("props.glb")) tasks.push(glb("props.glb").then((s) => ((props = s), root.add(s))))
    const markers = has("markers.json") ? (await (await fetchFn(join(base, "markers.json"))).json()).markers : []
    const colliders = has("colliders.json") ? (await (await fetchFn(join(base, "colliders.json"))).json()).colliders : []
    const lightsJson = has("lights.json") ? await (await fetchFn(join(base, "lights.json"))).json() : null
    // Terrain.
    let data, chunks, stream, walk, releaseTextures
    const waves = { uTime: { value: 0 }, uWaves: { value: 0.25 } }
    if (manifest.terrain) {
        const tBase = join(base, "terrain/")
        const tm = await (await fetchFn(join(tBase, "manifest.json"))).json()
        if (tm.format !== TERRAIN_FORMAT) throw new Error("Unsupported terrain format " + tm.format)
        if (options.streaming) {
            stream = await streamTerrain(tBase, tm, fetchFn)
            data = stream.data
        } else data = await step(loadTerrain(tBase, fetchFn))
        const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: (options.style ?? tm.style) !== "smooth" })
        const textures = material.flatShading
            ? []
            : await Promise.all(
                  tm.materials.flatMap((m, index) =>
                      m.texture ? [new T.TextureLoader().loadAsync(join(tBase, "textures/" + m.texture + ".png")).then((map) => ({ map, index, scale: m.scale }))] : []
                  )
              )
        if (textures.length) releaseTextures = terrainTextures(material, textures)
        chunks = new TerrainChunks(data, {
            textures,
            chunk: tm.chunk,
            style: options.style ?? tm.style,
            lodDistances: tm.lod?.distances,
            viewDistance: tm.lod?.view,
            material,
            shadows: options.shadows !== false,
            ready: stream ? (cx, cz) => stream.loaded.has(cx + "_" + cz) : undefined,
        })
        root.add(chunks.root)
        if (tm.files?.walkable && !stream)
            tasks.push(
                step(
                    fetchFn(join(tBase, tm.files.walkable))
                        .then((r) => r.arrayBuffer())
                        .then((b) => (walk = new Uint8Array(b)))
                )
            )
        if (tm.files?.features) tasks.push(glb("terrain/" + tm.files.features).then((s) => ((features = s), animateWater(s, waves), root.add(s))))
        if (manifest.files.includes("terrain/vegetation.glb")) tasks.push(glb("terrain/vegetation.glb").then((s) => ((vegetation = s), root.add(s))))
    }
    await Promise.all(tasks)
    // Shadow flags and prop lookup (pack version 2).
    const propIndex = new Map()
    if (props)
        props.traverse((o) => {
            if (!o.isMesh) return
            const shadows = options.shadows !== false
            o.castShadow = shadows && o.userData.cast !== false
            o.receiveShadow = shadows && o.userData.receive !== false
            const ids = o.userData.ids
            if (Array.isArray(ids)) ids.forEach((id, index) => propIndex.set(id, { mesh: o, index }))
        })
    if (geo && options.shadows !== false)
        geo.traverse((o) => {
            if (!o.isMesh) return
            o.castShadow = o.userData.cast !== undefined ? o.userData.cast !== false : !/glass/.test(o.name)
            o.receiveShadow = o.userData.receive !== false
        })
    // Editable meshes and dynamic blocks by ID (Forma 1.3 batching: instanced and merged meshes list their IDs).
    const meshIndex = new Map()
    const groupIndex = new Map()
    if (geo)
        geo.traverse((o) => {
            // Dynamic groups (Forma 1.3): one node per group, moved by the game.
            if (!o.isMesh && typeof o.userData.group === "string") groupIndex.set(o.userData.group, o)
            if (!o.isMesh) return
            const u = o.userData
            if (typeof u.mesh === "string") meshIndex.set(u.mesh, { mesh: o })
            if (typeof u.block === "string") meshIndex.set(u.block, { mesh: o })
            if (Array.isArray(u.meshes)) u.meshes.forEach((id, index) => meshIndex.set(id, o.isInstancedMesh ? { mesh: o, index, batch: "instanced" } : { mesh: o, batch: "merged" }))
            // Textured materials (Forma 1.3): sharp ground textures at grazing angles (options.anisotropy, default 8).
            if (o.material?.map) o.material.map.anisotropy = options.anisotropy ?? 8
            // Render state from material extras (Forma 1.3: sky domes and backdrops).
            if (o.material?.userData?.fog === false) o.material.fog = false
            if (o.material?.userData?.depthWrite === false) o.material.depthWrite = false
        })
    const authored = []
    if (lightsJson?.authored && options.lights !== false) for (const l of lightsJson.authored) authored.push(makeLight(l, root))
    const env = lightsJson?.environment
    let previousEnv
    if (env && options.environment !== false && (env.background || env.fogColor)) {
        previousEnv = { background: scene.background, fog: scene.fog }
        if (env.background) scene.background = new T.Color(env.background)
        if (env.fog?.enabled && env.fogColor)
            scene.fog = env.fogMode === "linear" ? new T.Fog(env.fogColor, env.fogNear ?? 1, env.fogFar ?? 1000) : new T.FogExp2(env.fogColor, env.fog.density)
        else if (env.fog && !env.fog.enabled) scene.fog = null
    }
    scene.add(root)
    const view = options.streamDistance ?? data?.manifest?.lod?.view ?? 2000
    const tmpV = new T.Vector3()
    let disposed = false
    const readyAt = (x, z) => {
        if (!stream) return true
        if (!data.inside(x, z)) return false
        const s = data.manifest.chunk * data.cell
        const [cols, rows] = data.manifest.grid
        const cx = Math.min(cols - 1, Math.floor((x - data.origin[0]) / s))
        const cz = Math.min(rows - 1, Math.floor((z - data.origin[1]) / s))
        return stream.loaded.has(cx + "_" + cz)
    }
    const world = {
        readyAt,
        root,
        manifest,
        markers,
        colliders,
        terrain: data,
        chunks,
        progress,
        /** Exact terrain height (0 without terrain). */
        heightAt: (x, z) => (data ? data.heightAt(x, z) : 0),
        normalAt: (x, z) => (data ? data.normalAt(x, z) : [0, 1, 0]),
        materialAt: (x, z) => (data ? data.materialAt(x, z) : null),
        raycast: (origin, dir, maxDist) => (data ? data.raycast(origin, dir, maxDist) : null),
        /** Walkable at a point (slope limit of the export, no opening, above the sea). */
        walkable(x, z) {
            if (!data || !data.inside(x, z) || !readyAt(x, z)) return false
            if (walk) {
                const i = Math.round((x - data.origin[0]) / data.cell),
                    j = Math.round((z - data.origin[1]) / data.cell)
                return walk[j * data.nx + i] === 1
            }
            return (data.manifest.sea == null || data.heightAt(x, z) > data.manifest.sea) && data.slopeAt(x, z) <= (data.manifest?.walkSlope ?? 40) && !data.isHole(x, z)
        },
        /** Library prop by its world ID: { mesh, index, matrix } (instanced meshes) or null. */
        prop(id) {
            const hit = propIndex.get(id)
            if (!hit) return null
            const matrix = new T.Matrix4()
            if (hit.mesh.isInstancedMesh) hit.mesh.getMatrixAt(hit.index, matrix)
            else matrix.copy(hit.mesh.matrixWorld)
            return { ...hit, matrix }
        },
        /** Editable mesh or dynamic block by its world ID: { mesh, index (instanced), matrix, batch } or null. Merged meshes cannot move alone. */
        mesh(id) {
            const hit = meshIndex.get(id)
            if (!hit) return null
            const matrix = new T.Matrix4()
            if (hit.index !== undefined) hit.mesh.getMatrixAt(hit.index, matrix)
            else matrix.copy(hit.mesh.matrixWorld)
            return { ...hit, matrix }
        },
        /** Node of a dynamic group (marker kind "object", data.group): move, rotate or hide it as one. null if unknown. */
        group(id) {
            return groupIndex.get(id) ?? null
        },
        lights: authored,
        // Keep authored metadata even when the game provides its own light rig.
        environment: env,
        spawn(kind = "spawn") {
            const m = markers.find((x) => x.kind === kind)
            return m ? { position: m.position, yaw: m.yaw } : null
        },
        /** Per frame: terrain LOD, culling, streaming and water animation. Returns terrain statistics. */
        update(camera, time = performance.now() / 1000) {
            if (disposed) return null
            waves.uTime.value = time
            if (stream) {
                camera.getWorldPosition(tmpV)
                const s = data.manifest.chunk * data.cell
                const r = Math.ceil(view / s)
                const cx0 = Math.floor((tmpV.x - data.origin[0]) / s),
                    cz0 = Math.floor((tmpV.z - data.origin[1]) / s)
                const queue = []
                for (let dz = -r; dz <= r; dz++)
                    for (let dx = -r; dx <= r; dx++) {
                        const cx = cx0 + dx,
                            cz = cz0 + dz
                        if (cx < 0 || cz < 0 || cx >= stream.cols || cz >= data.manifest.grid[1] || stream.loaded.has(cx + "_" + cz) || stream.loading.has(cx + "_" + cz)) continue
                        if (Math.hypot(dx, dz) * s > view + s) continue
                        queue.push({ cx, cz, d: dx * dx + dz * dz })
                    }
                for (const { cx, cz } of queue.sort((a, b) => a.d - b.d).slice(0, Math.max(0, 8 - stream.loading.size))) {
                    stream
                        .load(cx, cz)
                        ?.then(() => {
                            if (disposed) return
                            const x0 = data.origin[0] + cx * s,
                                z0 = data.origin[1] + cz * s
                            // Also rebuilds the neighbours' borders and updates the chunk bounds.
                            chunks.markDirty(x0 - data.cell, z0 - data.cell, x0 + s + data.cell, z0 + s + data.cell)
                        })
                        .catch((e) => {
                            if (!disposed) (options.onError ?? console.error)(e)
                        })
                }
            }
            return chunks ? chunks.update(camera) : null
        },
        /** Remove everything from the scene and free GPU memory. */
        dispose() {
            disposed = true
            releaseTextures?.()
            chunks?.dispose()
            chunks?.material.dispose()
            root.traverse((o) => {
                if (o.geometry) o.geometry.dispose()
                const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []
                for (const m of mats) {
                    for (const v of Object.values(m)) if (v && v.isTexture) v.dispose()
                    m.dispose()
                }
            })
            root.removeFromParent()
            for (const l of authored) {
                l.shadow?.map?.dispose()
                l.removeFromParent()
                l.target?.removeFromParent()
            }
            if (previousEnv) {
                scene.background = previousEnv.background
                scene.fog = previousEnv.fog
            }
            ;(void geo, props, features, vegetation)
        },
    }
    return world
}

/** Authored light from lights.json (pack version 2). */
function makeLight(l, root) {
    const c = new T.Color(l.color ?? "#ffffff")
    let light
    if (l.kind === "directional") light = new T.DirectionalLight(c, l.intensity)
    else if (l.kind === "point") light = new T.PointLight(c, l.intensity, l.distance ?? 0, l.decay ?? 2)
    else if (l.kind === "spot") light = new T.SpotLight(c, l.intensity, l.distance ?? 0, l.angle ?? Math.PI / 3, l.penumbra ?? 0, l.decay ?? 2)
    else if (l.kind === "hemisphere") light = new T.HemisphereLight(c, new T.Color(l.groundColor ?? "#444444"), l.intensity)
    else light = new T.AmbientLight(c, l.intensity)
    light.name = l.name ?? l.id
    light.userData = { formaLight: l.id }
    if (l.position && l.kind !== "ambient") light.position.set(l.position[0], l.position[1], l.position[2])
    if (light.target) {
        const t = l.target ?? [0, 0, 0]
        light.target.position.set(t[0], t[1], t[2])
        root.add(light.target)
    }
    if (l.castShadow && light.shadow) {
        light.castShadow = true
        const s = l.shadow ?? {}
        if (s.mapSize) light.shadow.mapSize.set(s.mapSize, s.mapSize)
        if (s.bias !== undefined) light.shadow.bias = s.bias
        if (s.normalBias !== undefined) light.shadow.normalBias = s.normalBias
        if (s.camera) Object.assign(light.shadow.camera, s.camera)
        light.shadow.camera.updateProjectionMatrix?.()
    }
    root.add(light)
    return light
}
/** Compare every file of the package with manifest.hashes (SHA-256). Throws on the first mismatch. */
export async function verifyPack(base, manifest, fetchFn = globalThis.fetch.bind(globalThis)) {
    for (const [name, hash] of Object.entries(manifest.hashes ?? {})) {
        const r = await fetchFn(join(base, name))
        if (!r.ok) throw new Error("Forma pack file missing: " + name)
        const d = await globalThis.crypto.subtle.digest("SHA-256", await r.arrayBuffer())
        const hex = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("")
        if (hex !== hash) throw new Error("Forma pack file " + name + " does not match manifest.hashes (modified after export?)")
    }
    return true
}
