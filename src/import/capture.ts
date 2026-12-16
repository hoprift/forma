/**
 * forma.capture: the recorded state of a Three.js map (tools/capture/recorder.mjs). Pure data; the importer never
 * executes code from a game project. Matrices are column-major arrays of 16 numbers (Matrix4.elements).
 */
import { z } from "zod"
import { FormaError } from "../core/errors"

const m16 = z.array(z.number()).length(16)
const vec3 = z.tuple([z.number(), z.number(), z.number()])
const bounds = z.object({ min: vec3, max: vec3 }).nullable()
export const CAPTURE_FORMAT = "forma.capture"

const primitive = z.object({ type: z.string(), parameters: z.record(z.string(), z.unknown()).default({}), matrix: m16.nullable().default(null), color: z.string().optional() })
// raw: the primitive was edited after construction; its vertices are the range [start, start+vertices) of data.
const piece = primitive.extend({ start: z.number().int(), vertices: z.number().int(), color: z.string().optional(), raw: z.boolean().optional() })
export const captureGeometry = z.object({
    id: z.number().int(),
    vertices: z.number().int(),
    triangles: z.number().int(),
    bounds,
    fingerprint: z.string().nullable(),
    primitive: primitive.optional(),
    merged: z.object({ pieces: z.array(piece), coverage: z.number() }).optional(),
    data: z.object({ positions: z.string(), index: z.string().optional(), colors: z.string().optional(), rawFrom: z.number().int().optional() }).optional(),
})
export const captureMap = z.object({
    canvas: z.number().int(),
    repeat: z.tuple([z.number(), z.number()]),
    offset: z.tuple([z.number(), z.number()]),
    rotation: z.number(),
    center: z.tuple([z.number(), z.number()]),
    wrap: z.tuple([z.enum(["repeat", "mirror", "clamp"]), z.enum(["repeat", "mirror", "clamp"])]),
    flipY: z.boolean(),
    srgb: z.boolean(),
    anisotropy: z.number(),
})
export type CaptureMap = z.infer<typeof captureMap>
/** Canvas texture pixels (PNG, base64) with their SHA-256 (1.3.0). */
export const captureTexture = z.object({ canvas: z.number().int(), width: z.number().int(), height: z.number().int(), sha256: z.string().length(64), png: z.string() })
export const captureMaterial = z
    .object({
        id: z.number().int(),
        type: z.string(),
        name: z.string().optional(),
        color: z.string().optional(),
        roughness: z.number().optional(),
        metalness: z.number().optional(),
        opacity: z.number().optional(),
        transparent: z.boolean().optional(),
        vertexColors: z.boolean().optional(),
        flatShading: z.boolean().optional(),
        /** Three.js side: 0 front, 1 back, 2 double. */
        side: z.number().int().optional(),
        depthWrite: z.boolean().optional(),
        /** false: not affected by scene fog. */
        fog: z.boolean().optional(),
        /** "texture" (file or other texture, not imported) or a recorded canvas texture with its sampling (1.3.0). */
        map: z.union([z.string(), captureMap]).optional(),
        shader: z.string().optional(),
    })
    .passthrough()
export const captureLight = z.object({
    color: z.string(),
    intensity: z.number(),
    groundColor: z.string().optional(),
    distance: z.number().optional(),
    decay: z.number().optional(),
    angle: z.number().optional(),
    penumbra: z.number().optional(),
    target: vec3.optional(),
    shadow: z.object({ mapSize: z.number(), bias: z.number(), normalBias: z.number(), camera: z.record(z.string(), z.number()) }).optional(),
})
export const captureObject = z.object({
    id: z.number().int(),
    parent: z.number().int(),
    type: z.string(),
    name: z.string().optional(),
    matrix: m16,
    world: m16,
    visible: z.boolean().optional(),
    castShadow: z.boolean().optional(),
    receiveShadow: z.boolean().optional(),
    frustumCulled: z.boolean().optional(),
    userData: z.record(z.string(), z.unknown()).optional(),
    glb: z.number().int().optional(),
    glbMesh: z.string().optional(),
    materialOverride: z.boolean().optional(),
    geometry: z.number().int().optional(),
    material: z.union([z.number().int(), z.array(z.number().int().nullable()), z.null()]).optional(),
    instances: z.object({ count: z.number().int(), matrices: z.string(), colors: z.string().optional() }).optional(),
    light: captureLight.optional(),
})
export const captureSchema = z.object({
    format: z.literal(CAPTURE_FORMAT),
    version: z.literal(1),
    recorder: z.string(),
    source: z.object({
        project: z.string(),
        map: z.string(),
        steps: z.array(z.object({ module: z.string(), export: z.string() })),
        commit: z.string().optional(),
        moduleHashes: z.record(z.string(), z.string()).default({}),
        assetRoot: z.string().optional(),
    }),
    hints: z.array(z.object({ file: z.string(), id: z.string(), revision: z.number().int().optional(), via: z.string(), name: z.string().optional() })).default([]),
    assets: z.array(
        z.object({
            url: z.string(),
            file: z.string(),
            sha256: z.string(),
            bytes: z.number().int(),
            meshes: z.array(z.object({ name: z.string(), vertices: z.number().int(), triangles: z.number().int(), bounds, fingerprint: z.string().nullable(), material: z.unknown() })),
        })
    ),
    materials: z.array(captureMaterial),
    textures: z.array(captureTexture).default([]),
    geometries: z.array(captureGeometry),
    objects: z.array(captureObject),
    colliders: z.array(z.object({ callback: z.string(), kind: z.literal("box"), center: vec3, size: vec3, site: z.string().optional(), seq: z.number().int() })),
    environment: z.object({ background: z.union([z.string(), z.object({ type: z.string() })]).optional(), fog: z.object({ type: z.enum(["exp2", "linear"]), color: z.string(), density: z.number().optional(), near: z.number().optional(), far: z.number().optional() }).optional() }),
    dynamic: z.array(z.object({ object: z.number().int(), name: z.string().optional(), type: z.string().optional(), created: z.string().optional(), reason: z.string() })),
    /** Scene objects returned by steps declared returns: "dynamic" | "reference" (1.3.0): path in the return value and scalar data. */
    returned: z
        .array(z.object({ source: z.string().max(200), path: z.string().max(200), mode: z.enum(["dynamic", "reference"]), object: z.number().int(), data: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional() }))
        .default([]),
    samples: z.array(z.object({ t: z.number(), instances: z.record(z.string(), z.string()) })).default([]),
    results: z.array(z.unknown()).default([]),
    warnings: z.array(z.object({ code: z.string(), message: z.string() }).passthrough()).default([]),
    stats: z.record(z.string(), z.number()).default({}),
})
export type Capture = z.infer<typeof captureSchema>
export type CaptureObject = z.infer<typeof captureObject>
export type CaptureGeometry = z.infer<typeof captureGeometry>

export function parseCapture(input: unknown): Capture {
    const r = captureSchema.safeParse(input)
    if (!r.success) {
        const i = r.error.issues[0]
        throw new FormaError("INVALID", "Not a forma.capture v1 document: " + i.path.join(".") + " " + i.message)
    }
    return r.data
}
/** Stable hash of a capture (source identity for import history and reimport). */
export async function captureHash(c: Capture): Promise<string> {
    const text = JSON.stringify({ s: c.source.moduleHashes, a: c.assets.map((a) => a.sha256), o: c.objects.length, k: c.colliders.length, w: c.objects.map((o) => o.world.map((v) => Math.round(v * 1e4))) })
    const d = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40)
}
export const sourceKey = (c: Capture) => c.source.project + "/" + c.source.map
