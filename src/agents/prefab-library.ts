import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import { sid, parseWorld, emptyWorld } from "../worlds/schema"
import { bundleSchema, prefabBundle, importBundle } from "../worlds/prefabs"
import * as store from "../worlds/store"
import { FormaError } from "../core/errors"
import type { Op } from "./ops"
const spec = z.object({
    name: sid.optional(),
    revision: z.number().int().positive().optional(),
    publish: z.boolean().default(false),
    expected: z.number().int().nonnegative().optional(),
    id: sid.optional(),
    bundle: bundleSchema.optional(),
    summary: z.boolean().optional(),
})
export const prefabLibrary: Op = {
    description:
        "Shared immutable prefab library. List with {}, fetch name/revision, publish from world id with name, publish:true and expected (0 for new). Import via world_macro import_prefab.",
    input: spec,
    mcp: true,
    browser: true,
    run: (i: z.infer<typeof spec>) => {
        const dir = path.join(store.worldsDir(), "prefabs")
        const heads = new Map<string, number>()
        for (const file of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
            const m = /^([\w-]+)\.(\d+)\.json$/.exec(file)
            if (m) heads.set(m[1], Math.max(heads.get(m[1]) ?? 0, +m[2]))
        }
        if (!i.name) {
            if (i.publish) throw Error("Name required")
            return { prefabs: [...heads].sort() }
        }
        const name = i.name
        const head = heads.get(name) ?? 0
        const file = (revision: number) => path.join(dir, name + "." + revision + ".json")
        if (!i.publish) {
            const revision = i.revision ?? head
            if (i.summary) return { name, revision: head }
            if (!revision || !fs.existsSync(file(revision))) throw Error("Unknown prefab revision")
            return { revision, bundle: bundleSchema.parse(JSON.parse(fs.readFileSync(file(revision), "utf8"))) }
        }
        if (head !== i.expected) throw new FormaError("CONFLICT", "Prefab at revision " + head)
        const supplied = i.bundle ?? prefabBundle(store.get(sid.parse(i.id), i.revision), name)
        if (name !== supplied.name) throw Error("Prefab name mismatch")
        const scratch = importBundle(emptyWorld(), supplied, head + 1)
        const bundle = prefabBundle(parseWorld(scratch), name)
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(file(head + 1), JSON.stringify(bundle), { flag: "wx" })
        return { name, revision: head + 1 }
    },
}
