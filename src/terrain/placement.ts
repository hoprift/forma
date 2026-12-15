/**
 * Objects on terrain. Objects with a `ground` link (props, markers, blocks, buildings) follow the terrain: their
 * height is recomputed whenever the terrain changes, props can tilt with the surface. Buildings take the terrain
 * height below the foundations layer (so their own pad does not feed back) and move with their rooms, modules,
 * props and markers. Free objects keep their stored height; `dropToGround` places them once, `groundReport` lists
 * floating and sunken objects.
 */
import * as T from "three"
import type { TerrainState } from "./compose"
import type { Vec3 } from "../scenes/schema"
import type { World, WorldEdit } from "../worlds/schema"

const mm = (v: number) => Math.round(v * 1000) / 1000

/** Pitch and roll (Euler YXZ after yaw) that align an object's up axis with the normal n, scaled by align 0..1. */
export function tiltFor(n: ArrayLike<number>, yaw: number, align = 1): { pitch: number; roll: number } {
    if (align <= 0) return { pitch: 0, roll: 0 }
    const c = Math.cos(yaw),
        s = Math.sin(yaw)
    const lx = n[0] * c - n[2] * s,
        lz = n[0] * s + n[2] * c,
        ly = n[1]
    const roll = -Math.asin(Math.max(-1, Math.min(1, lx)))
    const pitch = Math.atan2(lz, ly)
    return { pitch: mm(pitch * align), roll: mm(roll * align) }
}
const tmpE = new T.Euler(),
    tmpQ = new T.Quaternion()
/** XYZ Euler angles (scene convention) for yaw, then pitch and roll in the yawed frame. */
export function tiltEuler(yaw: number, pitch = 0, roll = 0): Vec3 {
    if (!pitch && !roll) return [0, yaw, 0]
    tmpQ.setFromEuler(tmpE.set(pitch, yaw, roll, "YXZ"))
    tmpE.setFromQuaternion(tmpQ, "XYZ")
    return [tmpE.x, tmpE.y, tmpE.z]
}

/** Terrain height under a rectangle footprint: min, max and median of a sample grid. */
export function footprintHeights(state: TerrainState, x0: number, z0: number, x1: number, z1: number, below?: { heights: Float32Array; win: { i0: number; j0: number; i1: number; j1: number } }) {
    const g = state.grid
    const step = Math.max(g.cell, Math.min(x1 - x0, z1 - z0) / 8)
    const hs: number[] = []
    for (let z = z0; z <= z1 + 1e-6; z += step)
        for (let x = x0; x <= x1 + 1e-6; x += step) {
            if (!state.data.inside(x, z)) continue
            if (below) {
                const i = Math.round((x - g.origin[0]) / g.cell) - below.win.i0,
                    j = Math.round((z - g.origin[1]) / g.cell) - below.win.j0
                const W = below.win.i1 - below.win.i0 + 1
                if (i >= 0 && j >= 0 && i < W && j <= below.win.j1 - below.win.j0) hs.push(below.heights[j * W + i])
            } else hs.push(state.data.heightAt(x, z))
        }
    if (!hs.length) return undefined
    hs.sort((a, b) => a - b)
    return { min: hs[0], max: hs[hs.length - 1], median: hs[hs.length >> 1] }
}

/** Edits that move a building with everything that belongs to it by dy. */
export function moveBuildingY(w: World, id: string, dy: number): WorldEdit[] {
    const b = w.buildings.find((x) => x.id === id)
    if (!b || Math.abs(dy) < 1e-4) return []
    const edits: WorldEdit[] = [{ op: "update", coll: "buildings", id, patch: { y: mm(b.y + dy) } }]
    const up = (p: Vec3): Vec3 => [p[0], mm(p[1] + dy), p[2]]
    for (const r of w.rooms)
        if (r.building === id) {
            edits.push({ op: "update", coll: "rooms", id: r.id, patch: { y: mm(r.y + dy) } })
            for (const p of w.props) if (p.room === r.id) edits.push({ op: "update", coll: "props", id: p.id, patch: { position: up(p.position) } })
            for (const m of w.markers) if (m.room === r.id) edits.push({ op: "update", coll: "markers", id: m.id, patch: { position: up(m.position) } })
        }
    for (const m of w.modules) if (m.building === id) edits.push({ op: "update", coll: "modules", id: m.id, patch: { position: up(m.position) } })
    return edits
}

type Coll = "props" | "markers" | "blocks" | "buildings"
export type GroundTarget = { coll: Coll; id: string }

/** Ground height for an object (feet / bottom), undefined outside the terrain. */
function groundFor(state: TerrainState, w: World, t: GroundTarget, belowFoundations?: string): number | undefined {
    if (t.coll === "buildings") {
        const b = w.buildings.find((x) => x.id === t.id)
        if (!b) return undefined
        const r = { x0: b.min[0], z0: b.min[1], x1: b.min[0] + b.size[0], z1: b.min[1] + b.size[1] }
        const below = belowFoundations ? state.heightsBelow(belowFoundations, r) : undefined
        const f = footprintHeights(state, r.x0, r.z0, r.x1, r.z1, below)
        return f && f.median + 0.15
    }
    if (t.coll === "blocks") {
        const b = w.blocks.find((x) => x.id === t.id)
        if (!b) return undefined
        const hw = b.size[0] / 2,
            hd = b.size[2] / 2
        const c = Math.cos(b.yaw),
            s = Math.sin(b.yaw)
        let lo = Infinity
        for (const [dx, dz] of [
            [-hw, -hd],
            [hw, -hd],
            [hw, hd],
            [-hw, hd],
            [0, 0],
        ]) {
            const x = b.position[0] + dx * c + dz * s,
                z = b.position[2] - dx * s + dz * c
            if (state.data.inside(x, z)) lo = Math.min(lo, state.data.heightAt(x, z))
        }
        return lo === Infinity ? undefined : lo
    }
    const el = (w[t.coll] as { id: string; position: Vec3 }[]).find((x) => x.id === t.id)
    if (!el || !state.data.inside(el.position[0], el.position[2])) return undefined
    return state.data.heightAt(el.position[0], el.position[2])
}

