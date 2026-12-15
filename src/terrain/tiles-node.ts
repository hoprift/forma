/**
 * File backend of the tile store: content-addressed blobs in <worlds>/blobs/<hash>.bin. Blobs are immutable
 * (written once with "wx"); every world revision references the blobs it needs, so old revisions keep loading.
 */
import fs from "node:fs"
import path from "node:path"
import { worldsDir } from "../worlds/store"
import { TileStore, type Backend } from "./tiles"

export const blobsDir = () => path.join(worldsDir(), "blobs")
export const fileBackend = (): Backend => ({
    read(hash) {
        const f = path.join(blobsDir(), hash + ".bin")
        return fs.existsSync(f) ? new Uint8Array(fs.readFileSync(f)) : undefined
    },
    write(hash, bytes) {
        fs.mkdirSync(blobsDir(), { recursive: true })
        try {
            fs.writeFileSync(path.join(blobsDir(), hash + ".bin"), bytes, { flag: "wx" })
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e
        }
    },
})
let shared: { dir: string; store: TileStore } | undefined
/** One store per worlds folder (tests switch FORMA_WORLDS). */
export function nodeStore(): TileStore {
    const dir = worldsDir()
    if (!shared || shared.dir !== dir) shared = { dir, store: new TileStore(fileBackend()) }
    return shared.store
}
