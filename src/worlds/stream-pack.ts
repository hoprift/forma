import { Box3, Vector3 } from "three"
import { solidBounds, type Compiled, type Solid } from "./kit"
import { elementBounds } from "./analyze"
import type { World, Prop } from "./schema"
import type { PackOptions, PackFile } from "./export"
import type { BatchPlan } from "./batch"
import { measureGlbs } from "./performance"
export async function streamPack(
    w: World,
    c: Compiled,
    plan: BatchPlan,
    owners: Map<string, string> | undefined,
    opts: PackOptions,
    files: PackFile[],
    geometry: (w: World, c: Compiled) => Promise<ArrayBuffer>,
    props: (w: World, lod: number) => Promise<ArrayBuffer>
) {
    const stream = w.streaming,
        tiles: { center: number[]; corners: number[][]; r: number; files: string[]; bytes: number[]; triangles?: number[]; draws?: number[] }[] = []
    const walls: { min: number[]; max: number[] }[] = []
    if (!stream) return { tiles, walls }
    const buckets = new Map<string, { box: Box3; solids: Solid[]; refs: Prop[] }>()
    function bucket(type: string, b: { min: number[]; max: number[] }) {
        const box = new Box3(new Vector3().fromArray(b.min), new Vector3().fromArray(b.max)),
            p = box.getCenter(new Vector3())
        const id = type + Math.floor(p.x / stream!.tile) + "_" + Math.floor(p.z / stream!.tile)
        if (buckets.size > 512) throw Error("Too many stream tiles. Increase tile size.")
        if (!buckets.has(id)) buckets.set(id, { box: new Box3(), solids: [], refs: [] })
        const entry = buckets.get(id)!
        entry.box.union(box)
        return entry
    }
    const bounds = elementBounds(w, opts)
    const fixed: Solid[] = []
    c.solids.forEach((s, i) => {
        const b = solidBounds(s)
        const dynamic = /^(block|group):/.test(plan.solidPart[i] ?? "")
        if (!dynamic && s.role === "wall" && !s.yaw && !s.q && s.s[1] > 2 && walls.length < 96) walls.push(b)
        if (dynamic || s.role === "ground" || owners?.has(s.src) || s.role === "wall" || s.role === "floor" || s.role === "roof" || s.role === "ceiling")
            fixed.push(s)
        else if (s.role === "furniture") bucket("kit", bounds.get("props:" + s.src) ?? b).solids.push(s)
        else bucket("geo", b).solids.push(s)
    })
    for (const p of w.props) if (p.ref) bucket("prop", bounds.get("props:" + p.id)!).refs.push(p)
    async function put(name: string, promise: Promise<ArrayBuffer>) {
        files.push({ name, data: new Uint8Array(await promise) })
        return name
    }
    await put("resident.glb", geometry(w, { ...c, solids: fixed }))
    for (const [id, b] of buckets) {
        const { min, max } = b.box,
            p = b.box.getCenter(new Vector3()),
            corners: number[][] = []
        for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) corners.push([x, y, z])
        const item = { center: p.toArray(), corners, r: p.distanceTo(max), files: [] as string[] }
        if (b.refs.length)
            for (const level of [0, 1, 2]) item.files.push(await put("tiles/" + id + "-" + level + ".glb", props({ ...w, props: b.refs }, level)))
        else if (id.startsWith("kit")) {
            const byProp = new Map<string, Solid[]>()
            for (const s of b.solids) {
                if (!byProp.has(s.src)) byProp.set(s.src, [])
                byProp.get(s.src)!.push(s)
            }
            const mid: Solid[] = [],
                far: Solid[] = []
            const volume = (s: Solid) => s.s[0] * s.s[1] * s.s[2]
            for (const [src, list] of byProp) {
                list.sort((a, b) => volume(b) - volume(a))
                mid.push(...list.slice(0, Math.ceil(list.length * 0.65)))
                const box = bounds.get("props:" + src)!
                far.push({
                    src,
                    level: list[0].level,
                    role: "furniture",
                    mat: list[0].mat,
                    kind: "box",
                    yaw: 0,
                    c: box.min.map((x, j) => (x + box.max[j]) / 2) as [number, number, number],
                    s: box.min.map((x, j) => box.max[j] - x) as [number, number, number],
                })
            }
            for (const [i, solids] of [b.solids, mid, far].entries()) {
                item.files.push(
                    await put(
                        "tiles/" + id + "-" + i + ".glb",
                        geometry({ ...w, props: [], meshes: [], markers: [], lights: [] }, { ...c, solids, lights: [], colliders: [] })
                    )
                )
            }
        } else
            item.files.push(
                await put(
                    "tiles/" + id + ".glb",
                    geometry({ ...w, props: [], meshes: [], markers: [], lights: [] }, { ...c, solids: b.solids, lights: [], colliders: [] })
                )
            )
        const levels = files.slice(-item.files.length)
        const bytes = levels.map((f) => f.data.byteLength)
        if (!stream.adaptive) {
            tiles.push({ ...item, bytes })
            continue
        }
        const cost = measureGlbs(levels).files
        tiles.push({
            ...item,
            bytes,
            triangles: levels.map((f) => cost[f.name].triangles),
            draws: levels.map((f) => cost[f.name].drawCalls),
        })
    }
    return { tiles, walls }
}
