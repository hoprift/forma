// Deterministic software Canvas 2D for the recorder (Forma 1.3): procedural textures drawn by map code become real
// pixels, encoded as PNG. Pure JavaScript (the recorder forbids native addons). Supported: fillRect, clearRect,
// strokeRect, paths (moveTo, lineTo, rect, roundRect, arc, ellipse, quadratic/bezier curves, closePath) with fill
// (nonzero/evenodd) and stroke, transforms, save/restore, globalAlpha, colours (hex, rgb/rgba, hsl/hsla, named),
// linear and radial gradients, drawImage from another canvas, get/put/createImageData. Edges are anti-aliased
// (4 sub-scanlines with exact horizontal coverage). Anything else (text, patterns, filters, composite modes other
// than source-over) is counted in unsupported and reported by the recorder.
import zlib from "node:zlib"

const NAMED = { black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", gray: "#808080", grey: "#808080", orange: "#ffa500", transparent: "#00000000" }
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
function hsl2rgb(h, s, l) {
    h = (((h % 360) + 360) % 360) / 360
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s,
        p = 2 * l - q
    const f = (t) => {
        t = (t + 1) % 1
        return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p
    }
    return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255]
}
/** CSS colour → [r, g, b, a] with r,g,b 0..255 and a 0..1; null if not understood. */
export function parseColor(s) {
    if (typeof s !== "string") return null
    s = s.trim().toLowerCase()
    if (NAMED[s]) s = NAMED[s]
    if (s[0] === "#") {
        const h = s.slice(1)
        const x = h.length <= 4 ? [...h].map((c) => parseInt(c + c, 16)) : h.match(/../g).map((c) => parseInt(c, 16))
        if (x.some(Number.isNaN) || x.length < 3) return null
        return [x[0], x[1], x[2], x.length > 3 ? x[3] / 255 : 1]
    }
    const m = /^(rgba?|hsla?)\((.*)\)$/.exec(s)
    if (!m) return null
    const parts = m[2].replace("/", " / ").split(/[\s,]+/).filter((p) => p && p !== "/")
    const num = (p, scale) => (p.endsWith("%") ? (parseFloat(p) / 100) * scale : parseFloat(p))
    const a = parts.length > 3 ? (parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])) : 1
    if (m[1].startsWith("rgb")) return [num(parts[0], 255), num(parts[1], 255), num(parts[2], 255), a]
    const [r, g, b] = hsl2rgb(parseFloat(parts[0]), parseFloat(parts[1]) / 100, parseFloat(parts[2]) / 100)
    return [r, g, b, a]
}

class Gradient {
    constructor(kind, args) {
        this.kind = kind
        this.args = args
        this.stops = []
    }
    addColorStop(o, c) {
        const col = parseColor(c)
        if (col) this.stops.push([clamp(o, 0, 1), col])
        this.stops.sort((a, b) => a[0] - b[0])
    }
    /** Colour at canvas pixel (x, y) given the inverse of the transform at fill time. */
    at(x, y, inv) {
        const [ux, uy] = apply(inv, x, y)
        let t
        if (this.kind === "linear") {
            const [x0, y0, x1, y1] = this.args
            const dx = x1 - x0,
                dy = y1 - y0
            t = ((ux - x0) * dx + (uy - y0) * dy) / (dx * dx + dy * dy || 1)
        } else {
            const [x0, y0, r0, x1, y1, r1] = this.args
            const d = Math.hypot(ux - x1, uy - y1)
            t = r1 === r0 ? 0 : (d - r0) / (r1 - r0)
            void x0, y0
        }
        t = clamp(t, 0, 1)
        const s = this.stops
        if (!s.length) return [0, 0, 0, 0]
        if (t <= s[0][0]) return s[0][1]
        for (let i = 1; i < s.length; i++)
            if (t <= s[i][0]) {
                const [o0, c0] = s[i - 1],
                    [o1, c1] = s[i]
                const k = (t - o0) / (o1 - o0 || 1)
                return c0.map((v, j) => v + (c1[j] - v) * k)
            }
        return s[s.length - 1][1]
    }
}
const ID = [1, 0, 0, 1, 0, 0]
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
function invert(m) {
    const d = m[0] * m[3] - m[1] * m[2] || 1e-12
    return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]
}

