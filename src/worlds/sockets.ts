/**
 * Grid snapping and sockets. A socket is a named connection point of a kit module in world space. Placing a module
 * near another one moves it so that the closest pair of sockets coincides (wall end to wall end, stair top to floor
 * edge, ...). Without a socket in reach the position snaps to the world grid. Results are rounded to millimetres.
 */
import { rotate } from "./kit"
import { mm, snapTo, type KitModule, type Room, type Vec3, type World } from "./schema"

export type Socket = { id: string; kind: "end" | "corner" | "edge" | "top" | "bottom"; p: Vec3 }

const at = (m: Pick<KitModule, "position" | "yaw">, lx: number, ly: number, lz: number): Vec3 => {
    const [dx, dz] = rotate(lx, lz, m.yaw)
    return [mm(m.position[0] + dx), mm(m.position[1] + ly), mm(m.position[2] + dz)]
}
/** Sockets of one module. */
export function moduleSockets(m: Pick<KitModule, "kind" | "position" | "yaw" | "size">): Socket[] {
    const [W, H, D] = m.size
    switch (m.kind) {
        case "wall":
        case "door":
        case "window":
        case "railing":
        case "beam":
            return [
                { id: "start", kind: "end", p: at(m, -W / 2, 0, 0) },
                { id: "end", kind: "end", p: at(m, W / 2, 0, 0) },
                { id: "start_top", kind: "top", p: at(m, -W / 2, H, 0) },
                { id: "end_top", kind: "top", p: at(m, W / 2, H, 0) },
            ]
        case "floor":
        case "ceiling":
        case "roof": {
            const y = m.kind === "roof" ? 0 : H
            return [
                { id: "c_nw", kind: "corner", p: at(m, -W / 2, y, -D / 2) },
                { id: "c_ne", kind: "corner", p: at(m, W / 2, y, -D / 2) },
                { id: "c_sw", kind: "corner", p: at(m, -W / 2, y, D / 2) },
                { id: "c_se", kind: "corner", p: at(m, W / 2, y, D / 2) },
                { id: "e_n", kind: "edge", p: at(m, 0, y, -D / 2) },
                { id: "e_s", kind: "edge", p: at(m, 0, y, D / 2) },
                { id: "e_w", kind: "edge", p: at(m, -W / 2, y, 0) },
                { id: "e_e", kind: "edge", p: at(m, W / 2, y, 0) },
            ]
        }
        case "stairs":
        case "ramp":
            return [
                { id: "bottom", kind: "bottom", p: at(m, 0, 0, D / 2) },
                { id: "top", kind: "top", p: at(m, 0, H, -D / 2) },
            ]
        case "column":
            return [
                { id: "bottom", kind: "bottom", p: at(m, 0, 0, 0) },
                { id: "top", kind: "top", p: at(m, 0, H, 0) },
            ]
    }
}
/** Room corners and floor edge midpoints as sockets (top of floor). */
export function roomSockets(r: Room): Socket[] {
    const [x, z] = r.min,
        [w, d] = r.size
    const y = r.y
    return [
        { id: r.id + ":nw", kind: "corner", p: [x, y, z] },
        { id: r.id + ":ne", kind: "corner", p: [x + w, y, z] },
        { id: r.id + ":sw", kind: "corner", p: [x, y, z + d] },
        { id: r.id + ":se", kind: "corner", p: [x + w, y, z + d] },
        { id: r.id + ":n", kind: "edge", p: [x + w / 2, y, z] },
        { id: r.id + ":s", kind: "edge", p: [x + w / 2, y, z + d] },
        { id: r.id + ":w", kind: "edge", p: [x, y, z + d / 2] },
        { id: r.id + ":e", kind: "edge", p: [x + w, y, z + d / 2] },
    ]
}
export type SnapResult = { position: Vec3; socket?: { own: string; other: string; element: string }; grid: boolean }
/**
 * Snap a module placed at position. Sockets of other modules and rooms within radius win over the grid.
 * Only x/z are grid-snapped; y snaps to sockets or stays (rounded to millimetres).
 */
export function snapModule(w: World, m: Pick<KitModule, "kind" | "position" | "yaw" | "size"> & { id?: string }, radius = 0.6, grid = w.settings.grid): SnapResult {
    const own = moduleSockets(m)
    let best: { d: number; delta: Vec3; own: string; other: string; element: string } | undefined
    const consider = (s: Socket, element: string) => {
        for (const o of own) {
            const dx = s.p[0] - o.p[0],
                dy = s.p[1] - o.p[1],
                dz = s.p[2] - o.p[2]
            const d = Math.hypot(dx, dy, dz)
            if (d <= radius && (!best || d < best.d)) best = { d, delta: [dx, dy, dz], own: o.id, other: s.id, element }
        }
    }
    for (const other of w.modules) if (other.id !== m.id) for (const s of moduleSockets(other)) consider(s, other.id)
    for (const r of w.rooms) for (const s of roomSockets(r)) consider(s, r.id)
    if (best) {
        const b = best
        return { position: m.position.map((v, i) => mm(v + b.delta[i])) as Vec3, socket: { own: b.own, other: b.other, element: b.element }, grid: false }
    }
    return { position: [snapTo(m.position[0], grid), mm(m.position[1]), snapTo(m.position[2], grid)], grid: true }
}
