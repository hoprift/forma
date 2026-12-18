// Forma Racing Vite plugin. Keep the checked-in JSON as the sync and offline source.
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { dirname, resolve } from "node:path"
import { encodeRacing } from "./racing-codec.js"

export function racingBinary() {
    return {
        name: "forma-binary",
        enforce: "pre",
        apply: "build",
        transform(code, id) {
            if (!id.endsWith("/forma-assets.js")) return
            const emitted = new Map()
            return code.replace(/new URL\(['"]\.\/forma-sync\/([\w-]+)\.json['"],\s*import\.meta\.url\)/g, (_, name) => {
                if (!emitted.has(name)) {
                    const file = resolve(dirname(id), "forma-sync", name + ".json")
                    this.addWatchFile(file)
                    const source = encodeRacing(JSON.parse(readFileSync(file, "utf8")))
                    const hash = createHash("sha256").update(source).digest("hex").slice(0, 16)
                    const fileName = "assets/" + name + "-" + hash + ".bin"
                    this.emitFile({ type: "asset", fileName, source })
                    emitted.set(name, fileName)
                }
                return 'new URL("/' + emitted.get(name) + '",globalThis.location.href)'
            })
        },
    }
}
