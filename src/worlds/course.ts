import { z } from "zod"
import { validateWorld } from "./analyze"
import { prng } from "./generate"
import { bakeNav } from "./navigation"
import { emptyWorld, parseWorld, sid, type Vec3 } from "./schema"

export const courseInput = z.object({
    id: sid,
    name: z.string().trim().min(1).max(64),
    seed: z.number().int().min(1).max(0xffffffff),
    width: z.number().int().min(3).max(20).default(8),
    depth: z.number().int().min(3).max(20).default(8),
    shortcuts: z.number().min(0).max(1).default(0.15),
    goals: z.number().int().min(1).max(4).default(3),
    npcs: z.number().int().min(0).max(4).default(2),
}).strict()

/** Carve a connected set of passages first, then open optional shortcuts. */
function layout(width: number, depth: number, seed: number, shortcuts: number) {
    const random = prng(seed)
    const count = width * depth
    const links = Array.from({ length: count }, () => new Set<number>())
    function connect(a: number, b: number) {
        links[a].add(b)
        links[b].add(a)
    }
    const stack = [0]
    while (stack.length) {
        const n = stack.at(-1)!
        const choices = [n - width, n + width]
        if (n % width) choices.push(n - 1)
        if ((n + 1) % width) choices.push(n + 1)
        const fresh = choices.filter(i => links[i]?.size === 0)
        if (!fresh.length) stack.pop()
        else {
            const next = fresh[Math.floor(random() * fresh.length)]
            connect(n, next)
            stack.push(next)
        }
    }
    for (let n = 0; n < count; n++) {
        if ((n + 1) % width && random() < shortcuts) connect(n, n + 1)
        if (n + width < count && random() < shortcuts) connect(n, n + width)
    }
    // End at a distant tile after the shortcuts are applied.
    const queue = [0], parent = new Map([[0, -1]])
    for (const n of queue) for (const next of links[n]) if (!parent.has(next)) {
        queue.push(next)
        parent.set(next, n)
    }
    const path = []
    for (let i = queue.at(-1)!; i !== -1; i = parent.get(i)!) path.push(i)
    return { links, path: path.reverse(), farthest: queue.reverse() }
}

export function generateCourse(input: z.input<typeof courseInput>) {
    const { id, name, width, depth, seed, shortcuts, goals, npcs } = courseInput.parse(input)
    const { links, path, farthest } = layout(width, depth, seed, shortcuts)
    const w = emptyWorld(name, id)
    const tile = 5, post = 0.8
    w.ground.size = [width * tile, depth * tile]
    w.ground.material = "paving"
    w.navigation = { center: [0, 0], size: w.ground.size, cell: 1 }
    const posts = new Set<number>()
    function block(name: string, x: number, z: number, size: Vec3, material: string) {
        w.blocks.push({
            id: "piece_" + w.blocks.length, name, shape: "box", collider: "auto",
            position: [(x - width / 2) * tile, 0, (z - depth / 2) * tile],
            size, material, yaw: 0,
        })
    }
    function wall(x: number, z: number, horizontal: boolean) {
        const start = z * (width + 1) + x
        posts.add(start)
        posts.add(start + (horizontal ? 1 : width + 1))
        if (horizontal) block("Cross wall", x + 0.5, z, [tile - post, 2.6, 0.6], "plaster")
        else block("Side wall", x, z + 0.5, [0.6, 2.6, tile - post], "plaster")
    }
    for (const [i, exits] of links.entries()) {
        const x = i % width, z = Math.floor(i / width)
        if (!x || !exits.has(i - 1)) wall(x, z, false)
        if (!exits.has(i - width)) wall(x, z, true)
        if (x === width - 1) wall(width, z, false)
        if (z === depth - 1) wall(x, depth, true)
    }
    for (const p of posts) block("Pier", p % (width + 1), Math.floor(p / (width + 1)), [post, 2.85, post], "brick")
    const center = (i: number): Vec3 => [
        (i % width + 0.5 - width / 2) * tile, 0, (Math.floor(i / width) + 0.5 - depth / 2) * tile,
    ]
    const used = new Set([0])
    w.markers.push({ id: "start", kind: "spawn", position: center(0), yaw: path[1] === 1 ? Math.PI / 2 : 0 })
    if (path.length <= goals) throw Error("Course too short for requested goals")
    for (let i = 1; i <= goals; i++) {
        const n = path[Math.floor(i * (path.length - 1) / goals)]
        used.add(n)
        w.markers.push({ id: "goal_" + i, kind: "goal", position: center(n), yaw: 0, data: { order: i } })
    }
    for (const n of farthest.filter(n => !used.has(n)).slice(0, npcs))
        w.markers.push({ id: "guard_" + n, kind: "npc", position: center(n), yaw: Math.PI })

    const world = parseWorld(w)
    const validation = validateWorld(world)
    if (!validation.ok) throw Error("Course validation failed: " + JSON.stringify(validation.errors[0]))
    // Test the compiled colliders, not just the abstract tile layout.
    const nav = bakeNav(world, w.navigation)
    if (nav.summary.components !== 1) throw Error("Disconnected course")
    const legs = world.markers.slice(1, goals + 1).map((goal, i) => {
        const from = world.markers[i]
        const route = nav.route(from.position, goal.position)
        if (!route?.length) throw Error("Unreachable " + goal.id)
        return { from: from.id, to: goal.id, meters: route.length }
    })
    return { world, legs, cells: nav.summary.cells }
}
