/**
 * Non-destructive modelling pipeline for recipe parts:
 *   part source (primitive, mesh, curve, sweep, loft, lathe) -> modifier stack -> geometry
 * plus constraints (resolved before building) and real group transforms (parent-child hierarchy).
 *
 * Parts without modifiers and with legacy types never go through here, so existing revisions build byte-identical.
 */
import * as T from "three"
import type { Asset, Group } from "../../catalog"
import { custom } from "../../tools3d"
import { type PolyMesh, type V3, fromGeometry, transformMesh, triangulated, weld, compact, cleanup } from "./mesh"
import { boolean } from "./csg"
import { subdivide, decimate, solidify, mirror, array, smooth } from "./surface"
import { bevelEdges, sharpEdges } from "./bevel"
import { tube, sweep, lathe, loft, bezier, circle } from "./curves"
import { KERNEL_TYPES, type Modifier, type Constraint } from "./schema"

type Part = NonNullable<Asset["parts"]>[number]
export const MAX_KERNEL_FACES = 60000
const AXIS = { x: 0, y: 1, z: 2 } as const

const partKey = (p: { id?: string }, i: number) => p.id ?? "p" + i
export function isKernelType(t: string) {
    return (KERNEL_TYPES as readonly string[]).includes(t)
}
export const activeModifiers = (p: Part) => (p.modifiers ?? []).filter((m) => m.enabled !== false)
/** True when the part's geometry must come from the kernel (new types, modifiers, extra resolution). */
export function needsKernel(p: Part) {
    if (p.snapshot) return false
    if (isKernelType(p.type)) return true
    if (activeModifiers(p).length) return true
    if ((p.type === "lathe" && (p.sides || p.sweepArc)) || (p.sides && ["cylinder", "cone", "sphere"].includes(p.type))) return true
    return false
}
export const kernelSupports = (type: string) =>
    isKernelType(type) || ["box", "cylinder", "cone", "sphere", "bevel", "pipe", "link", "extrude", "lathe"].includes(type)

/** Source mesh of a part in its own frame with size applied, before modifiers. */
export function sourceMesh(p: Part): PolyMesh {
    const [w, h, d] = p.size ?? [1, 1, 1]
    const scale = (m: PolyMesh): PolyMesh => (w === 1 && h === 1 && d === 1 ? m : transformMesh(m, new T.Matrix4().makeScale(w, h, d)))
    switch (p.type) {
        case "mesh":
            if (!p.mesh) throw Error("Mesh part without mesh data")
            return scale(cleanup({ v: p.mesh.v.map((x) => [...x] as V3), f: p.mesh.f.map((f) => f.filter((i) => i < p.mesh!.v.length)) }))
        case "curve": {
            const path = (p.path ?? [
                [0, 0, 0],
                [0.5, 0.5, 0],
                [1, 0.5, 0],
            ]) as V3[]
            return scale(tube(path, p.radius ?? 0.05, p.sides ?? 8, { closed: p.closed, handles: p.handles as never, taper: p.taper, resolution: 8 }))
        }
        case "sweep": {
            const path = bezier(
                (p.path ?? [
                    [0, 0, 0],
                    [0, 1, 0],
                ]) as V3[],
                { closed: p.closed, handles: p.handles as never, resolution: 8 }
            )
            const prof = (p.profile as [number, number][] | undefined) ?? circle(p.radius ?? 0.1, p.sides ?? 8)
            return scale(sweep(path, prof, { closedPath: p.closed, twist: p.twist, taper: p.taper }))
        }
        case "loft": {
            const secs = p.sections ?? [
                { y: 0, points: circle(0.5, 12) },
                { y: 1, points: circle(0.3, 12) },
            ]
            return scale(loft(secs.map((s) => s.points.map(([x, z]) => [x * (s.scale ?? 1), s.y, z * (s.scale ?? 1)] as V3))))
        }
        case "lathe": {
            const prof = (p.profile ?? [
                [0.3, 0],
                [0.5, 0.4],
                [0.2, 1],
            ]) as [number, number][]
            return scale(lathe(prof, p.sides ?? 18, p.sweepArc ?? 360))
        }
        case "box":
            return fromGeometry(new T.BoxGeometry(w, h, d))
        case "cylinder":
        case "cone":
            return scale(fromGeometry(new T.CylinderGeometry(p.type === "cone" ? 0 : 0.5, 0.5, 1, p.sides ?? 10)))
        case "sphere":
            return scale(fromGeometry(p.sides ? new T.SphereGeometry(0.5, p.sides, Math.max(2, Math.round(p.sides / 2))) : new T.IcosahedronGeometry(0.5, 0)))
        case "bevel":
        case "pipe":
        case "link":
        case "extrude":
            return fromGeometry(custom(p))
        default:
            throw Error(`Modifiers are not supported on "${p.type}" parts. Convert the part to a mesh first.`)
    }
}
export type StackContext = {
    /** Operand mesh for a boolean, already in the calling part's frame. */
    operand?: (target: string) => PolyMesh | undefined
    /** Stop after this many modifiers (for the stack preview of one entry). */
    upTo?: number
}
export type StackReport = { index: number; type: string; faces: number; ms: number; error?: string }
/** Run the modifier stack. Errors of one modifier are reported and the modifier is skipped (Blender behaviour). */
export function applyStack(src: PolyMesh, mods: Modifier[], ctx: StackContext = {}): { mesh: PolyMesh; report: StackReport[] } {
    let m = src
    const report: StackReport[] = []
    mods.forEach((mod, index) => {
        if (mod.enabled === false || (ctx.upTo !== undefined && index >= ctx.upTo)) return
        const t0 = performance.now()
        try {
            const next = applyModifier(m, mod, ctx)
            if (next.f.length > MAX_KERNEL_FACES) throw Error(`Too many faces (${next.f.length} > ${MAX_KERNEL_FACES})`)
            m = next
            report.push({ index, type: mod.type, faces: m.f.length, ms: +(performance.now() - t0).toFixed(2) })
        } catch (e) {
            report.push({ index, type: mod.type, faces: m.f.length, ms: +(performance.now() - t0).toFixed(2), error: (e as Error).message })
        }
    })
    return { mesh: m, report }
}
export function applyModifier(m: PolyMesh, mod: Modifier, ctx: StackContext = {}): PolyMesh {
    switch (mod.type) {
        case "subdivision":
            return subdivide(m, mod.levels, mod.simple)
        case "decimate":
            return decimate(m, mod.ratio)
        case "solidify":
            return solidify(m, mod.thickness, mod.offset ?? -1, mod.rim ?? true)
        case "bevel": {
            const list = mod.edges?.length
                ? mod.edges.map((e) => ({ a: e[0], b: e[1], width: e[2] }))
                : sharpEdges(m, mod.angle ?? 30).map(([a, b]) => ({ a, b }))
            return bevelEdges(m, list, { width: mod.width, segments: mod.segments, profile: mod.profile }).mesh
        }
        case "boolean": {
            const other = ctx.operand?.(mod.target)
            if (!other) throw Error(`Boolean target "${mod.target}" not found`)
            return boolean(m, other, mod.op)
        }
        case "mirror":
            return mirror(m, AXIS[mod.axis], mod.offset ?? 0, mod.merge ?? 1e-4)
        case "array":
            return array(m, mod.count, mod.offset as V3)
        case "smooth":
            return smooth(m, mod.factor, mod.iterations ?? 1)
        case "weld":
            return weld(m, mod.distance)
        case "triangulate":
            return triangulated(m)
    }
}

