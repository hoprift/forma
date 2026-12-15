/**
 * Recipe-level modelling operations on mesh parts and modifier stacks. Pure: every function returns a new Asset.
 * Shared by the Model workspace (edit mode, modifier panel) and agents (op "mesh_edit").
 */
import * as T from "three"
import type { Asset } from "../../catalog"
import { part as partSchema } from "../../catalog"
import * as M from "../geometry/mesh"
import { bevelEdges } from "../geometry/bevel"
import { subdivide } from "../geometry/surface"
import { convertToMesh, evaluatePart, applyStack, sourceMesh, activeModifiers, kernelSupports } from "../geometry/stack"
import type { Modifier, Constraint } from "../geometry/schema"
import { ensureIds, findPart, indexOf, freshId, type Part } from "./parts"
import type { ElementMode, EditSelection } from "../modeling/meshEdit"

export type Sel = EditSelection
const empty = (): Sel => ({ verts: [], edges: [], faces: [] })
export type MeshOp =
    | { op: "extrude"; distance: number; individual?: boolean }
    | { op: "inset"; thickness: number; depth?: number }
    | { op: "loopcut"; cuts?: number; factor?: number }
    | { op: "bridge"; segments?: number }
    | { op: "merge"; mode?: "center" | "first" | "last" | "distance"; distance?: number }
    | { op: "dissolve" }
    | { op: "delete" }
    | { op: "bevel"; width: number; segments?: number; profile?: number }
    | { op: "flip" }
    | { op: "subdivide"; levels?: number; simple?: boolean }
    | { op: "move"; delta: M.V3; radius?: number; falloff?: M.Falloff }
    | { op: "selectAll" }
    | { op: "selectNone" }
    | { op: "selectInvert" }
    | { op: "selectLinked" }

function meshOf(a: Asset, id: string) {
    const p = findPart(a, id)
    if (!p) throw Error(`Part "${id}" not found`)
    if (p.type !== "mesh" || !p.mesh) throw Error(`Part "${id}" is not a mesh. Convert it first.`)
    return { p, mesh: p.mesh as M.PolyMesh }
}
function withMesh(a: Asset, id: string, mesh: M.PolyMesh): Asset {
    const m = M.compact(mesh)
    if (m.v.length > 4000 || m.f.length > 4000) throw Error(`Mesh limit reached (${m.v.length} vertices, ${m.f.length} faces; max 4000 each)`)
    if (m.f.some((f) => f.length > 64)) throw Error("A face has more than 64 corners")
    const b = ensureIds(a)
    return { ...b, parts: b.parts!.map((p) => (p.id === id ? { ...p, mesh: m } : p)) }
}
const vertsOf = (m: M.PolyMesh, mode: ElementMode, s: Sel) =>
    mode === "face" ? M.vertsOfFaces(m, s.faces) : mode === "edge" ? M.vertsOfEdges(s.edges) : [...s.verts]
const edgesOf = (m: M.PolyMesh, mode: ElementMode, s: Sel): M.Edge[] => {
    if (mode === "edge") return s.edges
    const v = new Set(vertsOf(m, mode, s))
    return M.edges(m).filter(([a, b]) => v.has(a) && v.has(b))
}
const facesOf = (m: M.PolyMesh, mode: ElementMode, s: Sel) => (mode === "face" ? s.faces : M.facesOfVerts(m, vertsOf(m, mode, s)))

