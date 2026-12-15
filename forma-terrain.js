// Forma terrain core for Three.js. One implementation for the Forma editor, the agent ops, the export and games:
// height, normal and material queries and chunked level-of-detail meshes come from this file everywhere, so a game
// samples exactly the surface the editor showed. Needs only three.
//
//   import { TerrainData, TerrainChunks, loadTerrain } from "./forma-terrain.js"
//   const data = await loadTerrain("./pack/terrain/")          // manifest.json + heights.bin (+ materials.bin, holes.bin)
//   const chunks = new TerrainChunks(data, { style: "lowpoly" }); scene.add(chunks.root)
//   renderer.setAnimationLoop(() => { chunks.update(camera); renderer.render(scene, camera) })
//   data.heightAt(x, z); data.normalAt(x, z); data.materialAt(x, z)  // metres, world space, y up
//   chunks.markDirty(x0, z0, x1, z1)                                 // after changing data.heights in a region
//   chunks.dispose()
//
// Grid: nx * nz vertices, vertex (i, j) at x = origin[0] + i * cell, z = origin[1] + j * cell, row-major (j * nx + i).
// Every cell is split along the diagonal from (i, j) to (i + 1, j + 1); heightAt interpolates on that triangle, so it
// matches the full-resolution mesh and the heightfield collider exactly.
import * as T from "three"

export const TERRAIN_FORMAT = "forma.terrain"
export const TERRAIN_VERSION = 1

