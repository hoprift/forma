import { z } from "zod"
import { commit } from "./world-ops"
import { courseInput, generateCourse } from "../worlds/course"

const input = courseInput.extend({ dryRun: z.boolean().optional() })
export const generationOps = {
    world_course: {
        description: "Create a connected walking course. New id, name, seed, width/depth in 5 m tiles, shortcuts (0 maze to 1 courtyard), goals, npcs. Checks routes on baked colliders. Export includes navmesh.json.",
        input, browser: true, mcp: true,
        run: ({ dryRun, ...options }: z.input<typeof input>) => {
            const { world, legs, cells } = generateCourse(options)
            return commit(world, world, dryRun, { legs, cells })
        },
    },
}
