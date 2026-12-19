import { createHash } from "node:crypto"
import { worldPrompt } from "../src/studio/prompt"
import { catalogRoot } from "../src/studio/catalog"
import { layoutSchema, saveLayout } from "../src/studio/world"
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import { sqliteRevisions } from "../src/library/sqlite-revisions"
import { studioProps, type StudioIdentity } from "../src/library/studio-props"
import { createIsland, editIsland, islandPackage } from "../src/studio/island"

const request = z.strictObject({
    project: z.uuid(),
    key: z.uuid(),
    action: z.enum(["create", "edit", "read"]),
    revision: z.number().int().positive().optional(),
    base: z.number().int().positive().optional(),
    layout: layoutSchema.optional(),
    prompt: z.string().min(1).max(4000).optional(),
    world: z.literal("studio").optional(),
    extra: z.boolean().optional(),
})
// The local Studio profile owns a random browser key. No account credentials or filesystem paths are accepted.
export function localIslands(directory: string, library = catalogRoot) {
    const db = sqliteRevisions(directory)
    const owner = (key: string) => createHash("sha256").update(key).digest("hex").slice(0, 40)
    const identity: StudioIdentity<string> = {
        async authenticate(key) {
            return owner(key)
        },
        async membership(subject, projectId) {
            return projectId.startsWith(subject + "_") ? { projectId, subject, role: "editor" } : null
        },
    }
    const shared = path.join(directory, "shared")
    fs.mkdirSync(shared, { recursive: true })

    return async (input: unknown) => {
        const i = request.parse(input)
        if (i.prompt) i.layout = worldPrompt(i.prompt, i.layout)
        const ids = i.layout?.items.flatMap((p) => (p.asset ? [p.asset.id] : [])) ?? []
        const connect = studioProps(identity, db.store, ids.length ? library : shared, ids)
        const id = owner(i.key) + "_" + i.project
        const project = connect(i.key, id)
        let revision = i.revision
        if (i.action === "create") {
            db.create(id)
            revision = i.layout ? await saveLayout(project, i.layout, 0) : await createIsland(project)
            if (!i.layout && i.extra) revision = await editIsland(project, revision, revision, true)
        } else if (i.action === "edit") {
            if (!revision || !i.base || (!i.layout && i.extra === undefined)) throw Error("Invalid edit")
            revision = i.layout ? await saveLayout(project, i.layout, i.base) : await editIsland(project, revision, i.base, i.extra!)
        }
        if (!revision) throw Error("Missing revision")
        const { pin, files } = await islandPackage(project, revision, i.layout ? "studio" : i.world)
        return i.action === "read"
            ? { pin, files: Object.fromEntries(files.map((f) => [f.name, Buffer.from(f.data).toString("base64")])) }
            : { pin, layout: i.layout }
    }
}