// ---------- Transforms and hierarchy ----------

export function groupMatrix(g: Group) {
    const m = new T.Matrix4().compose(
        new T.Vector3(...(g.at ?? [0, 0, 0])),
        new T.Quaternion().setFromEuler(new T.Euler(g.pitch ?? 0, g.yaw ?? 0, g.roll ?? 0, "YXZ")),
        new T.Vector3(...(g.scale ?? [1, 1, 1]))
    )
    return m
}
export const hasTransform = (g: Group) => !!(g.at || g.yaw || g.pitch || g.roll || g.scale)
/** World matrix of a group (product of all ancestor transforms, root first). */
export function groupChainMatrix(groups: Group[] | undefined, id: string | undefined) {
    const byId = new Map((groups ?? []).map((g) => [g.id, g]))
    const chain: Group[] = []
    for (let at = id ? byId.get(id) : undefined; at && !chain.includes(at); at = at.parent ? byId.get(at.parent) : undefined) chain.unshift(at)
    const m = new T.Matrix4()
    for (const g of chain) m.multiply(groupMatrix(g))
    return m
}
/** Local matrix of a part (position, YXZ rotation, pivot) like build() places it. */
export function partLocalMatrix(p: Part) {
    const r = new T.Matrix4().makeRotationFromEuler(new T.Euler(p.pitch ?? 0, p.yaw ?? 0, p.roll ?? 0, "YXZ"))
    const m = new T.Matrix4().makeTranslation(...p.at).multiply(r)
    if (p.pivot) m.multiply(new T.Matrix4().makeTranslation(-p.pivot[0], -p.pivot[1], -p.pivot[2]))
    return m
}
export function partWorldMatrix(a: Pick<Asset, "groups">, p: Part) {
    return groupChainMatrix(a.groups, p.group).multiply(partLocalMatrix(p))
}

