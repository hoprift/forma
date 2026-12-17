import { markerZone } from "./schema"
/**
 * Three.js objects for compiled worlds. Used by the World workspace, the headless preview and the GLB export.
 *
 * Solids are merged into one mesh per (level, material, cover) so a building costs a few dozen draw calls. "cover"
 * meshes hold ceilings and roofs and can be hidden for plan views. Every merged mesh keeps a triangle -> element table
 * for picking. Library props are rendered through the scene pipeline (SceneContent) from propsScene().
 */
import * as T from "three"
import { CYL_SEGMENTS, type Compiled, type CompiledCollider, type Solid } from "./kit"
import { mat as materialOf, type World, type Marker, type Vec3, type MaterialTexture } from "./schema"
import { parseScene, SCENE_FORMAT, type Scene } from "../scenes/schema"
import { TransformResolver, decompose } from "./transform"
import {lightField,finishGeometry} from "./finish"
import { meshGeometry } from "./meshdata"

const COVER = new Set(["ceiling", "roof"])
export type WorldMeshInfo = { level: number; material: string; cover: boolean; sources: string[]; faceSource: Uint32Array; part?: string; sh?: Solid["sh"] }

function pushQuad(pos: number[], nor: number[], a: Vec3, b: Vec3, c: Vec3, d: Vec3) {
    pushTri(pos, nor, a, b, c)
    pushTri(pos, nor, a, c, d)
}
function pushTri(pos: number[], nor: number[], a: Vec3, b: Vec3, c: Vec3) {
    const ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2]
    const vx = c[0] - a[0],
        vy = c[1] - a[1],
        vz = c[2] - a[2]
    let nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx
    const l = Math.hypot(nx, ny, nz) || 1
    nx /= l
    ny /= l
    nz /= l
    pos.push(...a, ...b, ...c)
    nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz)
}
/** Local (centred) triangles of one solid, counter-clockwise from outside. */
export function localTris(s: Solid, pos: number[], nor: number[]) {
    const [w, h, d] = s.s
    const x = w / 2,
        y = h / 2,
        z = d / 2
    if (s.kind === "box") {
        pushQuad(pos, nor, [x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z])
        pushQuad(pos, nor, [-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z])
        pushQuad(pos, nor, [-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z])
        pushQuad(pos, nor, [-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z])
        pushQuad(pos, nor, [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z])
        pushQuad(pos, nor, [x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z])
        return
    }
    if (s.kind === "wedge") {
        // Full height at -z, zero at +z.
        pushQuad(pos, nor, [-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z])
        pushQuad(pos, nor, [x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z])
        pushQuad(pos, nor, [-x, -y, z], [x, -y, z], [x, y, -z], [-x, y, -z])
        pushTri(pos, nor, [x, -y, z], [x, -y, -z], [x, y, -z])
        pushTri(pos, nor, [-x, -y, -z], [-x, -y, z], [-x, y, -z])
        return
    }
    const n = s.seg ?? CYL_SEGMENTS
    if (s.kind === "sphere") {
        // UV sphere with flat facets: rings from the top pole to the bottom pole.
        const rings = Math.max(2, Math.round(n / 2))
        const pt = (i: number, j: number): Vec3 => {
            const th = (j / rings) * Math.PI,
                ph = (i / n) * Math.PI * 2
            return [Math.sin(th) * Math.cos(ph) * x, Math.cos(th) * y, Math.sin(th) * Math.sin(ph) * z]
        }
        for (let j = 0; j < rings; j++)
            for (let i = 0; i < n; i++) {
                const a = pt(i, j),
                    b = pt(i + 1, j),
                    c = pt(i + 1, j + 1),
                    d = pt(i, j + 1)
                if (j > 0) pushTri(pos, nor, a, b, d)
                if (j < rings - 1) pushTri(pos, nor, b, c, d)
            }
        return
    }
    const k = s.kind === "cone" ? (s.taper ?? 0) : 1
    const ring = (yy: number, f = 1) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * x * f, yy, Math.sin((i / n) * Math.PI * 2) * z * f] as Vec3)
    if (k < 1e-4) {
        // Pointed cone.
        const bot = ring(-y)
        const apex: Vec3 = [0, y, 0]
        for (let i = 0; i < n; i++) pushTri(pos, nor, bot[(i + 1) % n], bot[i], apex)
        for (let i = 1; i < n - 1; i++) pushTri(pos, nor, bot[0], bot[i], bot[i + 1])
        return
    }
    const top = ring(y, k),
        bot = ring(-y)
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n
        pushQuad(pos, nor, bot[j], bot[i], top[i], top[j])
    }
    for (let i = 1; i < n - 1; i++) {
        pushTri(pos, nor, top[0], top[i + 1], top[i])
        pushTri(pos, nor, bot[0], bot[i], bot[i + 1])
    }
}
const tmpM = new T.Matrix4(),
    tmpQ = new T.Quaternion(),
    tmpE = new T.Euler(0, 0, 0, "YXZ"),
    tmpV = new T.Vector3(),
    tmpN = new T.Matrix3(),
    one = new T.Vector3(1, 1, 1)

