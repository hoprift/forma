/**
 * forma.capture -> forma.world. Every static object stays an editable element:
 *
 *   GLB placed in the map, matched to a Forma asset   -> props (pinned library reference, exact transform)
 *   Three.js primitive (box, cylinder, cone, sphere,
 *   plane) or a primitive inside merged geometry      -> blocks (with size, colour and full rotation)
 *   other primitives (polyhedra, torus, capsule ...)   -> editable meshes rebuilt from their parameters (draft)
 *   raw or non-rebuildable geometry                    -> editable meshes with the captured buffers (draft)
 *   Three.js groups that hold importable content       -> world.groups (hierarchy with local transforms)
 *   lights, background, fog                            -> world.lights, world.environment
 *   collider callbacks (solid/box)                     -> world.colliders (props and blocks get collider: none)
 *   objects that change in the update function         -> not imported, listed as dynamic
 *
 * IDs are stable across imports: short asset or shape name + hash of source key and millimetre-rounded position.
 * Every element records its origin (import.source/key/hash) for the reimport.
 */
import * as T from "three"
import { parseWorld, emptyWorld, type World, type Marker, type Block, type Prop, type EditableMesh, type Group, type WorldLight, type ManualCollider, type Vec3, type ImportInfo, type MaterialTexture } from "../worlds/schema"
import { decompose, toFields, transformHash, yawOf, normAngle, SHEAR_TOLERANCE, type Quat } from "../worlds/transform"
import { encodeF32, encodeU32, encodeU8 } from "../worlds/meshdata"
import type { Capture, CaptureObject, CaptureMap } from "./capture"
import type { AssetMatch } from "./match"

export type Deviation = { id: string; kind: "shear" | "approximation" | "material" | "hidden" | "unsupported"; message: string }
export type ImportReport = {
    format: "forma.import.report"
    version: 1
    importId: string
    at: string
    source: string
    captureHash: string
    commit?: string
    counts: Record<string, number>
    assets: AssetMatch[]
    unresolved: { file: string; instances: number; note?: string; candidates?: AssetMatch["candidates"] }[]
    dynamic: { object: number; name?: string; type?: string; reason: string }[]
    runtimeMaterials: { prop: string; material: string; shader?: string }[]
    classified: Record<string, number>
    repeated: { shape: string; size: Vec3; color?: string; count: number }[]
    deviations: Deviation[]
    warnings: { code: string; message: string; id?: string }[]
    materials: { name: string; color: string; roughness: number; metalness: number; uses: number }[]
    /** Canvas textures taken over as texture assets (1.3.0): content hash = texture ID, PNG bytes stay in the capture. */
    textures?: { id: string; width: number; height: number; slots: string[]; approximate?: string }[]
    lights: { id: string; kind: string; intensity: number; castShadow: boolean }[]
    performance: { original: { meshes: number; instancedMeshes: number; triangles: number }; estimated: { triangles: number; drawCalls: number; colliders: number; props: number; blocks: number; meshes: number } }
    /** Import keys of every element (reimport: detect deletions on either side). */
    keys: Record<string, string>
}
export type ConvertOptions = { id: string; name: string; importId: string; at: string; captureHash: string; base?: World }

const r6 = (v: number) => {
    const r = Math.round(v * 1e6) / 1e6
    return Object.is(r, -0) ? 0 : r
}
const v3 = (a: ArrayLike<number>): Vec3 => [r6(a[0]), r6(a[1]), r6(a[2])]
function h36(s: string) {
    let h = 2166136261
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
    return (h >>> 0).toString(36).padStart(6, "0").slice(-6)
}
const slug = (s: string) =>
    s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 24) || "obj"
/** Base name for a prop: alias without project prefix (sh-momiji-tile -> tile) or asset name. */
function shortName(m: AssetMatch) {
    if (m.alias) return slug(m.alias.split("-").slice(-1)[0] === m.alias ? m.alias : m.alias.replace(/^sh-[a-z0-9]+-/, "").replace(/^sh-/, ""))
    return slug(m.name ?? m.file.split("/").pop()!.replace(/\.glb$/i, ""))
}
const REBUILT = new Set(["BoxGeometry", "CylinderGeometry", "ConeGeometry", "SphereGeometry", "PlaneGeometry"])
const MESH_KIND: Record<string, string> = {
    DodecahedronGeometry: "rock",
    IcosahedronGeometry: "rock",
    OctahedronGeometry: "rock",
    TetrahedronGeometry: "rock",
    PolyhedronGeometry: "rock",
    TorusGeometry: "torus",
    TorusKnotGeometry: "torus",
    CapsuleGeometry: "capsule",
    RingGeometry: "disc",
    CircleGeometry: "disc",
    ExtrudeGeometry: "extrusion",
    LatheGeometry: "lathe",
    ShapeGeometry: "shape",
    TubeGeometry: "tube",
}
/** Rebuild a Three.js primitive from its recorded parameters (data, never code). */
export function primitiveGeometry(type: string, p: Record<string, unknown>): T.BufferGeometry | undefined {
    const n = (k: string, d?: number) => (typeof p[k] === "number" ? (p[k] as number) : d)
    switch (type) {
        case "BoxGeometry":
            return new T.BoxGeometry(n("width", 1), n("height", 1), n("depth", 1), n("widthSegments", 1), n("heightSegments", 1), n("depthSegments", 1))
        case "CylinderGeometry":
            return new T.CylinderGeometry(n("radiusTop", 1), n("radiusBottom", 1), n("height", 1), n("radialSegments", 32), n("heightSegments", 1), !!p.openEnded, n("thetaStart", 0), n("thetaLength", Math.PI * 2))
        case "ConeGeometry":
            return new T.ConeGeometry(n("radius", 1), n("height", 1), n("radialSegments", 32), n("heightSegments", 1), !!p.openEnded, n("thetaStart", 0), n("thetaLength", Math.PI * 2))
        case "SphereGeometry":
            return new T.SphereGeometry(n("radius", 1), n("widthSegments", 32), n("heightSegments", 16), n("phiStart", 0), n("phiLength", Math.PI * 2), n("thetaStart", 0), n("thetaLength", Math.PI))
        case "PlaneGeometry":
            return new T.PlaneGeometry(n("width", 1), n("height", 1), n("widthSegments", 1), n("heightSegments", 1))
        case "CircleGeometry":
            return new T.CircleGeometry(n("radius", 1), n("segments", 32), n("thetaStart", 0), n("thetaLength", Math.PI * 2))
        case "RingGeometry":
            return new T.RingGeometry(n("innerRadius", 0.5), n("outerRadius", 1), n("thetaSegments", 32), n("phiSegments", 1), n("thetaStart", 0), n("thetaLength", Math.PI * 2))
        case "TorusGeometry":
            return new T.TorusGeometry(n("radius", 1), n("tube", 0.4), n("radialSegments", 12), n("tubularSegments", 48), n("arc", Math.PI * 2))
        case "TorusKnotGeometry":
            return new T.TorusKnotGeometry(n("radius", 1), n("tube", 0.4), n("tubularSegments", 64), n("radialSegments", 8), n("p", 2), n("q", 3))
        case "DodecahedronGeometry":
            return new T.DodecahedronGeometry(n("radius", 1), n("detail", 0))
        case "IcosahedronGeometry":
            return new T.IcosahedronGeometry(n("radius", 1), n("detail", 0))
        case "OctahedronGeometry":
            return new T.OctahedronGeometry(n("radius", 1), n("detail", 0))
        case "TetrahedronGeometry":
            return new T.TetrahedronGeometry(n("radius", 1), n("detail", 0))
        case "PolyhedronGeometry":
            // Subclasses (Dodecahedron ...) record their base type: vertices and indices are plain numbers.
            if (Array.isArray(p.vertices) && Array.isArray(p.indices)) return new T.PolyhedronGeometry(p.vertices as number[], p.indices as number[], n("radius", 1), n("detail", 0))
            return undefined
        case "CapsuleGeometry":
            return new T.CapsuleGeometry(n("radius", 1), n("height", 1), n("capSegments", 4), n("radialSegments", 8))
    }
    return undefined
}

