/**
 * Visible geometry derived from terrain rules: road surfaces with markings, kerbs, guardrails, fences, rails,
 * bridges (deck, parapets, pillars), river water and sea/lake surfaces with depth colours and animated waves.
 * Used by the editor viewport, previews and the GLB export. Everything is rebuilt from the profiles in compose.ts.
 */
import * as T from "three"
import { ROAD_DEFAULTS, type RoadProfile } from "./roads"
import type { TerrainState } from "./compose"
import { polyBounds, polyDistance } from "./compose"
import type { Terrain } from "./schema"
import { hash2 } from "../../forma-terrain.js"

type Buf = { pos: number[]; col: number[] }
const col = (hex: string) => {
    const c = new T.Color(hex)
    return [c.r, c.g, c.b]
}
function quad(b: Buf, a: number[], bb: number[], c: number[], d: number[], color: number[], jitter = 0) {
    const f = 1 + jitter
    for (const p of [a, bb, c, a, c, d]) {
        b.pos.push(p[0], p[1], p[2])
        b.col.push(color[0] * f, color[1] * f, color[2] * f)
    }
}
/** Oriented box (centre, size, yaw) as 12 triangles. */
function box(b: Buf, c: number[], s: number[], yaw: number, color: number[]) {
    const [hx, hy, hz] = [s[0] / 2, s[1] / 2, s[2] / 2]
    const cs = Math.cos(yaw),
        sn = Math.sin(yaw)
    const P = (x: number, y: number, z: number) => [c[0] + x * cs + z * sn, c[1] + y, c[2] - x * sn + z * cs]
    const v = [P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(-hx, hy, -hz), P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz)]
    const F = [
        [4, 5, 6, 7],
        [1, 0, 3, 2],
        [5, 1, 2, 6],
        [0, 4, 7, 3],
        [7, 6, 2, 3],
        [0, 1, 5, 4],
    ]
    for (const f of F) quad(b, v[f[0]], v[f[1]], v[f[2]], v[f[3]], color)
}
function toMesh(b: Buf, mat: T.Material, name: string) {
    const g = new T.BufferGeometry()
    g.setAttribute("position", new T.Float32BufferAttribute(b.pos, 3))
    g.setAttribute("color", new T.Float32BufferAttribute(b.col, 3))
    g.computeVertexNormals()
    g.computeBoundingSphere()
    const m = new T.Mesh(g, mat)
    m.name = name
    return m
}
let roadMat: T.MeshStandardMaterial | undefined
export function roadMaterial() {
    return (roadMat ??= Object.assign(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), {
        name: "terrain_roads",
    }))
}

