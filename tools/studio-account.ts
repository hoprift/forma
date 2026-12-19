import { worldPrompt } from "../src/studio/prompt"
import { catalogRoot } from "../src/studio/catalog"
import { layoutSchema, saveLayout } from "../src/studio/world"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { z } from "zod"
import { sqliteRevisions } from "../src/library/sqlite-revisions"
import { studioProps } from "../src/library/studio-props"
import { createIsland, editIsland, islandPackage } from "../src/studio/island"

// Private stdin/stdout protocol. Only the API can select the owner's archive.
const input = JSON.parse(fs.readFileSync(0, "utf8"))
const parsed = z
    .strictObject({
        prompt: z.string().min(1).max(4000).nullable().optional(),
        owner: z.string().min(1),
        id: z.uuid(),
        layout: layoutSchema.nullable().optional(),
        previous: z
            .strictObject({
                archive: z.string(),
                checksum: z.string(),
                base: z.int().positive(),
                revision: z.int().positive(),
                extra: z.boolean(),
            })
            .nullable(),
    })
    .safeParse(input)
if (!parsed.success) process.exit(2)
const { owner, id, previous, prompt } = parsed.data
let layout = parsed.data.layout
if (prompt) {
    try {
        layout = worldPrompt(prompt, layout)
    } catch {
        process.exit(2)
    }
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-account-"))
try {
    const shared = path.join(dir, "shared")
    fs.mkdirSync(shared)
    const db = sqliteRevisions(dir)
    if (previous) {
        const source = path.join(dir, "input")
        fs.writeFileSync(source, previous.archive, { mode: 0o600 })
        db.restore(id, source, previous.checksum)
    } else db.create(id)
    const ids = layout?.items.flatMap((p) => (p.asset ? [p.asset.id] : [])) ?? []
    const connect = studioProps<string>(
        {
            async authenticate(key) {
                return key === owner ? owner : null
            },
            async membership(subject, projectId) {
                return subject === owner && projectId === id ? { subject, projectId, role: "editor" } : null
            },
        },
        db.store,
        ids.length ? catalogRoot : shared,
        ids
    )
    const project = connect(owner, id)
    const revision = layout
        ? await saveLayout(project, layout, previous?.base ?? 0)
        : previous
          ? await editIsland(project, previous.revision, previous.base, previous.extra)
          : await createIsland(project)
    const { pin, files } = await islandPackage(project, revision, layout ? "studio" : "marea")
    const output = path.join(dir, "output")
    const checksum = db.backup(id, output)
    process.stdout.write(
        JSON.stringify({
            pin,
            layout,
            checksum,
            archive: fs.readFileSync(output, "utf8"),
            files: Object.fromEntries(files.map((file) => [file.name, Buffer.from(file.data).toString("base64")])),
        })
    )
} finally {
    fs.rmSync(dir, { recursive: true, force: true })
}
