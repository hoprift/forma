import { readFile } from "node:fs/promises"
import { district, districtInput, teamArena, arenaInput, vault, vaultInput } from "../worlds/district"
import { parkour, jumpsInput } from "../worlds/parkour"
import { loadKern } from "../worlds/play"
import { z } from "zod"
import { commit } from "./world-ops"
import { courseInput, generateCourse } from "../worlds/course"

type Dry = { dryRun?: boolean }
const dry = { dryRun: z.boolean().optional() }
const input = courseInput.extend(dry)
export const generationOps = {
    world_district: {
        description:
            "Mixed city blocks with walkable buildings, rooms, optional furniture, streets and visit goals. Pick style, rows, columns, maximum floors and seed.",
        input: districtInput.extend(dry),
        browser: true,
        mcp: true,
        run({ dryRun, ...options }: z.input<typeof districtInput> & Dry) {
            const { world, legs } = district(options)
            return commit(world, world, dryRun, { legs })
        },
    },
    world_arena: {
        description:
            "Balanced multiplayer arena with 3 or 5 lanes. Verify both teams can reach the control point and cannot see opponents at spawn.",
        input: arenaInput.extend(dry),
        browser: true,
        mcp: true,
        run({ dryRun, ...options }: z.input<typeof arenaInput> & Dry) {
            const { world, ...report } = teamArena(options)
            return commit(world, world, dryRun, report)
        },
    },
    world_vault: {
        description:
            "Dungeon with rooms, corridors, guards and a tested route to the exit. Choose columns, rows, furniture and seed.",
        input: vaultInput.extend(dry),
        browser: true,
        mcp: true,
        run({ dryRun, ...options }: z.input<typeof vaultInput> & Dry) {
            const { world, legs } = vault(options)
            return commit(world, world, dryRun, { legs })
        },
    },
    world_parkour: {
        description:
            "Generate a seeded jumping course and require a continuous Kern run before saving. Returns landing ticks at 60 Hz. Choose 2–32 jumps and difficulty.",
        input: jumpsInput.extend(dry),
        browser: true,
        mcp: true,
        async run({ dryRun, ...options }: z.input<typeof jumpsInput> & Dry) {
            const wasm = new URL(import.meta.resolve("@kern/runtime/wasm"))
            const start = await loadKern(new URL(".", wasm).href, await readFile(wasm))
            const { world, landings } = parkour(options, start)
            return commit(world, world, dryRun, { landings })
        },
    },
    world_course: {
        description:
            "Create a connected walking course. New id, name, seed, width/depth in 5 m tiles, shortcuts (0 maze to 1 courtyard), goals, npcs. Checks routes on baked colliders. Export includes navmesh.json.",
        input,
        browser: true,
        mcp: true,
        run: ({ dryRun, ...options }: z.input<typeof input>) => {
            const { world, legs, cells } = generateCourse(options)
            return commit(world, world, dryRun, { legs, cells })
        },
    },
}
