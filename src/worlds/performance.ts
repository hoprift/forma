/**
 * Performance analysis of a world export (Forma 1.3, op world_performance).
 *
 * estimate: from the batch plan and library metrics, without building geometry (fast, exact node structure of
 *           world.glb; props.glb counted per asset revision, triangles from the asset's LOD0).
 * measured: parsed from the GLB files of a real export in memory (draw calls = mesh primitives, triangles from the
 *           accessors x instance counts, buffer and texture bytes). Not a GPU frame capture: shadow passes, culling and
 *           the driver are outside both numbers.
 */
import type { World } from "./schema"
import type { Compiled } from "./kit"
import { solidTriangles } from "./kit"
import type { BatchPlan } from "./batch"
import { planBatches, BATCH_DEFAULTS } from "./batch"
import { meshTriangles } from "./meshdata"
import { TransformResolver } from "./transform"

export type Offender = { kind: "blocks" | "instanced" | "merged" | "mesh" | "prop"; name: string; drawCalls: number; triangles: number; instances?: number }
export type Suggestion = { code: string; message: string; saves?: { drawCalls?: number; triangles?: number; mb?: number } }
export type PerfNumbers = { drawCalls: number; triangles: number; materials: number; instancedBatches: number; instances: number; textures: number; textureMB: number; gpuMB: number }
export type PerfReport = {
    estimate: PerfNumbers & { world: number; props: number; shadowCasters: number }
    measured?: PerfNumbers & { files: Record<string, { drawCalls: number; triangles: number; kB: number }> }
    budget: { drawCalls: number; triangles: number }
    top: Offender[]
    suggestions: Suggestion[]
    plan: BatchPlan["stats"] & { mode: BatchPlan["mode"]; dynamic: number }
}
export type LibInfo = { propTriangles: (p: World["props"][number]) => number | undefined; nameOf?: (asset: string) => string | undefined; textureBytes?: (p: World["props"][number]) => number | undefined; textureInfo?: (id: string) => { width: number; height: number } | undefined }

const MB = 1024 * 1024
const r1 = (n: number) => Math.round(n * 10) / 10

