/**
 * Modelling kernel for agents: mesh edit operations, modifier stack, constraints and group transforms in one call.
 * Works on a recipe (or a resolved ref) and returns the new recipe without saving; save it with assets_revise.
 */
import { z } from "zod"
import type { Op } from "./ops"
import { schema, type Asset } from "../../catalog"
import { build, stats } from "../../model"
import { list } from "../../library"
import { readMeta, aliasOf } from "../library/store"
import { resolveRef } from "./refs"
import { FormaError } from "../core/errors"
import { ensureIds } from "../core/parts"
import {
    meshOp,
    addMeshPart,
    convertPart,
    addModifier,
    updateModifier,
    removeModifier,
    moveModifier,
    applyModifierAt,
    setConstraints,
    MESH_SHAPES,
    type MeshOp,
    type Sel,
} from "../core/meshops"
import { modifier as modifierSchema, constraint as constraintSchema } from "../geometry/schema"
import { edges as meshEdges } from "../geometry/mesh"
import type { ElementMode } from "../modeling/meshEdit"

const v3 = z.tuple([z.number(), z.number(), z.number()])
const step = z.object({
    do: z.enum(["addMesh", "convert", "mesh", "addModifier", "updateModifier", "removeModifier", "moveModifier", "applyModifier", "constraints", "group"]),
    part: z.string().max(40).optional().describe("Part id (not for addMesh)"),
    shape: z.enum(MESH_SHAPES).optional().describe("addMesh: primitive"),
    at: v3.optional().describe("addMesh: position"),
    mode: z.enum(["vertex", "edge", "face"]).optional().describe("mesh: element mode"),
    select: z
        .union([
            z.literal("all"),
            z.object({
                verts: z.array(z.number().int()).optional(),
                edges: z.array(z.tuple([z.number().int(), z.number().int()])).optional(),
                faces: z.array(z.number().int()).optional(),
            }),
        ])
        .optional()
        .describe("mesh: selection; omitted = selection left by the previous mesh step"),
    op: z
        .record(z.string(), z.unknown())
        .optional()
        .describe("mesh: {op: extrude|inset|loopcut|bridge|merge|dissolve|delete|bevel|flip|subdivide|move, ...params}"),
    modifier: z.record(z.string(), z.unknown()).optional().describe("addModifier: {type, ...}; updateModifier: patch"),
    index: z.number().int().min(0).optional(),
    to: z.number().int().min(0).optional(),
    constraints: z.array(z.record(z.string(), z.unknown())).max(8).optional(),
    group: z.string().max(40).optional(),
    transform: z
        .object({ at: v3.optional(), yaw: z.number().optional(), pitch: z.number().optional(), roll: z.number().optional(), scale: v3.optional() })
        .optional(),
})
type Step = z.infer<typeof step>

export const modelingOps: Record<string, Op> = {
    assets_model: {
        description:
            "Blender-style modelling on a recipe: editable meshes (extrude, inset, loop cut, bridge, merge, dissolve, bevel, proportional move), non-destructive modifiers (subdivision, bevel, solidify, decimate, boolean, mirror, array, smooth, weld), constraints and group transforms. Returns the new recipe unsaved.",
        input: z.object({
            ref: z.string().max(80).optional().describe("Asset UUID/alias/preset to start from"),
            asset: z.record(z.string(), z.unknown()).optional().describe("Recipe to start from instead of ref"),
            steps: z.array(step).min(1).max(64),
            full: z.boolean().optional().describe("Return the full recipe (default: only the parts that changed)"),
        }),
        mcp: true,
        browser: true,
        run: (i: { ref?: string; asset?: Record<string, unknown>; steps: Step[]; full?: boolean }) => {
            let a: Asset
            if (i.asset) a = schema.parse(i.asset)
            else if (i.ref) a = resolveRef(i.ref, list(), (id) => readMeta(id).approvedRevision, aliasOf).asset
            else throw new FormaError("INVALID", "Give ref or asset")
            a = ensureIds(a)
            if (!a.parts) a = { ...a, parts: [] }
            const before = new Map((a.parts ?? []).map((p) => [p.id!, JSON.stringify(p)]))
            let mode: ElementMode = "vertex",
                selection: Sel = { verts: [], edges: [], faces: [] }
            const log: unknown[] = []
            i.steps.forEach((s, n) => {
                const need = () => {
                    if (!s.part) throw new FormaError("INVALID", `Step ${n}: part is required`)
                    return s.part
                }
                try {
                    switch (s.do) {
                        case "addMesh": {
                            const r = addMeshPart(a, s.shape ?? "cube", s.at)
                            a = r.asset
                            log.push({ step: n, part: r.id })
                            break
                        }
                        case "convert":
                            a = convertPart(a, need())
                            break
                        case "mesh": {
                            const id = need()
                            mode = s.mode ?? mode
                            if (s.select === "all") {
                                const p = a.parts!.find((q) => q.id === id)
                                const m = p?.mesh
                                if (m) selection = { verts: m.v.map((_, k) => k), edges: meshEdges(m), faces: m.f.map((_, k) => k) }
                            } else if (s.select)
                                selection = { verts: s.select.verts ?? [], edges: (s.select.edges ?? []) as Sel["edges"], faces: s.select.faces ?? [] }
                            const r = meshOp(a, id, mode, selection, (s.op ?? { op: "selectAll" }) as MeshOp)
                            a = r.asset
                            mode = r.mode
                            selection = r.selection
                            break
                        }
                        case "addModifier":
                            a = addModifier(a, need(), modifierSchema.parse(s.modifier))
                            break
                        case "updateModifier":
                            a = updateModifier(a, need(), s.index ?? 0, (s.modifier ?? {}) as never)
                            break
                        case "removeModifier":
                            a = removeModifier(a, need(), s.index ?? 0)
                            break
                        case "moveModifier":
                            a = moveModifier(a, need(), s.index ?? 0, s.to ?? 0)
                            break
                        case "applyModifier":
                            a = applyModifierAt(a, need(), s.index ?? 0)
                            break
                        case "constraints":
                            a = setConstraints(
                                a,
                                need(),
                                (s.constraints ?? []).map((c) => constraintSchema.parse(c))
                            )
                            break
                        case "group": {
                            const g = s.group ?? need()
                            if (!a.groups?.some((x) => x.id === g)) throw new FormaError("NOT_FOUND", `Group "${g}" not found`)
                            a = { ...a, groups: a.groups!.map((x) => (x.id === g ? { ...x, ...s.transform } : x)) }
                            break
                        }
                    }
                } catch (e) {
                    if (e instanceof FormaError) throw e
                    throw new FormaError("INVALID", `Step ${n} (${s.do}): ${(e as Error).message}`)
                }
            })
            if (!a.parts?.length) {
                const { parts: _, ...rest } = a
                a = rest as Asset
            }
            a = schema.parse(a)
            const m = build(a)
            try {
                const st = stats(m)
                const changed = (a.parts ?? []).filter((p) => before.get(p.id!) !== JSON.stringify(p))
                return {
                    triangles: st.triangles,
                    size: st.size,
                    kernel: m.userData.kernel,
                    selection: { mode, ...selection },
                    log,
                    ...(i.full ? { asset: a } : { parts: changed, removed: [...before.keys()].filter((id) => !a.parts!.some((p) => p.id === id)), asset: a }),
                }
            } finally {
                m.geometry.dispose()
                ;(m.material as { dispose(): void }).dispose()
            }
        },
    },
}
