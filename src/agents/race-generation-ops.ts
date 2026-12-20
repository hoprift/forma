import { z } from "zod"
import { commit } from "./world-ops"
import { generateRace, raceInput } from "../worlds/race"

const input = raceInput.extend({ dryRun: z.boolean().optional() })
export const raceGenerationOps = {
    world_race: {
        description: "Create a seeded closed racing circuit on flat terrain with ordered checkpoints, finish and optional connected street network. New id, name, seed. Radius and width in meters, streets 0 to 4.",
        input, browser: true, mcp: true,
        run: ({ dryRun, ...options }: z.input<typeof input>) => {
            const { world, ...stats } = generateRace(options)
            return commit(world, world, dryRun, stats)
        },
    },
}