export class Canvas2D {
    constructor(onUnsupported) {
        this._w = 300
        this._h = 150
        this.data = new Uint8ClampedArray(this._w * this._h * 4)
        this.style = {}
        this.unsupported = new Map()
        this._warn = onUnsupported
        this._ctx = null
    }
    get width() {
        return this._w
    }
    set width(v) {
        this._w = Math.max(0, v | 0)
        this.data = new Uint8ClampedArray(this._w * this._h * 4)
    }
    get height() {
        return this._h
    }
    set height(v) {
        this._h = Math.max(0, v | 0)
        this.data = new Uint8ClampedArray(this._w * this._h * 4)
    }
    getContext(kind) {
        if (kind !== "2d") {
            this._miss("getContext(" + kind + ")")
            return null
        }
        return (this._ctx ??= makeContext(this))
    }
    toDataURL() {
        return "data:image/png;base64," + Buffer.from(this.png()).toString("base64")
    }
    addEventListener() {}
    removeEventListener() {}
    _miss(name) {
        this.unsupported.set(name, (this.unsupported.get(name) ?? 0) + 1)
        this._warn?.(name)
    }
    /** PNG (RGBA, 8 bit) of the current pixels; per-row filter chosen by the minimum-sum heuristic. */
    png() {
        return encodePng(this._w, this._h, this.data)
    }
}