/**
 * World projection (see materialTexture) that reproduces a primitive's UV mapping with the map's repeat and offset:
 * fitted on its largest triangle. approx explains what the projection cannot reproduce (rotated maps, several faces).
 */
export function fitProjection(geo: T.BufferGeometry, M: T.Matrix4, map: CaptureMap): { tile: [number, number]; offset: [number, number]; approx?: string } | undefined {
    const g = geo.index ? geo.toNonIndexed() : geo
    const P = g.getAttribute("position"),
        UV = g.getAttribute("uv")
    if (!P || !UV) return undefined
    const a = new T.Vector3(),
        b = new T.Vector3(),
        c = new T.Vector3(),
        n = new T.Vector3(),
        e = new T.Vector3()
    let best = -1,
        bestArea = 0
    const axisArea = [0, 0, 0]
    for (let f = 0; f < P.count / 3; f++) {
        a.fromBufferAttribute(P, f * 3).applyMatrix4(M)
        b.fromBufferAttribute(P, f * 3 + 1).applyMatrix4(M)
        c.fromBufferAttribute(P, f * 3 + 2).applyMatrix4(M)
        n.subVectors(b, a).cross(e.subVectors(c, a))
        const area = n.length() / 2
        const ax = Math.abs(n.x) >= Math.abs(n.y) && Math.abs(n.x) >= Math.abs(n.z) ? 0 : Math.abs(n.y) >= Math.abs(n.z) ? 1 : 2
        axisArea[ax] += area
        if (area > bestArea) {
            bestArea = area
            best = f
        }
    }
    if (best < 0) return undefined
    const pts = [0, 1, 2].map((k) => new T.Vector3().fromBufferAttribute(P, best * 3 + k).applyMatrix4(M))
    n.subVectors(pts[1], pts[0]).cross(e.subVectors(pts[2], pts[0]))
    // Projection plane coordinates as in projectUV (mesh.ts).
    const plane = (p: T.Vector3): [number, number] =>
        Math.abs(n.y) >= Math.abs(n.x) && Math.abs(n.y) >= Math.abs(n.z) ? [p.x, -p.z] : Math.abs(n.x) >= Math.abs(n.z) ? [-p.z * Math.sign(n.x || 1), p.y] : [p.x * Math.sign(n.z || 1), p.y]
    const target = [0, 1, 2].map((k) => {
        const u = UV.getX(best * 3 + k),
            v = UV.getY(best * 3 + k)
        return [u * map.repeat[0] + map.offset[0], v * map.repeat[1] + map.offset[1]]
    })
    const src = pts.map(plane)
    // Solve [px py 1] · [k0 k1 k2] = t for u and v (Cramer's rule).
    const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
    const A = src.map(([x, y]) => [x, y, 1])
    const D = det(A)
    if (Math.abs(D) < 1e-12) return undefined
    const solve = (t: number[]) => [0, 1, 2].map((col) => det(A.map((row, i) => row.map((v, j) => (j === col ? t[i] : v)))) / D)
    const ku = solve(target.map((t) => t[0])),
        kv = solve(target.map((t) => t[1]))
    if (Math.abs(ku[0]) < 1e-9 || Math.abs(kv[1]) < 1e-9) return undefined
    const notes: string[] = []
    if (Math.abs(ku[1]) > 1e-6 * Math.abs(ku[0]) || Math.abs(kv[0]) > 1e-6 * Math.abs(kv[1]) || map.rotation) notes.push("the texture is rotated against the world axes")
    const total = axisArea[0] + axisArea[1] + axisArea[2]
    if (total > 0 && Math.max(...axisArea) / total < 0.9) notes.push("several faces carry the texture; the projection follows the largest one")
    if (map.wrap[0] !== map.wrap[1]) notes.push("different wrap modes on u and v; " + map.wrap[0] + " is used")
    const wrapFrac = (v: number, k: 0 | 1) => (map.wrap[k] === "repeat" ? r6(((v % 1) + 1) % 1) : r6(v))
    return { tile: [r6(1 / ku[0]), r6(1 / kv[1])], offset: [wrapFrac(ku[2], 0), wrapFrac(kv[2], 1)], ...(notes.length ? { approx: notes.join("; ") } : {}) }
}
export function convertCapture(cap: Capture, matches: AssetMatch[], opts: ConvertOptions): { world: World; report: ImportReport } {
    const source = cap.source.project + "/" + cap.source.map
    const world: World = opts.base ? structuredClone(opts.base) : emptyWorld(opts.name, opts.id)
    if (!opts.base) {
        world.ground.visible = false
        world.settings.roomLights = false
    }
    const props: Prop[] = [],
        blocks: Block[] = [],
        meshes: EditableMesh[] = [],
        groups: Group[] = [],
        lights: WorldLight[] = [],
        colliders: ManualCollider[] = []
    const deviations: Deviation[] = []
    const warnings: ImportReport["warnings"] = cap.warnings.map((w) => ({ code: w.code, message: w.message }))
    const runtimeMaterials: ImportReport["runtimeMaterials"] = []
    const keys: Record<string, string> = {}
    const used = new Set<string>()
    const uniqueId = (base: string, key: string) => {
        let id = (base + "-" + h36(source + "|" + key)).slice(0, 64)
        let n = 2
        while (used.has(id)) id = (base + "-" + h36(source + "|" + key + "|" + n++)).slice(0, 64)
        used.add(id)
        keys[id] = key
        return id
    }
    const info = (key: string, hash: string, name?: string): ImportInfo => ({ source, key, hash, ...(name ? { name: name.slice(0, 160) } : {}) })

    // ---------- Materials: one slot per distinct roughness/metalness/opacity, colours per element ----------
    type RenderState = { unlit?: true; side?: "back" | "double"; fog?: false; depthWrite?: false }
    const matSlots = new Map<string, { name: string; color: string; roughness: number; metalness: number; uses: number; state?: RenderState }>()
    const slotFor = (mid: unknown) => {
        const m = typeof mid === "number" ? cap.materials[mid] : undefined
        const rough = r6(m?.roughness ?? 0.9),
            metal = r6(m?.metalness ?? 0),
            opacity = m?.transparent ? r6(m?.opacity ?? 1) : 1
        // Render state (1.3.0): unlit (MeshBasicMaterial), back or double side, no fog, no depth writes (sky domes).
        const state: RenderState = {
            ...(m?.type === "MeshBasicMaterial" ? { unlit: true as const } : {}),
            ...(m?.side === 1 ? { side: "back" as const } : m?.side === 2 ? { side: "double" as const } : {}),
            ...(m?.fog === false ? { fog: false as const } : {}),
            ...(m?.depthWrite === false && !m?.transparent ? { depthWrite: false as const } : {}),
        }
        const stateKey = Object.keys(state).length ? "|" + JSON.stringify(state) : ""
        const key = rough + "|" + metal + "|" + opacity + stateKey
        let s = matSlots.get(key)
        if (!s) matSlots.set(key, (s = { name: "imp_" + (matSlots.size + 1), color: m?.color ?? "#ffffff", roughness: rough, metalness: metal, uses: 0, ...(stateKey ? { state } : {}) }))
        s.uses++
        if (opacity < 1) world.materials[s.name] = { color: s.color, roughness: rough, metalness: metal, opacity: Math.max(0.05, opacity), ...s.state }
        return { slot: s.name, color: m && !m.vertexColors ? m.color : undefined, material: m }
    }

    // ---------- Canvas textures (1.3.0): one slot per base slot, texture and fitted world projection ----------
    const texSlots = new Map<string, string>()
    const texUse = new Map<string, { id: string; width: number; height: number; slots: Set<string>; approx?: string }>()
    const texturedSlot = (base: string, map: CaptureMap, geo: T.BufferGeometry | undefined, M: T.Matrix4, what: string): string => {
        const t = cap.textures.find((x) => x.canvas === map.canvas)
        if (!t) return base
        const fit = geo ? fitProjection(geo, M, map) : undefined
        if (!fit) {
            warnings.push({ code: "TEXTURE_NO_UV", message: what + " has a canvas texture but no UVs to fit a projection; imported untextured" })
            return base
        }
        const tex = { id: t.sha256, tile: fit.tile, offset: fit.offset, wrap: map.wrap[0], ...(map.anisotropy > 1 ? { anisotropy: Math.min(16, Math.round(map.anisotropy)) } : {}) } as MaterialTexture
        const key = base + "|" + JSON.stringify(tex)
        let name = texSlots.get(key)
        if (!name) {
            const src = matSlots.get([...matSlots.keys()].find((k) => matSlots.get(k)!.name === base)!)!
            name = "imp_" + (matSlots.size + texSlots.size + 1) + "_tex"
            texSlots.set(key, name)
            world.materials[name] = { color: src.color, roughness: src.roughness, metalness: src.metalness, opacity: world.materials[base]?.opacity ?? 1, ...src.state, texture: tex }
        }
        let u = texUse.get(t.sha256)
        if (!u) texUse.set(t.sha256, (u = { id: t.sha256, width: t.width, height: t.height, slots: new Set() }))
        u.slots.add(name)
        if (fit.approx) {
            u.approx ??= fit.approx
            warnings.push({ code: "TEXTURE_APPROX", message: what + ": " + fit.approx })
        }
        return name
    }

    // ---------- Hierarchy ----------
    const objs = new Map(cap.objects.map((o) => [o.id, o]))
    const children = new Map<number, CaptureObject[]>()
    for (const o of cap.objects) if (o.parent >= 0) children.set(o.parent, [...(children.get(o.parent) ?? []), o])
    const dynamicIds = new Set(cap.dynamic.filter((d) => d.object >= 0).map((d) => d.object))
    const inGlb = (o: CaptureObject): boolean => {
        let p = objs.get(o.parent)
        while (p) {
            if (p.glb !== undefined && p.parent >= 0) return true
            p = objs.get(p.parent)
        }
        return false
    }
    const matchOf = (i: number) => matches[i]
    // Fingerprint -> matched asset (instanced copies of GLB geometry outside a glTF scene).
    const fpAsset = new Map<string, AssetMatch>()
    cap.assets.forEach((a, i) => {
        const m = matchOf(i)
        if (m?.status === "matched" && a.meshes.length === 1 && a.meshes[0].fingerprint) fpAsset.set(a.meshes[0].fingerprint, m)
    })
    // Groups that hold importable content (not the scene, not glTF subtrees).
    const keepGroup = new Map<number, string>()
    const hasContent = (o: CaptureObject): boolean => (children.get(o.id) ?? []).some((c) => !dynamicIds.has(c.id) && (c.geometry !== undefined || c.glb !== undefined || c.light || hasContent(c)))
    for (const o of cap.objects)
        if (o.parent >= 0 && o.glb === undefined && o.geometry === undefined && !o.light && !inGlb(o) && hasContent(o) && (o.type === "Group" || o.type === "Object3D")) {
            const key = "group:" + (o.name ?? "") + ":" + o.world.map((v) => Math.round(v * 1000)).join(",")
            keepGroup.set(o.id, uniqueId(slug(o.name ?? "group"), key))
        }
    const parentGroupOf = (o: CaptureObject): number | undefined => {
        let p = objs.get(o.parent)
        while (p) {
            if (keepGroup.has(p.id)) return p.id
            p = objs.get(p.parent)
        }
        return undefined
    }
    const worldOf = (o: CaptureObject) => new T.Matrix4().fromArray(o.world)
    /** Matrix relative to the kept parent group (or the world). */
    const localTo = (pid: number | undefined, m: T.Matrix4) => (pid === undefined ? m.clone() : worldOf(objs.get(pid)!).invert().multiply(m))
    for (const [oid, gid] of keepGroup) {
        const o = objs.get(oid)!
        const pid = parentGroupOf(o)
        const m = localTo(pid, worldOf(o))
        const d = decompose(m)
        if (d.shear > SHEAR_TOLERANCE) deviations.push({ id: gid, kind: "shear", message: "Group transform is sheared (" + d.shear.toFixed(4) + "); stored as nearest rotation and scale" })
        const f = toFields(m)
        groups.push({ id: gid, name: (o.name || "Group").slice(0, 64), position: f.position, yaw: f.yaw ?? 0, scale: f.scale ?? 1, ...(f.quaternion ? { quaternion: f.quaternion as Quat } : {}), ...(pid !== undefined ? { parent: keepGroup.get(pid) } : {}), import: info(keys[gid], transformHash(m), o.name) })
    }

    // ---------- Elements ----------
    const fieldsOf = (m: T.Matrix4, id: string) => {
        const d = decompose(m)
        if (d.shear > SHEAR_TOLERANCE) deviations.push({ id, kind: "shear", message: "Sheared transform (" + d.shear.toFixed(4) + ") stored as nearest rotation and scale" })
        const f = toFields(m)
        return { position: f.position, yaw: f.yaw ?? 0, ...(f.quaternion ? { quaternion: f.quaternion as Quat } : {}), scale: f.scale ?? 1 }
    }
    const addProp = (m: AssetMatch, matrix: T.Matrix4, pid: number | undefined, name: string | undefined, shadow: { cast: boolean; receive: boolean }, keyExtra = "") => {
        const local = localTo(pid, matrix)
        const pos = new T.Vector3().setFromMatrixPosition(matrix)
        const key = "prop:" + m.id + ":" + [pos.x, pos.y, pos.z].map((v) => Math.round(v * 1000)).join(",") + keyExtra
        const id = uniqueId(shortName(m), key)
        const f = fieldsOf(local, id)
        props.push({
            id,
            ref: { asset: m.id!, mode: "pinned", revision: m.revision },
            ...f,
            collider: "none",
            ...(pid !== undefined ? { parent: keepGroup.get(pid) } : {}),
            ...(shadow.cast && shadow.receive ? {} : { shadow }),
            import: info(key, transformHash(local), name),
        } as Prop)
        return id
    }
    const colorOfPiece = (c?: string, fallback?: string) => c ?? fallback
    const addPrimitive = (type: string, params: Record<string, unknown>, matrix: T.Matrix4, pid: number | undefined, color: string | undefined, slot: string, name: string | undefined, shadow: { cast: boolean; receive: boolean }, keyExtra = "") => {
        const local = localTo(pid, matrix)
        const pos = new T.Vector3().setFromMatrixPosition(matrix)
        const key = "prim:" + type + ":" + [pos.x, pos.y, pos.z].map((v) => Math.round(v * 1000)).join(",") + keyExtra
        const n = (k: string, dflt: number) => (typeof params[k] === "number" ? (params[k] as number) : dflt)
        const full = (k: string, d: number) => Math.abs(n(k, d) - d) < 1e-9
        const d = decompose(local)
        const s = d.scale.map(Math.abs)
        const shadowField = shadow.cast && shadow.receive ? {} : { shadow }
        let shape: Block["shape"] | undefined
        let size: Vec3 = [1, 1, 1]
        let half = 0.5
        let flip = false
        let taper: number | undefined
        let segments: number | undefined
        let blockName = name
        if (REBUILT.has(type) && d.shear <= SHEAR_TOLERANCE) {
            if (type === "BoxGeometry") {
                shape = "box"
                size = [n("width", 1) * s[0], n("height", 1) * s[1], n("depth", 1) * s[2]]
                half = n("height", 1) / 2
            } else if (type === "PlaneGeometry") {
                // A plane becomes a thin box lying in the plane's XY; rotate so its thin axis is local y.
                shape = "box"
                size = [n("width", 1) * s[0], 0.02, n("height", 1) * s[1]]
                // Local y is now the plane's back (-z): the box starts at the face and grows behind it, so the
                // visible surface stays where it was (a centred box raised floors by 1 cm and hid details on them).
                local.multiply(new T.Matrix4().makeRotationX(-Math.PI / 2))
                half = 0
                blockName = blockName ?? "plane"
                deviations.push({ id: "", kind: "approximation", message: "Plane at " + key + " imported as 2 cm box behind its face" })
            } else if (type === "CylinderGeometry" && full("thetaLength", Math.PI * 2) && !params.openEnded) {
                const rt = n("radiusTop", 1),
                    rb = n("radiusBottom", 1)
                const r = Math.max(rt, rb)
                size = [2 * r * s[0], n("height", 1) * s[1], 2 * r * s[2]]
                half = n("height", 1) / 2
                segments = Math.min(64, Math.max(3, n("radialSegments", 32)))
                if (Math.abs(rt - rb) < 1e-9) shape = "cylinder"
                else {
                    shape = "cone"
                    taper = r > 0 ? Math.min(rt, rb) / r : 0
                    flip = rt > rb
                }
            } else if (type === "ConeGeometry" && full("thetaLength", Math.PI * 2) && !params.openEnded) {
                shape = "cone"
                taper = 0
                size = [2 * n("radius", 1) * s[0], n("height", 1) * s[1], 2 * n("radius", 1) * s[2]]
                half = n("height", 1) / 2
                segments = Math.min(64, Math.max(3, n("radialSegments", 32)))
            } else if (type === "SphereGeometry" && full("phiLength", Math.PI * 2) && full("thetaLength", Math.PI) && full("thetaStart", 0)) {
                shape = "sphere"
                const r = n("radius", 1)
                size = [2 * r * s[0], 2 * r * s[1], 2 * r * s[2]]
                half = r
                segments = Math.min(64, Math.max(3, n("widthSegments", 32)))
            }
        }
        if (shape) {
            if (flip) local.multiply(new T.Matrix4().makeRotationX(Math.PI))
            const dd = decompose(local)
            // Block origin = bottom centre: move down half the (unscaled) height along local y.
            const bottom = new T.Vector3(0, -half, 0).applyMatrix4(local)
            const yaw = yawOf(dd.quaternion)
            const id = uniqueId(slug(blockName ?? shape), key)
            if (deviations.length && deviations[deviations.length - 1].id === "") deviations[deviations.length - 1].id = id
            blocks.push({
                id,
                ...(blockName ? { name: blockName.slice(0, 48) } : {}),
                shape,
                position: v3([bottom.x, bottom.y, bottom.z]),
                yaw: yaw !== undefined ? normAngle(yaw) : 0,
                ...(yaw === undefined ? { quaternion: dd.quaternion as Quat } : {}),
                size: size.map((v) => Math.max(0.01, r6(v))) as Vec3,
                material: slot,
                ...(color ? { color } : {}),
                ...(taper !== undefined ? { taper: r6(taper) } : {}),
                ...(segments ? { segments } : {}),
                collider: "none",
                ...(pid !== undefined ? { parent: keepGroup.get(pid) } : {}),
                ...shadowField,
                import: info(key, transformHash(local), name),
            } as Block)
            return
        }
        // Not a block: editable mesh rebuilt from the parameters.
        const g = primitiveGeometry(type, params)
        if (!g) {
            deviations.push({ id: key, kind: "unsupported", message: type + " has no recorded data and cannot be rebuilt; left out" })
            return
        }
        addMesh(g, matrix, pid, color, slot, name, MESH_KIND[type] ?? slug(type.replace(/Geometry$/, "")), shadow, key)
        g.dispose()
    }
    const addMesh = (g: T.BufferGeometry, matrix: T.Matrix4, pid: number | undefined, color: string | undefined, slot: string, name: string | undefined, kind: string, shadow: { cast: boolean; receive: boolean }, key: string) => {
        const local = localTo(pid, matrix)
        const id = uniqueId(slug(name ?? kind), "mesh:" + key)
        const d = decompose(local)
        const geo = g.index ? g : g
        let positions = Float32Array.from(geo.attributes.position.array as ArrayLike<number>)
        let fields: Record<string, unknown>
        if (d.shear > SHEAR_TOLERANCE) {
            // Bake the sheared transform into the vertices; the element itself keeps identity.
            const v = new T.Vector3()
            for (let i = 0; i < positions.length; i += 3) {
                v.set(positions[i], positions[i + 1], positions[i + 2]).applyMatrix4(local)
                positions[i] = v.x
                positions[i + 1] = v.y
                positions[i + 2] = v.z
            }
            fields = { position: [0, 0, 0], yaw: 0, scale: 1 }
            deviations.push({ id, kind: "shear", message: "Sheared transform baked into the mesh vertices" })
        } else fields = fieldsOf(local, id)
        const col = geo.attributes.color
        const data: EditableMesh["data"] = { positions: encodeF32(positions) }
        if (geo.index) data.index = encodeU32(geo.index.array as ArrayLike<number>)
        if (col) data.colors = encodeU8(Array.from({ length: col.count * 3 }, (_, i) => Math.round(Math.min(1, Math.max(0, col.array[i] as number)) * 255)))
        meshes.push({
            id,
            ...(name ? { name: name.slice(0, 64) } : {}),
            kind,
            ...fields,
            material: slot,
            ...(color && !col ? { color } : {}),
            data,
            draft: true,
            collider: "none",
            ...(pid !== undefined ? { parent: keepGroup.get(pid) } : {}),
            ...(shadow.cast && shadow.receive ? {} : { shadow }),
            import: info(keys[id], transformHash(local), name),
        } as EditableMesh)
        positions = new Float32Array(0)
    }
    /** Captured buffers as geometry; from/to (vertices) select a range of a non-indexed merged buffer. */
    const rawGeometry = (gd: NonNullable<Capture["geometries"][number]["data"]>, from = 0, to?: number) => {
        const g = new T.BufferGeometry()
        const P = new Float32Array(Uint8Array.from(Buffer.from(gd.positions, "base64")).buffer)
        const ranged = from > 0 || to !== undefined
        g.setAttribute("position", new T.BufferAttribute(ranged ? P.slice(from * 3, to === undefined ? undefined : to * 3) : P, 3))
        if (gd.index && !ranged) g.setIndex(new T.BufferAttribute(new Uint32Array(Uint8Array.from(Buffer.from(gd.index, "base64")).buffer), 1))
        if (gd.colors) {
            const C = Uint8Array.from(Buffer.from(gd.colors, "base64"))
            g.setAttribute("color", new T.BufferAttribute(Float32Array.from(ranged ? C.slice(from * 3, to === undefined ? undefined : to * 3) : C, (v) => v / 255), 3))
        }
        return g
    }

    const original = { meshes: 0, instancedMeshes: 0, triangles: 0 }
    let hidden = 0
    const propOfObject = new Map<number, string>()
    const produced = new Map<number, { blocks: string[]; meshes: string[]; props: string[]; groups: string[] }>()
    for (const o of cap.objects) {
        const mark = [blocks.length, meshes.length, props.length, groups.length]
        try {
        if (o.parent < 0) continue
        const glbRoot = o.glb !== undefined
        if (o.geometry !== undefined) {
            const g = cap.geometries[o.geometry]
            const count = o.instances?.count ?? 1
            if (o.instances) original.instancedMeshes++
            else original.meshes++
            original.triangles += g.triangles * count
        }
        if (inGlb(o)) {
            if (o.materialOverride && o.geometry !== undefined) {
                let root = objs.get(o.parent)!
                while (root.glb === undefined) root = objs.get(root.parent)!
                const mid = Array.isArray(o.material) ? o.material[0] : o.material
                const mat = typeof mid === "number" ? cap.materials[mid] : undefined
                runtimeMaterials.push({ prop: "object:" + root.id, material: mat?.type ?? "unknown", ...(mat?.shader ? { shader: mat.shader } : {}) })
            }
            continue
        }
        if (dynamicIds.has(o.id)) continue
        if (o.visible === false && !glbRoot) {
            hidden++
            continue
        }
        const pid = parentGroupOf(o)
        const shadow = { cast: !!o.castShadow, receive: !!o.receiveShadow }
        if (glbRoot && o.parent >= 0) {
            const m = matchOf(o.glb!)
            if (o.visible === false) {
                hidden++
                deviations.push({ id: "object:" + o.id, kind: "hidden", message: (m?.name ?? cap.assets[o.glb!].file) + " is hidden in the source and was left out" })
                continue
            }
            if (m?.status !== "matched") continue
            // Shadow flags of the GLB's meshes (all meshes of an asset share them in the source maps).
            const meshKids: CaptureObject[] = []
            const walk = (x: CaptureObject) => (children.get(x.id) ?? []).forEach((c) => (c.geometry !== undefined && meshKids.push(c), walk(c)))
            walk(o)
            const sh = meshKids.length ? { cast: meshKids.every((k) => k.castShadow), receive: meshKids.every((k) => k.receiveShadow) } : { cast: true, receive: true }
            const id = addProp(m, worldOf(o), pid, o.name && !/^(AuxScene|Scene)$/.test(o.name) ? o.name : undefined, sh)
            propOfObject.set(o.id, id)
            continue
        }
        if (o.light) {
            const kind = /Directional/.test(o.type) ? "directional" : /Hemisphere/.test(o.type) ? "hemisphere" : /Spot/.test(o.type) ? "spot" : /Ambient/.test(o.type) ? "ambient" : "point"
            const pos = new T.Vector3().setFromMatrixPosition(worldOf(o))
            const key = "light:" + kind + ":" + [pos.x, pos.y, pos.z].map((v) => Math.round(v * 1000)).join(",")
            const id = uniqueId(slug(o.name || kind), key)
            const L = o.light
            lights.push({
                id,
                ...(o.name ? { name: o.name.slice(0, 64) } : {}),
                kind,
                color: L.color,
                ...(L.groundColor ? { groundColor: L.groundColor } : {}),
                intensity: r6(L.intensity),
                position: v3([pos.x, pos.y, pos.z]),
                ...(L.target ? { target: v3(L.target) } : {}),
                ...(L.distance !== undefined && kind !== "directional" ? { distance: L.distance } : {}),
                ...(L.decay !== undefined && (kind === "point" || kind === "spot") ? { decay: L.decay } : {}),
                ...(L.angle !== undefined && kind === "spot" ? { angle: L.angle } : {}),
                ...(L.penumbra !== undefined && kind === "spot" ? { penumbra: L.penumbra } : {}),
                castShadow: !!o.castShadow,
                ...(L.shadow ? { shadow: { mapSize: L.shadow.mapSize, bias: L.shadow.bias, normalBias: L.shadow.normalBias, camera: L.shadow.camera } } : {}),
                import: info(key, transformHash(worldOf(o)), o.name),
            } as WorldLight)
            continue
        }
        if (o.geometry === undefined) {
            if (!keepGroup.has(o.id) && o.type !== "Object3D" && o.type !== "Group") warnings.push({ code: "UNSUPPORTED_OBJECT", message: o.type + " " + (o.name ?? o.id) + " is not imported" })
            continue
        }
        if (!/^(Mesh|InstancedMesh)$/.test(o.type)) {
            deviations.push({ id: "object:" + o.id, kind: "unsupported", message: o.type + " " + (o.name ?? "") + " is not imported (only meshes)" })
            continue
        }
        const g = cap.geometries[o.geometry]
        const mid = Array.isArray(o.material) ? o.material[0] : o.material
        const { slot, color, material } = slotFor(mid)
        if (material?.shader) runtimeMaterials.push({ prop: "object:" + o.id, material: material.type, shader: material.shader })
        const canvasMap = material?.map && typeof material.map === "object" ? (material.map as CaptureMap) : undefined
        if (material?.map && !canvasMap) warnings.push({ code: "TEXTURE", message: (o.name ?? "Mesh " + o.id) + " uses a " + material.map + " texture; colours were imported, the texture was not" })
        if (canvasMap && !g.primitive) warnings.push({ code: "TEXTURE_RAW", message: (o.name ?? "Mesh " + o.id) + " (merged or raw geometry) uses a canvas texture; only primitives are mapped, this one is imported untextured" })
        const base = worldOf(o)
        // Instance matrices (static instanced meshes) or the mesh itself.
        const mats: T.Matrix4[] = []
        if (o.instances) {
            const arr = new Float32Array(Uint8Array.from(Buffer.from(o.instances.matrices, "base64")).buffer)
            for (let i = 0; i < o.instances.count; i++) mats.push(base.clone().multiply(new T.Matrix4().fromArray(arr, i * 16)))
        } else mats.push(base)
        const instColors = o.instances?.colors ? new Float32Array(Uint8Array.from(Buffer.from(o.instances.colors, "base64")).buffer) : undefined
        const asset = g.fingerprint ? fpAsset.get(g.fingerprint) : undefined
        mats.forEach((M, i) => {
            const ic = instColors ? "#" + new T.Color(instColors[i * 3], instColors[i * 3 + 1], instColors[i * 3 + 2]).getHexString() : undefined
            const extra = mats.length > 1 ? "#" + i : ""
            if (asset) {
                addProp(asset, M, pid, o.name, shadow, extra)
                return
            }
            if (g.primitive) {
                const pm = g.primitive.matrix ? M.clone().multiply(new T.Matrix4().fromArray(g.primitive.matrix)) : M
                const pslot = canvasMap ? texturedSlot(slot, canvasMap, primitiveGeometry(g.primitive.type, g.primitive.parameters), pm, o.name ?? "Mesh " + o.id) : slot
                addPrimitive(g.primitive.type, g.primitive.parameters, pm, pid, ic ?? colorOfPiece(g.primitive.color, color), pslot, o.name, shadow, extra)
                return
            }
            if (g.merged) {
                // One group per merged mesh keeps the pieces together (and movable as one).
                const gkey = "merged:" + (o.name ?? "") + ":" + o.id + extra
                const gid = uniqueId(slug(o.name ?? "merged"), gkey)
                const local = localTo(pid, M)
                const f = toFields(local)
                groups.push({ id: gid, name: (o.name || "Merged mesh " + o.id).slice(0, 64), position: f.position, yaw: f.yaw ?? 0, scale: f.scale ?? 1, ...(f.quaternion ? { quaternion: f.quaternion as Quat } : {}), ...(pid !== undefined ? { parent: keepGroup.get(pid) } : {}), import: info(gkey, transformHash(local), o.name) })
                const fakeId = -1 - groups.length
                keepGroup.set(fakeId, gid)
                objs.set(fakeId, { ...o, id: fakeId, world: M.elements.slice() })
                const pieces = g.merged.pieces
                for (let k = 0; k < pieces.length; k++) {
                    const pc = pieces[k]
                    if (pc.raw) {
                        // Consecutive edited primitives (e.g. noise-displaced cones) become one raw mesh with their colours.
                        let end = k
                        while (end + 1 < pieces.length && pieces[end + 1].raw && pieces[end + 1].start === pieces[end].start + pieces[end].vertices) end++
                        if (!g.data) {
                            warnings.push({ code: "RAW_MISSING", message: "Edited primitives of merged mesh " + (o.name ?? o.id) + " have no captured vertices and are not imported" })
                        } else {
                            const raw = rawGeometry(g.data, pc.start, pieces[end].start + pieces[end].vertices)
                            const n = end - k + 1
                            addMesh(raw, M, fakeId, color, slot, (o.name ?? "merged") + " edited " + pc.type.replace(/Geometry$/, "").toLowerCase() + (n > 1 ? " ×" + n : ""), "unknown", shadow, gkey + ":raw@" + k)
                            raw.dispose()
                        }
                        k = end
                        continue
                    }
                    const pm = M.clone().multiply(pc.matrix ? new T.Matrix4().fromArray(pc.matrix) : new T.Matrix4())
                    addPrimitive(pc.type, pc.parameters, pm, fakeId, colorOfPiece(pc.color, color), slot, undefined, shadow, extra + "@" + k)
                }
                if (g.data && (g.data.rawFrom ?? 0) < g.vertices) {
                    const raw = rawGeometry(g.data, g.data.rawFrom ?? 0)
                    addMesh(raw, M, fakeId, color, slot, (o.name ?? "merged") + " rest", "unknown", shadow, gkey + ":rest")
                    raw.dispose()
                }
                return
            }
            if (g.data) {
                const raw = rawGeometry(g.data)
                addMesh(raw, M, pid, ic ?? color, slot, o.name, "unknown", shadow, "raw:" + o.id + extra)
                raw.dispose()
                return
            }
            deviations.push({ id: "object:" + o.id, kind: "unsupported", message: "Geometry of " + (o.name ?? "mesh " + o.id) + " was not recorded (too large); left out" })
        })
        } finally {
            // Elements this object produced (returned objects → markers and dynamic flags below).
            produced.set(o.id, { blocks: blocks.slice(mark[0]).map((x) => x.id), meshes: meshes.slice(mark[1]).map((x) => x.id), props: props.slice(mark[2]).map((x) => x.id), groups: groups.slice(mark[3]).map((x) => x.id) })
        }
    }

    // ---------- Returned runtime objects (1.3.0): marker "object" + dynamic flags ----------
    const markers: Marker[] = []
    const descendants = (id: number): number[] => (children.get(id) ?? []).flatMap((c) => [c.id, ...descendants(c.id)])
    for (const r of cap.returned) {
        const o = objs.get(r.object)
        if (!o) continue
        const got = { blocks: [] as string[], meshes: [] as string[], props: [] as string[], groups: [] as string[] }
        for (const id of [r.object, ...descendants(r.object)]) {
            const p = produced.get(id)
            if (p) for (const k of ["blocks", "meshes", "props", "groups"] as const) got[k].push(...p[k])
        }
        const gid = keepGroup.get(r.object)
        // One target: the kept group, else the single merged group / block / mesh the object became.
        const target: Record<string, string> =
            gid !== undefined
                ? { group: gid }
                : got.groups.length === 1
                  ? { group: got.groups[0] }
                  : got.blocks.length === 1 && !got.meshes.length && !got.groups.length
                    ? { block: got.blocks[0] }
                    : got.meshes.length === 1 && !got.blocks.length && !got.groups.length
                      ? { mesh: got.meshes[0] }
                      : {}
        const what = r.source + (r.path === "$" ? "" : r.path)
        if (!Object.keys(target).length) {
            warnings.push({ code: "RETURNED_UNMAPPED", message: what + " (" + (o.name ?? o.type) + ") produced " + (got.blocks.length + got.meshes.length + got.props.length) + " elements without a common group; no marker" })
            continue
        }
        const [kind, id] = Object.entries(target)[0]
        if (r.mode === "dynamic") {
            const coll = kind === "group" ? groups : kind === "block" ? blocks : meshes
            const el = (coll as { id: string; dynamic?: boolean }[]).find((x) => x.id === id)
            if (el) el.dynamic = true
            if (got.props.length) warnings.push({ code: "RETURNED_PROPS", message: what + " holds " + got.props.length + " library props; they stay in props.glb and move via world.prop(id)" })
        }
        const m = worldOf(o)
        const pos = new T.Vector3().setFromMatrixPosition(m)
        const yaw = yawOf(decompose(m).quaternion)
        const mkey = "returned:" + r.source + r.path
        const mid = uniqueId(slug("obj-" + (r.source.split(".").pop() ?? "object")), mkey)
        const data: Record<string, string | number | boolean> = { source: r.source.slice(0, 200), path: r.path.slice(0, 200), ...(r.mode === "dynamic" ? target : { ref: kind + ":" + id }) }
        for (const [k, v] of Object.entries(r.data ?? {})) if (!(k in data) && Object.keys(data).length < 24) data[k.slice(0, 32)] = typeof v === "string" ? v.slice(0, 200) : v
        markers.push({ id: mid, kind: "object", ...(o.name ? { name: o.name.slice(0, 48) } : {}), position: v3([pos.x, pos.y, pos.z]), yaw: yaw !== undefined ? normAngle(yaw) : 0, data, import: info(mkey, transformHash(m), o.name) } as Marker)
    }

    for (const r of runtimeMaterials) {
        const id = propOfObject.get(Number(r.prop.slice(7)))
        if (r.prop.startsWith("object:") && id) r.prop = id
    }
    // ---------- Colliders ----------
    for (const c of cap.colliders) {
        const key = "collider:" + c.center.map((v) => Math.round(v * 1000)).join(",") + ":" + c.size.map((v) => Math.round(v * 1000)).join(",")
        const id = uniqueId("col", key)
        colliders.push({ id, name: c.site?.slice(0, 48), shape: "box", position: v3(c.center), yaw: 0, size: c.size.map((v) => Math.max(0.01, r6(v))) as Vec3, trigger: false, import: info(key, transformHash([...c.center, ...c.size]), c.site) } as ManualCollider)
    }

    // ---------- Environment ----------
    const env = { ...world.environment }
    if (typeof cap.environment.background === "string") env.background = cap.environment.background
    else if (cap.environment.background) warnings.push({ code: "BACKGROUND", message: "Scene background is a " + cap.environment.background.type + "; not imported" })
    if (cap.environment.fog) {
        env.fog = { enabled: true, density: Math.min(0.2, cap.environment.fog.density ?? env.fog.density) }
        env.fogColor = cap.environment.fog.color
        env.fogMode = cap.environment.fog.type
        if (cap.environment.fog.type === "linear") Object.assign(env, { fogNear: cap.environment.fog.near, fogFar: cap.environment.fog.far })
    } else env.fog = { enabled: false, density: env.fog.density }
    if (lights.length) {
        env.presetLights = false
        if (lights.some((l) => l.castShadow)) env.shadows = lights.some((l) => (l.shadow?.mapSize ?? 0) >= 2048) ? "high" : "low"
    }
    world.environment = env
    for (const s of matSlots.values()) if (!world.materials[s.name]) world.materials[s.name] = { color: s.color, roughness: s.roughness, metalness: s.metalness, opacity: 1, ...s.state }

    // Merge into the world (base: replace imported elements of the same source; keep everything else).
    const fromSource = (x: { import?: ImportInfo }) => x.import?.source === source
    world.props = [...world.props.filter((x) => !fromSource(x)), ...props]
    world.blocks = [...world.blocks.filter((x) => !fromSource(x)), ...blocks]
    world.meshes = [...world.meshes.filter((x) => !fromSource(x)), ...meshes]
    world.groups = [...world.groups.filter((x) => !fromSource(x)), ...groups]
    world.lights = [...world.lights.filter((x) => !fromSource(x)), ...lights]
    world.colliders = [...world.colliders.filter((x) => !fromSource(x)), ...colliders]
    world.markers = [...world.markers.filter((x) => !fromSource(x)), ...markers]

    // ---------- Report ----------
    const classified: Record<string, number> = {}
    for (const b of blocks) {
        const [w, h, d] = b.size
        const cls =
            b.shape !== "box"
                ? b.shape
                : b.quaternion && h <= 0.4 && w * d > 2
                  ? "roof"
                  : h >= 1.5 && Math.min(w, d) <= 0.6 && Math.max(w, d) >= 1.5
                    ? "wall"
                    : h <= 0.35 && w >= 1.5 && d >= 1.5
                      ? "floor"
                      : h <= 0.4 && Math.max(w, d) >= 0.8
                        ? "step"
                        : "box"
        classified[cls] = (classified[cls] ?? 0) + 1
        if (!b.name && cls !== "box" && cls !== b.shape) b.name = cls
    }
    const rep = new Map<string, { shape: string; size: Vec3; color?: string; count: number }>()
    for (const b of blocks) {
        const k = b.shape + "|" + b.size.map((v) => v.toFixed(3)).join("x") + "|" + (b.color ?? "")
        const e = rep.get(k) ?? { shape: b.shape, size: b.size, ...(b.color ? { color: b.color } : {}), count: 0 }
        e.count++
        rep.set(k, e)
    }
    const repeated = [...rep.values()].filter((e) => e.count >= 3).sort((a, b) => b.count - a.count).slice(0, 40)
    const unresolved = matches.filter((m) => m.status === "unresolved" || m.status === "ambiguous").map((m) => ({ file: m.file, instances: m.instances, ...(m.note ? { note: m.note } : {}), ...(m.candidates ? { candidates: m.candidates } : {}) }))
    for (const u of unresolved) if (u.instances) warnings.push({ code: "UNRESOLVED_ASSET", message: u.file + " (" + u.instances + " placements) has no confirmed Forma asset and was not imported" })
    if (hidden) warnings.push({ code: "HIDDEN", message: hidden + " hidden objects were left out" })
    for (const d of cap.dynamic) warnings.push({ code: "DYNAMIC", message: (d.name ?? d.type ?? d.created ?? "object " + d.object) + ": " + d.reason + " (runtime effect, not imported)" })
    for (const r of runtimeMaterials) warnings.push({ code: "RUNTIME_MATERIAL", message: r.prop + " gets a " + r.material + " at runtime; the static import keeps the asset material" })
    const matched = matches.filter((m) => m.status === "matched")
    const triEstimate = props.reduce((s, p) => s + (matched.find((m) => m.id === p.ref!.asset)?.triangles ?? 0), 0)
    const drawKeys = new Set(props.map((p) => p.ref!.asset + "|" + (p.shadow ? p.shadow.cast + "" + p.shadow.receive : "") + (Array.isArray(p.scale) && p.scale[0] * p.scale[1] * p.scale[2] < 0 ? "m" : "")))
    const report: ImportReport = {
        format: "forma.import.report",
        version: 1,
        importId: opts.importId,
        at: opts.at,
        source,
        captureHash: opts.captureHash,
        ...(cap.source.commit ? { commit: cap.source.commit } : {}),
        counts: {
            objects: cap.objects.length - 1,
            props: props.length,
            reusedAssets: new Set(props.map((p) => p.ref!.asset)).size,
            blocks: blocks.length,
            meshes: meshes.length,
            groups: groups.length,
            colliders: colliders.length,
            lights: lights.length,
            materials: cap.materials.length,
            unresolvedAssets: unresolved.length,
            dynamic: cap.dynamic.length,
            ...(markers.length ? { objectMarkers: markers.length } : {}),
            hidden,
            deviations: deviations.length,
        },
        assets: matches,
        unresolved,
        dynamic: cap.dynamic.map((d) => ({ object: d.object, ...(d.name ? { name: d.name } : {}), ...(d.type ? { type: d.type } : {}), reason: d.reason })),
        runtimeMaterials,
        classified,
        repeated,
        deviations,
        warnings,
        materials: [...matSlots.values()],
        ...(texUse.size ? { textures: [...texUse.values()].map((u) => ({ id: u.id, width: u.width, height: u.height, slots: [...u.slots], ...(u.approx ? { approximate: u.approx } : {}) })) } : {}),
        lights: lights.map((l) => ({ id: l.id, kind: l.kind, intensity: l.intensity, castShadow: l.castShadow })),
        performance: {
            original,
            estimated: { triangles: triEstimate, drawCalls: drawKeys.size + new Set(blocks.map((b) => b.material)).size /* blocks of one material share a mesh (vertex colours) */ + meshes.length, colliders: colliders.length, props: props.length, blocks: blocks.length, meshes: meshes.length },
        },
        keys,
    }
    const est = report.performance.estimated
    if (est.triangles > world.settings.budget.triangles * 0.8) world.settings.budget.triangles = Math.ceil((est.triangles * 1.5) / 1000) * 1000
    world.imports = [...world.imports, { id: opts.importId, at: opts.at, kind: (opts.base ? "reimport" : "import") as "import" | "reimport", source, captureHash: opts.captureHash, revision: 0, counts: Object.fromEntries(Object.entries(report.counts).filter(([, v]) => typeof v === "number")), warnings: warnings.length }].slice(-200)
    return { world: parseWorld(world), report }
}
