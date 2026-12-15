/**
 * Scene checks: references, placement and performance budget. Pure apart from assetMetrics(), which builds geometry
 * (works in Node and in the browser).
 */
import * as T from "three"
import type { Asset, Entry } from "../../catalog"
import { build } from "../../model"
import { level, ready } from "../../quality"
import { resolveRef } from "../agents/refs"
import { budgetFor, classify } from "../core/budgets"
import { allInstances, boxesOverlap, inZone, worldBox, type Box6, type LocalBounds } from "./placement"
import { refString, type AssetRef, type Instance, type Scene } from "./schema"

export type Approvals = (id: string) => number | undefined
export type ResolvedAsset =
    | { ok: true; ref: string; key: string; asset: Asset; revision?: number; preset: boolean; id: string }
    | { ok: false; ref: string; key: string; message: string }

/** Resolve one scene reference. key identifies the concrete geometry (preset kind or id@revision). */
export function resolveSceneRef(ref: AssetRef, entries: Entry[], approved: Approvals): ResolvedAsset {
    const s = refString(ref)
    if (ref.mode === "pinned" && !ref.revision) return { ok: false, ref: s, key: "missing:" + s, message: "Pinned reference to " + ref.asset + " has no revision" }
    try {
        const r = resolveRef(s, entries, approved)
        return { ok: true, ref: s, key: r.preset ? "preset:" + r.id : r.id + "@" + r.revision, asset: r.asset, revision: r.revision, preset: r.preset, id: r.id }
    } catch (e) {
        const known = entries.some((x) => x.id === ref.asset)
        const message = !known
            ? "Missing asset " + ref.asset + " (not in the library)"
            : ref.mode === "approved"
              ? "Asset " + ref.asset + " has no approved revision. Approve one or switch the reference to latest or pinned."
              : ref.mode === "pinned"
                ? "Asset " + ref.asset + " has no revision " + ref.revision + " (pinned)"
                : String((e as Error).message ?? e)
        return { ok: false, ref: s, key: "missing:" + s, message }
    }
}
/** Resolve every distinct reference once. */
export function resolveAll(refs: AssetRef[], entries: Entry[], approved: Approvals) {
    const out = new Map<string, ResolvedAsset>()
    for (const r of refs) {
        const s = refString(r)
        if (!out.has(s)) out.set(s, resolveSceneRef(r, entries, approved))
    }
    return out
}

export type AssetMetrics = { name: string; kind: string; triangles: [number, number, number]; bounds: LocalBounds; bytes: number }
const metricsCache = new Map<string, AssetMetrics>()
/** Geometry facts per resolved asset. Cached by key (revisions and presets are immutable). */
export async function assetMetrics(key: string, asset: Asset): Promise<AssetMetrics> {
    const hit = metricsCache.get(key)
    if (hit) return hit
    await ready
    const base = build(asset)
    const tris = (m: T.Mesh) => m.geometry.attributes.position.count / 3
    const bytes = (m: T.Mesh) => Object.values(m.geometry.attributes).reduce((t, a) => t + (a as T.BufferAttribute).array.byteLength, 0)
    try {
        const l1 = level(base, 1),
            l2 = level(base, 2)
        const b = base.geometry.boundingBox!
        const out: AssetMetrics = {
            name: asset.name,
            kind: asset.kind,
            triangles: [tris(base), tris(l1), tris(l2)],
            bounds: { min: b.min.toArray(), max: b.max.toArray() },
            bytes: bytes(base) + bytes(l1) + bytes(l2),
        }
        for (const m of [l1, l2]) {
            m.geometry.dispose()
            m.material.dispose()
        }
        metricsCache.set(key, out)
        return out
    } finally {
        base.geometry.dispose()
        base.material.dispose()
    }
}

/** Scene-wide limits. Triangles are the worst case (every instance at LOD0). */
export const SCENE_BUDGET = { triangles: 3_000_000, drawCalls: 300, instances: 20000, overlapsReported: 8 }
const MISSING_BOUNDS: LocalBounds = { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] }