/** Run one edit-mode operation on a mesh part. Returns the new recipe and the selection after the operation. */
export function meshOp(a: Asset, id: string, mode: ElementMode, sel: Sel, op: MeshOp): { asset: Asset; selection: Sel; mode: ElementMode } {
    const { mesh } = meshOf(a, id)
    const done = (m: M.PolyMesh, selection: Sel = empty(), nextMode: ElementMode = mode) => ({ asset: withMesh(a, id, m), selection, mode: nextMode })
    switch (op.op) {
        case "selectAll":
            return { asset: a, mode, selection: { verts: mesh.v.map((_, i) => i), edges: M.edges(mesh), faces: mesh.f.map((_, i) => i) } }
        case "selectNone":
            return { asset: a, mode, selection: empty() }
        case "selectInvert": {
            if (mode === "face") return { asset: a, mode, selection: { ...empty(), faces: mesh.f.flatMap((_, i) => (sel.faces.includes(i) ? [] : [i])) } }
            if (mode === "edge") {
                const s = new Set(sel.edges.map((e) => M.ekey(...e)))
                return { asset: a, mode, selection: { ...empty(), edges: M.edges(mesh).filter((e) => !s.has(M.ekey(...e))) } }
            }
            return { asset: a, mode, selection: { ...empty(), verts: mesh.v.flatMap((_, i) => (sel.verts.includes(i) ? [] : [i])) } }
        }
        case "selectLinked": {
            const seen = new Set(vertsOf(mesh, mode, sel))
            const stack = [...seen]
            const vf = M.vertexFaces(mesh)
            while (stack.length) for (const f of vf[stack.pop()!]) for (const v of mesh.f[f]) if (!seen.has(v)) (seen.add(v), stack.push(v))
            const verts = [...seen]
            const selection =
                mode === "face"
                    ? { ...empty(), faces: M.facesOfVerts(mesh, verts) }
                    : mode === "edge"
                      ? { ...empty(), edges: M.edges(mesh).filter(([x, y]) => seen.has(x) && seen.has(y)) }
                      : { ...empty(), verts }
            return { asset: a, mode, selection }
        }
        case "extrude": {
            const faces = facesOf(mesh, mode, sel)
            if (!faces.length) throw Error("Select faces to extrude")
            const r = M.extrude(mesh, faces, op.distance, op.individual)
            return done(r.mesh, { ...empty(), faces: r.faces }, "face")
        }
        case "inset": {
            const faces = facesOf(mesh, mode, sel)
            if (!faces.length) throw Error("Select faces to inset")
            const r = M.inset(mesh, faces, op.thickness, op.depth ?? 0)
            return done(r.mesh, { ...empty(), faces: r.faces }, "face")
        }
        case "loopcut": {
            const e = edgesOf(mesh, mode, sel)[0]
            if (!e) throw Error("Select one edge of the ring to cut")
            const r = M.loopCut(mesh, e, op.cuts ?? 1, op.factor ?? 0.5)
            return done(
                r.mesh,
                {
                    ...empty(),
                    verts: r.loops.flat(),
                    edges: r.loops.flatMap((l) => (r.closed ? l : l.slice(0, -1)).map((v, i) => [v, l[(i + 1) % l.length]] as M.Edge)),
                },
                mode === "face" ? "edge" : mode
            )
        }
        case "bridge": {
            const faces = facesOf(mesh, mode, sel)
            if (faces.length === 2) return done(M.bridge(mesh, faces[0], faces[1], op.segments ?? 1))
            // Two edge loops: split the selected edges into two connected chains.
            const chains = chainsOf(edgesOf(mesh, mode, sel))
            if (chains.length !== 2) throw Error("Select two faces or two edge loops to bridge")
            const closed = chains.every((c) => c.closed)
            return done(M.bridge(mesh, chains[0].verts, chains[1].verts, op.segments ?? 1, closed))
        }
        case "merge": {
            const verts = vertsOf(mesh, mode, sel)
            if (op.mode !== "distance" && verts.length < 2) throw Error("Select at least two vertices to merge")
            const m = M.merge(mesh, verts, op.mode ?? "center", op.distance ?? 1e-3)
            return done(m)
        }
        case "dissolve": {
            if (mode === "face") return done(M.dissolveFaces(mesh, sel.faces))
            if (mode === "edge") return done(M.dissolveEdges(mesh, sel.edges))
            return done(M.dissolveVerts(mesh, sel.verts))
        }
        case "delete": {
            if (mode === "face") return done(M.deleteFaces(mesh, sel.faces))
            const verts = new Set(vertsOf(mesh, mode, sel))
            if (mode === "edge") {
                const ek = new Set(sel.edges.map((e) => M.ekey(...e)))
                return done(
                    M.deleteFaces(
                        mesh,
                        mesh.f.flatMap((f, i) => (f.some((v, j) => ek.has(M.ekey(v, f[(j + 1) % f.length]))) ? [i] : []))
                    )
                )
            }
            return done(
                M.deleteFaces(
                    mesh,
                    mesh.f.flatMap((f, i) => (f.some((v) => verts.has(v)) ? [i] : []))
                )
            )
        }
        case "bevel": {
            const es = edgesOf(mesh, mode, sel)
            if (!es.length) throw Error("Select edges to bevel")
            const r = bevelEdges(mesh, es, { width: op.width, segments: op.segments, profile: op.profile })
            if (r.skipped.length === es.length) throw Error("These edges cannot be beveled (open border or non-manifold)")
            return done(r.mesh)
        }
        case "flip": {
            const faces = facesOf(mesh, mode, sel)
            return done(M.flip(mesh, faces.length ? faces : undefined), sel)
        }
        case "subdivide":
            return done(subdivide(mesh, op.levels ?? 1, op.simple ?? true))
        case "move": {
            const verts = vertsOf(mesh, mode, sel)
            return done(M.proportionalMove(mesh, verts, op.delta, op.radius ?? 0, op.falloff), sel)
        }
    }
}
/** Connected chains of edges (for bridging edge loops). */
function chainsOf(es: M.Edge[]) {
    const adj = new Map<number, number[]>()
    for (const [a, b] of es) {
        adj.set(a, [...(adj.get(a) ?? []), b])
        adj.set(b, [...(adj.get(b) ?? []), a])
    }
    const seen = new Set<number>()
    const out: { verts: number[]; closed: boolean }[] = []
    for (const start of adj.keys()) {
        if (seen.has(start)) continue
        // Start an open chain at an end vertex when there is one.
        let s = start
        const comp: number[] = []
        const stack = [start]
        const local = new Set([start])
        while (stack.length) {
            const v = stack.pop()!
            comp.push(v)
            for (const w of adj.get(v)!) if (!local.has(w)) (local.add(w), stack.push(w))
        }
        const end = comp.find((v) => adj.get(v)!.length === 1)
        if (end !== undefined) s = end
        const verts = [s]
        seen.add(s)
        for (let at = s; ;) {
            const next = adj.get(at)!.find((w) => !seen.has(w))
            if (next === undefined) break
            verts.push(next)
            seen.add(next)
            at = next
        }
        for (const v of comp) seen.add(v)
        out.push({ verts, closed: end === undefined })
    }
    return out
}