function makeContext(cv) {
    let state = { fill: [0, 0, 0, 1], stroke: [0, 0, 0, 1], alpha: 1, lineWidth: 1, m: ID, fillG: null, strokeG: null }
    const stack = []
    let path = [] // sub-paths: arrays of [x, y] in canvas pixels (already transformed)
    let cur = null
    const pt = (x, y) => apply(state.m, x, y)
    const begin = (x, y) => {
        cur = [pt(x, y)]
        path.push(cur)
    }
    const line = (x, y) => (cur ? cur.push(pt(x, y)) : begin(x, y))
    const last = () => (cur && cur.length ? cur[cur.length - 1] : null)
    const arcPts = (cx, cy, rx, ry, rot, a0, a1, ccw) => {
        let sweep = a1 - a0
        if (!ccw && sweep < 0) sweep = (sweep % (2 * Math.PI)) + 2 * Math.PI
        if (ccw && sweep > 0) sweep = (sweep % (2 * Math.PI)) - 2 * Math.PI
        if (Math.abs(a1 - a0) >= 2 * Math.PI) sweep = ccw ? -2 * Math.PI : 2 * Math.PI
        const n = Math.max(8, Math.ceil((Math.abs(sweep) * Math.max(rx, ry) * Math.hypot(state.m[0], state.m[1])) / 2))
        const c = Math.cos(rot),
            s = Math.sin(rot)
        for (let i = 0; i <= n; i++) {
            const a = a0 + (sweep * i) / n
            const x = Math.cos(a) * rx,
                y = Math.sin(a) * ry
            line(cx + x * c - y * s, cy + x * s + y * c)
        }
    }
    const ctx = {
        canvas: cv,
        get fillStyle() {
            return state.fillG ?? state.fillRaw ?? "#000000"
        },
        set fillStyle(v) {
            if (v instanceof Gradient) state = { ...state, fillG: v, fillRaw: v }
            else {
                const c = parseColor(v)
                if (c) state = { ...state, fill: c, fillG: null, fillRaw: v }
                else if (v && typeof v === "object") cv._miss("fillStyle pattern")
            }
        },
        get strokeStyle() {
            return state.strokeG ?? state.strokeRaw ?? "#000000"
        },
        set strokeStyle(v) {
            if (v instanceof Gradient) state = { ...state, strokeG: v, strokeRaw: v }
            else {
                const c = parseColor(v)
                if (c) state = { ...state, stroke: c, strokeG: null, strokeRaw: v }
            }
        },
        get globalAlpha() {
            return state.alpha
        },
        set globalAlpha(v) {
            if (v >= 0 && v <= 1) state = { ...state, alpha: v }
        },
        get lineWidth() {
            return state.lineWidth
        },
        set lineWidth(v) {
            if (v > 0) state = { ...state, lineWidth: v }
        },
        get globalCompositeOperation() {
            return "source-over"
        },
        set globalCompositeOperation(v) {
            if (v !== "source-over") cv._miss("globalCompositeOperation " + v)
        },
        lineCap: "butt",
        lineJoin: "miter",
        font: "10px sans-serif",
        textAlign: "start",
        textBaseline: "alphabetic",
        imageSmoothingEnabled: true,
        save: () => stack.push(state),
        restore: () => (state = stack.pop() ?? state),
        translate: (x, y) => (state = { ...state, m: mul(state.m, [1, 0, 0, 1, x, y]) }),
        scale: (x, y) => (state = { ...state, m: mul(state.m, [x, 0, 0, y, 0, 0]) }),
        rotate: (a) => (state = { ...state, m: mul(state.m, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]) }),
        transform: (a, b, c, d, e, f) => (state = { ...state, m: mul(state.m, [a, b, c, d, e, f]) }),
        setTransform: (a = 1, b = 0, c = 0, d = 1, e = 0, f = 0) => (state = { ...state, m: typeof a === "object" ? [a.a, a.b, a.c, a.d, a.e, a.f] : [a, b, c, d, e, f] }),
        resetTransform: () => (state = { ...state, m: ID }),
        getTransform: () => ({ a: state.m[0], b: state.m[1], c: state.m[2], d: state.m[3], e: state.m[4], f: state.m[5] }),
        beginPath: () => {
            path = []
            cur = null
        },
        moveTo: begin,
        lineTo: line,
        closePath: () => {
            if (cur && cur.length) {
                const p0 = cur[0]
                cur = [p0]
                path.push(cur)
            }
        },
        rect(x, y, w, h) {
            begin(x, y)
            line(x + w, y)
            line(x + w, y + h)
            line(x, y + h)
            ctx.closePath()
        },
        roundRect(x, y, w, h, r = 0) {
            const rr = Array.isArray(r) ? r : [r]
            const [tl, tr, br, bl] = rr.length === 1 ? [rr[0], rr[0], rr[0], rr[0]] : rr.length === 2 ? [rr[0], rr[1], rr[0], rr[1]] : rr.length === 3 ? [rr[0], rr[1], rr[2], rr[1]] : rr
            const lim = (v) => Math.max(0, Math.min(typeof v === "object" ? v.x ?? 0 : v, Math.abs(w) / 2, Math.abs(h) / 2))
            const [a, b, c, d] = [lim(tl), lim(tr), lim(br), lim(bl)]
            begin(x + a, y)
            arcPts(x + w - b, y + b, b, b, 0, -Math.PI / 2, 0, false)
            arcPts(x + w - c, y + h - c, c, c, 0, 0, Math.PI / 2, false)
            arcPts(x + d, y + h - d, d, d, 0, Math.PI / 2, Math.PI, false)
            arcPts(x + a, y + a, a, a, 0, Math.PI, 1.5 * Math.PI, false)
            ctx.closePath()
        },
        arc: (x, y, r, a0, a1, ccw = false) => arcPts(x, y, r, r, 0, a0, a1, ccw),
        ellipse: (x, y, rx, ry, rot, a0, a1, ccw = false) => arcPts(x, y, rx, ry, rot, a0, a1, ccw),
        quadraticCurveTo(cx, cy, x, y) {
            const p0 = last() ?? pt(cx, cy)
            const inv = invert(state.m)
            const [sx, sy] = apply(inv, p0[0], p0[1])
            for (let i = 1; i <= 16; i++) {
                const t = i / 16,
                    u = 1 - t
                line(u * u * sx + 2 * u * t * cx + t * t * x, u * u * sy + 2 * u * t * cy + t * t * y)
            }
        },
        bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
            const p0 = last() ?? pt(c1x, c1y)
            const inv = invert(state.m)
            const [sx, sy] = apply(inv, p0[0], p0[1])
            for (let i = 1; i <= 24; i++) {
                const t = i / 24,
                    u = 1 - t
                line(u * u * u * sx + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x, u * u * u * sy + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y)
            }
        },
        fill(a, b) {
            const rule = typeof a === "string" ? a : b ?? "nonzero"
            if (a && typeof a === "object") cv._miss("fill(Path2D)")
            fillPolys(cv, path, rule, paintOf(state, false))
        },
        stroke() {
            const w = state.lineWidth * Math.sqrt(Math.abs(state.m[0] * state.m[3] - state.m[1] * state.m[2]))
            const quads = []
            for (const sp of path)
                for (let i = 1; i < sp.length; i++) {
                    const [x0, y0] = sp[i - 1],
                        [x1, y1] = sp[i]
                    const len = Math.hypot(x1 - x0, y1 - y0)
                    if (!len) continue
                    const nx = ((y0 - y1) / len) * (w / 2),
                        ny = ((x1 - x0) / len) * (w / 2)
                    quads.push([
                        [x0 + nx, y0 + ny],
                        [x1 + nx, y1 + ny],
                        [x1 - nx, y1 - ny],
                        [x0 - nx, y0 - ny],
                    ])
                }
            fillPolys(cv, quads, "nonzero", paintOf(state, true))
        },
        fillRect(x, y, w, h) {
            const saved = [path, cur]
            path = []
            ctx.rect(x, y, w, h)
            fillPolys(cv, path, "nonzero", paintOf(state, false))
            ;[path, cur] = saved
        },
        strokeRect(x, y, w, h) {
            const saved = [path, cur]
            path = []
            ctx.rect(x, y, w, h)
            ctx.stroke()
            ;[path, cur] = saved
        },
        clearRect(x, y, w, h) {
            const [x0, y0] = pt(x, y),
                [x1, y1] = pt(x + w, y + h)
            for (let j = Math.max(0, Math.round(Math.min(y0, y1))); j < Math.min(cv._h, Math.round(Math.max(y0, y1))); j++)
                for (let i = Math.max(0, Math.round(Math.min(x0, x1))); i < Math.min(cv._w, Math.round(Math.max(x0, x1))); i++) cv.data.fill(0, (j * cv._w + i) * 4, (j * cv._w + i) * 4 + 4)
        },
        createLinearGradient: (x0, y0, x1, y1) => new Gradient("linear", [x0, y0, x1, y1]),
        createRadialGradient: (x0, y0, r0, x1, y1, r1) => new Gradient("radial", [x0, y0, r0, x1, y1, r1]),
        createPattern: () => (cv._miss("createPattern"), null),
        createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        getImageData(x, y, w, h) {
            const out = new Uint8ClampedArray(w * h * 4)
            for (let j = 0; j < h; j++)
                for (let i = 0; i < w; i++) {
                    const sx = x + i,
                        sy = y + j
                    if (sx < 0 || sy < 0 || sx >= cv._w || sy >= cv._h) continue
                    out.set(cv.data.subarray((sy * cv._w + sx) * 4, (sy * cv._w + sx) * 4 + 4), (j * w + i) * 4)
                }
            return { width: w, height: h, data: out }
        },
        putImageData(img, x, y) {
            for (let j = 0; j < img.height; j++)
                for (let i = 0; i < img.width; i++) {
                    const dx = x + i,
                        dy = y + j
                    if (dx < 0 || dy < 0 || dx >= cv._w || dy >= cv._h) continue
                    cv.data.set(img.data.subarray((j * img.width + i) * 4, (j * img.width + i) * 4 + 4), (dy * cv._w + dx) * 4)
                }
        },
        drawImage(img, ...a) {
            if (!(img instanceof Canvas2D)) return cv._miss("drawImage(non-canvas)")
            let [sx, sy, sw, sh, dx, dy, dw, dh] = a.length <= 4 ? [0, 0, img._w, img._h, a[0], a[1], a[2] ?? img._w, a[3] ?? img._h] : a
            const inv = invert(mul(state.m, [dw / sw, 0, 0, dh / sh, dx - (sx * dw) / sw, dy - (sy * dh) / sh]))
            const saved = [path, cur]
            path = []
            ctx.rect(dx, dy, dw, dh)
            fillPolys(cv, path, "nonzero", (x, y) => {
                const [u, v] = apply(inv, x, y)
                const i = clamp(Math.floor(u), 0, img._w - 1),
                    j = clamp(Math.floor(v), 0, img._h - 1)
                const o = (j * img._w + i) * 4
                return [img.data[o], img.data[o + 1], img.data[o + 2], (img.data[o + 3] / 255) * state.alpha]
            })
            ;[path, cur] = saved
        },
        fillText: () => cv._miss("fillText"),
        strokeText: () => cv._miss("strokeText"),
        measureText: (t) => ({ width: String(t).length * 6 }),
        setLineDash: () => cv._miss("setLineDash"),
        getLineDash: () => [],
        clip: () => cv._miss("clip"),
        isPointInPath: () => false,
    }
    return ctx
}
/** Paint function (x, y) → [r, g, b, a] or a constant colour. */
function paintOf(state, stroke) {
    const g = stroke ? state.strokeG : state.fillG
    if (g) {
        const inv = invert(state.m)
        return (x, y) => {
            const c = g.at(x, y, inv)
            return [c[0], c[1], c[2], c[3] * state.alpha]
        }
    }
    const c = stroke ? state.stroke : state.fill
    return [c[0], c[1], c[2], c[3] * state.alpha]
}

