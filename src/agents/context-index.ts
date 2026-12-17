import fs from "node:fs"
import path from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { z } from "zod"
import { libraryDir } from "../../library"
import { libraryProps } from "./world-ops"
import * as store from "../worlds/store"
import { COLLECTIONS, sid, vec2, type World, type Vec3 } from "../worlds/schema"
import { elementBounds, navGraph, type Box3 } from "../worlds/analyze"
import { TransformResolver } from "../worlds/transform"
import { Vector3 } from "three"

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 20)
const root = () => path.resolve(store.worldsDir(), ".context")
const stat = (file: string) => {
    const s = fs.statSync(file, { throwIfNoEntry: false })
    return s ? [s.size, s.mtimeMs, s.ctimeMs] : []
}
function write(file: string, data: unknown) {
    fs.mkdirSync(root(), { recursive: true })
    const tmp = file + "." + randomUUID() + ".tmp"
    try {
        fs.writeFileSync(tmp, JSON.stringify(data))
        fs.renameSync(tmp, file)
    } finally {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
    }
}
function read<T>(file: string): T | undefined {
    try {
        return JSON.parse(fs.readFileSync(file, "utf8"))
    } catch {
        return undefined
    }
}
type Entry = { key: string; short: string; text: string; label: string; center?: number[]; box?: Box3; links: string[]; sig: string }
type Index = {
    revision: number
    stamp: string
    assets: string[]
    dependencies: string
    entries: Entry[]
    grid: Record<string, number[]>
    large: number[]
    sections: Record<string, string>
}
const memory = new Map<string, Index>()
function cells(x: number, z: number, X: number, Z: number) {
    const a = Math.floor(x / 8),
        b = Math.floor(z / 8),
        c = Math.floor(X / 8),
        d = Math.floor(Z / 8)
    if (![a, b, c, d].every(Number.isSafeInteger) || (c - a + 1) * (d - b + 1) > 128) return
    const keys: string[] = []
    for (let i = a; i <= c; i++) for (let j = b; j <= d; j++) keys.push(i + "," + j)
    return keys
}
function deps(assets: string[]) {
    const dir = path.resolve(libraryDir())
    return hash([
        dir,
        assets.length ? stat(dir) : null,
        ...assets.map((a) => {
            if (!/^[\w-]+\.\d+$/.test(a)) return null
            return [stat(path.join(dir, a + ".json")), stat(path.join(dir, "meta", a.split(".")[0] + ".json"))]
        }),
    ])
}
export async function spatialIndex(id: string, revision = store.latestRevision(id)) {
    sid.parse(id)
    const file = path.join(root(), id + "." + revision + ".v2.json")
    const stamp = hash(stat(path.join(store.worldsDir(), id + "." + revision + ".json")))
    const cached = memory.get(file) ?? read<Index>(file)
    if (cached?.stamp === stamp && cached.dependencies === deps(cached.assets)) return cached
    const w = store.get(id, revision)
    const lib = await libraryProps(w)
    const names = new Map(lib.entries.map((e) => [e.id, e.asset.name]))
    const assets = [
        ...new Set([
            ...lib.entries.map((e) => e.id + "." + e.revision),
            ...w.props.flatMap((p) => (p.ref ? [p.ref.asset + "." + (p.ref.revision ?? 0)] : [])),
        ]),
    ]
    const bounds = elementBounds(w, { boundsOf: lib.boundsOf }),
        tr = new TransformResolver(w.groups)
    const rows = new Map<string, Entry>()
    const grid: Index["grid"] = {},
        large: number[] = []
    const ids = new Map<string, string>()
    const sections: Index["sections"] = {}
    for (const k of ["environment", "settings", "materials", "terrain", "paths", "recipes", "variants", "ground", "name", "prefabSources","audioZones","atmosphere","navigation","streaming","bodies"] as const)
        sections[k] = hash(w[k] ?? null)
    for (const k of COLLECTIONS) for (const e of w[k]) ids.set(e.id, k + ":" + e.id)
    for (const k of COLLECTIONS)
        for (const e of w[k]) {
            const key = k + ":" + e.id
            const obj = e as unknown as Record<string, unknown>
            const ref = "ref" in e ? e.ref : undefined
            const box = bounds.get(key)
            const center = box ? box.min.map((x, j) => (x + box.max[j]) / 2) : "position" in e ? e.position : undefined
            const point = k === "groups" ? new Vector3().setFromMatrixPosition(tr.group(e.id)).toArray() : center
            const label = [
                obj.name,
                obj.kind,
                obj.kit,
                obj.type,
                obj.fn,
                obj.style,
                obj.shape,
                ref && names.get(ref.asset),
                obj.material,
                ...(Array.isArray(obj.tags) ? obj.tags : []),
            ]
                .filter(Boolean)
                .join(" ")
            const links = [obj.parent, obj.building, obj.room, obj.for, (obj.data as { group?: string })?.group].flatMap((x) =>
                typeof x === "string" && ids.has(x) ? [ids.get(x)!] : []
            )
            const index = rows.size
            const keys = box
                ? cells(box.min[0], box.min[2], box.max[0], box.max[2])
                : point
                  ? cells(point[0], point[2], point[0], point[2])
                  : undefined
            if (keys) for (const cell of keys) (grid[cell] ??= []).push(index)
            else if (point) large.push(index)
            const text = [key, label, ref?.asset, obj.parent, obj.room, obj.building].join(" ").toLowerCase()
            rows.set(key, {
                key,
                short: "@" + hash(key).slice(0, 8),
                label: label.slice(0, 72),
                text,
                box,
                center: point?.map((n) => Math.round(n * 100) / 100),
                links,
                sig: hash([e, point, box, ref && names.get(ref.asset), typeof obj.material === "string" && w.materials[obj.material]]),
            })
        }
    for (const edge of navGraph(w).edges) {
        const a = ids.get(edge.a),
            b = ids.get(edge.b)
        if (a && b) rows.get(a)?.links.push(b)
    }
    for (const row of rows.values())
        for (const k of row.links) {
            const other = rows.get(k)
            if (other && !other.links.includes(row.key)) other.links.push(row.key)
        }
    const entries = [...rows.values()]
    for (const e of entries) e.sig = hash([e.sig, e.links])
    const data = { revision, stamp, dependencies: deps(assets), assets, entries, grid, large, sections }
    write(file, data)
    if (memory.size >= 4) memory.delete(memory.keys().next().value!)
    memory.set(file, data)
    return data
}
export const contextOptions = {
    task: z.string().max(512).optional(),
    related: z.string().max(100).optional(),
    graph: z.boolean().optional(),
    short: z.boolean().optional(),
    budget: z.number().int().min(64).max(8192).optional(),
    session: sid.optional(),
    resume: z.boolean().optional(),
}
const options = z.object({
    ...contextOptions,
    id: sid,
    revision: z.number().optional(),
    since: z.number().optional(),
    q: z.string().optional(),
    center: vec2.optional(),
    radius: z.number(),
    limit: z.number(),
    offset: z.number(),
})
export function lookup(index: Index, s: string) {
    const found = index.entries.filter((e) => e.key === s || e.key.endsWith(":" + s) || e.short === s)
    if (found.length !== 1) throw Error("Unknown or ambiguous context key " + s)
    return found[0]
}
export async function indexedContext(i: z.infer<typeof options>, words: (s: string) => string[], concepts: Record<string, string>) {
    const now = await spatialIndex(i.id, i.revision)
    const file = path.join(root(), "session-" + hash([i.session, i.id, i.center, i.radius, i.task, i.q, i.related, i.short, i.graph]) + ".json")
    const remembered = i.session ? read<{ revision: number; dependencies: string; stamp: string }>(file) : undefined
    let since = i.since
    if (!since && i.resume && remembered && remembered.revision <= now.revision) {
        const base = await spatialIndex(i.id, remembered.revision)
        if (remembered.stamp === base.stamp && remembered.dependencies === base.dependencies) since = remembered.revision
    }
    if (since && since > now.revision) throw Error("since exceeds revision")
    const prev = since ? await spatialIndex(i.id, since) : undefined
    const terms = (s: string) => words(s).map((t) => [t, ...words(Object.hasOwn(concepts, t) ? concepts[t] : "")])
    const q = terms(i.q ?? ""),
        task = terms(i.task ?? "").filter((g) => g[0].length >= 3)
    function filter(index: Index) {
        const byKey = new Map(index.entries.map((e) => [e.key, e]))
        const found = new Map<string, { e: Entry; rank: number }>()
        let related: Set<string> | undefined
        if (i.related) {
            const focus = index.entries.find((e) => e.key === i.related || e.key.endsWith(":" + i.related) || e.short === i.related)
            related = new Set(focus ? [focus.key, ...focus.links] : [])
        }
        const r = i.radius,
            [x, z] = i.center ?? [0, 0]
        const window = i.center ? cells(x - r, z - r, x + r, z + r) : undefined
        const candidates = window
            ? [...new Set([...index.large, ...window.flatMap((k) => index.grid[k] ?? [])])].map((j) => index.entries[j])
            : index.entries
        for (const e of candidates) {
            if (related && !related.has(e.key)) continue
            const b = e.box,
                p = e.center
            const distance = !i.center
                ? 0
                : b
                  ? Math.hypot(Math.max(0, b.min[0] - x, x - b.max[0]), Math.max(0, b.min[2] - z, z - b.max[2]))
                  : p
                    ? Math.hypot(x - p[0], z - p[2])
                    : Infinity
            if (distance > r) continue
            const linked = e.links
                .slice(0, 16)
                .map((k) => byKey.get(k)?.label)
                .join(" ")
                .toLowerCase()
            if (!q.every((g) => g.some((t) => e.text.includes(t) || linked.includes(t)))) continue
            const score = task.reduce((s, g) => s + (g.some((t) => e.text.includes(t)) ? 3 : g.some((t) => linked.includes(t)) ? 1 : 0), 0)
            if (task.length && !score) continue
            found.set(e.key, { e, rank: distance - score * (r + 1) })
        }
        return { found, byKey }
    }
    const current = filter(now),
        before = prev ? filter(prev) : undefined
    const rows: { rank: number; row: unknown[] }[] = []
    const key = (e: Entry) => (i.short ? e.short : e.key)
    for (const [k, { e, rank }] of current.found) {
        const old = before?.found.get(k)
        if (old?.e.sig === e.sig) continue
        const row: unknown[] = [key(e), e.label, e.center]
        if (i.graph) row.push(e.links.slice(0, 8).map((l) => (i.short ? current.byKey.get(l)?.short : l)))
        if (before) row.unshift(old ? "~" : "+")
        rows.push({ row, rank })
    }
    if (before) for (const [k, { e, rank }] of before.found) if (!current.found.has(k)) rows.push({ row: ["-", key(e)], rank })
    rows.sort((a, b) => a.rank - b.rank)
    const result = {
        revision: now.revision,
        changed: prev ? Object.keys(now.sections).filter((k) => now.sections[k] !== prev.sections[k]) : undefined,
        total: rows.length,
        next: undefined as number | undefined,
        rows: [] as unknown[][],
    }
    const encode = i.budget ? (await import("gpt-tokenizer/encoding/o200k_base")).encode : undefined
    for (const { row } of rows.slice(i.offset, i.offset + i.limit)) {
        result.rows.push(row)
        if (encode && encode(JSON.stringify({ ...result, next: i.offset + result.rows.length })).length > i.budget!) {
            result.rows.pop()
            if (result.rows.length) break
            result.rows.push(row.slice(0, before ? 2 : 1))
            if (encode(JSON.stringify({ ...result, next: i.offset + 1 })).length > i.budget!) throw Error("Budget too small for one key and metadata")
            break
        }
    }
    if (i.offset + result.rows.length < rows.length) result.next = i.offset + result.rows.length
    if (i.session && !result.next) write(file, { revision: now.revision, stamp: now.stamp, dependencies: now.dependencies })
    return result
}