export class TerrainData {
    /**
     * @param {{nx:number, nz:number, cell:number, origin:[number,number], heights:Float32Array, holes?:Uint8Array|null,
     *   matA?:Uint8Array|null, matB?:Uint8Array|null, matT?:Uint8Array|null, palette?:{id:string,name?:string,color:string}[]}} o
     */
    constructor(o) {
        this.nx = o.nx
        this.nz = o.nz
        this.cell = o.cell
        this.origin = o.origin
        this.heights = o.heights
        /** One byte per cell ((nx-1)*(nz-1)), 1 = hole. */
        this.holes = o.holes ?? null
        /** Per vertex: dominant material, second material and weight of the second (0..255). */
        this.matA = o.matA ?? null
        this.matB = o.matB ?? null
        this.matT = o.matT ?? null
        this.palette = o.palette ?? [{ id: "grass", color: "#6b8e47" }]
        this.size = [(o.nx - 1) * o.cell, (o.nz - 1) * o.cell]
    }
    /** Height of vertex (i, j), indices clamped to the grid. */
    h(i, j) {
        i = i < 0 ? 0 : i >= this.nx ? this.nx - 1 : i
        j = j < 0 ? 0 : j >= this.nz ? this.nz - 1 : j
        return this.heights[j * this.nx + i]
    }
    inside(x, z) {
        const u = (x - this.origin[0]) / this.cell,
            v = (z - this.origin[1]) / this.cell
        return u >= 0 && v >= 0 && u <= this.nx - 1 && v <= this.nz - 1
    }
    /** Surface height at a world position (exact on the full-resolution triangles; clamped at the border). */
    heightAt(x, z) {
        let u = (x - this.origin[0]) / this.cell,
            v = (z - this.origin[1]) / this.cell
        const mx = this.nx - 1,
            mz = this.nz - 1
        u = u < 0 ? 0 : u > mx ? mx : u
        v = v < 0 ? 0 : v > mz ? mz : v
        let i = Math.floor(u),
            j = Math.floor(v)
        if (i >= mx) i = mx - 1
        if (j >= mz) j = mz - 1
        if (i < 0) i = 0
        if (j < 0) j = 0
        const fx = u - i,
            fz = v - j
        const H = this.heights,
            nx = this.nx,
            k = j * nx + i
        const h00 = H[k],
            h10 = H[k + 1],
            h01 = H[k + nx],
            h11 = H[k + nx + 1]
        if (nx === 1 || this.nz === 1) return h00
        return fx >= fz ? h00 + (h10 - h00) * fx + (h11 - h10) * fz : h00 + (h11 - h01) * fx + (h01 - h00) * fz
    }
    /** Unit surface normal [x, y, z] of the triangle under the point. */
    normalAt(x, z, out = [0, 1, 0]) {
        let u = (x - this.origin[0]) / this.cell,
            v = (z - this.origin[1]) / this.cell
        const mx = this.nx - 1,
            mz = this.nz - 1
        u = Math.min(mx, Math.max(0, u))
        v = Math.min(mz, Math.max(0, v))
        const i = Math.max(0, Math.min(mx - 1, Math.floor(u))),
            j = Math.max(0, Math.min(mz - 1, Math.floor(v)))
        const fx = u - i,
            fz = v - j
        const c = this.cell,
            h00 = this.h(i, j),
            h10 = this.h(i + 1, j),
            h01 = this.h(i, j + 1),
            h11 = this.h(i + 1, j + 1)
        // Gradient of the triangle plane.
        const dx = fx >= fz ? (h10 - h00) / c : (h11 - h01) / c
        const dz = fx >= fz ? (h11 - h10) / c : (h01 - h00) / c
        const l = Math.hypot(dx, 1, dz)
        out[0] = -dx / l
        out[1] = 1 / l
        out[2] = -dz / l
        return out
    }
    /** Slope in degrees at a world position. */
    slopeAt(x, z) {
        const n = this.normalAt(x, z)
        return (Math.acos(Math.min(1, n[1])) * 180) / Math.PI
    }
    /** True if the point lies over a terrain opening (hole). */
    isHole(x, z) {
        if (!this.holes) return false
        const i = Math.floor((x - this.origin[0]) / this.cell),
            j = Math.floor((z - this.origin[1]) / this.cell)
        if (i < 0 || j < 0 || i >= this.nx - 1 || j >= this.nz - 1) return false
        return this.holes[j * (this.nx - 1) + i] === 1
    }
    /** Dominant surface material at a world position: {index, id, name, weight}. */
    materialAt(x, z) {
        const i = Math.round((x - this.origin[0]) / this.cell),
            j = Math.round((z - this.origin[1]) / this.cell)
        const k = Math.min(this.nz - 1, Math.max(0, j)) * this.nx + Math.min(this.nx - 1, Math.max(0, i))
        const a = this.matA ? this.matA[k] : 0,
            b = this.matB ? this.matB[k] : a,
            t = this.matT ? this.matT[k] / 255 : 0
        const index = t > 0.5 ? b : a
        const p = this.palette[index] ?? this.palette[0]
        return { index, id: p.id, name: p.name ?? p.id, weight: t > 0.5 ? t : 1 - t }
    }
    /**
     * Ray against the terrain surface. Returns {point, distance} or null. Marches at half a cell and refines by
     * bisection, so thin ridges are not skipped. Holes are transparent.
     */
    raycast(origin, dir, maxDist = 5000) {
        const step = Math.max(0.05, this.cell * 0.5)
        let prev = 0,
            prevAbove = origin[1] - this.heightAt(origin[0], origin[2])
        if (prevAbove < 0 && !this.isHole(origin[0], origin[2])) return null
        for (let t = step; t <= maxDist; t += step) {
            const x = origin[0] + dir[0] * t,
                y = origin[1] + dir[1] * t,
                z = origin[2] + dir[2] * t
            if (!this.inside(x, z)) {
                // Leaving the terrain on a downward ray: keep going only while it may still re-enter.
                if (dir[1] >= 0 && t > 2 * step) continue
            }
            const above = y - this.heightAt(x, z)
            if (above <= 0 && this.inside(x, z) && !this.isHole(x, z)) {
                let a = prev,
                    b = t
                for (let k = 0; k < 24; k++) {
                    const m = (a + b) / 2
                    const my = origin[1] + dir[1] * m
                    if (my - this.heightAt(origin[0] + dir[0] * m, origin[2] + dir[2] * m) > 0) a = m
                    else b = m
                }
                const d = (a + b) / 2
                const px = origin[0] + dir[0] * d,
                    pz = origin[2] + dir[2] * d
                return { point: [px, this.heightAt(px, pz), pz], distance: d }
            }
            prev = t
            prevAbove = above
        }
        return null
    }
    /** Height range of the whole grid. */
    range() {
        let lo = Infinity,
            hi = -Infinity
        for (const h of this.heights) {
            if (h < lo) lo = h
            if (h > hi) hi = h
        }
        return [lo, hi]
    }
}

