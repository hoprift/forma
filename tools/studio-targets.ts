import fs from "node:fs"
import path from "node:path"
import { preset } from "../catalog"
import { save } from "../library"
import { projectWorldOps, resolveProp, type LibraryContext } from "../src/library/resolve-prop"
import { emptyWorld } from "../src/worlds/schema"
import * as worlds from "../src/worlds/store"

export const lampId = "11111111-1111-4111-8111-111111111111"
export const privateRecipe = () => ({ ...preset("bench"), name: "Quay Seat" })

/** Fixed local fixture. Never point the writable stores at a real project. */
export function fixture(root: string) {
    const shared = path.join(root, "shared")
    fs.mkdirSync(path.join(shared, "meta"), { recursive: true })
    save({ ...preset("lamp"), name: "Lantern" }, lampId, 0, shared)
    save({ ...preset("lamp"), name: "Unpublished Beacon" }, lampId, 1, shared)
    fs.writeFileSync(path.join(shared, "meta", lampId + ".json"), JSON.stringify({ id: lampId, status: "Approved", approvedRevision: 1 }))
    function context(projectId: string) {
        const project = path.join(root, projectId)
        fs.mkdirSync(project)
        return { projectId, project, shared }
    }
    return { a: context("alpha"), b: context("beta") }
}

export async function makeWorld(ctx: LibraryContext) {
    const lamp = await resolveProp(ctx, { query: "Laterne" })
    const seat = await resolveProp(ctx, { query: "Quay Seat" }, privateRecipe)
    if (lamp.status !== "exact" || seat.status !== "created") throw Error(JSON.stringify({ lamp, seat }))
    return worlds.save(
        {
            ...emptyWorld("Studio targets", "studio_targets"),
            props: [lamp.hit, seat.hit].map(({ id, revision }, i) => ({
                id: i ? "seat" : "lamp",
                position: [i ? 4 : -4, 0, 0],
                ref: { asset: id, mode: "pinned", revision },
            })),
            markers: [
                { id: "spawn", kind: "spawn", position: [0, 0, 4] },
                ...[-3, 0, 3].map((x, i) => ({ id: "target_" + (i + 1), kind: "goal", position: [x, 0, -4], size: [1, 2, 1] })),
            ],
        },
        0
    )
}

export async function exportWorld(ctx: LibraryContext, out: string) {
    const ops = projectWorldOps(ctx)
    const input = { id: "studio_targets", revision: 1 }
    const validation = await ops.world_validate.run(input)
    if (!validation.ok) throw Error(JSON.stringify(validation))
    return ops.world_export.run({ ...input, kern: true, reproducible: true, out })
}
