// Install the optional, pinned local SDK without invoking the engine build.
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, mkdirSync } from "node:fs"
import { resolve } from "node:path"
const file = resolve(process.env.FORMA_KERN_SDK || "vendor/kern-runtime-0.50.0.tgz")
if (!existsSync(file) && !process.env.FORMA_KERN_SDK) {
    console.warn("Kern Play unavailable without the local SDK. See docs/STUDIO-TOOLS.md")
} else {
    const hash = createHash("sha512").update(readFileSync(file)).digest("base64")
    if (hash !== "U96cBpfsYn29Lv8RKHAT/cpFghyWgGRxw1qRIQGpeWqOwmG4K2fWkh3s6m7/55bIc4Vrt+CLHPpYyotwRO17DQ==") throw Error("Unexpected Kern SDK hash")
    mkdirSync("public/kern-sdk", { recursive: true })
    execFileSync("tar", ["-xf", file, "-C", "public/kern-sdk", "--strip-components", "1"])
}