/**
 * World-projected UVs (Three.js convention) for non-indexed triangles: per triangle the dominant axis of its face
 * normal picks the plane, see materialTexture in schema.ts. matrix: local → world for meshes with a transform.
 */
export function projectUV(pos: ArrayLike<number>, t: MaterialTexture, matrix?: T.Matrix4): Float32Array {
    const n = Math.floor(pos.length / 9)
    const uv = new Float32Array(n * 6)
    const a = new T.Vector3(),
        b = new T.Vector3(),
        c = new T.Vector3(),
        e1 = new T.Vector3(),
        e2 = new T.Vector3()
    for (let f = 0; f < n; f++) {
        const o = f * 9
        a.set(pos[o], pos[o + 1], pos[o + 2])
        b.set(pos[o + 3], pos[o + 4], pos[o + 5])
        c.set(pos[o + 6], pos[o + 7], pos[o + 8])
        if (matrix) {
            a.applyMatrix4(matrix)
            b.applyMatrix4(matrix)
            c.applyMatrix4(matrix)
        }
        e1.subVectors(b, a).cross(e2.subVectors(c, a))
        const ax = Math.abs(e1.x),
            ay = Math.abs(e1.y),
            az = Math.abs(e1.z)
        ;[a, b, c].forEach((p, i) => {
            let u: number, v: number
            if (ay >= ax && ay >= az) [u, v] = [p.x, -p.z]
            else if (ax >= az) [u, v] = [-p.z * Math.sign(e1.x || 1), p.y]
            else [u, v] = [p.x * Math.sign(e1.z || 1), p.y]
            uv[f * 6 + i * 2] = u / t.tile[0] + t.offset[0]
            uv[f * 6 + i * 2 + 1] = v / t.tile[1] + t.offset[1]
        })
    }
    return uv
}
const texCache = new Map<string, T.Texture>()
/** Editor viewport: the texture asset from the dev server (/api/forma-textures/<id>.png). Not used in Node. */
function viewportTexture(t: MaterialTexture): T.Texture | undefined {
    if (typeof document === "undefined") return undefined
    const key = t.id + "|" + t.wrap + "|" + (t.anisotropy ?? 8)
    let tex = texCache.get(key)
    if (!tex) {
        tex = new T.TextureLoader().load("/api/forma-textures/" + t.id + ".png")
        tex.colorSpace = T.SRGBColorSpace
        tex.wrapS = tex.wrapT = t.wrap === "mirror" ? T.MirroredRepeatWrapping : t.wrap === "clamp" ? T.ClampToEdgeWrapping : T.RepeatWrapping
        tex.anisotropy = t.anisotropy ?? 8
        texCache.set(key, tex)
    }
    return tex
}
export type BuildOptions = { shadows?: boolean; /** Export: partition per solid index ("#k" chunk, "block:<id>" own node), see batch.ts. */ part?: string[] }
const matCache = new WeakMap<object, Map<string, T.MeshStandardMaterial | T.MeshBasicMaterial>>()
/** Shared materials per world material table (the editor rebuilds geometry often, materials rarely). */
export function materialFor(w: World, name: string, color?: string, vertexColors = false): T.MeshStandardMaterial | T.MeshBasicMaterial {
    let cache = matCache.get(w.materials)
    if (!cache) matCache.set(w.materials, (cache = new Map()))
    const m = materialOf(w, name)
    const key = name + (color ?? m.color) + m.roughness + m.metalness + m.opacity + (vertexColors ? "v" : "") + (m.texture ? "|" + m.texture.id + m.texture.wrap : "") + "|" + m.unlit + m.side + m.fog + m.depthWrite
    let out = cache.get(key)
    if (!out) {
        const common = { color: vertexColors ? "#ffffff" : (color ?? m.color), vertexColors, transparent: m.opacity < 1, opacity: m.opacity, depthWrite: m.depthWrite ?? m.opacity >= 1 }
        out = m.unlit ? new T.MeshBasicMaterial(common) : new T.MeshStandardMaterial({ ...common, roughness: m.roughness, metalness: m.metalness, flatShading: true })
        if (m.side) out.side = m.side === "back" ? T.BackSide : m.side === "double" ? T.DoubleSide : T.FrontSide
        if (m.fog === false) out.fog = false
        if (m.texture) out.map = viewportTexture(m.texture) ?? null
        out.name = name
        cache.set(key, out)
    }
    return out
}