// ---------- Chunk geometry ----------

/** Sample indices from a to b (inclusive) at the given step; the end is always included. */
function samples(a, b, step) {
    const out = []
    for (let i = a; i < b; i += step) out.push(i)
    out.push(b)
    return out
}
/** Deterministic 0..1 hash of two integers (face colour jitter). */
export function hash2(i, j) {
    let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
const linearCache = new Map()
/** Palette colour as linear RGB (vertex colours are linear in three). */
export function linearColor(hex) {
    let c = linearCache.get(hex)
    if (!c) {
        const col = new T.Color(hex)
        c = [col.r, col.g, col.b]
        linearCache.set(hex, c)
    }
    return c
}

/**
 * Geometry arrays of one chunk.
 *   data          TerrainData
 *   cx, cz        chunk index; the chunk covers cells [cx*size, cx*size+size) (clamped to the grid)
 *   size          cells per chunk side
 *   step          cell step of this level of detail (1, 2, 4 ...)
 *   nb            steps of the four neighbours {n, e, s, w}; coarser neighbours get their edge interpolated (no cracks)
 *   opts.style    "lowpoly" (flat facets, face colours) or "smooth" (shared vertices, smooth normals)
 *   opts.color    optional (i, j, out[3]) => void to colour vertices (overlays); default = material blend
 *   opts.jitter   face brightness variation in low-poly mode (default 0.05)
 * Returns {position, normal, color, index?, triangles}.
 */
export function chunkGeometry(data, cx, cz, size, step, nb = {}, opts = {}) {
    const mx = data.nx - 1,
        mz = data.nz - 1
    const i0 = cx * size,
        j0 = cz * size
    const i1 = Math.min(i0 + size, mx),
        j1 = Math.min(j0 + size, mz)
    const is = samples(i0, i1, step),
        js = samples(j0, j1, step)
    const ni = is.length,
        nj = js.length
    // Heights with edge stitching.
    const hs = new Float32Array(ni * nj)
    const edge = (fixed, along, a, b, s, horizontal) => {
        // Height on an edge where the neighbour samples every s cells: linear between its samples.
        const lo = a + Math.floor((along - a) / s) * s
        const hi = Math.min(b, lo + s)
        if (lo === along || hi === lo) return horizontal ? data.h(along, fixed) : data.h(fixed, along)
        const t = (along - lo) / (hi - lo)
        const h0 = horizontal ? data.h(lo, fixed) : data.h(fixed, lo)
        const h1 = horizontal ? data.h(hi, fixed) : data.h(fixed, hi)
        return h0 + (h1 - h0) * t
    }
    for (let b = 0; b < nj; b++)
        for (let a = 0; a < ni; a++) {
            const i = is[a],
                j = js[b]
            let h = data.h(i, j)
            if (b === 0 && nb.n > step) h = edge(j, i, i0, i1, nb.n, true)
            else if (b === nj - 1 && nb.s > step) h = edge(j, i, i0, i1, nb.s, true)
            if (a === 0 && nb.w > step) h = edge(i, j, j0, j1, nb.w, false)
            else if (a === ni - 1 && nb.e > step) h = edge(i, j, j0, j1, nb.e, false)
            hs[b * ni + a] = h
        }
    const colorOf = opts.color ?? materialColor(data)
    const holeAt = (a, b) => {
        if (!data.holes) return false
        const ia = is[a],
            ib = is[a + 1],
            ja = js[b],
            jb = js[b + 1]
        for (let j = ja; j < jb; j++) for (let i = ia; i < ib; i++) if (data.holes[j * mx + i] === 1) return true
        return false
    }
    const ox = data.origin[0],
        oz = data.origin[1],
        c = data.cell
    const col = [0, 0, 0]
    if (opts.style === "smooth") {
        const position = new Float32Array(ni * nj * 3),
            normal = new Float32Array(ni * nj * 3),
            color = new Float32Array(ni * nj * 3)
        for (let b = 0; b < nj; b++)
            for (let a = 0; a < ni; a++) {
                const k = b * ni + a,
                    i = is[a],
                    j = js[b]
                position[k * 3] = ox + i * c
                position[k * 3 + 1] = hs[k]
                position[k * 3 + 2] = oz + j * c
                // Normals from the full-resolution field: identical across levels of detail.
                const dx = (data.h(i + 1, j) - data.h(i - 1, j)) / (2 * c),
                    dz = (data.h(i, j + 1) - data.h(i, j - 1)) / (2 * c)
                const l = Math.hypot(dx, 1, dz)
                normal[k * 3] = -dx / l
                normal[k * 3 + 1] = 1 / l
                normal[k * 3 + 2] = -dz / l
                colorOf(i, j, col)
                const n = 1 + (hash2(i, j) - 0.5) * (opts.jitter ?? 0.03)
                color[k * 3] = col[0] * n
                color[k * 3 + 1] = col[1] * n
                color[k * 3 + 2] = col[2] * n
            }
        const index = []
        for (let b = 0; b < nj - 1; b++)
            for (let a = 0; a < ni - 1; a++) {
                if (holeAt(a, b)) continue
                const k00 = b * ni + a,
                    k10 = k00 + 1,
                    k01 = k00 + ni,
                    k11 = k01 + 1
                index.push(k00, k01, k11, k00, k11, k10)
            }
        const idx = ni * nj > 65535 ? new Uint32Array(index) : new Uint16Array(index)
        return { position, normal, color, index: idx, triangles: index.length / 3 }
    }
    // Low poly: every triangle has its own vertices, one flat normal and one face colour.
    const quads = (ni - 1) * (nj - 1)
    const position = new Float32Array(quads * 18),
        normal = new Float32Array(quads * 18),
        color = new Float32Array(quads * 18)
    const vc = new Float32Array(ni * nj * 3)
    for (let b = 0; b < nj; b++)
        for (let a = 0; a < ni; a++) {
            colorOf(is[a], js[b], col)
            const k = (b * ni + a) * 3
            vc[k] = col[0]
            vc[k + 1] = col[1]
            vc[k + 2] = col[2]
        }
    let o = 0
    const jit = opts.jitter ?? 0.05
    const tri = (ka, kb, kc, seed) => {
        const ks = [ka, kb, kc]
        let r = 0,
            g = 0,
            bl = 0
        for (let q = 0; q < 3; q++) {
            const k = ks[q]
            const a = k % ni,
                b = (k / ni) | 0
            position[o + q * 3] = ox + is[a] * c
            position[o + q * 3 + 1] = hs[k]
            position[o + q * 3 + 2] = oz + js[b] * c
            r += vc[k * 3]
            g += vc[k * 3 + 1]
            bl += vc[k * 3 + 2]
        }
        const ax = position[o + 3] - position[o],
            ay = position[o + 4] - position[o + 1],
            az = position[o + 5] - position[o + 2]
        const bx = position[o + 6] - position[o],
            by = position[o + 7] - position[o + 1],
            bz = position[o + 8] - position[o + 2]
        let nx = ay * bz - az * by,
            ny = az * bx - ax * bz,
            nz = ax * by - ay * bx
        const l = Math.hypot(nx, ny, nz) || 1
        nx /= l
        ny /= l
        nz /= l
        const f = (1 + (seed - 0.5) * 2 * jit) / 3
        for (let q = 0; q < 3; q++) {
            normal[o + q * 3] = nx
            normal[o + q * 3 + 1] = ny
            normal[o + q * 3 + 2] = nz
            color[o + q * 3] = r * f
            color[o + q * 3 + 1] = g * f
            color[o + q * 3 + 2] = bl * f
        }
        o += 9
    }
    for (let b = 0; b < nj - 1; b++)
        for (let a = 0; a < ni - 1; a++) {
            if (holeAt(a, b)) continue
            const k00 = b * ni + a,
                k10 = k00 + 1,
                k01 = k00 + ni,
                k11 = k01 + 1
            tri(k00, k01, k11, hash2(is[a] * 2, js[b]))
            tri(k00, k11, k10, hash2(is[a] * 2 + 1, js[b]))
        }
    return { position: position.subarray(0, o), normal: normal.subarray(0, o), color: color.subarray(0, o), triangles: o / 9 }
}

/** Default vertex colour: blend of the two stored materials. */
export function materialColor(data) {
    const pal = data.palette.map((p) => linearColor(p.color))
    const nx = data.nx
    return (i, j, out) => {
        const k = Math.min(data.nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))
        const a = pal[data.matA ? data.matA[k] : 0] ?? pal[0]
        if (!data.matB) {
            out[0] = a[0]
            out[1] = a[1]
            out[2] = a[2]
            return
        }
        const b = pal[data.matB[k]] ?? a
        const t = data.matT[k] / 255
        out[0] = a[0] + (b[0] - a[0]) * t
        out[1] = a[1] + (b[1] - a[1]) * t
        out[2] = a[2] + (b[2] - a[2]) * t
    }
}

