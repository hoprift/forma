/**
 * Editable mesh buffers (world.meshes, 1.1.0): base64 encoding, bounds, triangle counts and Three.js geometry.
 * Runs in Node and in the browser.
 */
import * as T from "three"
import type { EditableMesh, Vec3 } from "./schema"

type Data = EditableMesh["data"]
function b64ToBytes(s: string): Uint8Array {
    if (typeof Buffer !== "undefined") {
        const b = Buffer.from(s, "base64")
        return new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
    }
    const bin = atob(s)
    return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}
export function bytesToB64(b: Uint8Array): string {
    if (typeof Buffer !== "undefined") return Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("base64")
    let s = ""
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
    return btoa(s)
}
const aligned = (b: Uint8Array) => (b.byteOffset % 4 ? b.slice() : b)
export const f32 = (s: string) => {
    const b = aligned(b64ToBytes(s))
    return new Float32Array(b.buffer, b.byteOffset, b.byteLength >> 2)
}
export const u32 = (s: string) => {
    const b = aligned(b64ToBytes(s))
    return new Uint32Array(b.buffer, b.byteOffset, b.byteLength >> 2)
}
export const encodeF32 = (a: ArrayLike<number>) => bytesToB64(new Uint8Array(Float32Array.from(a).buffer))
export const encodeU32 = (a: ArrayLike<number>) => bytesToB64(new Uint8Array(Uint32Array.from(a).buffer))
export const encodeU8 = (a: ArrayLike<number>) => bytesToB64(Uint8Array.from(a))

const boundsMemo = new Map<string, { min: Vec3; max: Vec3 }>()
/** Local bounds of the mesh positions (memoised by buffer). */
export function meshDataBounds(d: Data): { min: Vec3; max: Vec3 } {
    const hit = boundsMemo.get(d.positions)
    if (hit) return hit
    const p = f32(d.positions)
    const min: Vec3 = [Infinity, Infinity, Infinity],
        max: Vec3 = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < p.length; i += 3)
        for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], p[i + k])
            max[k] = Math.max(max[k], p[i + k])
        }
    const r = p.length ? { min, max } : { min: [0, 0, 0] as Vec3, max: [0, 0, 0] as Vec3 }
    if (boundsMemo.size > 2000) boundsMemo.clear()
    boundsMemo.set(d.positions, r)
    return r
}
export function meshTriangles(d: Data): number {
    if (d.index) return Math.floor(((d.index.length * 3) / 4 - padding(d.index)) / 12)
    return Math.floor(((d.positions.length * 3) / 4 - padding(d.positions)) / 36)
}
const padding = (s: string) => (s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0)
/** BufferGeometry of an editable mesh (normals computed when missing). */
export function meshGeometry(d: Data): T.BufferGeometry {
    const g = new T.BufferGeometry()
    g.setAttribute("position", new T.BufferAttribute(f32(d.positions), 3))
    if (d.index) g.setIndex(new T.BufferAttribute(u32(d.index), 1))
    if (d.colors) {
        const c = b64ToBytes(d.colors)
        g.setAttribute("color", new T.BufferAttribute(Float32Array.from(c, (v) => v / 255), 3))
    }
    if (d.normals) g.setAttribute("normal", new T.BufferAttribute(f32(d.normals), 3))
    else g.computeVertexNormals()
    g.computeBoundingBox()
    g.computeBoundingSphere()
    return g
}