/** Bucket order: unsplit first, then chunks #0, #1 … in number order, then dynamic blocks by ID. */
const cmpPart = (a: string, b: string) => (a === b ? 0 : !a ? -1 : !b ? 1 : a[0] === "#" && b[0] === "#" ? Number(a.slice(1)) - Number(b.slice(1)) : a[0] === "#" ? -1 : b[0] === "#" ? 1 : a < b ? -1 : 1)
/** Merge solids into meshes. Returns a group whose children are named "L<level>_<material>[_cover]". */
export function buildSolids(w: World, c: Compiled, opts: BuildOptions = {}): T.Group {
    const group = new T.Group()
    group.name = "World geometry"
    // One bucket per level, material and cover. Blocks with their own colours share it: a bucket with more than one
    // colour gets vertex colours (one draw call, like a merged mesh) instead of one mesh per colour.
    const buckets = new Map<string, { part: string; sh?: Solid["sh"]; level: number; mat: string; colors: Set<string | undefined>; vertexColor: (string | undefined)[]; cover: boolean; pos: number[]; nor: number[]; faces: number[]; sources: string[]; srcIndex: Map<string, number> }>()
    const lp: number[] = [],
        ln: number[] = []
    c.solids.forEach((s, si0) => {
        const cover = COVER.has(s.role)
        const part = opts.part?.[si0] ?? ""
        // Blocks without full shadows (imported water, backdrops) get their own mesh with the right flags.
        const key = s.level + "|" + s.mat + "|" + (cover ? 1 : 0) + (s.sh ? "|s" + s.sh : "") + (part ? "|" + part : "")
        let b = buckets.get(key)
        if (!b) buckets.set(key, (b = { part, ...(s.sh ? { sh: s.sh } : {}), level: s.level, mat: s.mat, colors: new Set(), vertexColor: [], cover, pos: [], nor: [], faces: [], sources: [], srcIndex: new Map() }))
        b.colors.add(s.color)
        lp.length = 0
        ln.length = 0
        localTris(s, lp, ln)
        if (s.q) tmpQ.set(s.q[0], s.q[1], s.q[2], s.q[3])
        else tmpQ.setFromEuler(tmpE.set(s.tilt ?? 0, s.yaw, 0, "YXZ"))
        tmpM.compose(tmpV.set(s.c[0], s.c[1], s.c[2]), tmpQ, one)
        tmpN.getNormalMatrix(tmpM)
        const v = new T.Vector3()
        for (let i = 0; i < lp.length; i += 3) {
            v.set(lp[i], lp[i + 1], lp[i + 2]).applyMatrix4(tmpM)
            b.pos.push(v.x, v.y, v.z)
            v.set(ln[i], ln[i + 1], ln[i + 2]).applyMatrix3(tmpN).normalize()
            b.nor.push(v.x, v.y, v.z)
        }
        let si = b.srcIndex.get(s.src)
        if (si === undefined) b.srcIndex.set(s.src, (si = b.sources.push(s.src) - 1))
        for (let t = 0; t < lp.length / 9; t++) b.faces.push(si)
        for (let i = 0; i < lp.length / 3; i++) b.vertexColor.push(s.color)
    })
    const field=lightField(w,c)
    for (const b of [...buckets.values()].sort((x, y) => x.level - y.level || x.mat.localeCompare(y.mat) || (x.sh ?? "").localeCompare(y.sh ?? "") || cmpPart(x.part, y.part))) {
        const g = new T.BufferGeometry()
        g.setAttribute("position", new T.Float32BufferAttribute(b.pos, 3))
        g.setAttribute("normal", new T.Float32BufferAttribute(b.nor, 3))
        const tex = materialOf(w, b.mat).texture
        if (tex) g.setAttribute("uv", new T.BufferAttribute(projectUV(b.pos, tex), 2))
        const single = b.colors.size === 1 ? [...b.colors][0] : undefined
        const mixed = b.colors.size > 1
        if (mixed) {
            // Linear vertex colours, as THREE.Color converts the sRGB hex values; blocks without colour use the material's.
            const base = materialOf(w, b.mat).color
            const cache = new Map<string | undefined, T.Color>()
            const col = new Float32Array(b.vertexColor.length * 3)
            b.vertexColor.forEach((hex, i) => {
                let c = cache.get(hex)
                if (!c) cache.set(hex, (c = new T.Color(hex ?? base)))
                col[i * 3] = c.r
                col[i * 3 + 1] = c.g
                col[i * 3 + 2] = c.b
            })
            g.setAttribute("color", new T.BufferAttribute(col, 3))
        }
        g.computeBoundingSphere()
        g.computeBoundingBox()
        const painted=finishGeometry(w,g,b.mat,single,field)
        const mesh = new T.Mesh(g, materialFor(w, b.mat, single, mixed||painted))
        mesh.name = b.part.startsWith("block:") ? b.part : "L" + b.level + "_" + b.mat + (single ? "_" + single.slice(1) : "") + (b.cover ? "_cover" : "") + (b.sh ? "_shadow" + (b.sh === "c" ? "Cast" : b.sh === "r" ? "Receive" : "Off") : "") + b.part
        const info: WorldMeshInfo = { level: b.level, material: b.mat, cover: b.cover, sources: b.sources, faceSource: Uint32Array.from(b.faces), ...(b.part ? { part: b.part } : {}), ...(b.sh ? { sh: b.sh } : {}) }
        mesh.userData = { world: info }
        mesh.castShadow = !!opts.shadows && b.mat !== "glass" && (!b.sh || b.sh === "c")
        mesh.receiveShadow = !!opts.shadows && (!b.sh || b.sh === "r")
        group.add(mesh)
    }
    return group
}
/** Element ID under a raycast hit on a world mesh. */
export function sourceOf(hit: T.Intersection): string | undefined {
    const info = (hit.object.userData as { world?: WorldMeshInfo }).world
    if (!info || hit.faceIndex == null) return undefined
    return info.sources[info.faceSource[hit.faceIndex]]
}
/** Show levels up to `cut` and hide ceilings/roofs of the cut level and above (plan view). Without cut everything shows. */
export function applyLevels(group: T.Object3D, opts: { cut?: number; hidden?: Set<number>; covers?: boolean }) {
    group.traverse((o) => {
        const info = (o.userData as { world?: WorldMeshInfo; level?: number }).world
        const level = info?.level ?? (o.userData as { level?: number }).level
        if (level === undefined) return
        let visible = !opts.hidden?.has(level)
        if (opts.cut !== undefined && level > opts.cut) visible = false
        if (info?.cover && (opts.covers === false || (opts.cut !== undefined && level >= opts.cut))) visible = false
        o.visible = visible
    })
}

