import { z } from "zod"
import { commit, libraryProps } from "./world-ops"
import { generateIsland, islandInput } from "../worlds/island"

const input = islandInput.extend({ dryRun: z.boolean().optional() })
export const natureGenerationOps = {
    world_island: {
        description: "Generate a seeded tropical, alpine, volcanic or desert island with terrain navigation, shore spawn, ordered reachable goals and optional pinned foliage. New id, name, seed, size 96–256 m in steps of 16, goals 1–6, foliage [{asset, revision, weight}], density per 100 square metres.",
        input, browser: true, mcp: true,
        run: async ({ dryRun, ...options }: z.input<typeof input>) => {
            const { world, stats } = generateIsland(options)
            if (world.terrain?.foliage.length) {
                const { missing } = await libraryProps(world)
                if (missing.length) throw Error(missing.join(", "))
            }
            return commit(world, world, dryRun, stats)
        },
    },
}
