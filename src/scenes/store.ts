/** Node-side scene store with immutable revisions. FORMA_SCENES redirects the folder (tests use an isolated temp folder). */
import { revisionStore } from "../core/revisions"
import { parseScene, sid, type Scene } from "./schema"

export const scenesDir = () => process.env.FORMA_SCENES ?? "scenes"
export const { revisions, latestRevision, get, list, save } = revisionStore({
    label: "Scene",
    dir: scenesDir,
    checkId: (id) => sid.parse(id),
    parse: parseScene,
    indent: 2,
    counts: (s?: Scene) => ({ instances: s?.instances.length ?? 0, rules: s ? s.paths.length + s.scatters.length : 0 }),
})