// ---------- Colliders, markers, player ----------
const COLLIDER_COLORS = { auto: 0x35d0ff, manual: 0xff4fd8, trigger: 0xffa133 }
const WEDGE_EDGES = [
    [0, 1],
    [1, 2],
    [2, 0],
    [3, 4],
    [4, 5],
    [5, 3],
    [0, 3],
    [1, 4],
    [2, 5],
]
/** Wireframe of all colliders (collision view). */
export function buildColliders(c: Compiled, filter?: (k: CompiledCollider) => boolean): T.Group {
    const group = new T.Group()
    group.name = "Colliders"
    const buckets: Record<keyof typeof COLLIDER_COLORS, number[]> = { auto: [], manual: [], trigger: [] }
    const box = new T.EdgesGeometry(new T.BoxGeometry(1, 1, 1))
    const cyl = new T.EdgesGeometry(new T.CylinderGeometry(0.5, 0.5, 1, 12, 1))
    const sph = new T.EdgesGeometry(new T.IcosahedronGeometry(1, 1))
    const m = new T.Matrix4()
    const v = new T.Vector3()
    for (const k of c.colliders) {
        if (k.src === "ground" || (filter && !filter(k))) continue
        const out = buckets[k.trigger ? "trigger" : k.auto ? "auto" : "manual"]
        if (k.shape === "convex" && k.points) {
            for (const [a, b] of WEDGE_EDGES) out.push(...k.points[a], ...k.points[b])
            continue
        }
        const src = k.shape === "cylinder" ? cyl : k.shape === "sphere" || k.shape === "capsule" ? sph : box
        if (k.q) tmpQ.set(k.q[0], k.q[1], k.q[2], k.q[3])
        else tmpQ.setFromEuler(tmpE.set(k.tilt ?? 0, k.yaw, 0, "YXZ"))
        const scale = k.shape === "sphere" ? new T.Vector3(k.s[0], k.s[0], k.s[0]) : k.shape === "capsule" ? new T.Vector3(k.s[0], k.s[1] / 2, k.s[0]) : new T.Vector3(...k.s)
        m.compose(new T.Vector3(...k.c), tmpQ, scale)
        const p = src.getAttribute("position")
        for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(m)
            out.push(v.x, v.y, v.z)
        }
    }
    for (const [kind, pos] of Object.entries(buckets)) {
        if (!pos.length) continue
        const g = new T.BufferGeometry()
        g.setAttribute("position", new T.Float32BufferAttribute(pos, 3))
        const lines = new T.LineSegments(g, new T.LineBasicMaterial({ color: COLLIDER_COLORS[kind as keyof typeof COLLIDER_COLORS], depthTest: false, transparent: true, opacity: 0.85 }))
        lines.renderOrder = 20
        lines.name = "Colliders " + kind
        group.add(lines)
    }
    box.dispose()
    cyl.dispose()
    sph.dispose()
    return group
}
export const MARKER_COLORS: Record<Marker["kind"], number> = { spawn: 0x2fd27a, npc: 0xf2c84b, checkpoint: 0x4ea8ff, goal: 0x42ebdb, interact: 0xc77dff, trigger: 0xffa133, item: 0xff6b6b, waypoint: 0x9aa4b2, emitter: 0x7ee0d8, object: 0xe879f9 }
/** Marker gizmos: a coloured pin with a direction arrow; trigger zones as translucent boxes. */
export function buildMarkers(w: World, height = 1.8): T.Group {
    const group = new T.Group()
    group.name = "Markers"
    for (const mk of w.markers) {
        const color = MARKER_COLORS[mk.kind]
        const o = new T.Group()
        o.name = "marker:" + mk.id
        o.userData = { marker: mk.id }
        o.position.set(...mk.position)
        o.rotation.y = mk.yaw
        const mat = new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthTest: true })
        const s = markerZone(mk)
        if (s) {
            const zone = new T.Mesh(new T.BoxGeometry(...s).translate(0, s[1] / 2, 0), new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, depthWrite: false }))
            zone.userData = { marker: mk.id }
            o.add(zone)
        } else {
            const body = new T.Mesh(new T.CylinderGeometry(0.12, 0.2, height * 0.7, 10).translate(0, height * 0.35, 0), mat)
            const head = new T.Mesh(new T.SphereGeometry(0.17, 12, 8).translate(0, height * 0.82, 0), mat)
            const arrow = new T.Mesh(new T.ConeGeometry(0.12, 0.35, 8).rotateX(Math.PI / 2).translate(0, 0.08, 0.42), mat)
            const ring = new T.Mesh(new T.RingGeometry(0.28, 0.36, 24).rotateX(-Math.PI / 2).translate(0, 0.03, 0), mat)
            for (const x of [body, head, arrow, ring]) (x.userData = { marker: mk.id }), o.add(x)
        }
        group.add(o)
    }
    return group
}
/** Player reference: capsule with head, eye line and a 2 m measuring pole with 0.5 m ticks. */
export function playerFigure(p: World["settings"]["player"]): T.Group {
    const g = new T.Group()
    g.name = "Player reference"
    const skin = new T.MeshStandardMaterial({ color: 0xff7a45, roughness: 0.6, transparent: true, opacity: 0.85 })
    const r = p.radius
    const body = new T.Mesh(new T.CapsuleGeometry(r, Math.max(0.01, p.height - 2 * r - 0.25), 6, 16).translate(0, (p.height - 0.25) / 2, 0), skin)
    const head = new T.Mesh(new T.SphereGeometry(0.12, 16, 10).translate(0, p.height - 0.12, 0), skin)
    const eye = new T.Mesh(new T.BoxGeometry(0.22, 0.02, 0.1).translate(0, p.eye, 0.1), new T.MeshBasicMaterial({ color: 0x1b1d22 }))
    const pole = new T.Group()
    const mat = new T.MeshBasicMaterial({ color: 0xffffff })
    const alt = new T.MeshBasicMaterial({ color: 0xd2343a })
    for (let i = 0; i < 4; i++) {
        const seg = new T.Mesh(new T.BoxGeometry(0.03, 0.5, 0.03).translate(0, 0.25 + i * 0.5, 0), i % 2 ? alt : mat)
        pole.add(seg)
    }
    pole.position.set(r + 0.25, 0, 0)
    const foot = new T.Mesh(new T.RingGeometry(r - 0.02, r, 32).rotateX(-Math.PI / 2).translate(0, 0.02, 0), new T.MeshBasicMaterial({ color: 0xff7a45 }))
    g.add(body, head, eye, pole, foot)
    return g
}
/**
 * Library props as a forma.scene (for SceneContent in the editor). Positions, rotations and scales come from the
 * resolved world matrix (groups, pivots, quaternions). Sheared matrices are approximated here; worldPropsGlb in
 * export.ts and the runtime use the exact matrices.
 */
