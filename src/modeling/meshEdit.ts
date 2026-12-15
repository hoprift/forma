/**
 * Edit-mode overlay for one mesh part: vertex, edge and face display, picking and component transforms with
 * proportional editing. Pure display plus picking; the recipe is only changed through the callbacks of the engine.
 */
import * as T from "three"
import type { Asset } from "../../catalog"
import {
    type PolyMesh,
    type V3,
    type Edge,
    type Falloff,
    edges as meshEdges,
    triangulate,
    ekey,
    vertsOfFaces,
    vertsOfEdges,
    proportionalWeights,
} from "../geometry/mesh"
import { partWorldMatrix } from "../geometry/stack"

export type ElementMode = "vertex" | "edge" | "face"
export type EditSelection = { verts: number[]; edges: Edge[]; faces: number[] }
export const emptySelection = (): EditSelection => ({ verts: [], edges: [], faces: [] })
export type Proportional = { enabled: boolean; radius: number; falloff: Falloff }
export type EditState = {
    part: string
    mesh: PolyMesh
    mode: ElementMode
    selection: EditSelection
    proportional: Proportional
    transform: "move" | "rotate" | "scale"
}
export type Picked = { kind: "vertex"; index: number } | { kind: "edge"; edge: Edge } | { kind: "face"; index: number }

/** Vertices affected by the selection in the current element mode. */
export function selectedVerts(mesh: PolyMesh, mode: ElementMode, s: EditSelection) {
    if (mode === "face") return vertsOfFaces(mesh, s.faces)
    if (mode === "edge") return vertsOfEdges(s.edges)
    return [...s.verts]
}
/** Convert a selection when switching modes (Blender keeps what is fully covered). */
export function convertSelection(mesh: PolyMesh, from: ElementMode, to: ElementMode, s: EditSelection): EditSelection {
    const verts = new Set(selectedVerts(mesh, from, s))
    if (to === "vertex") return { ...emptySelection(), verts: [...verts] }
    if (to === "edge") return { ...emptySelection(), edges: meshEdges(mesh).filter(([a, b]) => verts.has(a) && verts.has(b)) }
    return { ...emptySelection(), faces: mesh.f.flatMap((f, i) => (f.every((v) => verts.has(v)) ? [i] : [])) }
}
export function togglePick(s: EditSelection, p: Picked, additive: boolean): EditSelection {
    if (p.kind === "vertex") {
        const has = s.verts.includes(p.index)
        return { ...s, verts: additive ? (has ? s.verts.filter((v) => v !== p.index) : [...s.verts, p.index]) : [p.index] }
    }
    if (p.kind === "face") {
        const has = s.faces.includes(p.index)
        return { ...s, faces: additive ? (has ? s.faces.filter((v) => v !== p.index) : [...s.faces, p.index]) : [p.index] }
    }
    const k = ekey(...p.edge)
    const has = s.edges.some((e) => ekey(...e) === k)
    return { ...s, edges: additive ? (has ? s.edges.filter((e) => ekey(...e) !== k) : [...s.edges, p.edge]) : [p.edge] }
}
/** Matrix from mesh-part coordinates to recipe coordinates (group chain, transform, pivot and size). */
export function partToRecipe(a: Asset, partId: string) {
    const parts = a.parts ?? []
    const p = parts.find((q, i) => (q.id ?? "p" + i) === partId)
    if (!p) return undefined
    const [w, h, d] = p.size ?? [1, 1, 1]
    return partWorldMatrix(a, p).multiply(new T.Matrix4().makeScale(w, h, d))
}

const ORANGE = new T.Color(0xffa133),
    DARK = new T.Color(0x14181e),
    WARM = new T.Color(0xffe38a)

export class MeshEditOverlay {
    readonly group = new T.Group()
    private pickMesh?: T.Mesh
    private faceOf: number[] = []
    private world: V3[] = []
    private state?: EditState
    private matrix = new T.Matrix4()

