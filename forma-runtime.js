// Forma runtime helper for Three.js games. Ships in every runtime package (runtime_export, runtime_track_pack) next to
// runtime.js and forma.json. Needs only three; it never talks to the Forma editor.
//
//   import { createForma } from "./forma-runtime.js"
//   const forma = await createForma(scene, "./props/forma.json", { onProgress: (p) => bar(p.loaded / p.total) })
//   await forma.preloadTrack("Rio")                                   // optional: load before the race starts
//   const bench = forma.spawn("bench", [4, 0, 2], { rotation: Math.PI / 2 })
//   const corner = forma.spawn("plaza-corner", [0, 0, -10])         // cluster, same call
//   renderer.setAnimationLoop(() => { forma.update(camera); renderer.render(scene, camera) })
//   forma.remove(bench)
//   forma.clear(); forma.release(); await forma.preloadTrack("Leipzig") // track switch
//   forma.dispose()                                                   // when the game unloads
//
// Names: game prop key of a track pack, alias ("sole-scooter"), asset UUID, "UUID@revision", preset kind ("bench")
// or cluster ID. Prop keys apply the mapping's transform and resolve in the active track (preloadTrack or
// options.track) first. Every asset revision is loaded once (three LOD meshes) and drawn with one InstancedMesh per
// LOD (batchLevels), however many copies are spawned. Instances appear as soon as their geometry has loaded.
//
// Errors: unknown names throw FormaError (code "UNKNOWN_NAME") at spawn/preload. A GLB that fails to load is retried
// (options.retries, default 2, with doubling delay); after that the asset's ready promise rejects with a FormaError
// (code "LOAD_FAILED"), options.onError is called, forma.failed() lists it and forma.retry() tries again.
import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { batchLevels } from "./runtime.js"

const tmpPos = new T.Vector3(),
    tmpQuat = new T.Quaternion(),
    tmpScale = new T.Vector3(),
    tmpEuler = new T.Euler()

export class FormaError extends Error {
    constructor(code, message, details = {}) {
        super(message)
        this.name = "FormaError"
        this.code = code
        Object.assign(this, details)
    }
}

