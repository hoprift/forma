import type { World, Vec3 } from "./schema"
import type { bakeNav } from "./navigation"

type Nav = ReturnType<typeof bakeNav>
const distance = (a: Vec3, b: Vec3) => Math.hypot(...a.map((v, k) => v - b[k]))
function runner(path: Vec3[]) {
    let i = 0,
        p = path[0]
    return (step: number) => {
        while (i + 1 < path.length) {
            const next = path[i + 1],
                d = distance(p, next)
            if (d > step) {
                p = p.map((v, k) => v + ((next[k] - v) * step) / d) as Vec3
                break
            }
            step -= d
            p = next
            i++
        }
        return p
    }
}
// Synchronous objective races. Sample visibility at fixed time intervals so results
// do not depend on the viewport clock or the number of corners on a path.
export function playtest(w: World, nav: Nav, goal: Vec3, speed = 5) {
    if (!Number.isFinite(speed) || speed <= 0) throw Error("Invalid speed")
    const eye = ([x, y, z]: Vec3): Vec3 => [x, y + w.settings.player.eye, z]
    const team = new Map(w.markers.map(m => [m.id, m.data?.team]))
    const bots = nav.summary.spawns.slice(0, 8).map((s) => {
        const start = w.markers.find((m) => m.id === s.id)!.position
        const route = nav.route(start, goal)
        return {
            id: s.id,
            cover: s.cover,
            seconds: route ? +(route.length / speed).toFixed(2) : null,
            move: route ? runner(route.path) : undefined,
            exposure: 0,
            firstContact: null as number | null,
        }
    })
    const active = bots.filter((b) => b.move)
    const times = active.map((b) => b.seconds!)
    const duration = Math.max(0, ...times),
        dt = Math.max(0.25, duration / 120)
    const contacts: Vec3[] = []
    for (let i = 0; i * dt < duration; i++) {
        const positions = active.map((b) => eye(b.move!(i === 0 ? 0 : dt * speed)))
        const seen = new Set<number>()
        for (let j = 0; j < active.length; j++)
            for (let k = j + 1; k < active.length; k++)
                if ((team.get(active[j].id) === undefined || team.get(active[j].id) !== team.get(active[k].id)) && nav.sight(positions[j], positions[k])) {
                    seen.add(j)
                    seen.add(k)
                }
        for (const j of seen) {
            const b = active[j]
            if (i * dt >= b.seconds!) continue
            b.firstContact ??= +(i * dt).toFixed(2)
            b.exposure += Math.min(dt, b.seconds! - i * dt)
            contacts.push(positions[j])
        }
    }
    const gap = times.length >= 2 ? +(duration - Math.min(...times)).toFixed(2) : null
    return {
        goal,
        speed,
        gap,
        contacts,
        bots: bots.map(({ move, exposure, ...b }) => ({ ...b, exposure: +exposure.toFixed(2) })),
        warnings: [
            ...(bots.length < 2 ? ["Need two spawn markers for balance"] : []),
            ...bots.filter((b) => !b.move).map((b) => b.id + " cannot reach goal"),
            ...(gap !== null && gap > 1 ? ["Arrival gap exceeds 1 s"] : []),
            ...(bots.some((b) => b.firstContact === 0) ? ["Direct spawn sightline"] : []),
        ],
    }
}