export function propsScene(w: World): Scene {
    const tr = new TransformResolver(w.groups)
    const e = new T.Euler()
    return parseScene({
        format: SCENE_FORMAT,
        id: "world_props",
        name: w.name,
        rules: { collision: false, groundAlign: false },
        environment: { preset: w.environment.preset, shadows: w.environment.shadows, fog: w.environment.fog },
        instances: w.props
            .filter((p) => p.ref)
            .map((p) => {
                const d = decompose(tr.world(p))
                e.setFromQuaternion(new T.Quaternion(...d.quaternion), "XYZ")
                return { id: p.id, ref: p.ref, position: d.position, rotation: [e.x, e.y, e.z], scale: d.scale }
            }),
    })
}
/** Editable meshes (world.meshes) as Three.js meshes: one per element, userData.worldMesh = id. */
export function buildEditableMeshes(w: World, opts: BuildOptions = {}): T.Group {
    const group = new T.Group()
    group.name = "Editable meshes"
    const tr = new TransformResolver(w.groups)
    for (const m of w.meshes) {
        let g = meshGeometry(m.data)
        const tex = materialOf(w, m.material).texture
        if (tex) {
            if (g.index) g = g.toNonIndexed()
            g.setAttribute("uv", new T.BufferAttribute(projectUV(g.getAttribute("position").array, tex, tr.world(m)), 2))
        }
        const painted=finishGeometry(w,g,m.material,m.color)
        const mesh = new T.Mesh(g, materialFor(w, m.material, m.color, !!m.data.colors||painted))
        mesh.name = m.name ?? m.id
        mesh.matrixAutoUpdate = false
        mesh.matrix.copy(tr.world(m))
        mesh.matrixWorldNeedsUpdate = true
        mesh.userData = { worldMesh: m.id, draft: m.draft, kind: m.kind }
        mesh.castShadow = !!opts.shadows && m.shadow?.cast !== false
        mesh.receiveShadow = !!opts.shadows && m.shadow?.receive !== false
        group.add(mesh)
    }
    return group
}
/**
 * Authored lights (world.lights) as Three.js lights, same construction as the runtime (forma-world.js makeLight):
 * position, target, distance, decay, angle, penumbra and shadow settings. userData.formaLight = id.
 */