export function analyzePerformance(w: World, c: Compiled, lib: LibInfo, plan: BatchPlan = planBatches(w, c)): PerfReport {
    const top: Offender[] = []
    // ---------- world.glb: blocks ----------
    const bucketTris = new Map<string, { tris: number; parts: Set<string>; mat: string; verts: number; colours: Set<string | undefined> }>()
    c.solids.forEach((s, i) => {
        const part = plan.solidPart[i]
        const key = part.startsWith("block:") ? part : "L" + s.level + "_" + s.mat
        let b = bucketTris.get(key)
        if (!b) bucketTris.set(key, (b = { tris: 0, parts: new Set(), mat: s.mat, verts: 0, colours: new Set() }))
        const t = solidTriangles(s)
        b.tris += t
        b.verts += t * 3
        b.parts.add(part)
        b.colours.add(s.color)
    })
    let blockTris = 0,
        gpu = 0
    for (const [name, b] of bucketTris) {
        blockTris += b.tris
        gpu += b.verts * (24 + (b.colours.size > 1 ? 12 : 0))
        top.push({ kind: "blocks", name, drawCalls: b.parts.size, triangles: b.tris })
    }
    // ---------- world.glb: editable meshes ----------
    const byId = new Map(w.meshes.map((m) => [m.id, m]))
    let meshTris = 0
    for (const b of plan.meshes) {
        if (b.kind === "single") {
            const m = byId.get(b.id)!
            meshTris += b.tris
            gpu += m.data.positions.length * 0.75 * 2 + (m.data.colors?.length ?? 0) * 0.75 * 4 + (m.data.index?.length ?? 0) * 0.75
            top.push({ kind: "mesh", name: b.id, drawCalls: 1, triangles: b.tris })
        } else {
            meshTris += b.tris
            const first = byId.get(b.ids[0])!
            const one = first.data.positions.length * 0.75 * 2
            gpu += b.kind === "instanced" ? one + b.ids.length * (64 + 12) : (b.tris / meshTriangles(first.data)) * one * 1.5
            top.push({ kind: b.kind, name: b.name, drawCalls: 1, triangles: b.tris, instances: b.kind === "instanced" ? b.ids.length : undefined })
        }
    }
    // ---------- props.glb: one instanced mesh per asset revision, handedness and shadow flags ----------
    const tr = new TransformResolver(w.groups)
    const groups = new Map<string, { asset: string; n: number; tris: number; one: number; tex: number }>()
    for (const p of w.props) {
        if (!p.ref) continue
        const mirrored = tr.world(p).determinant() < 0
        const key = p.ref.asset + "@" + (p.ref.revision ?? p.ref.mode) + (mirrored ? "|m" : "") + (p.shadow?.cast === false ? "|nc" : "") + (p.shadow?.receive === false ? "|nr" : "")
        let g = groups.get(key)
        const t = lib.propTriangles(p) ?? 0
        if (!g) groups.set(key, (g = { asset: (lib.nameOf?.(p.ref.asset) ?? p.ref.asset.slice(0, 8)) + "@" + (p.ref.revision ?? p.ref.mode), n: 0, tris: 0, one: t, tex: lib.textureBytes?.(p) ?? 0 }))
        g.n++
        g.tris += t
    }
    let propTris = 0,
        texBytes = 0
    const assetTex = new Set<string>()
    for (const [key, g] of groups) {
        propTris += g.tris
        gpu += g.one * 3 * 32 + g.n * 64
        const asset = key.split("|")[0]
        if (!assetTex.has(asset)) {
            assetTex.add(asset)
            texBytes += g.tex
        }
        top.push({ kind: "prop", name: g.asset + (key.includes("|m") ? " mirrored" : ""), drawCalls: 1, triangles: g.tris, instances: g.n })
    }
    // Texture assets of textured material slots: decoded RGBA with mipmaps (≈ 4 B/px x 1.33), each ID once.
    const texIds = new Set(Object.values(w.materials).flatMap((m) => (m.texture ? [m.texture.id] : [])))
    for (const id of texIds) {
        const t = lib.textureInfo?.(id)
        if (t) texBytes += t.width * t.height * 4 * 1.33
    }
    const worldTextures = texIds.size
    gpu += texBytes
    const worldDraws = plan.drawCalls
    const propDraws = groups.size
    const materialNames = new Set([...c.solids.map((s) => s.mat), ...w.meshes.map((m) => m.material)])
    const estimate = {
        drawCalls: worldDraws + propDraws,
        world: worldDraws,
        props: propDraws,
        triangles: blockTris + meshTris + propTris,
        materials: materialNames.size + assetTex.size,
        instancedBatches: plan.stats.instancedBatches + propDraws,
        instances: plan.stats.instances + [...groups.values()].reduce((s, g) => s + g.n, 0),
        textures: worldTextures + [...groups.values()].filter((g) => g.tex > 0).length,
        textureMB: r1(texBytes / MB),
        gpuMB: r1(gpu / MB),
        shadowCasters: worldDraws - plan.meshes.filter((b) => (b.kind === "single" ? byId.get(b.id)!.shadow?.cast === false : !b.cast)).length + [...groups.keys()].filter((k) => !k.includes("|nc")).length,
    }
    top.sort((a, b) => b.triangles - a.triangles || b.drawCalls - a.drawCalls)
    return {
        estimate,
        budget: { drawCalls: w.settings.budget.drawCalls, triangles: w.settings.budget.triangles },
        top,
        suggestions: suggest(w, c, plan, estimate, top),
        plan: { mode: plan.mode, ...plan.stats, dynamic: plan.dynamic.blocks.length + plan.dynamic.meshes.length },
    }
}