// ---------- Chunk manager ----------

const tmpBox = new T.Box3(),
    tmpV = new T.Vector3(),
    tmpFrustum = new T.Frustum(),
    tmpMat = new T.Matrix4()

/**
 * Chunked terrain with distance-based level of detail, crack-free borders, frustum and distance culling and
 * incremental rebuilds. Add chunks.root to the scene and call update(camera) every frame.
 *
 * Options: chunk (cells per side, default 64), style ("lowpoly" | "smooth"), lodDistances (multiples of the chunk
 * width where LOD 1, 2, 3 ... start; default [1.6, 3.2, 6.4, 12.8]), maxLod (default 4), viewDistance (metres,
 * default Infinity), budgetMs (rebuild time per update, default 8), material (MeshStandardMaterial with vertexColors),
 * color (vertex colour override, see chunkGeometry), shadows, ready ((cx, cz) => boolean: streaming, chunks without
 * data are skipped), release (multiple of viewDistance beyond which chunk geometry is freed, default 1.5).
 */
// Triplanar detail on smooth terrain. The four weights are interpolated across
// triangles, using the same two dominant materials as the vertex colour pass.
export function terrainTextures(material, layers) {
    const original = material.onBeforeCompile
    const key = material.customProgramCacheKey()
    for (const { map } of layers) {
        map.wrapS = map.wrapT = T.RepeatWrapping
        map.colorSpace = T.SRGBColorSpace
        map.flipY = false
        map.needsUpdate = true
    }
    material.customProgramCacheKey = () => key + "-terrain-" + layers.length
    material.onBeforeCompile = (shader, renderer) => {
        original.call(material, shader, renderer)
        const vary = "varying vec3 trPos, trNormal; varying vec4 trBlend;\n"
        shader.vertexShader =
            "attribute vec4 trWeights;\n" + vary + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\ntrPos=position;trNormal=normal;trBlend=trWeights;")
        let defs = vary,
            main = "vec3 tw=pow(abs(normalize(trNormal)),vec3(4.0)); tw/=max(dot(tw,vec3(1)),0.0001);"
        layers.forEach(({ map, scale }, i) => {
            const name = "trTex" + i
            shader.uniforms[name] = { value: map }
            shader.uniforms[name + "Size"] = { value: scale }
            defs += "uniform sampler2D " + name + "; uniform float " + name + "Size;\n"
            main +=
                "{vec3 uvw=trPos/" +
                name +
                "Size; vec3 tex=texture2D(" +
                name +
                ",uvw.zy).rgb*tw.x+texture2D(" +
                name +
                ",uvw.xz).rgb*tw.y+texture2D(" +
                name +
                ",uvw.xy).rgb*tw.z; diffuseColor.rgb+=trBlend[" +
                i +
                "]*(tex-vColor.rgb);}"
        })
        shader.fragmentShader = defs + shader.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n" + main)
    }
    material.needsUpdate = true
    return () => {
        for (const l of layers) l.map.dispose()
        material.onBeforeCompile = original
        material.customProgramCacheKey = () => key
        material.needsUpdate = true
    }
}

