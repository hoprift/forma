// Install the optional, pinned local SDK without invoking the engine build.
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, mkdirSync } from "node:fs"
import { resolve } from "node:path"
const file = resolve(process.env.FORMA_KERN_SDK || "vendor/kern-runtime-0.41.0.tgz")
if (!existsSync(file) && !process.env.FORMA_KERN_SDK) {
    console.warn("Kern Play unavailable without the local SDK. See docs/STUDIO-TOOLS.md")
} else {
    const hash = createHash("sha512").update(readFileSync(file)).digest("base64")
    if (hash !== "wcCh3YAnjqZWIi7CuO3tyaFrjYgo0uDrhsh4E2johh93i7HnqUeRr1gm8uUOOLrwUuCJgciJCo0bcpo2cxo44w==") throw Error("Unexpected Kern SDK hash")
    mkdirSync("public/kern-sdk", { recursive: true })
    execFileSync("tar", ["-xf", file, "-C", "public/kern-sdk", "--strip-components", "1"])
}