const SUB = 4
/** Scanline fill with 4 sub-rows per pixel and exact horizontal coverage; nonzero or evenodd winding. */
function fillPolys(cv, polys, rule, paint) {
    const W = cv._w,
        H = cv._h
    if (!W || !H) return
    const edges = []
    let ymin = Infinity,
        ymax = -Infinity
    for (const p of polys) {
        if (p.length < 2) continue
        for (let i = 0; i < p.length; i++) {
            const a = p[i],
                b = p[(i + 1) % p.length]
            if (a[1] === b[1]) continue
            const dir = a[1] < b[1] ? 1 : -1
            const [t, u] = dir > 0 ? [a, b] : [b, a]
            edges.push({ y0: t[1], y1: u[1], x0: t[0], k: (u[0] - t[0]) / (u[1] - t[1]), dir })
            ymin = Math.min(ymin, t[1])
            ymax = Math.max(ymax, u[1])
        }
    }
    if (!edges.length) return
    const j0 = Math.max(0, Math.floor(ymin)),
        j1 = Math.min(H - 1, Math.ceil(ymax))
    const cover = new Float32Array(W + 2)
    const xs = []
    for (let j = j0; j <= j1; j++) {
        cover.fill(0)
        let minX = W,
            maxX = -1
        for (let s = 0; s < SUB; s++) {
            const y = j + (s + 0.5) / SUB
            xs.length = 0
            for (const e of edges) if (y >= e.y0 && y < e.y1) xs.push([e.x0 + (y - e.y0) * e.k, e.dir])
            if (xs.length < 2) continue
            xs.sort((a, b) => a[0] - b[0])
            let wind = 0
            for (let i = 0; i < xs.length - 1; i++) {
                wind += rule === "evenodd" ? 1 : xs[i][1]
                const inside = rule === "evenodd" ? wind % 2 === 1 : wind !== 0
                if (!inside) continue
                const xa = clamp(xs[i][0], 0, W),
                    xb = clamp(xs[i + 1][0], 0, W)
                if (xb <= xa) continue
                // Exact horizontal coverage of [xa, xb) on this sub-row.
                const ia = Math.floor(xa),
                    ib = Math.min(W - 1, Math.floor(xb - 1e-9))
                minX = Math.min(minX, ia)
                maxX = Math.max(maxX, ib)
                if (ia === ib) cover[ia] += (xb - xa) / SUB
                else {
                    cover[ia] += (ia + 1 - xa) / SUB
                    for (let i2 = ia + 1; i2 < ib; i2++) cover[i2] += 1 / SUB
                    cover[ib] += (xb - ib) / SUB
                }
            }
        }
        for (let i = minX; i <= maxX; i++) {
            const c = Math.min(1, cover[i])
            if (c <= 0) continue
            const col = typeof paint === "function" ? paint(i + 0.5, j + 0.5) : paint
            blend(cv.data, (j * W + i) * 4, col, c)
        }
    }
}
function blend(d, o, col, cov) {
    const a = col[3] * cov
    if (a <= 0) return
    const da = d[o + 3] / 255
    const oa = a + da * (1 - a)
    if (oa <= 0) return
    for (let k = 0; k < 3; k++) d[o + k] = Math.round((col[k] * a + d[o + k] * da * (1 - a)) / oa)
    d[o + 3] = Math.round(oa * 255)
}