/** Final kernel mesh of one part in its own frame, with the modifier stack applied. */
export function evaluatePart(a: Asset, parts: Part[], index: number, visiting = new Set<number>()): { mesh: PolyMesh; report: StackReport[] } {
    const p = parts[index]
    visiting.add(index)
    const self = partWorldMatrix(a, p)
    const inv = self.clone().invert()
    const ctx: StackContext = {
        operand: (target) => {
            const j = parts.findIndex((q, i) => partKey(q, i) === target)
            if (j < 0 || visiting.has(j)) return undefined
            const q = parts[j]
            if (!kernelSupports(q.type) || q.snapshot) return undefined
            const res = evaluatePart(a, parts, j, new Set(visiting))
            return transformMesh(res.mesh, inv.clone().multiply(partWorldMatrix(a, q)))
        },
    }
    return applyStack(sourceMesh(p), activeModifiers(p), ctx)
}
/** Part IDs used as boolean cutters that are hidden from the final model (keep=false). */
export function consumedTargets(parts: Part[]) {
    const out = new Set<string>()
    for (const p of parts) for (const m of activeModifiers(p)) if (m.type === "boolean" && !m.keep) out.add(m.target)
    return out
}

// ---------- Constraints ----------

/**
 * Resolve constraints in dependency order. Returns new parts; the recipe keeps the authored values.
 * Positions are compared in the parent frame, so constrained parts should share the target's group.
 */
export function resolveConstraints(parts: Part[]): { parts: Part[]; errors: string[] } {
    if (!parts.some((p) => p.constraints?.length)) return { parts, errors: [] }
    const ids = parts.map(partKey)
    const index = new Map(ids.map((id, i) => [id, i]))
    const out = parts.map((p) => ({ ...p }))
    const state = parts.map(() => 0) // 0 new, 1 visiting, 2 done
    const errors: string[] = []
    const visit = (i: number) => {
        if (state[i] === 2) return
        if (state[i] === 1) {
            errors.push("Constraint cycle at " + ids[i])
            return
        }
        state[i] = 1
        const p = out[i]
        for (const c of p.constraints ?? []) {
            if (c.enabled === false) continue
            for (const t of targetsOf(c)) {
                const j = index.get(t)
                if (j === undefined) errors.push(`Constraint target "${t}" of ${ids[i]} not found`)
                else if (j !== i) visit(j)
            }
        }
        for (const c of p.constraints ?? []) if (c.enabled !== false) applyConstraint(p, c, (t) => out[index.get(t) ?? -1])
        state[i] = 2
    }
    parts.forEach((_, i) => visit(i))
    return { parts: out, errors }
}
const targetsOf = (c: Constraint) => ("second" in c ? [c.target, c.second] : "target" in c ? [c.target] : [])
function applyConstraint(p: Part, c: Constraint, get: (id: string) => Part | undefined) {
    const t = "target" in c ? get(c.target) : undefined
    if ("target" in c && !t) return
    const axesOf = (s?: string) => [...(s ?? "xyz")].map((k) => AXIS[k as keyof typeof AXIS])
    switch (c.type) {
        case "copyLocation": {
            const at = [...p.at] as V3
            for (const k of axesOf(c.axes)) at[k] = t!.at[k] + (c.offset?.[k] ?? 0)
            p.at = at
            break
        }
        case "copyRotation":
            p.yaw = t!.yaw
            p.pitch = t!.pitch
            p.roll = t!.roll
            break
        case "copySize": {
            const size = [...(p.size ?? [1, 1, 1])] as V3
            for (const k of axesOf(c.axes)) size[k] = Math.max(0.001, (t!.size ?? [1, 1, 1])[k] * (c.factor ?? 1))
            p.size = size
            break
        }
        case "attach": {
            const k = AXIS[c.side[1] as "x" | "y" | "z"],
                sign = c.side[0] === "+" ? 1 : -1
            const ts = t!.size ?? [1, 1, 1],
                ps = p.size ?? [1, 1, 1]
            const at = t!.at.map((x, j) => x + (c.offset?.[j] ?? 0)) as V3
            at[k] = t!.at[k] + sign * (ts[k] / 2 + ps[k] / 2 + (c.gap ?? 0))
            p.at = at
            break
        }
        case "limitLocation":
            p.at = p.at.map((x, k) => Math.min(c.max?.[k] ?? Infinity, Math.max(c.min?.[k] ?? -Infinity, x))) as V3
            break
        case "between": {
            const s = get(c.second)
            if (!s) return
            p.at = t!.at.map((x, k) => x + (s.at[k] - x) * c.t) as V3
            break
        }
    }
}

// ---------- Conversion helpers for the editor and agents ----------

/** Bake a part (with its stack) into an editable mesh part. Keeps id, name, colour, transform and group. */
export function convertToMesh(a: Asset, index: number): Part {
    const parts = a.parts ?? []
    const p = parts[index]
    const { mesh } = evaluatePart(a, parts, index)
    const m = compact(mesh)
    if (m.v.length > 4000 || m.f.length > 4000) throw Error(`Mesh too large to edit (${m.v.length} vertices, ${m.f.length} faces). Decimate first.`)
    const { modifiers: _m, size: _s, path: _p, profile: _pr, radius: _r, sections: _se, handles: _h, segments: _sg, sides: _si, ...rest } = p
    return { ...rest, type: "mesh", mesh: m }
}