export function buildWorldLights(w: World, opts: BuildOptions = {}): T.Group {
    const root = new T.Group()
    root.name = "World lights"
    for (const l of w.lights) {
        const c = new T.Color(l.color)
        let light: T.Light
        if (l.kind === "directional") light = new T.DirectionalLight(c, l.intensity)
        else if (l.kind === "point") light = new T.PointLight(c, l.intensity, l.distance ?? 0, l.decay ?? 2)
        else if (l.kind === "spot") light = new T.SpotLight(c, l.intensity, l.distance ?? 0, l.angle ?? Math.PI / 3, l.penumbra ?? 0, l.decay ?? 2)
        else if (l.kind === "hemisphere") light = new T.HemisphereLight(c, new T.Color(l.groundColor ?? "#444444"), l.intensity)
        else light = new T.AmbientLight(c, l.intensity)
        light.name = l.name ?? l.id
        light.userData = { formaLight: l.id }
        if (l.kind !== "ambient") light.position.set(...l.position)
        const target = (light as T.DirectionalLight).target
        if (target) {
            target.position.set(...(l.target ?? [0, 0, 0]))
            root.add(target)
        }
        const shadow = (light as T.DirectionalLight).shadow as T.LightShadow | undefined
        if (opts.shadows && l.castShadow && shadow) {
            light.castShadow = true
            const s = l.shadow
            if (s) {
                shadow.mapSize.set(s.mapSize, s.mapSize)
                shadow.bias = s.bias
                shadow.normalBias = s.normalBias
                if (s.camera) Object.assign(shadow.camera, s.camera)
            }
            ;(shadow.camera as T.OrthographicCamera).updateProjectionMatrix()
        }
        root.add(light)
    }
    return root
}
export function disposeObject(o: T.Object3D) {
    o.traverse((x) => {
        const m = x as T.Mesh
        m.geometry?.dispose()
        // Materials of world meshes are shared (materialFor); only per-object materials are disposed.
        ;(m.userData as { ghostMaterial?: T.Material }).ghostMaterial?.dispose()
        if (!(m.userData as { world?: unknown }).world) {
            const mat = m.material
            if (mat) for (const y of Array.isArray(mat) ? mat : [mat]) y.dispose()
        }
    })
}