function suggest(w: World, c: Compiled, plan: BatchPlan, est: PerfReport["estimate"], top: Offender[]): Suggestion[] {
    const out: Suggestion[] = []
    const auto = plan.mode === "off" ? planBatches(w, c, { batching: "auto" }) : plan
    if (plan.mode === "off" && auto.drawCalls < plan.drawCalls) out.push({ code: "BATCHING_OFF", message: "settings.export.batching is off: automatic batching would export " + auto.drawCalls + " instead of " + plan.drawCalls + " world draw calls", saves: { drawCalls: plan.drawCalls - auto.drawCalls } })
    if (est.drawCalls > w.settings.budget.drawCalls) out.push({ code: "OVER_BUDGET_DRAWCALLS", message: est.drawCalls + " draw calls exceed the budget of " + w.settings.budget.drawCalls })
    if (est.triangles > w.settings.budget.triangles) out.push({ code: "OVER_BUDGET_TRIANGLES", message: est.triangles + " triangles exceed the budget of " + w.settings.budget.triangles })
    // Materials that differ only slightly (roughness/metalness ≤ 0.05, same opacity) split buckets for nothing.
    const used = new Set([...c.solids.map((s) => s.mat), ...w.meshes.map((m) => m.material)])
    const mats = [...used].map((n) => ({ n, m: w.materials[n] })).filter((x) => x.m)
    const seen = new Set<string>()
    for (const a of mats) {
        if (seen.has(a.n)) continue
        const similar = mats.filter((b) => !seen.has(b.n) && b.m.opacity === a.m.opacity && Math.abs(b.m.roughness - a.m.roughness) <= 0.05 && Math.abs(b.m.metalness - a.m.metalness) <= 0.05 && b.m.color === a.m.color && !!b.m.unlit === !!a.m.unlit && b.m.side === a.m.side && b.m.fog === a.m.fog && !(b.m as { texture?: unknown }).texture && !(a.m as { texture?: unknown }).texture)
        if (similar.length < 2) continue
        similar.forEach((b) => seen.add(b.n))
        const names = similar.map((b) => b.n)
        const levels = new Set(c.solids.map((s) => s.level)).size || 1
        out.push({ code: "SIMILAR_MATERIALS", message: "Materials " + names.join(", ") + " differ by at most 0.05 roughness/metalness: one slot would merge their buckets", saves: { drawCalls: (names.length - 1) * levels } })
    }
    // Repeated meshes just under the instancing threshold.
    const instanceMin = w.settings.export?.instanceMin ?? BATCH_DEFAULTS.instanceMin
    const counts = new Map<string, number>()
    for (const m of w.meshes) counts.set(m.data.positions, (counts.get(m.data.positions) ?? 0) + 1)
    const near = [...counts.values()].filter((n) => n >= 2 && n < instanceMin)
    if (near.length >= 3) out.push({ code: "NEAR_INSTANCING", message: near.length + " geometries repeat 2-" + (instanceMin - 1) + " times; settings.export.instanceMin " + Math.max(2, Math.min(...near)) + " would instance them" })
    const singles = plan.meshes.filter((b) => b.kind === "single" && !plan.dynamic.meshes.includes(b.id))
    const drafts = w.meshes.filter((m) => m.draft).length
    if (drafts > 0) out.push({ code: "DRAFT_MESHES", message: drafts + " draft meshes (imported raw geometry): replace with blocks or approved library assets per the quality standard; they also cannot use LODs" })
    if (singles.length > 20) out.push({ code: "UNBATCHED_MESHES", message: singles.length + " static meshes export on their own (unique geometry or material)", saves: { drawCalls: singles.length - 1 } })
    const dynamic = plan.dynamic.blocks.length + plan.dynamic.meshes.length
    if (dynamic > 20) out.push({ code: "MANY_DYNAMIC", message: dynamic + " dynamic elements each cost a draw call; check dynamic flags and marker data.block / data.mesh", saves: { drawCalls: dynamic } })
    const total = Math.max(1, est.triangles)
    for (const o of top.filter((o) => o.kind === "prop" && o.triangles / total > 0.3)) out.push({ code: "HEAVY_PROP", message: o.name + ": " + o.instances + " instances hold " + Math.round((100 * o.triangles) / total) + " % of all triangles; use a lighter revision or LOD1 for distant copies", saves: { triangles: Math.round(o.triangles / 2) } })
    for (const o of top.filter((o) => o.drawCalls === 1 && o.kind !== "prop" && o.triangles > 4 * (w.settings.export?.chunkTriangles ?? BATCH_DEFAULTS.chunkTriangles))) out.push({ code: "LARGE_NODE", message: o.name + " has " + o.triangles + " triangles in one draw call that culling cannot split (one element or a dense cluster)" })
    const transparent = [...used].filter((n) => (w.materials[n]?.opacity ?? 1) < 1)
    if (transparent.length) out.push({ code: "TRANSPARENT", message: "Transparent materials " + transparent.join(", ") + " are sorted per frame and drawn without depth write" })
    if (est.textureMB > 64) out.push({ code: "TEXTURE_MEMORY", message: est.textureMB + " MB of textures (estimate): reduce texture sizes or share textures between assets" })
    return out
}

