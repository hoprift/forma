/**
 * Three.js objects for compiled worlds. Used by the World workspace, the headless preview and the GLB export.
 *
 * Solids are merged into one mesh per (level, material, cover) so a building costs a few dozen draw calls. "cover"
 * meshes hold ceilings and roofs and can be hidden for plan views. Every merged mesh keeps a triangle -> element table
 * for picking. Library props are rendered through the scene pipeline (SceneContent) from propsScene().
 */
import * as T from "three"
import { CYL_SEGMENTS, type Compiled, type CompiledCollider, type Solid } from "./kit"
import { mat as materialOf, type World, type Marker, type Vec3 } from "./schema"
import { parseScene, SCENE_FORMAT, type Scene } from "../scenes/schema"
import { tiltEuler } from "../terrain/placement"

const COVER = new Set(["ceiling", "roof"])
export type WorldMeshInfo = { level: number; material: string; cover: boolean; sources: string[]; faceSource: Uint32Array }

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
function localTris(s: Solid, pos: number[], nor: number[]) {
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
    const n = CYL_SEGMENTS
    const ring = (yy: number) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * x, yy, Math.sin((i / n) * Math.PI * 2) * z] as Vec3)
    const top = ring(y),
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

export type BuildOptions = { shadows?: boolean }
const matCache = new WeakMap<object, Map<string, T.MeshStandardMaterial>>()
/** Shared materials per world material table (the editor rebuilds geometry often, materials rarely). */
export function materialFor(w: World, name: string): T.MeshStandardMaterial {
    let cache = matCache.get(w.materials)
    if (!cache) matCache.set(w.materials, (cache = new Map()))
    const m = materialOf(w, name)
    const key = name + m.color + m.roughness + m.metalness + m.opacity
    let out = cache.get(key)
    if (!out) {
        out = new T.MeshStandardMaterial({ color: m.color, roughness: m.roughness, metalness: m.metalness, transparent: m.opacity < 1, opacity: m.opacity, depthWrite: m.opacity >= 1, flatShading: true })
        out.name = name
        cache.set(key, out)
    }
    return out
}

/** Merge solids into meshes. Returns a group whose children are named "L<level>_<material>[_cover]". */
export function buildSolids(w: World, c: Compiled, opts: BuildOptions = {}): T.Group {
    const group = new T.Group()
    group.name = "World geometry"
    const buckets = new Map<string, { level: number; mat: string; cover: boolean; pos: number[]; nor: number[]; faces: number[]; sources: string[]; srcIndex: Map<string, number> }>()
    const lp: number[] = [],
        ln: number[] = []
    for (const s of c.solids) {
        const cover = COVER.has(s.role)
        const key = s.level + "|" + s.mat + "|" + (cover ? 1 : 0)
        let b = buckets.get(key)
        if (!b) buckets.set(key, (b = { level: s.level, mat: s.mat, cover, pos: [], nor: [], faces: [], sources: [], srcIndex: new Map() }))
        lp.length = 0
        ln.length = 0
        localTris(s, lp, ln)
        tmpE.set(s.tilt ?? 0, s.yaw, 0, "YXZ")
        tmpQ.setFromEuler(tmpE)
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
    }
    for (const b of [...buckets.values()].sort((x, y) => x.level - y.level || x.mat.localeCompare(y.mat))) {
        const g = new T.BufferGeometry()
        g.setAttribute("position", new T.Float32BufferAttribute(b.pos, 3))
        g.setAttribute("normal", new T.Float32BufferAttribute(b.nor, 3))
        g.computeBoundingSphere()
        g.computeBoundingBox()
        const mesh = new T.Mesh(g, materialFor(w, b.mat))
        mesh.name = "L" + b.level + "_" + b.mat + (b.cover ? "_cover" : "")
        const info: WorldMeshInfo = { level: b.level, material: b.mat, cover: b.cover, sources: b.sources, faceSource: Uint32Array.from(b.faces) }
        mesh.userData = { world: info }
        mesh.castShadow = !!opts.shadows && b.mat !== "glass"
        mesh.receiveShadow = !!opts.shadows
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
        tmpE.set(k.tilt ?? 0, k.yaw, 0, "YXZ")
        const scale = k.shape === "sphere" ? new T.Vector3(k.s[0], k.s[0], k.s[0]) : k.shape === "capsule" ? new T.Vector3(k.s[0], k.s[1] / 2, k.s[0]) : new T.Vector3(...k.s)
        m.compose(new T.Vector3(...k.c), tmpQ.setFromEuler(tmpE), scale)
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
export const MARKER_COLORS: Record<Marker["kind"], number> = { spawn: 0x2fd27a, npc: 0xf2c84b, checkpoint: 0x4ea8ff, interact: 0xc77dff, trigger: 0xffa133, item: 0xff6b6b, waypoint: 0x9aa4b2 }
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
        if (mk.kind === "trigger") {
            const s = mk.size ?? [2, 2, 2]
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
/** Library props as a forma.scene (for SceneContent and the scene GLB export). */
export function propsScene(w: World): Scene {
    return parseScene({
        format: SCENE_FORMAT,
        id: "world_props",
        name: w.name,
        rules: { collision: false, groundAlign: false },
        environment: w.environment,
        instances: w.props.filter((p) => p.ref).map((p) => ({ id: p.id, ref: p.ref, position: p.position, rotation: tiltEuler(p.yaw, p.pitch, p.roll), scale: [p.scale, p.scale, p.scale] })),
    })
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