// ---------- Parts ----------

export const MESH_SHAPES = ["cube", "plane", "grid", "cylinder", "sphere", "torus"] as const
export type MeshShape = (typeof MESH_SHAPES)[number]
/** New editable mesh part (Blender: Add > Mesh). */
export function meshShape(shape: MeshShape): M.PolyMesh {
    const g =
        shape === "plane"
            ? new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
            : shape === "grid"
              ? new T.PlaneGeometry(1, 1, 6, 6).rotateX(-Math.PI / 2)
              : shape === "cylinder"
                ? new T.CylinderGeometry(0.5, 0.5, 1, 12)
                : shape === "sphere"
                  ? new T.SphereGeometry(0.5, 12, 8)
                  : shape === "torus"
                    ? new T.TorusGeometry(0.4, 0.12, 8, 16).rotateX(Math.PI / 2)
                    : new T.BoxGeometry(1, 1, 1)
    return M.compact(M.fromGeometry(g))
}
export function addMeshPart(a: Asset, shape: MeshShape, at: M.V3 = [0, 0.5, 0]): { asset: Asset; id: string } {
    const b = ensureIds(a)
    const id = freshId(b, "m")
    const p = partSchema.parse({ id, type: "mesh", name: shape[0].toUpperCase() + shape.slice(1), at, mesh: meshShape(shape) })
    return { asset: { ...b, parts: [...(b.parts ?? []), p] }, id }
}
/**
 * Convert a part with its modifier stack into an editable mesh (Blender: Convert to Mesh / Apply all).
 * Boolean cutters used only by this part are removed, since the result already contains their effect.
 */
export function convertPart(a: Asset, id: string): Asset {
    const b = ensureIds(a)
    const i = indexOf(b, id)
    if (i < 0) throw Error(`Part "${id}" not found`)
    const p = b.parts![i]
    if (p.snapshot || !kernelSupports(p.type)) throw Error(`"${p.type}" parts cannot be converted to a mesh`)
    const cutters = new Set(activeModifiers(p).flatMap((m) => (m.type === "boolean" && !m.keep ? [m.target] : [])))
    const stillUsed = new Set(b.parts!.flatMap((q, j) => (j === i ? [] : activeModifiers(q).flatMap((m) => (m.type === "boolean" ? [m.target] : [])))))
    const converted = convertToMesh(b, i)
    return { ...b, parts: b.parts!.flatMap((q, j) => (j === i ? [converted] : cutters.has(q.id!) && !stillUsed.has(q.id!) ? [] : [q])) }
}

