import path from "node:path"
import fs from "node:fs"
import { Box3, Vector3 } from "three"
import { renderWorld, outDir, stamp } from "./world-ops"
import { spatialIndex } from "./context-index"
import { withRenderPage, dataUrlToBuffer } from "./browser"
import { get } from "../worlds/store"
import type { World } from "../worlds/schema"
import type { Finding } from "../worlds/inspection"

export async function review(
    w: World,
    issues: Finding[],
    i: { since?: number; min?: number[]; max?: number[]; changedOnly?: boolean; maxDiff?: number }
) {
    const before = i.since ? get(w.id, i.since) : undefined
    const now = await spatialIndex(w.id, w.revision)
    const prior = before ? await spatialIndex(w.id, before.revision) : undefined
    const box = new Box3(),
        changed = new Set<string>()
    const old = new Map(prior?.entries.map((e) => [e.key, e]))
    const current = new Map(now.entries.map((e) => [e.key, e]))
    for (const [key, e] of old) if (current.get(key)?.sig !== e.sig) changed.add(key)
    for (const [key, e] of current) if (old.get(key)?.sig !== e.sig) changed.add(key)
    const local =
        prior &&
        changed.size &&
        !Object.keys(now.sections).some((k) => ["environment", "terrain", "materials", "ground"].includes(k) && now.sections[k] !== prior.sections[k])
    for (const e of [...now.entries, ...(prior?.entries ?? [])]) {
        if (local && !i.min && !changed.has(e.key)) continue
        if (e.box) box.union(new Box3(new Vector3(...e.box.min), new Vector3(...e.box.max)))
        else if (e.center) box.expandByPoint(new Vector3().fromArray(e.center))
    }
    if (box.isEmpty()) box.set(new Vector3(-5, 0, -5), new Vector3(5, 3, 5))
    if (i.min && i.max) {
        box.min.x = i.min[0]
        box.min.z = i.min[1]
        box.max.x = i.max[0]
        box.max.z = i.max[1]
    }
    const eyeHeight = w.settings.player.eye
    box.expandByScalar(0.35)
    const focus = { min: box.min.toArray(), max: box.max.toArray() }
    const pins = issues.filter((f) => box.containsPoint(new Vector3(...f.at))).slice(0, 12)
    const views = [box.max.x - box.min.x > box.max.z - box.min.z ? "iso_se" : "iso_nw", "player", "top", "collision"]
    const opts = { views, focus, eyeHeight, cell: 384, cols: 2, markers: false }
    const base = path.join(outDir(), "review-" + w.id + "-" + stamp())
    fs.mkdirSync(outDir(), { recursive: true })
    function save(name: string, png: string) {
        const file = base + name + ".png"
        fs.writeFileSync(file, dataUrlToBuffer(png))
        return file
    }
    const after = await renderWorld(w, opts)
    const file = save("", pins.length ? await renderWorld(w, { ...opts, pins: pins.map((p) => p.at) }) : after)
    const sheet = { file, views, pins: pins.map((f) => issues.indexOf(f) + 1), changed: changed.size, focus }
    if (!before) return sheet
    const prev = await renderWorld(before, opts)
    const result = await withRenderPage((page) =>
        page.evaluate(
            async ([left, right, crop]) => {
                const a = new Image(),
                    b = new Image()
                a.src = left
                b.src = right
                await Promise.all([a.decode(), b.decode()])
                const canvas = document.createElement("canvas")
                const W = (canvas.width = a.width),
                    H = (canvas.height = a.height)
                const c = canvas.getContext("2d")!
                c.drawImage(a, 0, 0)
                const A = c.getImageData(0, 0, W, H).data
                c.drawImage(b, 0, 0)
                const B = c.getImageData(0, 0, W, H).data
                let count = 0
                const tiles = Array.from({ length: 4 }, () => ({ x: W, y: H, X: -1, Y: -1 }))
                for (let j = 0; j < A.length; j += 4) {
                    if (Math.max(Math.abs(A[j] - B[j]), Math.abs(A[j + 1] - B[j + 1]), Math.abs(A[j + 2] - B[j + 2])) <= 8) continue
                    count++
                    const x = (j / 4) % W,
                        y = Math.floor(j / 4 / W)
                    const t = tiles[Number(x >= W / 2) + 2 * Number(y >= H / 2)]
                    t.x = Math.min(t.x, x)
                    t.y = Math.min(t.y, y)
                    t.X = Math.max(t.X, x)
                    t.Y = Math.max(t.Y, y)
                }
                const areas = crop ? tiles.filter((t) => t.X >= 0) : [{ x: 0, y: 0, X: W - 1, Y: H - 1 }]
                if (!areas.length) return { ratio: 0, count }
                const width = Math.max(100, ...areas.map((t) => t.X - t.x + 1))
                canvas.width = 2 * width
                canvas.height = areas.reduce((n, t) => n + t.Y - t.y + 1 + 22, 0)
                c.fillStyle = "#101623"
                c.fillRect(0, 0, canvas.width, canvas.height)
                let offset = 0
                for (const t of areas) {
                    const w = t.X - t.x + 1,
                        h = t.Y - t.y + 1
                    c.fillStyle = "white"
                    c.font = "13px sans-serif"
                    const label = crop ? tiles.indexOf(t) + 1 + " · " : ""
                    c.fillText(label + "Before", 4, offset + 16)
                    c.fillText(label + "After", width + 4, offset + 16)
                    c.drawImage(a, t.x, t.y, w, h, 0, offset + 22, w, h)
                    c.drawImage(b, t.x, t.y, w, h, width, offset + 22, w, h)
                    offset += h + 22
                }
                return { ratio: count / (W * H), count, png: canvas.toDataURL() }
            },
            [prev, after, !!i.changedOnly] as const
        )
    )
    return {
        ...sheet,
        baseline: i.since,
        pixels: result.count,
        ratio: result.ratio,
        pass: i.maxDiff === undefined ? undefined : result.ratio <= i.maxDiff,
        comparison: result.png ? save("-diff", result.png) : undefined,
    }
}
