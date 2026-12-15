/**
 * Scene export. Works in the browser and in Node (agent ops):
 *   sceneJson   editable scene file
 *   sceneGlb    whole scene as one GLB, one InstancedMesh per asset (EXT_mesh_gpu_instancing, geometry stored once)
 *   sceneZip    Three.js runtime package: scene.json, manifest.json, assets/<key>/lod0..2.glb, instances.json,
 *               cameras.json, runtime.js, scene-runtime.js, preview.png
 * runtime.js is passed in as text (browser: import "../../runtime.js?raw", Node: fs.readFileSync) so this module stays
 * free of bundler-specific imports.
 */
import * as T from "three"
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js"
import { zipSync, strToU8 } from "three/addons/libs/fflate.module.js"
import type { Entry } from "../../catalog"
import { optimized } from "../../quality"
import { glb } from "../../glb"
import { allInstances, type BoundsOf } from "./placement"
import { refString, type Scene } from "./schema"
import { resolveAll, assetMetrics, type Approvals, type ResolvedAsset } from "./validate"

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
export const sceneJson = (scene: Scene) => JSON.stringify(scene, null, 2)

type OkAsset = Extract<ResolvedAsset, { ok: true }>
export type ExportGroup = { key: string; file: string; resolved: OkAsset; matrices: T.Matrix4[]; ids: string[] }
export type ExportPlan = { groups: ExportGroup[]; skipped: { id: string; message: string }[]; instances: number }

const safe = (key: string) => key.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 80)
/** Resolve all visible instances (regular + generated) into per-asset matrix lists. */
export async function exportPlan(scene: Scene, entries: Entry[], approved: Approvals): Promise<ExportPlan> {
    const refs = [...scene.instances.map((i) => i.ref), ...scene.paths.flatMap((p) => p.assets.map((a) => a.ref)), ...scene.scatters.flatMap((s) => s.assets.map((a) => a.ref))]
    const resolved = resolveAll(refs, entries, approved)
    const metrics = new Map<string, Awaited<ReturnType<typeof assetMetrics>>>()
    for (const r of resolved.values()) if (r.ok && !metrics.has(r.key)) metrics.set(r.key, await assetMetrics(r.key, r.asset))
    const boundsOf: BoundsOf = (ref) => {
        const r = resolved.get(refString(ref))
        return r?.ok ? metrics.get(r.key)?.bounds : undefined
    }
    const layerVisible = new Map(scene.layers.map((l) => [l.id, l.visible]))
    const hiddenGroups = new Set(scene.groups.filter((g) => g.visible === false).map((g) => g.id))
    const groups = new Map<string, ExportGroup>()
    const skipped: ExportPlan["skipped"] = []
    let instances = 0
    for (const inst of allInstances(scene, { boundsOf })) {
        if (inst.hidden || layerVisible.get(inst.layer) === false || (inst.group && hiddenGroups.has(inst.group))) continue
        const r = resolved.get(refString(inst.ref))!
        if (!r.ok) {
            skipped.push({ id: inst.id, message: r.message })
            continue
        }
        let g = groups.get(r.key)
        if (!g) groups.set(r.key, (g = { key: r.key, file: safe(r.key), resolved: r, matrices: [], ids: [] }))
        g.matrices.push(new T.Matrix4().compose(new T.Vector3(...inst.position), new T.Quaternion().setFromEuler(new T.Euler(...inst.rotation)), new T.Vector3(...inst.scale)))
        g.ids.push(inst.id)
        instances++
    }
    return { groups: [...groups.values()], skipped, instances }
}

/** Whole scene as GLB. Identical geometry is stored once per asset; instances use EXT_mesh_gpu_instancing. */
export async function sceneGlb(scene: Scene, entries: Entry[], approved: Approvals, plan?: ExportPlan): Promise<ArrayBuffer> {
    ensureFileReader()
    const p = plan ?? (await exportPlan(scene, entries, approved))
    const root = new T.Group()
    root.name = scene.name
    const meshes: T.Mesh[] = []
    try {
        for (const g of p.groups) {
            const m = await optimized(g.resolved.asset, 0)
            meshes.push(m)
            const inst = new T.InstancedMesh(m.geometry, m.material, g.matrices.length)
            g.matrices.forEach((mat, i) => inst.setMatrixAt(i, mat))
            inst.name = g.resolved.asset.name + " [" + g.key + "]"
            inst.userData = { asset: g.key, instances: g.ids.length }
            root.add(inst)
        }
        for (const c of scene.cameras) {
            const cam = c.type === "orthographic" ? new T.OrthographicCamera(-10, 10, 10, -10, 0.1, 4000) : new T.PerspectiveCamera(c.fov, 16 / 9, 0.1, 4000)
            cam.name = c.name
            cam.position.set(...c.position)
            cam.lookAt(new T.Vector3(...c.target))
            root.add(cam)
        }
        root.userData = { format: scene.format, sceneId: scene.id, revision: scene.revision }
        return (await new GLTFExporter().parseAsync(root, { binary: true })) as ArrayBuffer
    } finally {
        for (const m of meshes) {
            m.geometry.dispose()
            ;(m.material as T.Material).dispose()
        }
    }
}

