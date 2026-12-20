import { z } from "zod"
import { validateWorld } from "./analyze"
import { compile } from "./kit"
import { prng } from "./generate"
import { block, emptyWorld, parseWorld, sid, type Vec3 } from "./schema"
import type { loadKern } from "./play"

export const jumpsInput = z
    .object({
        id: sid,
        name: z.string().trim().min(1).max(64),
        seed: z.number().int().min(1).max(0xffffffff),
        jumps: z.number().int().min(2).max(32).default(8),
        difficulty: z.enum(["easy", "normal", "hard"]).default("normal"),
    })
    .strict()

// No walking edges across open air. Each landing must be reached by the same
// character in one continuous run on the colliders used by Kern Play.
export function parkour(input: z.input<typeof jumpsInput>, start: Awaited<ReturnType<typeof loadKern>>) {
    const { id, name, seed, jumps, difficulty } = jumpsInput.parse(input)
    const random = prng(seed)
    const w = emptyWorld(name, id)
    const decks: { z: number; height: number; depth: number }[] = []
    const width = { easy: 4, normal: 3, hard: 2 }[difficulty]
    let z = 0,
        height = 2
    for (let i = 0; i <= jumps; i++) {
        const previous = decks.at(-1)
        const depth = i === 0 || i === jumps ? 5 : 3 + random()
        if (previous) {
            const gap = { easy: 0.65, normal: 1, hard: 1.25 }[difficulty] + 0.15 * random()
            z -= previous.depth / 2 + depth / 2 + gap
            height += height > 4 || (height > 1.8 && random() < 0.35) ? -0.2 : 0.25
        }
        decks.push({ z, height, depth })
        const at: Vec3 = [0, height, z]
        w.blocks.push(
            block.parse({
                id: "deck_" + i,
                name: "Landing",
                material: "concrete",
                size: [width, height, depth],
                position: [0, 0, z],
            })
        )
        w.blocks.push(
            block.parse({
                id: "edge_" + i,
                name: "Takeoff stripe",
                material: "paving",
                position: [0, height, z - depth / 2 + 0.24],
                size: [width, 0.01, 0.24],
                collider: "none",
                color: i === jumps ? "#59d6ae" : "#ffc35c",
            })
        )
        w.markers.push({
            id: "step_" + i,
            kind: i === 0 ? "spawn" : i === jumps ? "goal" : "checkpoint",
            position: at,
            yaw: Math.PI,
            data: { order: i },
        })
    }
    w.ground.size = [20, Math.abs(z) + 16]
    w.ground.center = [0, z / 2]
    w.ground.material = "stone"
    const world = parseWorld(w)
    const audit = validateWorld(world)
    if (!audit.ok) throw Error(audit.errors[0].message)
    const sim = start(world, compile(world), world.markers[0].position)
    const landings: number[] = []
    try {
        let p = world.markers[0].position,
            takeoff = false
        for (let tick = 1; tick <= jumps * 160; tick++) {
            const deck = decks[landings.length]
            const jump = !takeoff && p[2] <= deck.z - deck.depth / 2 + 0.32
            if (jump) takeoff = true
            p = sim.step(1 / 60, 0, -1, false, jump)
            const next = decks[landings.length + 1]
            if (p[1] < 1 || p[2] < next.z - next.depth / 2) break
            if (takeoff && Math.abs(p[2] - next.z) < next.depth / 2 - 0.05 && Math.abs(p[1] - next.height) < 0.001) {
                landings.push(tick)
                takeoff = false
                if (landings.length === jumps) return { world, landings }
            }
        }
        throw Error("Kern missed landing " + (landings.length + 1))
    } finally {
        sim.dispose()
    }
}