export type Issue = { code: string; message: string; instance?: string; source?: string }
export type ValidationResult = {
    ok: boolean
    errors: Issue[]
    warnings: Issue[]
    stats: {
        instances: { regular: number; generated: number; hidden: number; visible: number }
        uniqueAssets: number
        missing: number
        drawCalls: number
        triangles: { lod0: number; lod2: number }
        assets: { key: string; name: string; count: number; triangles: [number, number, number] }[]
    }
}

/**
 * Validate with precomputed metrics. metricsOf(key) returns facts for a resolved key, undefined if unknown
 * (then bounds fall back to a 1 m box and triangle totals skip that asset).
 */
export function validateScene(scene: Scene, entries: Entry[], approved: Approvals, metricsOf: (key: string) => AssetMetrics | undefined): ValidationResult {
    const errors: Issue[] = [],
        warnings: Issue[] = []
    const resolved = resolveAll(
        [...scene.instances.map((i) => i.ref), ...scene.paths.flatMap((p) => p.assets.map((a) => a.ref)), ...scene.scatters.flatMap((s) => s.assets.map((a) => a.ref))],
        entries,
        approved
    )
    const boundsOf = (r: AssetRef) => {
        const res = resolved.get(refString(r))
        return res?.ok ? metricsOf(res.key)?.bounds : undefined
    }
    // IDs
    const seen = new Set<string>()
    for (const i of scene.instances) {
        if (seen.has(i.id)) errors.push({ code: "DUPLICATE_ID", message: "Duplicate instance ID " + i.id, instance: i.id })
        seen.add(i.id)
    }
    const layers = new Set(scene.layers.map((l) => l.id)),
        groups = new Set(scene.groups.map((g) => g.id))
    // References
    for (const i of scene.instances) {
        const r = resolved.get(refString(i.ref))!
        if (!r.ok) errors.push({ code: "MISSING_ASSET", message: (i.name ?? i.id) + ": " + r.message, instance: i.id })
        if (!layers.has(i.layer)) warnings.push({ code: "UNKNOWN_LAYER", message: i.id + " uses unknown layer " + i.layer, instance: i.id })
        if (i.group && !groups.has(i.group)) warnings.push({ code: "UNKNOWN_GROUP", message: i.id + " uses unknown group " + i.group, instance: i.id })
    }
    for (const rule of [...scene.paths, ...scene.scatters])
        for (const a of rule.assets) {
            const r = resolved.get(refString(a.ref))!
            if (!r.ok) errors.push({ code: "MISSING_ASSET", message: rule.name + " (" + rule.id + "): " + r.message, source: rule.id })
        }
    const cams = new Set(scene.cameras.map((c) => c.id))
    for (const k of scene.flythrough.keys) if (!cams.has(k)) warnings.push({ code: "UNKNOWN_CAMERA", message: "Flythrough key " + k + " is not a saved camera" })
    // Placement
    const all = allInstances(scene, { boundsOf })
    const layerVisible = new Map(scene.layers.map((l) => [l.id, l.visible]))
    const visible = all.filter((i) => !i.hidden && layerVisible.get(i.layer) !== false)
    const boxes: { inst: Instance & { source?: { id: string } }; box: Box6 }[] = visible.map((inst) => ({
        inst,
        box: worldBox(boundsOf(inst.ref) ?? MISSING_BOUNDS, inst.position, inst.rotation, inst.scale),
    }))
    for (const { inst, box } of boxes) {
        if (box[1] < -0.02) warnings.push({ code: "BELOW_GROUND", message: (inst.name ?? inst.id) + " reaches " + (-box[1]).toFixed(2) + " m below ground", instance: inst.id })
        if (!inst.source && scene.rules.exclusions.some((z) => inZone(z, inst.position[0], inst.position[2])))
            warnings.push({ code: "IN_EXCLUSION", message: (inst.name ?? inst.id) + " stands inside an exclusion zone", instance: inst.id })
    }
    // Overlaps: grid broad phase in XZ, 5 cm tolerance so touching neighbours are fine.
    const cell = 4,
        grid = new Map<string, number[]>()
    let overlaps = 0
    boxes.forEach(({ box }, n) => {
        const hit = new Set<number>()
        for (let x = Math.floor(box[0] / cell); x <= Math.floor(box[3] / cell); x++)
            for (let z = Math.floor(box[2] / cell); z <= Math.floor(box[5] / cell); z++) {
                const k = x + "," + z
                for (const o of grid.get(k) ?? []) hit.add(o)
                const l = grid.get(k)
                if (l) l.push(n)
                else grid.set(k, [n])
            }
        for (const o of hit)
            if (boxesOverlap(boxes[o].box, box, 0.05)) {
                overlaps++
                if (overlaps <= SCENE_BUDGET.overlapsReported) {
                    const a = boxes[o].inst,
                        b = boxes[n].inst
                    warnings.push({ code: "OVERLAP", message: "Bounds of " + (a.name ?? a.id) + " and " + (b.name ?? b.id) + " overlap", instance: b.source ? a.id : b.id })
                }
            }
    })
    if (overlaps > SCENE_BUDGET.overlapsReported)
        warnings.push({ code: "OVERLAP", message: overlaps - SCENE_BUDGET.overlapsReported + " more overlapping pairs not listed" })
    // Performance
    const perKey = new Map<string, number>()
    let missing = 0
    for (const i of visible) {
        const r = resolved.get(refString(i.ref))
        if (!r?.ok) {
            missing++
            continue
        }
        perKey.set(r.key, (perKey.get(r.key) ?? 0) + 1)
    }
    let lod0 = 0,
        lod2 = 0
    const assets: ValidationResult["stats"]["assets"] = []
    for (const [key, count] of perKey) {
        const m = metricsOf(key)
        if (!m) continue
        lod0 += m.triangles[0] * count
        lod2 += m.triangles[2] * count
        assets.push({ key, name: m.name, count, triangles: m.triangles })
        const size = [0, 1, 2].map((k) => m.bounds.max[k] - m.bounds.min[k])
        const budget = budgetFor(classify({ kind: m.kind, name: m.name, size }))
        if (m.triangles[0] > budget.triangles[0])
            warnings.push({ code: "ASSET_BUDGET", message: m.name + " (" + key + ") has " + m.triangles[0] + " LOD0 triangles, budget " + budget.triangles[0] })
    }
    assets.sort((a, b) => b.count * b.triangles[0] - a.count * a.triangles[0])
    // Instanced: one draw call per asset and LOD batch (plus one for missing placeholders). Without instancing one per instance.
    const drawCalls = scene.render.instancing ? perKey.size * 3 + (missing ? 1 : 0) : visible.length
    if (lod0 > SCENE_BUDGET.triangles)
        warnings.push({ code: "SCENE_TRIANGLES", message: "Worst case " + lod0 + " triangles at LOD0 exceeds the scene budget of " + SCENE_BUDGET.triangles })
    if (drawCalls > SCENE_BUDGET.drawCalls)
        warnings.push({ code: "SCENE_DRAW_CALLS", message: "Estimated " + drawCalls + " draw calls exceed the scene budget of " + SCENE_BUDGET.drawCalls })
    if (all.length > SCENE_BUDGET.instances)
        warnings.push({ code: "SCENE_INSTANCES", message: all.length + " instances exceed the scene budget of " + SCENE_BUDGET.instances })
    const generated = all.length - scene.instances.length
    return {
        ok: errors.length === 0,
        errors,
        warnings,
        stats: {
            instances: { regular: scene.instances.length, generated, hidden: all.length - visible.length, visible: visible.length },
            uniqueAssets: perKey.size,
            missing,
            drawCalls,
            triangles: { lod0, lod2 },
            assets: assets.slice(0, 12),
        },
    }
}
/** Validate and build the metrics it needs. */
export async function validate(scene: Scene, entries: Entry[], approved: Approvals): Promise<ValidationResult> {
    const refs = [...scene.instances.map((i) => i.ref), ...scene.paths.flatMap((p) => p.assets.map((a) => a.ref)), ...scene.scatters.flatMap((s) => s.assets.map((a) => a.ref))]
    const metrics = new Map<string, AssetMetrics>()
    for (const r of resolveAll(refs, entries, approved).values()) if (r.ok && !metrics.has(r.key)) metrics.set(r.key, await assetMetrics(r.key, r.asset))
    return validateScene(scene, entries, approved, (k) => metrics.get(k))
}
