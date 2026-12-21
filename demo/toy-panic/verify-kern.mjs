import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { strict as assert } from "node:assert"
import { KERN_VERSION, KERN_ABI } from "@kern/runtime"
const read = (path) => readFileSync(new URL(path, import.meta.url))
const pkg = JSON.parse(read("package.json"))
const root = "node_modules/@kern/runtime/"
const { version, abi, files } = JSON.parse(read(root + "manifest.json"))
assert.equal(version, KERN_VERSION)
assert.equal(abi, KERN_ABI)
assert.equal(pkg.dependencies["@kern/runtime"], "file:vendor/kern-runtime-" + version + ".tgz")
for (const [file, expected] of Object.entries(files)) {
    if (!/\.(js|wasm)$/.test(file)) continue
    const actual = createHash("sha256")
        .update(read(root + file))
        .digest("hex")
    assert.equal(actual, expected, file)
}
console.log("Kern " + version + " · JavaScript und WASM geprüft")