/** All road, edge and bridge meshes of a terrain (one merged mesh per road; rivers as water). */
export function buildRoads(state: TerrainState, waterMat?: T.Material): T.Group {
    const group = new T.Group()
    group.name = "Roads"
    const t = state.terrain
    const slotColor = new Map(t.materials.map((m) => [m.id, m.color]))
    state.roads.forEach((p, ri) => {
        const road = t.roads.find((r) => r.id === p.id)
        if (!road) return
        const b: Buf = { pos: [], col: [] }
        const d = ROAD_DEFAULTS[p.kind]
        const surface = col(slotColor.get(road.material ?? d.material) ?? d.color)
        const lift = 0.02 + (ri % 8) * 0.003
        const S = p.samples
        const side = (q: (typeof S)[number], o: number, dy = 0) => [q.x - q.tz * o, q.y + lift + dy, q.z + q.tx * o]
        if (p.kind === "river") {
            const wb: Buf = { pos: [], col: [] }
            const wc = col(t.water.shallow)
            for (let i = 0; i + 1 < S.length; i++) {
                const a = S[i],
                    c = S[i + 1]
                const ya = a.y - 0.35,
                    yc = c.y - 0.35
                const ha = a.w / 2 + 0.6,
                    hc = c.w / 2 + 0.6
                quad(wb, [a.x + a.tz * ha, ya, a.z - a.tx * ha], [a.x - a.tz * ha, ya, a.z + a.tx * ha], [c.x - c.tz * hc, yc, c.z + c.tx * hc], [c.x + c.tz * hc, yc, c.z - c.tx * hc], wc)
            }
            if (wb.pos.length) {
                const m = toMesh(wb, waterMat ?? roadMaterial(), "river_" + p.id)
                m.userData = { road: p.id, kind: "river" }
                group.add(m)
            }
            return
        }
        const flat = p.kind !== "guardrail" && p.kind !== "fence"
        for (let i = 0; i + 1 < S.length; i++) {
            const a = S[i],
                c = S[i + 1]
            const ha = a.w / 2,
                hc = c.w / 2
            if (flat) {
                const jit = p.kind === "cobble" ? (hash2(i, ri) - 0.5) * 0.12 : p.kind === "dirt" || p.kind === "forest" ? (hash2(i, ri) - 0.5) * 0.08 : 0
                if (p.kind === "curb")
                    box(
                        b,
                        [(a.x + c.x) / 2, (a.y + c.y) / 2 + 0.075 - p.offset, (a.z + c.z) / 2],
                        [Math.hypot(c.x - a.x, c.z - a.z) + 0.02, 0.15 + p.offset, a.w],
                        Math.atan2(-(c.z - a.z), c.x - a.x),
                        surface
                    )
                else {
                    quad(b, side(a, -ha), side(a, ha), side(c, hc), side(c, -hc), surface, jit)
                    // Skirts down into the terrain hide the seam on slopes.
                    quad(b, side(a, -ha, -0.6), side(a, -ha), side(c, -hc), side(c, -hc, -0.6), surface)
                    quad(b, side(a, ha), side(a, ha, -0.6), side(c, hc, -0.6), side(c, hc), surface)
                }
                // Dashed centre line on wide asphalt roads.
                if (p.kind === "asphalt" && a.w >= 5 && Math.floor(a.s / 3) % 2 === 0) quad(b, side(a, -0.08, 0.012), side(a, 0.08, 0.012), side(c, 0.08, 0.012), side(c, -0.08, 0.012), col("#eceadf"))
            }
            if (p.kind === "rail") {
                const steel = col("#5b5f64"),
                    wood = col("#6a4a2f")
                for (const o of [-0.75, 0.75]) quad(b, side(a, o - 0.04, 0.18), side(a, o + 0.04, 0.18), side(c, o + 0.04, 0.18), side(c, o - 0.04, 0.18), steel)
                const n0 = Math.ceil(a.s / 0.7),
                    n1 = Math.floor(c.s / 0.7)
                for (let n = n0; n <= n1 && c.s > a.s; n++) {
                    const tt = (n * 0.7 - a.s) / (c.s - a.s)
                    box(b, [a.x + (c.x - a.x) * tt, a.y + (c.y - a.y) * tt + lift + 0.06, a.z + (c.z - a.z) * tt], [0.24, 0.12, 2.5], Math.atan2(-(c.z - a.z), c.x - a.x), wood)
                }
            }
        }
        // Edges: guardrail, fence and kerb along the sides (or the line itself for guardrail / fence roads).
        const edges = new Set<string>(road.edges ?? [])
        if (p.kind === "guardrail") edges.add("guardrail:0")
        if (p.kind === "fence") edges.add("fence:0")
        for (const e of edges) {
            const [kind, centre] = e.split(":")
            const offsets = centre ? [0] : [-1, 1]
            for (const sgn of offsets) {
                const off = (q: (typeof S)[number]) => (centre ? 0 : sgn * (q.w / 2 + (kind === "curb" ? 0.2 : 0.45)))
                const spacing = kind === "guardrail" ? 2 : kind === "fence" ? 2.5 : 0
                const color = col(kind === "guardrail" ? "#b7c3cc" : kind === "fence" ? "#a8743f" : "#c9c6bf")
                for (let i = 0; i + 1 < S.length; i++) {
                    const a = S[i],
                        c = S[i + 1]
                    const pa = side(a, off(a)),
                        pc = side(c, off(c))
                    if (kind === "curb")
                        box(
                            b,
                            [(pa[0] + pc[0]) / 2, (pa[1] + pc[1]) / 2 + 0.06, (pa[2] + pc[2]) / 2],
                            [Math.hypot(pc[0] - pa[0], pc[2] - pa[2]) + 0.02, 0.16, 0.3],
                            Math.atan2(-(pc[2] - pa[2]), pc[0] - pa[0]),
                            color
                        )
                    else {
                        const railY = kind === "guardrail" ? [0.55] : [0.45, 0.85]
                        for (const ry of railY)
                            quad(b, [pa[0], pa[1] + ry - 0.08, pa[2]], [pc[0], pc[1] + ry - 0.08, pc[2]], [pc[0], pc[1] + ry + 0.08, pc[2]], [pa[0], pa[1] + ry + 0.08, pa[2]], color)
                        const n0 = Math.ceil(a.s / spacing),
                            n1 = Math.floor(c.s / spacing)
                        for (let n = n0; n <= n1 && c.s > a.s; n++) {
                            const tt = (n * spacing - a.s) / (c.s - a.s)
                            const px = pa[0] + (pc[0] - pa[0]) * tt,
                                py = pa[1] + (pc[1] - pa[1]) * tt,
                                pz = pa[2] + (pc[2] - pa[2]) * tt
                            const hgt = kind === "guardrail" ? 0.75 : 1.05
                            box(b, [px, py + hgt / 2 - 0.1, pz], [0.1, hgt + 0.2, 0.1], 0, color)
                        }
                    }
                }
            }
        }
        // Bridges: deck, parapets and pillars down to the ground.
        const deck = col("#b9b2a6"),
            pillar = col("#9a948a")
        let lastPillar = -Infinity
        for (let i = 0; i + 1 < S.length; i++) {
            const a = S[i],
                c = S[i + 1]
            if (!a.bridge && !c.bridge) continue
            const ha = a.w / 2 + 0.4,
                hc = c.w / 2 + 0.4
            quad(b, side(a, -ha, -0.9), side(a, -ha), side(c, -hc), side(c, -hc, -0.9), deck)
            quad(b, side(a, ha), side(a, ha, -0.9), side(c, hc, -0.9), side(c, hc), deck)
            quad(b, side(a, ha, -0.9), side(a, -ha, -0.9), side(c, -hc, -0.9), side(c, hc, -0.9), deck)
            for (const o of [-1, 1]) {
                const oa = o * (ha - 0.15),
                    oc = o * (hc - 0.15)
                quad(b, side(a, oa - 0.15, 0.9), side(a, oa + 0.15, 0.9), side(c, oc + 0.15, 0.9), side(c, oc - 0.15, 0.9), deck)
                quad(b, side(a, oa + 0.15 * o, 0), side(a, oa + 0.15 * o, 0.9), side(c, oc + 0.15 * o, 0.9), side(c, oc + 0.15 * o, 0), deck)
                quad(b, side(a, oa - 0.15 * o, 0.9), side(a, oa - 0.15 * o, 0), side(c, oc - 0.15 * o, 0), side(c, oc - 0.15 * o, 0.9), deck)
            }
            if (a.bridge && a.s - lastPillar >= 14) {
                const ground = state.data.heightAt(a.x, a.z)
                const top = a.y + lift - 0.9
                if (top - ground > 1) {
                    box(b, [a.x, (top + ground - 0.5) / 2, a.z], [1.4, top - ground + 0.5, a.w * 0.6], Math.atan2(-a.tz, a.tx), pillar)
                    lastPillar = a.s
                }
            }
        }
        if (!b.pos.length) return
        const m = toMesh(b, roadMaterial(), "road_" + p.id)
        m.userData = { road: p.id, kind: p.kind }
        m.castShadow = true
        m.receiveShadow = true
        group.add(m)
    })
    return group
}