// ---------- Modifier stack ----------

export const MODIFIER_DEFAULTS: Record<Modifier["type"], Modifier> = {
    subdivision: { type: "subdivision", levels: 1 },
    bevel: { type: "bevel", width: 0.02, segments: 2, profile: 0.5, angle: 30 },
    solidify: { type: "solidify", thickness: 0.02, offset: -1, rim: true },
    decimate: { type: "decimate", ratio: 0.5 },
    boolean: { type: "boolean", op: "difference", target: "" },
    mirror: { type: "mirror", axis: "x", offset: 0 },
    array: { type: "array", count: 3, offset: [1.1, 0, 0] },
    smooth: { type: "smooth", factor: 0.5, iterations: 2 },
    weld: { type: "weld", distance: 0.001 },
    triangulate: { type: "triangulate" },
}
function mapPart(a: Asset, id: string, fn: (p: Part) => Part): Asset {
    const b = ensureIds(a)
    if (!b.parts?.some((p) => p.id === id)) throw Error(`Part "${id}" not found`)
    return { ...b, parts: b.parts!.map((p) => (p.id === id ? partSchema.parse(fn(p)) : p)) }
}
export function addModifier(a: Asset, id: string, mod: Modifier): Asset {
    return mapPart(a, id, (p) => {
        if ((p.modifiers?.length ?? 0) >= 16) throw Error("At most 16 modifiers per part")
        if (p.snapshot || !kernelSupports(p.type)) throw Error(`Modifiers are not supported on "${p.type}" parts`)
        return { ...p, modifiers: [...(p.modifiers ?? []), mod] }
    })
}
export function updateModifier(a: Asset, id: string, index: number, patch: Partial<Modifier>): Asset {
    return mapPart(a, id, (p) => ({ ...p, modifiers: (p.modifiers ?? []).map((m, i) => (i === index ? ({ ...m, ...patch } as Modifier) : m)) }))
}
export function removeModifier(a: Asset, id: string, index: number): Asset {
    return mapPart(a, id, (p) => {
        const mods = (p.modifiers ?? []).filter((_, i) => i !== index)
        const { modifiers: _, ...rest } = p
        return mods.length ? { ...p, modifiers: mods } : rest
    })
}
export function moveModifier(a: Asset, id: string, index: number, to: number): Asset {
    return mapPart(a, id, (p) => {
        const mods = [...(p.modifiers ?? [])]
        if (to < 0 || to >= mods.length) return p
        const [m] = mods.splice(index, 1)
        mods.splice(to, 0, m)
        return { ...p, modifiers: mods }
    })
}
/**
 * Apply modifiers up to and including `index` (Blender: Apply on one entry). The part becomes a mesh with the
 * remaining modifiers kept, so the visible result does not change.
 */
export function applyModifierAt(a: Asset, id: string, index: number): Asset {
    const b = ensureIds(a)
    const i = indexOf(b, id)
    const p = b.parts![i]
    const mods = p.modifiers ?? []
    const head = { ...p, modifiers: mods.slice(0, index + 1) }
    const tmp = { ...b, parts: b.parts!.map((q, j) => (j === i ? head : q)) }
    const converted = convertPart(tmp, id)
    const rest = mods.slice(index + 1)
    return { ...converted, parts: converted.parts!.map((q) => (q.id === id ? partSchema.parse({ ...q, ...(rest.length ? { modifiers: rest } : {}) }) : q)) }
}
/** Face count after each stack entry, for the modifier panel. */
export function stackReport(a: Asset, id: string) {
    const b = ensureIds(a)
    const i = indexOf(b, id)
    if (i < 0) return []
    try {
        return evaluatePart(b, b.parts!, i).report
    } catch (e) {
        return [{ index: -1, type: "source", faces: 0, ms: 0, error: (e as Error).message }]
    }
}
export function sourceFaces(p: Part) {
    try {
        return sourceMesh(p).f.length
    } catch {
        return 0
    }
}
export { applyStack }

// ---------- Constraints ----------

export function setConstraints(a: Asset, id: string, list: Constraint[]): Asset {
    return mapPart(a, id, (p) => {
        const { constraints: _, ...rest } = p
        return list.length ? { ...p, constraints: list } : rest
    })
}