export class TerrainChunks {
    constructor(data, opts = {}) {
        this.data = data
        this.opts = opts
        this.size = opts.chunk ?? 64
        this.root = new T.Group()
        this.root.name = "Terrain"
        this.material = opts.material ?? new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: (opts.style ?? "lowpoly") === "lowpoly" })
        this.ownMaterial = !opts.material
        this.cols = Math.ceil((data.nx - 1) / this.size)
        this.rows = Math.ceil((data.nz - 1) / this.size)
        /** @type {Map<number, {mesh: T.Mesh|null, step: number, key: string, dirty: boolean, box: T.Box3, want: number}>} */
        this.chunks = new Map()
        this.stats = { chunks: this.cols * this.rows, visible: 0, triangles: 0, rebuilt: 0, pending: 0, bytes: 0 }
        this.lodBias = 1
        this.forcedStep = 0
        this.computeBoxes()
    }
    computeBoxes() {
        const d = this.data,
            s = this.size
        for (let cz = 0; cz < this.rows; cz++)
            for (let cx = 0; cx < this.cols; cx++) {
                const i0 = cx * s,
                    j0 = cz * s,
                    i1 = Math.min(i0 + s, d.nx - 1),
                    j1 = Math.min(j0 + s, d.nz - 1)
                let lo = Infinity,
                    hi = -Infinity
                for (let j = j0; j <= j1; j++)
                    for (let i = i0; i <= i1; i++) {
                        const h = d.heights[j * d.nx + i]
                        if (h < lo) lo = h
                        if (h > hi) hi = h
                    }
                const k = cz * this.cols + cx
                const box = new T.Box3(new T.Vector3(d.origin[0] + i0 * d.cell, lo, d.origin[1] + j0 * d.cell), new T.Vector3(d.origin[0] + i1 * d.cell, hi, d.origin[1] + j1 * d.cell))
                const c = this.chunks.get(k)
                if (c) c.box.copy(box)
                else this.chunks.set(k, { mesh: null, step: 0, key: "", dirty: true, box, want: 1 })
            }
    }
    // Only chunks containing actual openings need full resolution. Decide before stitching.
    hasOpening(cx, cz) {
        const { holes, nx, nz } = this.data
        if (!holes) return false
        const x = cx * this.size,
            end = Math.min(nx - 1, x + this.size)
        for (let z = cz * this.size; z < Math.min(nz - 1, (cz + 1) * this.size); z++) {
            const start = z * (nx - 1)
            if (holes.subarray(start + x, start + end).includes(1)) return true
        }
        return false
    }
    /** Mark the chunks touching a world-space rectangle for rebuild (after heights or colours changed). */
    markDirty(x0, z0, x1, z1) {
        const d = this.data,
            s = this.size
        const ca = Math.max(0, Math.floor(((Math.min(x0, x1) - d.origin[0]) / d.cell - 1) / s)),
            cb = Math.min(this.cols - 1, Math.floor(((Math.max(x0, x1) - d.origin[0]) / d.cell + 1) / s))
        const ra = Math.max(0, Math.floor(((Math.min(z0, z1) - d.origin[1]) / d.cell - 1) / s)),
            rb = Math.min(this.rows - 1, Math.floor(((Math.max(z0, z1) - d.origin[1]) / d.cell + 1) / s))
        for (let cz = ra; cz <= rb; cz++)
            for (let cx = ca; cx <= cb; cx++) {
                const k = cz * this.cols + cx
                const c = this.chunks.get(k)
                if (!c) continue
                c.dirty = true
                c.opening = undefined
                const i0 = cx * s,
                    j0 = cz * s,
                    i1 = Math.min(i0 + s, d.nx - 1),
                    j1 = Math.min(j0 + s, d.nz - 1)
                let lo = Infinity,
                    hi = -Infinity
                for (let j = j0; j <= j1; j++)
                    for (let i = i0; i <= i1; i++) {
                        const h = d.heights[j * d.nx + i]
                        if (h < lo) lo = h
                        if (h > hi) hi = h
                    }
                c.box.min.y = lo
                c.box.max.y = hi
            }
    }
    markAllDirty() {
        for (const c of this.chunks.values()) c.dirty = true
    }
    /** Step wanted for a chunk at a distance (metres). */
    stepFor(dist) {
        if (this.forcedStep) return Math.min(this.forcedStep, this.size)
        const w = this.size * this.data.cell * this.lodBias
        const lods = this.opts.lodDistances ?? [1.6, 3.2, 6.4, 12.8]
        const maxLod = Math.min(this.opts.maxLod ?? 4, Math.log2(this.size))
        let lod = 0
        while (lod < lods.length && lod < maxLod && dist > lods[lod] * w) lod++
        return 1 << lod
    }
    /** Choose levels of detail, cull and rebuild what changed (within the time budget). */
    update(camera) {
        const t0 = performance.now()
        const budget = this.opts.budgetMs ?? 8
        const view = this.opts.viewDistance ?? Infinity
        camera.updateMatrixWorld()
        tmpFrustum.setFromProjectionMatrix(tmpMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
        const cam = camera.getWorldPosition(tmpV)
        const ortho = camera.isOrthographicCamera
        const ready = this.opts.ready
        const release = view * (this.opts.release ?? 1.5)
        for (const [k, c] of this.chunks) {
            const dist = ortho ? 0 : c.box.distanceToPoint(cam)
            c.want = dist > view || (ready && !ready(k % this.cols, (k / this.cols) | 0)) ? 0 : this.stepFor(ortho ? this.orthoDistance(camera) : dist)
            if (c.want > 1 && (c.opening ??= this.hasOpening(k % this.cols, Math.floor(k / this.cols)))) c.want = 1
            // Memory release: geometry of chunks far outside the view distance is freed (rebuilt when needed).
            if (!c.want && c.mesh && dist > release) {
                c.mesh.geometry.dispose()
                c.mesh.removeFromParent()
                c.mesh = null
                c.key = ""
            }
        }
        let visible = 0,
            triangles = 0,
            pending = 0,
            rebuilt = 0,
            bytes = 0
        const order = [...this.chunks.entries()].sort((a, b) => a[1].box.distanceToPoint(cam) - b[1].box.distanceToPoint(cam))
        for (const [k, c] of order) {
            if (!c.want) {
                if (c.mesh) c.mesh.visible = false
                continue
            }
            const cx = k % this.cols,
                cz = (k / this.cols) | 0
            const nbStep = (x, z) => (x < 0 || z < 0 || x >= this.cols || z >= this.rows ? 0 : this.chunks.get(z * this.cols + x).want)
            const nb = { n: nbStep(cx, cz - 1), s: nbStep(cx, cz + 1), w: nbStep(cx - 1, cz), e: nbStep(cx + 1, cz) }
            const key = c.want + ":" + nb.n + ":" + nb.e + ":" + nb.s + ":" + nb.w
            if (c.dirty || key !== c.key || !c.mesh) {
                if (performance.now() - t0 < budget || !c.mesh) {
                    this.build(k, c, cx, cz, c.want, nb, key)
                    rebuilt++
                } else pending++
            }
            if (c.mesh) {
                const inView = tmpFrustum.intersectsBox(c.box)
                c.mesh.visible = inView
                if (inView) {
                    visible++
                    triangles += c.mesh.userData.triangles
                }
                bytes += c.mesh.userData.bytes
            }
        }
        this.stats = { chunks: this.chunks.size, visible, triangles, rebuilt, pending, bytes }
        return this.stats
    }
    orthoDistance(camera) {
        // Orthographic views: pick a level of detail from the visible width per chunk.
        const width = (camera.right - camera.left) / (camera.zoom || 1)
        return (width / 2) * 1.2
    }
    build(k, c, cx, cz, step, nb, key) {
        const g = chunkGeometry(this.data, cx, cz, this.size, step, nb, { style: this.opts.style ?? "lowpoly", color: this.opts.color, jitter: this.opts.jitter })
        const geo = new T.BufferGeometry()
        geo.setAttribute("position", new T.BufferAttribute(g.position, 3))
        geo.setAttribute("normal", new T.BufferAttribute(g.normal, 3))
        geo.setAttribute("color", new T.BufferAttribute(g.color, 3))
        const layers = this.opts.textures
        if (layers?.length) {
            const d = this.data
            const weights = new Float32Array((4 * g.position.length) / 3)
            for (let i = 0; i < g.position.length / 3; i++) {
                const k = Math.round((g.position[i * 3] - d.origin[0]) / d.cell) + d.nx * Math.round((g.position[i * 3 + 2] - d.origin[1]) / d.cell)
                const t = d.matT[k] / 255
                for (let j = 0; j < layers.length; j++) {
                    const idx = layers[j].index
                    weights[i * 4 + j] = (d.matA[k] === idx ? 1 - t : 0) + (d.matB[k] === idx ? t : 0)
                }
            }
            geo.setAttribute("trWeights", new T.BufferAttribute(weights, 4))
        }
        if (g.index) geo.setIndex(new T.BufferAttribute(g.index, 1))
        geo.boundingBox = c.box.clone()
        geo.boundingSphere = c.box.getBoundingSphere(new T.Sphere())
        if (c.mesh) {
            c.mesh.geometry.dispose()
            c.mesh.geometry = geo
        } else {
            c.mesh = new T.Mesh(geo, this.material)
            c.mesh.name = "chunk_" + cx + "_" + cz
            c.mesh.frustumCulled = false
            c.mesh.castShadow = !!this.opts.shadows
            c.mesh.receiveShadow = this.opts.shadows !== false
            this.root.add(c.mesh)
        }
        c.mesh.userData = { chunk: [cx, cz], step, triangles: g.triangles, bytes: g.position.byteLength * 3 + (g.index ? g.index.byteLength : 0) }
        c.step = step
        c.key = key
        c.dirty = false
    }
    /** Replace the colour function (overlays) and rebuild every chunk. */
    setColor(fn) {
        this.opts.color = fn
        this.markAllDirty()
    }
    setStyle(style) {
        this.opts.style = style
        this.material.flatShading = style !== "smooth"
        this.material.needsUpdate = true
        this.markAllDirty()
    }
    /** Release geometries (and the material if this instance created it). */
    dispose() {
        for (const c of this.chunks.values()) if (c.mesh) (c.mesh.geometry.dispose(), c.mesh.removeFromParent())
        this.chunks.clear()
        if (this.ownMaterial) this.material.dispose()
    }
}

