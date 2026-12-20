import { z } from "zod"
import { commit, libraryProps } from "./world-ops"
import { compositionInput, composeWorld } from "../worlds/composed-island"

const input = compositionInput.extend({ dryRun: z.boolean().optional() })
export const compositionGenerationOps = {
    world_compose: {
        description: "Build a seeded island town and connect a mountain settlement, harbor and race circuit. Inputs id, name, seed, biome, style, columns, floors, furnish, summit, harbor, mountain, circuit, checkpoints, reverse and pinned foliage. All region goals must pass navigation checks.",
        input, browser: true, mcp: true,
        run: async ({ dryRun, ...options }: z.input<typeof input>) => {
            const { world, stats } = composeWorld(options)
            if (world.terrain?.foliage.length) {
                const { missing } = await libraryProps(world)
                if (missing.length) throw Error(missing.join(", "))
            }
            return commit(world, world, dryRun, stats)
        },
    },
}