// ---------- PNG ----------
const CRC = new Uint32Array(256).map((_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
})
function crc32(buf) {
    let c = 0xffffffff
    for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, "ascii")
    Buffer.from(data).copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
    return out
}
export function encodePng(w, h, rgba) {
    const stride = w * 4
    const raw = Buffer.alloc((stride + 1) * h)
    const cand = [Buffer.alloc(stride), Buffer.alloc(stride), Buffer.alloc(stride)]
    for (let y = 0; y < h; y++) {
        const row = rgba.subarray(y * stride, (y + 1) * stride)
        const prev = y ? rgba.subarray((y - 1) * stride, y * stride) : null
        let best = 0,
            bestSum = Infinity
        for (let f = 0; f < 3; f++) {
            const c = cand[f]
            let sum = 0
            for (let i = 0; i < stride; i++) {
                const v = f === 0 ? row[i] : f === 1 ? row[i] - (i >= 4 ? row[i - 4] : 0) : row[i] - (prev ? prev[i] : 0)
                c[i] = v & 0xff
                sum += c[i] < 128 ? c[i] : 256 - c[i]
            }
            if (sum < bestSum) {
                bestSum = sum
                best = f
            }
        }
        raw[y * (stride + 1)] = best
        cand[best].copy(raw, y * (stride + 1) + 1)
    }
    const ihdr = Buffer.alloc(13)
    ihdr.writeUInt32BE(w, 0)
    ihdr.writeUInt32BE(h, 4)
    ihdr[8] = 8
    ihdr[9] = 6
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))])
}