// ---------- Loading ----------

/**
 * Load an exported terrain folder (terrain/manifest.json, heights.bin, optional holes.bin and materials.bin).
 * base is the folder URL ending in "/". Returns a TerrainData with the manifest in data.manifest.
 */
export async function loadTerrain(base, fetchFn = globalThis.fetch) {
    const get = async (name) => {
        const r = await fetchFn(base + name)
        if (!r.ok) throw new Error("Cannot load " + base + name + " (" + r.status + ")")
        return r
    }
    const manifest = await (await get("manifest.json")).json()
    if (manifest.format !== TERRAIN_FORMAT) throw new Error("Not a forma.terrain folder: " + base)
    const heights = new Float32Array(await (await get(manifest.files.heights)).arrayBuffer())
    let holes = null,
        matA = null,
        matB = null,
        matT = null
    if (manifest.files.holes) holes = new Uint8Array(await (await get(manifest.files.holes)).arrayBuffer())
    if (manifest.files.materials) {
        const m = new Uint8Array(await (await get(manifest.files.materials)).arrayBuffer())
        const n = manifest.nx * manifest.nz
        matA = m.subarray(0, n)
        matB = m.subarray(n, 2 * n)
        matT = m.subarray(2 * n, 3 * n)
    }
    const data = new TerrainData({ nx: manifest.nx, nz: manifest.nz, cell: manifest.cell, origin: manifest.origin, heights, holes, matA, matB, matT, palette: manifest.materials })
    data.manifest = manifest
    return data
}