// ---------- Water ----------

/** Water material with depth colours (vertex colours), transparency and vertex waves (uniform uTime). */
export function waterMaterial(w: Terrain["water"]) {
    const m = new T.MeshStandardMaterial({
        vertexColors: true,
        transparent: true,
        opacity: w.opacity,
        roughness: w.reflect ? 0.06 : 0.35,
        metalness: w.reflect ? 0.35 : 0.05,
        flatShading: w.style === "lowpoly",
        depthWrite: false,
    })
    m.name = "terrain_water"
    const uniforms = { uTime: { value: 0 }, uWaves: { value: w.waves }, uSpeed: { value: w.speed } }
    m.userData.uniforms = uniforms
    m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uniforms)
        sh.vertexShader = sh.vertexShader
            .replace("#include <common>", "#include <common>\nuniform float uTime; uniform float uWaves; uniform float uSpeed;")
            .replace(
                "#include <begin_vertex>",
                "#include <begin_vertex>\nvec4 wp = modelMatrix * vec4(transformed, 1.0);\nfloat tt = uTime * uSpeed;\ntransformed.y += uWaves * (sin(wp.x * 0.35 + tt * 1.3) * cos(wp.z * 0.27 + tt) + 0.5 * sin((wp.x + wp.z) * 0.6 - tt * 1.7));"
            )
    }
    m.customProgramCacheKey = () => "forma-water"
    return m
}
/**
 * Water surfaces: sea (whole terrain plus margin) and lakes/ponds (grid over the outline). Vertex colours fade from
 * shallow to deep with the water depth above the terrain; shores get a light foam band.
 */