    /** Rebuild overlay geometry. matrix maps mesh coordinates to world (display) coordinates. */
    update(state: EditState | undefined, matrix: T.Matrix4) {
        this.clear()
        this.state = state
        this.matrix.copy(matrix)
        if (!state) return
        const { mesh, selection, mode, proportional } = state
        const v = new T.Vector3()
        this.world = mesh.v.map(
            (p) =>
                v
                    .set(...p)
                    .applyMatrix4(matrix)
                    .toArray() as V3
        )
        const W = this.world
        // Edges
        const all = meshEdges(mesh)
        const selEdges = new Set(selection.edges.map((e) => ekey(...e)))
        const selVerts = new Set(selectedVerts(mesh, mode, selection))
        const edgePos: number[] = [],
            hotPos: number[] = []
        for (const [a, b] of all) {
            const hot = mode === "edge" ? selEdges.has(ekey(a, b)) : selVerts.has(a) && selVerts.has(b)
            ;(hot ? hotPos : edgePos).push(...W[a], ...W[b])
        }
        const lines = (pos: number[], color: number, opacity: number, order: number) => {
            const g = new T.BufferGeometry()
            g.setAttribute("position", new T.Float32BufferAttribute(pos, 3))
            const l = new T.LineSegments(g, new T.LineBasicMaterial({ color, transparent: true, opacity, depthFunc: T.LessEqualDepth }))
            l.renderOrder = order
            this.group.add(l)
            // A faint copy without depth test shows hidden edges like Blender's X-ray hint.
            const ghost = new T.LineSegments(g, new T.LineBasicMaterial({ color, transparent: true, opacity: opacity * 0.18, depthTest: false }))
            ghost.renderOrder = order - 1
            this.group.add(ghost)
        }
        lines(edgePos, 0x101418, 0.85, 31)
        if (hotPos.length) lines(hotPos, 0xffa133, 1, 33)
        // Faces: pick mesh and selection fill.
        const { tris, face } = triangulate(mesh)
        const pos = new Float32Array(tris.length * 9)
        tris.forEach((t, i) => t.forEach((vi, j) => pos.set(W[vi], i * 9 + j * 3)))
        const pg = new T.BufferGeometry()
        pg.setAttribute("position", new T.BufferAttribute(pos, 3))
        this.pickMesh = new T.Mesh(pg, new T.MeshBasicMaterial({ visible: false, side: T.DoubleSide }))
        this.faceOf = face
        this.group.add(this.pickMesh)
        const selFaces = new Set(mode === "face" ? selection.faces : mesh.f.flatMap((f, i) => (f.every((x) => selVerts.has(x)) ? [i] : [])))
        if (selFaces.size) {
            const fill: number[] = []
            tris.forEach((t, i) => selFaces.has(face[i]) && t.forEach((vi) => fill.push(...W[vi])))
            const fg = new T.BufferGeometry()
            fg.setAttribute("position", new T.Float32BufferAttribute(fill, 3))
            const fm = new T.Mesh(
                fg,
                new T.MeshBasicMaterial({
                    color: ORANGE,
                    transparent: true,
                    opacity: 0.28,
                    depthWrite: false,
                    side: T.DoubleSide,
                    polygonOffset: true,
                    polygonOffsetFactor: -2,
                })
            )
            fm.renderOrder = 30
            this.group.add(fm)
        }
        // Vertices with proportional influence.
        if (mode !== "face" || proportional.enabled) {
            const weights = proportional.enabled ? proportionalWeights(mesh, [...selVerts], proportional.radius, proportional.falloff) : undefined
            const col: number[] = []
            const c = new T.Color()
            mesh.v.forEach((_, i) => {
                if (selVerts.has(i)) c.copy(ORANGE)
                else if (weights?.[i]) c.copy(DARK).lerp(WARM, weights[i])
                else c.copy(DARK)
                col.push(c.r, c.g, c.b)
            })
            const g = new T.BufferGeometry()
            g.setAttribute("position", new T.Float32BufferAttribute(W.flat(), 3))
            g.setAttribute("color", new T.Float32BufferAttribute(col, 3))
            const pts = new T.Points(
                g,
                new T.PointsMaterial({ size: mode === "vertex" ? 7 : 4, sizeAttenuation: false, vertexColors: true, depthFunc: T.LessEqualDepth })
            )
            pts.renderOrder = 34
            this.group.add(pts)
        }
        if (mode === "face") {
            // Face dots make small faces easy to hit, like Blender's face centre dots.
            const dots: number[] = [],
                col: number[] = []
            mesh.f.forEach((f, i) => {
                const cx = f.reduce((s, vi) => [s[0] + W[vi][0], s[1] + W[vi][1], s[2] + W[vi][2]], [0, 0, 0])
                dots.push(...cx.map((x) => x / f.length))
                const c = selFaces.has(i) ? ORANGE : DARK
                col.push(c.r, c.g, c.b)
            })
            const g = new T.BufferGeometry()
            g.setAttribute("position", new T.Float32BufferAttribute(dots, 3))
            g.setAttribute("color", new T.Float32BufferAttribute(col, 3))
            const pts = new T.Points(g, new T.PointsMaterial({ size: 5, sizeAttenuation: false, vertexColors: true, depthFunc: T.LessEqualDepth }))
            pts.renderOrder = 34
            this.group.add(pts)
        }
    }
    /** Centre of the selected vertices in world space. */
    centre(): T.Vector3 | undefined {
        const s = this.state
        if (!s) return undefined
        const vs = selectedVerts(s.mesh, s.mode, s.selection)
        if (!vs.length) return undefined
        const c = new T.Vector3()
        for (const i of vs) c.add(new T.Vector3(...this.world[i]))
        return c.multiplyScalar(1 / vs.length)
    }
    /**
     * Pick the element under the pointer. project maps a world point to screen pixels; occluded tests visibility.
     */
    pick(
        raycaster: T.Raycaster,
        pointer: { x: number; y: number },
        project: (p: T.Vector3) => { x: number; y: number; z: number },
        occluded: (p: T.Vector3) => boolean
    ): Picked | undefined {
        const s = this.state
        if (!s) return undefined
        if (s.mode === "face") {
            const hit = this.pickMesh ? raycaster.intersectObject(this.pickMesh)[0] : undefined
            return hit?.faceIndex != null ? { kind: "face", index: this.faceOf[hit.faceIndex] } : undefined
        }
        const screen = this.world.map((p) => project(new T.Vector3(...p)))
        if (s.mode === "vertex") {
            let best = -1,
                bd = 14
            screen.forEach((q, i) => {
                if (q.z > 1) return
                const d = Math.hypot(q.x - pointer.x, q.y - pointer.y)
                if (d < bd && !occluded(new T.Vector3(...this.world[i]))) [best, bd] = [i, d]
            })
            return best >= 0 ? { kind: "vertex", index: best } : undefined
        }
        let best: Edge | undefined,
            bd = 10
        for (const [a, b] of meshEdges(s.mesh)) {
            const A = screen[a],
                B = screen[b]
            if (A.z > 1 || B.z > 1) continue
            const dx = B.x - A.x,
                dy = B.y - A.y
            const t = Math.max(0, Math.min(1, ((pointer.x - A.x) * dx + (pointer.y - A.y) * dy) / Math.max(1e-9, dx * dx + dy * dy)))
            const d = Math.hypot(A.x + dx * t - pointer.x, A.y + dy * t - pointer.y)
            if (d >= bd) continue
            const mid = new T.Vector3(...this.world[a]).lerp(new T.Vector3(...this.world[b]), t)
            if (occluded(mid)) continue
            best = [a, b]
            bd = d
        }
        return best ? { kind: "edge", edge: best } : undefined
    }
    /** Elements inside a screen rectangle (box select). */
    inRect(
        rect: { x0: number; y0: number; x1: number; y1: number },
        project: (p: T.Vector3) => { x: number; y: number; z: number },
        occluded: (p: T.Vector3) => boolean
    ): EditSelection {
        const s = this.state
        const out = emptySelection()
        if (!s) return out
        const inside = this.world.map((p) => {
            const q = project(new T.Vector3(...p))
            return q.z <= 1 && q.x >= rect.x0 && q.x <= rect.x1 && q.y >= rect.y0 && q.y <= rect.y1 && !occluded(new T.Vector3(...p))
        })
        if (s.mode === "vertex") out.verts = inside.flatMap((x, i) => (x ? [i] : []))
        else if (s.mode === "edge") out.edges = meshEdges(s.mesh).filter(([a, b]) => inside[a] && inside[b])
        else out.faces = s.mesh.f.flatMap((f, i) => (f.every((v) => inside[v]) ? [i] : []))
        return out
    }
    clear() {
        for (const o of [...this.group.children]) {
            this.group.remove(o)
            const x = o as T.Mesh
            x.geometry?.dispose()
            ;(x.material as T.Material | undefined)?.dispose()
        }
        this.pickMesh = undefined
    }
}
