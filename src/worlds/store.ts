/** Node-side world store with immutable revisions. FORMA_WORLDS redirects the folder (tests use an isolated temp folder). */
import { revisionStore } from "../core/revisions"
import { parseWorld, sid, type World } from "./schema"

export const worldsDir = () => process.env.FORMA_WORLDS ?? "worlds"
export const { revisions, latestRevision, get, list, save } = revisionStore({
    label: "World",
    dir: worldsDir,
    checkId: (id) => sid.parse(id),
    parse: parseWorld,
    indent: 1,
    counts: (w?: World) => ({ buildings: w?.buildings.length ?? 0, rooms: w?.rooms.length ?? 0, props: w?.props.length ?? 0 }),
})
