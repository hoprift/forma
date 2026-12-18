import * as T from "three"
import { MeshoptSimplifier as simplify } from "meshoptimizer/simplifier"
import { build, stats, recipes } from "./model"
import type { Asset } from "./catalog"
import { sources } from "./tools3d"
export const ready = simplify.ready
export type Model = ReturnType<typeof build>
export function dispose(m: Model) {
    m.geometry.dispose()
    m.material.dispose()
}
export function level(base: Model, lod: number): Model {
    const recipe = recipes.get(base)
    if (lod > 0 && recipe && (recipe.distanceModel || recipe.bakedLight)) {
        // Strip profiles on the actual part subset. Animated exports can contain
        // just one joint, which must keep its own frame at every distance.
        const source = build(recipe.distanceModel ?? {
            ...recipe,
            bakedLight: undefined,
            parts: recipe.parts?.map(({ finish: _finish, ...part }) => part),
        })
        try {
            const result = level(source, lod)
            // Simplification can collapse the lowest vertices of the distance model.
            const floor = result.geometry.boundingBox!.min.y
            if (floor) result.geometry.translate(0, -floor, 0)
            result.name = base.name + " LOD " + lod
            return result
        } finally {
            dispose(source)
        }
    }
    if (recipe?.kind === "stall" && !recipe.edits?.length && !recipe.parts) {
        const model = build(recipe, lod)
        model.name = base.name + " LOD " + lod
        return model
    }
    const src = base.geometry,
        p = src.attributes.position.array as Float32Array
    const remap = simplify.generatePositionRemap(p, 3)
    const colors = src.attributes.color.array as Float32Array
    // Weld by position for simplification, then transfer each face's original palette.
    const ratio = lod === 1 ? 0.54 : 0.22
    const target = Math.max(12, Math.floor((remap.length * ratio) / 3) * 3)
    const maxError = Math.min(recipe?.lodError ?? 0.1, lod === 1 ? 0.038 : 0.1)
    const [indices] = simplify.simplify(remap, p, 3, target, maxError, ["Sparse"])
    if (!indices.length) return new T.Mesh(src.clone(), base.material.clone())
    const geo = new T.BufferGeometry(),
        pos = new Float32Array(indices.length * 3),
        rgb = new Float32Array(indices.length * 3)
    const faces = new Map<number, number[]>()
    for (let i = 0; i < remap.length; i++) {
        const k = remap[i]
        if (!faces.has(k)) faces.set(k, [])
        faces.get(k)!.push(i - (i % 3))
    }
    for (let i = 0; i < indices.length; i += 3) {
        let best = indices[i],
            score = -1
        for (const f of faces.get(indices[i]) ?? []) {
            const tri = [remap[f], remap[f + 1], remap[f + 2]]
            const s = Number(tri.includes(indices[i + 1])) + Number(tri.includes(indices[i + 2]))
            if (s > score) {
                score = s
                best = f
            }
        }
        for (let j = 0; j < 3; j++) {
            const k = indices[i + j] * 3
            pos.set(p.subarray(k, k + 3), (i + j) * 3)
            rgb.set(colors.subarray(best * 3, best * 3 + 3), (i + j) * 3)
        }
    }
    geo.setAttribute("position", new T.BufferAttribute(pos, 3))
    geo.setAttribute("color", new T.BufferAttribute(rgb, 3))
    geo.computeVertexNormals()
    geo.computeBoundingBox()
    const mesh = new T.Mesh(geo, base.material.clone())
    mesh.name = base.name + " LOD " + lod
    return mesh
}
export function audit(m: Model, budget = 5000) {
    const p = m.geometry.attributes.position
    const v = new T.Vector3(),
        w = new T.Vector3(),
        u = new T.Vector3()
    const seen = new Set<string>()
    let flat = 0,
        duplicate = 0
    for (let i = 0; i < p.count; i += 3) {
        v.fromBufferAttribute(p, i)
        w.fromBufferAttribute(p, i + 1)
        u.fromBufferAttribute(p, i + 2)
        const key = [v, w, u]
            .map((t) =>
                t
                    .toArray()
                    .map((x) => Math.round(x * 1e5))
                    .join(",")
            )
            .sort()
            .join("/")
        if (seen.has(key)) duplicate++
        seen.add(key)
        if (v.sub(u).cross(w.sub(u)).lengthSq() < 1e-16) flat++
    }
    const s = stats(m),
        warnings: string[] = []
    if (s.triangles > budget) warnings.push("Over budget by " + (s.triangles - budget) + " tris")
    if (flat) warnings.push(flat + " zero-area triangles")
    if (duplicate) warnings.push(duplicate + " coincident faces incl. backfaces")
    if (m.userData.stale) warnings.push(m.userData.stale + " unmatched vertex edits")
    if (m.userData.floating) warnings.push(m.userData.floating + " potentially floating parts")
    if (Math.abs(m.geometry.boundingBox!.min.y) > 0.001) warnings.push("Pivot off ground")
    return { ...s, warnings, withinBudget: s.triangles <= budget }
}
export function dna(a: Asset) {
    return {
        source: sources[a.kind] ?? "Forma",
        generator: a.kind,
        style: a.style ?? "Custom",
        components: [
            ...new Set([
                ...(a.parts ?? []).map((p) => p.type),
                ...(a.componentIds ?? []),
                ...(a.kind === "promenade" ? ["palm", "bench", "lamp", "stall"] : []),
            ]),
        ],
    }
}
export async function optimized(a: Asset, lod = 0) {
    const m = build(a)
    if (!lod) return m
    await ready
    try {
        return level(m, lod)
    } finally {
        dispose(m)
    }
}
