/**
 * Recipe schema for the modelling kernel: editable meshes, curves, sweep/loft profiles, the non-destructive
 * modifier stack and constraints. Every field is optional on the part so older recipes stay valid.
 */
import { z } from "zod"

const num = z.number().min(-500).max(500)
const v3 = z.tuple([num, num, num])
const v2 = z.tuple([num, num])
const partRef = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/)
const axes = z.string().regex(/^[xyz]{1,3}$/)

export const MAX_MESH_VERTS = 4000
export const MAX_MESH_FACES = 4000
/** Editable polygon mesh in the part frame (metres before size scaling). */
export const meshData = z.strictObject({
    v: z.array(v3).min(3).max(MAX_MESH_VERTS),
    f: z
        .array(z.array(z.number().int().min(0)).min(3).max(64))
        .min(1)
        .max(MAX_MESH_FACES),
})
export const handle = z.strictObject({ in: v3.optional(), out: v3.optional() })
export const section = z.strictObject({ y: num, points: z.array(v2).min(3).max(64), scale: z.number().min(0.001).max(100).optional() })

const base = { enabled: z.boolean().optional(), name: z.string().trim().max(32).optional() }
export const modifier = z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("subdivision"), ...base, levels: z.number().int().min(1).max(3), simple: z.boolean().optional() }),
    z.strictObject({ type: z.literal("decimate"), ...base, ratio: z.number().min(0.02).max(1) }),
    z.strictObject({
        type: z.literal("solidify"),
        ...base,
        thickness: z.number().min(-5).max(5),
        offset: z.number().min(-1).max(1).optional(),
        rim: z.boolean().optional(),
    }),
    z.strictObject({
        type: z.literal("bevel"),
        ...base,
        width: z.number().min(0.0001).max(5),
        segments: z.number().int().min(1).max(12).optional(),
        profile: z.number().min(0).max(1).optional(),
        // Limit method: edges sharper than angle (degrees) or an explicit list [a, b, width?].
        angle: z.number().min(0).max(180).optional(),
        edges: z
            .array(
                z.union([
                    z.tuple([z.number().int().min(0), z.number().int().min(0)]),
                    z.tuple([z.number().int().min(0), z.number().int().min(0), z.number().min(0.0001).max(5)]),
                ])
            )
            .max(512)
            .optional(),
    }),
    z.strictObject({ type: z.literal("boolean"), ...base, op: z.enum(["union", "difference", "intersect"]), target: partRef, keep: z.boolean().optional() }),
    z.strictObject({ type: z.literal("mirror"), ...base, axis: z.enum(["x", "y", "z"]), offset: num.optional(), merge: z.number().min(0).max(1).optional() }),
    z.strictObject({ type: z.literal("array"), ...base, count: z.number().int().min(1).max(32), offset: v3 }),
    z.strictObject({ type: z.literal("smooth"), ...base, factor: z.number().min(0).max(1), iterations: z.number().int().min(1).max(20).optional() }),
    z.strictObject({ type: z.literal("weld"), ...base, distance: z.number().min(0).max(1) }),
    z.strictObject({ type: z.literal("triangulate"), ...base }),
])
export type Modifier = z.infer<typeof modifier>
export type ModifierType = Modifier["type"]

export const constraint = z.discriminatedUnion("type", [
    // Copy the target's position on the given axes, plus an offset.
    z.strictObject({ type: z.literal("copyLocation"), enabled: z.boolean().optional(), target: partRef, axes: axes.optional(), offset: v3.optional() }),
    z.strictObject({ type: z.literal("copyRotation"), enabled: z.boolean().optional(), target: partRef }),
    // Copy the target's size on the given axes, multiplied by factor.
    z.strictObject({
        type: z.literal("copySize"),
        enabled: z.boolean().optional(),
        target: partRef,
        axes: axes.optional(),
        factor: z.number().min(0.001).max(100).optional(),
    }),
    // Place the part flush against one side of the target (box extents from size), optional gap and offset.
    z.strictObject({
        type: z.literal("attach"),
        enabled: z.boolean().optional(),
        target: partRef,
        side: z.enum(["+x", "-x", "+y", "-y", "+z", "-z"]),
        gap: num.optional(),
        offset: v3.optional(),
    }),
    z.strictObject({ type: z.literal("limitLocation"), enabled: z.boolean().optional(), min: v3.optional(), max: v3.optional() }),
    // Distribute between two targets: t = 0 at the first, 1 at the second.
    z.strictObject({ type: z.literal("between"), enabled: z.boolean().optional(), target: partRef, second: partRef, t: z.number().min(-10).max(10) }),
])
export type Constraint = z.infer<typeof constraint>

/** Fields added to every part. */
export const partFields = {
    mesh: meshData.optional(),
    handles: z.array(handle.optional()).max(32).optional(),
    closed: z.boolean().optional(),
    sides: z.number().int().min(3).max(64).optional(),
    sections: z.array(section).min(2).max(16).optional(),
    twist: z.number().min(-3600).max(3600).optional(),
    taper: z.tuple([z.number().min(0).max(10), z.number().min(0).max(10)]).optional(),
    sweepArc: z.number().min(1).max(360).optional(),
    modifiers: z.array(modifier).max(16).optional(),
    constraints: z.array(constraint).max(8).optional(),
}
/** Fields added to groups: a real transform, inherited by every child part and child group. */
export const groupFields = {
    at: v3.optional(),
    yaw: num.optional(),
    pitch: num.optional(),
    roll: num.optional(),
    scale: z.tuple([z.number().min(0.001).max(100), z.number().min(0.001).max(100), z.number().min(0.001).max(100)]).optional(),
}
export const KERNEL_TYPES = ["mesh", "curve", "sweep", "loft"] as const