/** Matrix from position [x,y,z], rotation (yaw number or Euler [x,y,z] in radians) and scale (number or [x,y,z]). */
export function composeMatrix(position = [0, 0, 0], options = {}, target = new T.Matrix4()) {
    const r = options.rotation ?? 0
    const s = options.scale ?? 1
    if (typeof r === "number") tmpEuler.set(0, r, 0)
    else tmpEuler.set(r[0] ?? 0, r[1] ?? 0, r[2] ?? 0)
    if (typeof s === "number") tmpScale.set(s, s, s)
    else tmpScale.set(s[0] ?? 1, s[1] ?? 1, s[2] ?? 1)
    return target.compose(tmpPos.fromArray(position), tmpQuat.setFromEuler(tmpEuler), tmpScale)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-/

/**
 * Create the helper.
 *   scene     THREE.Object3D that receives forma.root
 *   manifest  URL of forma.json (or track-<name>.json) or the parsed manifest object
 *   options   baseUrl      folder of the package when manifest is an object (default: the manifest URL's folder)
 *             lod          { near, far, cutoff } in metres, overrides the manifest
 *             frustum      skip instances outside the camera frustum (default true)
 *             fade         metres before cutoff over which instances shrink instead of popping (default 0)
 *             track        active track for prop keys (default: the only track of a single-track pack)
 *             retries      extra attempts per GLB (default 2); retryDelay first delay in ms (default 250)
 *             onProgress   ({ loaded, failed, total, url }) after every file
 *             onError      (FormaError) when a file failed for good
 *             load(url)    custom loader returning a THREE.Mesh (default GLTFLoader)
 */
export async function createForma(scene, manifest, options = {}) {
    const fetcher = options.fetch ?? globalThis.fetch
    let baseUrl = options.baseUrl ?? ""
    if (baseUrl && !baseUrl.endsWith("/")) baseUrl += "/"
    if (typeof manifest === "string") {
        baseUrl ||= manifest.slice(0, manifest.lastIndexOf("/") + 1)
        let res
        try {
            res = await fetcher(manifest)
        } catch (e) {
            throw new FormaError("MANIFEST_FAILED", "Forma manifest " + manifest + ": " + e.message, { url: manifest })
        }
        if (!res.ok) throw new FormaError("MANIFEST_FAILED", "Forma manifest " + manifest + ": HTTP " + res.status, { url: manifest })
        manifest = await res.json()
    }
    if (manifest?.format !== "forma.runtime") throw new FormaError("MANIFEST_FAILED", "Not a Forma runtime manifest")
    const lod = { ...manifest.lod, ...options.lod }
    const frustum = options.frustum ?? true
    const fade = options.fade ?? 0
    const retries = options.retries ?? 2
    const retryDelay = options.retryDelay ?? 250
    const trackIds = Object.keys(manifest.tracks ?? {})
    let activeTrack = options.track ?? (trackIds.length === 1 ? trackIds[0] : undefined)
    const gltf = options.load ? null : new GLTFLoader()
    const loadMesh =
        options.load ??
        (async (url) => {
            let g
            if (options.fetch) {
                const response = await fetcher(url)
                if (!response.ok) throw Error("HTTP " + response.status + " for " + url)
                g = await gltf.parseAsync(await response.arrayBuffer(), url.slice(0, url.lastIndexOf("/") + 1))
            } else g = await gltf.loadAsync(url)
            let mesh
            g.scene.traverse((o) => (mesh ??= o.isMesh ? o : undefined))
            if (!mesh) throw new Error("No mesh in " + url)
            return mesh
        })

    const root = new T.Group()
    root.name = "forma"
    scene.add(root)
    /** url -> { promise, state: loading|loaded|failed, mesh?, error? }. Identical files load once. */
    const files = new Map()
    /** asset key -> { key, meshes, matrices, owners, batch, loading, error } */
    const groups = new Map()
    let disposed = false

    const progress = () => {
        let loaded = 0,
            failed = 0
        for (const f of files.values()) f.state === "loaded" ? loaded++ : f.state === "failed" && failed++
        return { loaded, failed, total: files.size }
    }
    const freeMesh = (m) => {
        m.geometry?.dispose()
        for (const mat of [m.material].flat()) mat?.dispose()
    }
    function file(url) {
        let f = files.get(url)
        if (f && f.state !== "failed") return f
        f = { state: "loading" }
        files.set(url, f)
        f.promise = (async () => {
            for (let attempt = 0; ; attempt++) {
                try {
                    const mesh = await loadMesh(url)
                    // Arrived after dispose(): free it right away instead of leaking GPU memory.
                    if (disposed) {
                        freeMesh(mesh)
                        throw new FormaError("DISPOSED", "Forma runtime was disposed")
                    }
                    f.state = "loaded"
                    f.mesh = mesh
                    options.onProgress?.({ ...progress(), url })
                    return mesh
                } catch (e) {
                    if (disposed || attempt >= retries) {
                        f.state = "failed"
                        f.error =
                            e instanceof FormaError ? e : new FormaError("LOAD_FAILED", "Could not load " + url + ": " + (e?.message ?? e), { url, cause: e })
                        if (!disposed) {
                            options.onProgress?.({ ...progress(), url })
                            options.onError?.(f.error)
                        }
                        throw f.error
                    }
                    await wait(retryDelay * 2 ** attempt)
                }
            }
        })()
        f.promise.catch(() => {}) // reported through ready promises, onError and failed()
        return f
    }

    function names() {
        return [
            ...new Set([...Object.keys(manifest.names).filter((n) => !UUID.test(n)), ...Object.keys(manifest.clusters), ...Object.keys(propsOf(activeTrack))]),
        ]
    }
    function propsOf(track) {
        return (track && manifest.tracks?.[track]?.props) || manifest.props || {}
    }
    /** Prop of the given or active track; a key that exists in exactly one track also resolves without a track. */
    function prop(name, track) {
        const own = propsOf(track ?? activeTrack)[name]
        if (own) return own
        if (track) return undefined
        const hits = Object.values(manifest.tracks ?? {}).filter((t) => t.props?.[name])
        return hits.length === 1 ? hits[0].props[name] : undefined
    }
    function unknown(name) {
        return new FormaError("UNKNOWN_NAME", 'Unknown Forma asset "' + name + '". Known: ' + names().slice(0, 40).join(", "), { name })
    }
    function keyOf(name) {
        const key = manifest.names[name] ?? (manifest.assets[name] ? name : undefined)
        if (!key) throw unknown(name)
        return key
    }
    /** Asset keys a name needs (clusters and props expand to their members). */
    function keysOf(name, track) {
        const p = prop(name, track)
        if (p) return p.cluster ? keysOf(p.cluster) : [p.asset]
        const c = manifest.clusters[name]
        if (c) return [...new Set(c.members.map((m) => m.asset))]
        return [keyOf(name)]
    }
    /** Asset group; a failed group is loaded again only on an explicit preload, preloadTrack or retry (reload=true). */
    function group(key, reload = false) {
        let g = groups.get(key)
        if (g && (!g.error || !reload)) return g
        const entry = manifest.assets[key]
        if (!entry) throw unknown(key)
        g ??= { key, meshes: null, matrices: [], owners: [], batch: null, loading: null, error: null }
        g.error = null
        g.loading = Promise.all(entry.lods.map((f) => file(baseUrl + f).promise)).then(
            (meshes) => {
                if (disposed || groups.get(key) !== g) return
                // runtime.js picks batches[0..2] by distance; fewer exported LODs repeat the last one.
                g.meshes = [0, 1, 2].map((i) => meshes[Math.min(i, meshes.length - 1)])
                rebuild(g)
            },
            (e) => {
                g.error = e
                throw e
            }
        )
        g.loading.catch(() => {})
        groups.set(key, g)
        for (const h of g.owners) h.ready = g.loading
        return g
    }
    function rebuild(g) {
        if (!g.meshes) return
        if (g.batch) g.batch.dispose()
        g.batch = batchLevels(g.meshes, g.matrices, lod.near, lod.far, lod.cutoff, { frustum, fade, capacity: Math.max(16, g.matrices.length * 2) })
        g.batch.root.name = manifest.assets[g.key].name
        root.add(g.batch.root)
    }
    function place(key, matrix, name) {
        const g = group(key)
        const handle = { name, key, matrix, index: g.matrices.length, ready: g.loading, removed: false }
        g.matrices.push(matrix)
        g.owners.push(handle)
        if (g.batch && g.matrices.length > g.batch.capacity) rebuild(g)
        return handle
    }
    function spawnCluster(name, id, matrix) {
        const cluster = manifest.clusters[id]
        const children = cluster.members.map((m) => {
            const local = composeMatrix(m.position, { rotation: m.rotation, scale: m.scale })
            const h = place(m.asset, new T.Matrix4().multiplyMatrices(matrix, local), m.asset)
            h.local = local
            return h
        })
        return { name, cluster: id, matrix, children, ready: Promise.all(children.map((c) => c.ready)).then(() => undefined), removed: false }
    }
    async function settle(keys, onProgress) {
        const gs = keys.map((k) => group(k, true))
        const results = await Promise.allSettled(gs.map((g) => g.loading))
        const failed = results.map((r, i) => (r.status === "rejected" ? { key: gs[i].key, error: r.reason } : null)).filter(Boolean)
        onProgress?.(progress())
        if (failed.length)
            throw new FormaError("LOAD_FAILED", failed.length + " Forma asset(s) failed to load: " + failed.map((f) => f.key).join(", "), { failed })
    }

    const forma = {
        root,
        manifest,
        /** Resolves when everything spawned or preloaded so far has loaded; rejects if something failed. */
        get ready() {
            return Promise.all([...groups.values()].map((g) => g.loading)).then(() => undefined)
        },
        /** Active track for prop keys (set by preloadTrack or options.track). */
        get track() {
            return activeTrack
        },
        /** Accepted spawn names: prop keys of the active track, aliases, preset kinds, cluster IDs (UUID forms work too). */
        names,
        /** Tracks of a track pack. */
        tracks() {
            return trackIds
        },
        /** Prop keys of a track (default: the active track) with their classes, e.g. to decide collision handling. */
        props(track = activeTrack) {
            return Object.entries(propsOf(track)).map(([key, p]) => ({ key, classes: p.classes ?? [], cluster: !!p.cluster }))
        },
        /** True when spawn(name) would find the name (in the given or active track for prop keys). */
        has(name, track) {
            return !!(prop(name, track) || manifest.clusters[name] || manifest.names[name] || manifest.assets[name])
        },
        /** Load assets before they are needed. Throws UNKNOWN_NAME at once, rejects with LOAD_FAILED after retries. */
        async preload(list, opts = {}) {
            if (disposed) throw new FormaError("DISPOSED", "Forma runtime was disposed")
            const keys = [...new Set([list].flat().flatMap((n) => keysOf(n, opts.track)))]
            await settle(keys, opts.onProgress)
        },
        /** Load every asset of a track pack's track and make it the active track for prop keys. */
        async preloadTrack(track, opts = {}) {
            if (disposed) throw new FormaError("DISPOSED", "Forma runtime was disposed")
            const t = manifest.tracks?.[track]
            if (!t) throw new FormaError("UNKNOWN_TRACK", 'Unknown track "' + track + '". Tracks: ' + trackIds.join(", "), { track })
            activeTrack = track
            await settle(t.assets, opts.onProgress)
        },
        /** Retry every failed file and the assets that need it. */
        async retry() {
            await settle([...groups.values()].filter((g) => g.error).map((g) => g.key))
        },
        /** Assets whose files failed for good: [{ key, error }]. */
        failed() {
            return [...groups.values()].filter((g) => g.error).map((g) => ({ key: g.key, name: manifest.assets[g.key]?.name, error: g.error }))
        },
        /**
         * Place a prop key, asset or cluster. position [x,y,z]; options.rotation yaw or [x,y,z] radians; options.scale
         * number or [x,y,z]; options.track for prop keys of another track. Returns a handle for remove() and move().
         * Cluster handles carry children.
         */
        spawn(name, position = [0, 0, 0], opts = {}) {
            if (disposed) throw new FormaError("DISPOSED", "Forma runtime was disposed")
            const matrix = composeMatrix(position, opts)
            const p = prop(name, opts.track)
            if (p) {
                const world = p.transform
                    ? matrix.clone().multiply(composeMatrix(p.transform.position, { rotation: p.transform.rotation, scale: p.transform.scale }))
                    : matrix
                const h = p.cluster ? spawnCluster(name, p.cluster, world) : place(p.asset, world, name)
                return Object.assign(h, { prop: name, base: matrix, offset: p.transform })
            }
            if (manifest.clusters[name]) return spawnCluster(name, name, matrix)
            return place(keyOf(name), matrix, name)
        },
        /** Move an instance or cluster to a new transform (same arguments as spawn). */
        move(handle, position, opts = {}) {
            if (handle.removed) return
            if (handle.offset) {
                composeMatrix(position, opts, handle.base)
                handle.matrix
                    .copy(handle.base)
                    .multiply(composeMatrix(handle.offset.position, { rotation: handle.offset.rotation, scale: handle.offset.scale }))
            } else composeMatrix(position, opts, handle.matrix)
            for (const c of handle.children ?? []) c.matrix.multiplyMatrices(handle.matrix, c.local)
        },
        /** Remove an instance or a whole cluster. */
        remove(handle) {
            if (!handle || handle.removed) return
            handle.removed = true
            if (handle.children) return handle.children.forEach((c) => forma.remove(c))
            const g = groups.get(handle.key)
            if (!g) return
            const last = g.matrices.length - 1
            const moved = g.owners[last]
            g.matrices[handle.index] = g.matrices[last]
            g.owners[handle.index] = moved
            moved.index = handle.index
            g.matrices.pop()
            g.owners.pop()
        },
        /** Remove every instance. Loaded geometry stays cached; release() frees it. */
        clear() {
            for (const g of groups.values()) {
                for (const h of g.owners) h.removed = true
                g.matrices.length = 0
                g.owners.length = 0
            }
        },
        /** Free GPU memory of assets without instances (e.g. after a track switch). Returns how many were released. */
        release() {
            let n = 0
            for (const [key, g] of [...groups]) {
                if (g.matrices.length) continue
                g.batch?.dispose()
                groups.delete(key)
                for (const f of manifest.assets[key]?.lods ?? []) {
                    const url = baseUrl + f
                    const entry = files.get(url)
                    if (entry?.mesh) freeMesh(entry.mesh)
                    files.delete(url)
                }
                n++
            }
            return n
        },
        /** Call once per frame before rendering: LOD selection, distance cutoff and frustum culling. */
        update(camera) {
            for (const g of groups.values()) g.batch?.update(camera)
        },
        /** Counts for debugging and budgets. */
        stats() {
            let instances = 0,
                drawCalls = 0,
                visible = 0
            for (const g of groups.values()) {
                instances += g.matrices.length
                for (const b of g.batch?.batches ?? [])
                    if (b.count > 0) {
                        drawCalls++
                        visible += b.count
                    }
            }
            const p = progress()
            return { assets: groups.size, files: files.size, loaded: p.loaded, failed: p.failed, instances, visible, drawCalls }
        },
        /** Free all GPU resources and detach forma.root. The helper cannot be used afterwards. */
        dispose() {
            if (disposed) return
            disposed = true
            for (const g of groups.values()) g.batch?.dispose()
            groups.clear()
            for (const f of files.values()) if (f.mesh) freeMesh(f.mesh)
            files.clear()
            root.removeFromParent()
        },
    }
    return forma
}