/** Small loader shipped next to runtime.js in the ZIP. */
export const SCENE_RUNTIME = `// Forma scene loader. Usage:
//   import { loadScene } from "./scene-runtime.js"
//   const s = await loadScene(threeScene, "./")      // folder that contains manifest.json
//   renderer.setAnimationLoop(() => { s.update(camera); renderer.render(threeScene, camera) })
//   s.dispose()
import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { batchLevels } from "./runtime.js"

export async function loadScene(scene, base = "./") {
    const json = (f) => fetch(base + f).then((r) => r.json())
    const [manifest, instances] = await Promise.all([json("manifest.json"), json("instances.json")])
    const loader = new GLTFLoader()
    const [near, far, cutoff] = manifest.lodDistances
    const handles = []
    for (const asset of manifest.assets) {
        const meshes = await Promise.all(asset.lods.map(async (f) => (await loader.loadAsync(base + f)).scene.children[0]))
        const matrices = instances[asset.key].map((a) => new T.Matrix4().fromArray(a))
        const batch = batchLevels(meshes, matrices, near, far, cutoff, { frustum: true, fade: Math.min(20, cutoff * 0.1) })
        for (const b of batch.batches) b.castShadow = b.receiveShadow = true
        scene.add(batch.root)
        handles.push({ batch, meshes })
    }
    return {
        cameras: manifest.cameras,
        update(camera) {
            for (const h of handles) h.batch.update(camera)
        },
        dispose() {
            for (const h of handles) {
                h.batch.dispose()
                for (const m of h.meshes) {
                    m.geometry.dispose()
                    m.material.dispose()
                }
            }
        },
    }
}
`

export type ZipOptions = {
    /** Contents of runtime.js. */
    runtime: string
    /** PNG as data URL or bytes. Omitted if not available (e.g. Node without a browser). */
    preview?: string | Uint8Array
    source?: string
}
const fromDataUrl = (d: string) => {
    const b64 = d.split(",")[1] ?? ""
    if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"))
    const bin = atob(b64)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
}
const round = (m: T.Matrix4) => m.elements.map((v) => +v.toFixed(5))

/** Runtime package. Returns the ZIP bytes and the manifest. */
export async function sceneZip(scene: Scene, entries: Entry[], approved: Approvals, opts: ZipOptions) {
    const plan = await exportPlan(scene, entries, approved)
    const files: Record<string, Uint8Array> = {}
    const assets = []
    for (const g of plan.groups) {
        const lods: string[] = []
        for (const lod of [0, 1, 2]) {
            const name = "assets/" + g.file + "/lod" + lod + ".glb"
            files[name] = new Uint8Array(await glb(g.resolved.asset, lod))
            lods.push(name)
        }
        assets.push({
            key: g.key,
            name: g.resolved.asset.name,
            asset: g.resolved.preset ? undefined : g.resolved.id,
            preset: g.resolved.preset ? g.resolved.id : undefined,
            revision: g.resolved.revision,
            refs: [...new Set([...scene.instances, ...scene.paths.flatMap((p) => p.assets), ...scene.scatters.flatMap((s) => s.assets)].map((x) => refString(x.ref)))].filter(
                (r) => {
                    const parts = r.split("@")[0]
                    return parts === g.resolved.id
                }
            ),
            lods,
            instances: g.matrices.length,
        })
    }
    const manifest = {
        format: "forma.scene-package",
        version: 1,
        scene: { id: scene.id, name: scene.name, revision: scene.revision },
        source: opts.source ?? "Forma Prop Studio",
        exportedAt: new Date().toISOString(),
        lodDistances: scene.render.lodDistances,
        environment: scene.environment,
        assets,
        cameras: scene.cameras,
        instances: plan.instances,
        skipped: plan.skipped,
        files: { scene: "scene.json", instances: "instances.json", cameras: "cameras.json", runtime: "runtime.js", loader: "scene-runtime.js" },
    }
    files["scene.json"] = strToU8(sceneJson(scene))
    files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2))
    files["instances.json"] = strToU8(JSON.stringify(Object.fromEntries(plan.groups.map((g) => [g.key, g.matrices.map(round)]))))
    files["cameras.json"] = strToU8(JSON.stringify({ cameras: scene.cameras, flythrough: scene.flythrough }, null, 2))
    files["runtime.js"] = strToU8(opts.runtime)
    files["scene-runtime.js"] = strToU8(SCENE_RUNTIME)
    if (opts.preview) files["preview.png"] = typeof opts.preview === "string" ? fromDataUrl(opts.preview) : opts.preview
    return { zip: zipSync(files), manifest, files: Object.keys(files) }
}