export function buildWater(state: TerrainState, mat?: T.Material): T.Group {
    const group = new T.Group()
    group.name = "Water"
    const t = state.terrain,
        w = t.water
    const m = mat ?? waterMaterial(w)
    const shallow = new T.Color(w.shallow),
        deep = new T.Color(w.deep),
        foam = new T.Color("#e8f4f2")
    const tmp = new T.Color()
    const colorAt = (x: number, z: number, level: number) => {
        const depth = level - (state.data.inside(x, z) ? state.data.heightAt(x, z) : level - w.depthFade * 3)
        tmp.copy(shallow).lerp(deep, Math.min(1, Math.max(0, depth / w.depthFade)))
        if (depth < 0.35) tmp.lerp(foam, 1 - Math.max(0, depth) / 0.35)
        return tmp
    }
    const surface = (x0: number, z0: number, x1: number, z1: number, level: number, inside: ((x: number, z: number) => boolean) | undefined, name: string) => {
        const span = Math.max(x1 - x0, z1 - z0)
        const cells = Math.min(160, Math.max(8, Math.round(span / Math.max(2, state.grid.cell * 2))))
        const dx = (x1 - x0) / cells,
            dz = (z1 - z0) / cells
        const pos: number[] = [],
            cl: number[] = []
        const v = (x: number, z: number) => {
            pos.push(x, level, z)
            const c = colorAt(x, z, level)
            cl.push(c.r, c.g, c.b)
        }
        for (let j = 0; j < cells; j++)
            for (let i = 0; i < cells; i++) {
                const ax = x0 + i * dx,
                    az = z0 + j * dz
                if (inside && !inside(ax + dx / 2, az + dz / 2)) continue
                // Skip cells well above the terrain everywhere (dry land) to save triangles.
                if (!inside && state.data.inside(ax + dx / 2, az + dz / 2)) {
                    const hs = [state.data.heightAt(ax, az), state.data.heightAt(ax + dx, az), state.data.heightAt(ax, az + dz), state.data.heightAt(ax + dx, az + dz)]
                    if (Math.min(...hs) > level + 1.5) continue
                }
                ;(v(ax, az), v(ax, az + dz), v(ax + dx, az + dz))
                ;(v(ax, az), v(ax + dx, az + dz), v(ax + dx, az))
            }
        if (!pos.length) return
        const g = new T.BufferGeometry()
        g.setAttribute("position", new T.Float32BufferAttribute(pos, 3))
        g.setAttribute("color", new T.Float32BufferAttribute(cl, 3))
        g.computeVertexNormals()
        g.computeBoundingSphere()
        const mesh = new T.Mesh(g, m)
        mesh.name = name
        mesh.renderOrder = 5
        mesh.userData = { water: name, level }
        group.add(mesh)
    }
    if (w.sea.enabled) {
        const r = state.fullRect()
        const pad = Math.max(r.x1 - r.x0, r.z1 - r.z0) * 0.6
        surface(r.x0 - pad, r.z0 - pad, r.x1 + pad, r.z1 + pad, w.sea.level, undefined, "sea")
    }
    for (const body of w.bodies) {
        const bb = polyBounds(body.points, 6)
        surface(bb.x0, bb.z0, bb.x1, bb.z1, body.level, (x, z) => polyDistance(body.points, x, z) < 3, body.id)
    }
    return group
}