type Gltf = { meshes?: { primitives: { attributes: Record<string, number>; indices?: number; material?: number }[] }[]; nodes?: { mesh?: number; extensions?: { EXT_mesh_gpu_instancing?: { attributes: Record<string, number> } } }[]; accessors?: { count: number }[]; materials?: unknown[]; textures?: unknown[]; images?: { bufferView?: number }[]; bufferViews?: { byteLength: number }[] }
/** Counts from the glTF JSON of exported GLB files (the "measured" numbers of world_performance). */
export function measureGlbs(files: { name: string; data: Uint8Array }[]): NonNullable<PerfReport["measured"]> {
    const out: NonNullable<PerfReport["measured"]> = { drawCalls: 0, triangles: 0, materials: 0, instancedBatches: 0, instances: 0, textures: 0, textureMB: 0, gpuMB: 0, files: {} }
    let gpu = 0,
        tex = 0
    for (const f of files) {
        if (!f.name.endsWith(".glb")) continue
        const b = f.data
        const jsonLength = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(12, true)
        const j = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + jsonLength))) as Gltf
        const binBytes = b.length - 20 - jsonLength - 8
        let dc = 0,
            tris = 0
        for (const n of j.nodes ?? []) {
            if (n.mesh === undefined) continue
            const inst = n.extensions?.EXT_mesh_gpu_instancing
            const count = inst ? j.accessors![Object.values(inst.attributes)[0]].count : 1
            if (inst) {
                out.instancedBatches++
                out.instances += count
            }
            for (const p of j.meshes![n.mesh].primitives) {
                dc++
                const verts = p.indices !== undefined ? j.accessors![p.indices].count : j.accessors![p.attributes.POSITION].count
                tris += (verts / 3) * count
            }
        }
        let imageBytes = 0
        for (const im of j.images ?? []) if (im.bufferView !== undefined) imageBytes += j.bufferViews![im.bufferView].byteLength
        out.textures += j.images?.length ?? 0
        out.materials += j.materials?.length ?? 0
        // Decoded textures: about 4 bytes per pixel x 1.33 mipmaps; compressed images expand ~6x on average (PNG).
        tex += imageBytes * 6
        gpu += binBytes - imageBytes
        out.drawCalls += dc
        out.triangles += Math.round(tris)
        out.files[f.name] = { drawCalls: dc, triangles: Math.round(tris), kB: Math.round(b.length / 1024) }
    }
    out.textureMB = r1(tex / MB)
    out.gpuMB = r1((gpu + tex) / MB)
    return out
}
