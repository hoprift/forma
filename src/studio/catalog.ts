import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { metadata } from "../library/resolve-prop"
import { isUuid } from "../core/alias"

export const catalogRoot = process.env.FORMA_LIBRARY ?? fileURLToPath(new URL("../../library/", import.meta.url))
export function approved() {
    const files = fs.readdirSync(path.join(catalogRoot, "meta"))
    const list = []
    for (const file of files) {
        const id = file.slice(0, -5)
        if (!file.endsWith(".json") || !isUuid(id)) continue
        const m = metadata(catalogRoot, id)
        if (!m?.approvedRevision || m.status === "Archived") continue
        const revision = m.approvedRevision
        const item = JSON.parse(fs.readFileSync(path.join(catalogRoot, id + "." + revision + ".json"), "utf8"))
        if (item.id !== id || item.revision !== revision) throw Error("Invalid library entry")
        list.push({ id, revision, name: item.asset.name, category: m.assetType || item.asset.category || "Other", tags: m.tags })
    }
    return list.sort((a, b) => a.name.localeCompare(b.name, "en"))
}
