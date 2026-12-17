// Install the optional, pinned local SDK without invoking the engine build.
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, mkdirSync } from "node:fs"
import { resolve } from "node:path"
const file = resolve(process.env.FORMA_KERN_SDK || "../gameengine/.engine/sdk/kern-runtime-0.11.0.tgz")
if (!existsSync(file) && !process.env.FORMA_KERN_SDK) {
    console.warn("Kern Play unavailable without the local SDK. See docs/STUDIO-TOOLS.md")
} else {
    const hash = createHash("sha512").update(readFileSync(file)).digest("base64")
    if (hash !== "zJOeRaodZgrt5DjIiJArqidtdD01aXMRKX0dqrROhVNKjqn3VkI6BZA9B6PYEx4QrRbXL51/3ti6W1Fs9Ejs0g==") throw Error("Unexpected Kern SDK hash")
    mkdirSync("public/kern-sdk", { recursive: true })
    execFileSync("tar", ["-xf", file, "-C", "public/kern-sdk", "--strip-components", "1"])
}