/**
 * Edits that put objects on the terrain. targets: explicit objects (drop once, keeps their link settings);
 * default: every object with a ground link. Objects inside rooms are skipped (they follow their room).
 */
export function groundEdits(w: World, state: TerrainState, targets?: GroundTarget[], opts: { align?: boolean; offset?: number } = {}): WorldEdit[] {
    const list: GroundTarget[] =
        targets ??
        ([
            ...w.buildings.filter((b) => b.ground).map((b) => ({ coll: "buildings" as const, id: b.id })),
            ...w.blocks.filter((b) => b.ground).map((b) => ({ coll: "blocks" as const, id: b.id })),
            ...w.props.filter((p) => p.ground && !p.room).map((p) => ({ coll: "props" as const, id: p.id })),
            ...w.markers.filter((m) => m.ground && !m.room).map((m) => ({ coll: "markers" as const, id: m.id })),
        ] as GroundTarget[])
    const foundations = state.terrain.layers.find((l) => l.kind === "foundations" && l.visible)?.id
    const edits: WorldEdit[] = []
    for (const t of list) {
        const h = groundFor(state, w, t, foundations)
        if (h === undefined) continue
        if (t.coll === "buildings") {
            const b = w.buildings.find((x) => x.id === t.id)!
            const target = mm(h + (b.ground?.offset ?? opts.offset ?? 0))
            edits.push(...moveBuildingY(w, b.id, target - b.y))
            continue
        }
        const el = (w[t.coll] as { id: string; position: Vec3; yaw?: number; ground?: { offset: number; align: boolean }; room?: string; pitch?: number; roll?: number }[]).find((x) => x.id === t.id)!
        if (el.room && !targets) continue
        const y = mm(h + (el.ground?.offset ?? opts.offset ?? 0))
        const patch: Record<string, unknown> = {}
        if (Math.abs(y - el.position[1]) > 1e-4) patch.position = [el.position[0], y, el.position[2]]
        if (t.coll === "props") {
            const align = el.ground?.align ?? opts.align ?? false
            const { pitch, roll } = align ? tiltFor(state.data.normalAt(el.position[0], el.position[2]), el.yaw ?? 0) : { pitch: 0, roll: 0 }
            if (Math.abs((el.pitch ?? 0) - pitch) > 1e-4 || Math.abs((el.roll ?? 0) - roll) > 1e-4) Object.assign(patch, { pitch, roll })
        }
        if (Object.keys(patch).length) edits.push({ op: "update", coll: t.coll, id: t.id, patch })
    }
    return edits
}

export type GroundIssue = { coll: Coll; id: string; issue: "floating" | "sunk" | "off-terrain"; by: number }
/** Objects standing above or below the terrain by more than tol (only outdoor objects: no room, level 0). */
export function groundReport(w: World, state: TerrainState, tol = 0.25): GroundIssue[] {
    const out: GroundIssue[] = []
    const foundations = state.terrain.layers.find((l) => l.kind === "foundations" && l.visible)?.id
    const check = (coll: Coll, id: string, y: number, sunkTol = tol) => {
        const h = groundFor(state, w, { coll, id }, coll === "buildings" ? foundations : undefined)
        if (h === undefined) return out.push({ coll, id, issue: "off-terrain", by: 0 })
        const d = y - h
        if (d > tol) out.push({ coll, id, issue: "floating", by: mm(d) })
        else if (d < -sunkTol) out.push({ coll, id, issue: "sunk", by: mm(-d) })
    }
    // Buildings sit on their own pad when foundations are enabled: compare against the composite instead.
    for (const b of w.buildings) {
        if (state.terrain.foundations.enabled && foundations) {
            const f = footprintHeights(state, b.min[0], b.min[1], b.min[0] + b.size[0], b.min[1] + b.size[1])
            if (!f) out.push({ coll: "buildings", id: b.id, issue: "off-terrain", by: 0 })
            else if (b.y - f.max > tol + 0.2) out.push({ coll: "buildings", id: b.id, issue: "floating", by: mm(b.y - f.max) })
            else if (f.min - b.y > 0.5) out.push({ coll: "buildings", id: b.id, issue: "sunk", by: mm(f.min - b.y) })
        } else check("buildings", b.id, b.y - 0.15, 0.6)
    }
    for (const b of w.blocks) if ((b.level ?? 0) === 0) check("blocks", b.id, b.position[1], b.size[1])
    for (const p of w.props) if (!p.room && (p.level ?? 0) === 0) check("props", p.id, p.position[1], 0.5)
    for (const m of w.markers) if (!m.room) check("markers", m.id, m.position[1])
    return out
}
