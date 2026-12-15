// Forma runtime helper for Three.js games. Ships in every runtime package (see runtime_export) next to runtime.js
// and forma.json. Needs only three; it never talks to the Forma editor.
//
//   import { createForma } from "./forma-runtime.js"
//   const forma = await createForma(scene, "./props/forma.json")
//   const bench = forma.spawn("bench", [4, 0, 2], { rotation: Math.PI / 2 })
//   const corner = forma.spawn("plaza-corner", [0, 0, -10])         // cluster, same call
//   renderer.setAnimationLoop(() => { forma.update(camera); renderer.render(scene, camera) })
//   forma.remove(bench)
//   forma.dispose()                                                   // when the level unloads
//
// Names: alias ("sole-scooter"), asset UUID, "UUID@revision", preset kind ("bench") or cluster ID.
// Every asset revision is loaded once (three LOD meshes) and drawn with one InstancedMesh per LOD (batchLevels),
// however many copies are spawned. Instances appear as soon as their geometry has loaded; await forma.ready (or
// handle.ready) to wait for that.
import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { batchLevels } from "./runtime.js"

const tmpPos = new T.Vector3(),
    tmpQuat = new T.Quaternion(),
    tmpScale = new T.Vector3(),
    tmpEuler = new T.Euler()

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

/**
 * Create the helper.
 *   scene     THREE.Object3D that receives forma.root
 *   manifest  URL of forma.json or the parsed manifest object
 *   options   baseUrl      folder of the package when manifest is an object (default: the manifest URL's folder)
 *             lod          { near, far, cutoff } in metres, overrides the manifest
 *             frustum      skip instances outside the camera frustum (default true)
 *             fade         metres before cutoff over which instances shrink instead of popping (default 0)
 *             load(url)    custom loader returning a THREE.Mesh (default GLTFLoader)
 */
export async function createForma(scene, manifest, options = {}) {
    let baseUrl = options.baseUrl ?? ""
    if (baseUrl && !baseUrl.endsWith("/")) baseUrl += "/"
    if (typeof manifest === "string") {
        baseUrl ||= manifest.slice(0, manifest.lastIndexOf("/") + 1)
        const res = await fetch(manifest)
        if (!res.ok) throw new Error("Forma manifest " + manifest + ": HTTP " + res.status)
        manifest = await res.json()
    }
    if (manifest?.format !== "forma.runtime") throw new Error("Not a Forma runtime manifest")
    const lod = { ...manifest.lod, ...options.lod }
    const frustum = options.frustum ?? true
    const fade = options.fade ?? 0
    const gltf = options.load ? null : new GLTFLoader()
    const loadMesh =
        options.load ??
        (async (url) => {
            const g = await gltf.loadAsync(url)
            let mesh
            g.scene.traverse((o) => (mesh ??= o.isMesh ? o : undefined))
            if (!mesh) throw new Error("No mesh in " + url)
            return mesh
        })

    const root = new T.Group()
    root.name = "forma"
    scene.add(root)
    /** url -> Promise<Mesh>. Identical files load once, even across assets. */
    const files = new Map()
    /** asset key -> { meshes, matrices, owners, batch, loading } */
    const groups = new Map()
    const pending = new Set()
    let disposed = false

    function keyOf(name) {
        const key = manifest.names[name] ?? (manifest.assets[name] ? name : undefined)
        if (!key) throw new Error('Unknown Forma asset "' + name + '". Known: ' + Object.keys(manifest.names).filter((n) => !/^[0-9a-f-]{36}/.test(n)).join(", "))
        return key
    }
    function group(key) {
        let g = groups.get(key)
        if (g) return g
        const entry = manifest.assets[key]
        g = { key, meshes: null, matrices: [], owners: [], batch: null, loading: null }
        g.loading = Promise.all(
            entry.lods.map((file) => {
                const src = baseUrl + file
                if (!files.has(src)) files.set(src, Promise.resolve().then(() => loadMesh(src)))
                return files.get(src)
            })
        ).then((meshes) => {
            if (disposed) return
            // runtime.js picks batches[0..2] by distance; fewer exported LODs repeat the last one.
            g.meshes = [0, 1, 2].map((i) => meshes[Math.min(i, meshes.length - 1)])
            rebuild(g)
        })
        pending.add(g.loading)
        g.loading.finally(() => pending.delete(g.loading))
        groups.set(key, g)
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

    const forma = {
        root,
        manifest,
        /** Resolves when everything spawned so far has loaded. */
        get ready() {
            return Promise.all([...pending]).then(() => undefined)
        },
        /** Accepted spawn names: aliases, preset kinds, cluster IDs (UUID forms work too). */
        names() {
            return [...new Set([...Object.keys(manifest.names).filter((n) => !/^[0-9a-f-]{36}/.test(n)), ...Object.keys(manifest.clusters)])]
        },
        /**
         * Place an asset or cluster. position [x,y,z]; options.rotation yaw or [x,y,z] radians; options.scale number or [x,y,z].
         * Returns a handle for remove() and move(). Cluster handles carry children.
         */
        spawn(name, position = [0, 0, 0], opts = {}) {
            if (disposed) throw new Error("Forma runtime was disposed")
            const matrix = composeMatrix(position, opts)
            const cluster = manifest.clusters[name]
            if (!cluster) return place(keyOf(name), matrix, name)
            const children = cluster.members.map((m) => {
                const local = composeMatrix(m.position, { rotation: m.rotation, scale: m.scale })
                const h = place(m.asset, new T.Matrix4().multiplyMatrices(matrix, local), m.asset)
                h.local = local
                return h
            })
            return { name, cluster: true, matrix, children, ready: Promise.all(children.map((c) => c.ready)).then(() => undefined), removed: false }
        },
        /** Move an instance or cluster to a new transform (same arguments as spawn). */
        move(handle, position, opts = {}) {
            if (handle.removed) return
            composeMatrix(position, opts, handle.matrix)
            for (const c of handle.children ?? []) c.matrix.multiplyMatrices(handle.matrix, c.local)
        },
        /** Remove an instance or a whole cluster. */
        remove(handle) {
            if (!handle || handle.removed) return
            handle.removed = true
            if (handle.children) return handle.children.forEach((c) => forma.remove(c))
            const g = groups.get(handle.key)
            const last = g.matrices.length - 1
            const moved = g.owners[last]
            g.matrices[handle.index] = g.matrices[last]
            g.owners[handle.index] = moved
            moved.index = handle.index
            g.matrices.pop()
            g.owners.pop()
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
            return { assets: groups.size, files: files.size, instances, visible, drawCalls }
        },
        /** Free all GPU resources and detach forma.root. The helper cannot be used afterwards. */
        dispose() {
            disposed = true
            for (const g of groups.values()) g.batch?.dispose()
            groups.clear()
            for (const p of files.values())
                p.then((m) => {
                    m.geometry.dispose()
                    for (const mat of [m.material].flat()) mat.dispose()
                }).catch(() => {})
            files.clear()
            root.removeFromParent()
        },
    }
    return forma
}
