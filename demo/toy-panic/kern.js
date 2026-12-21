import { loadGame } from "./vendor/hoprift-sdk/game.js"
import { init, fetchWasm, runtimeLoader, KERN_VERSION, KERN_ABI } from "@kern/runtime"

async function load() {
    const url = new URL(import.meta.resolve("@kern/runtime/wasm"))
    const bytes =
        url.protocol === "file:" && typeof process !== "undefined" && process.versions?.node
            ? await (await import("node:fs/promises")).readFile(url)
            : await fetchWasm(url, 15000)
    return init(bytes)
}
const boot = runtimeLoader(KERN_VERSION, KERN_ABI, load, "0.50.0")
export const kern = await loadGame(boot, { message: "Kern konnte nicht geladen werden. Bitte lade Toy Panic neu.", background: "#482945" })

// The server shares one immutable Forma array between matches. A map change
// replaces the index instead of retaining a WASM world for every match.
let current
function build(boxes) {
    const physics = kern.physics()
    const byId = new Map()
    const extra = []
    try {
        for (const box of boxes) {
            const { min, max } = box
            const id =
                min && max
                    ? physics.raw.add_static_box(
                          (min.x + max.x) / 2,
                          (min.y + max.y) / 2,
                          (min.z + max.z) / 2,
                          (max.x - min.x) / 2,
                          (max.y - min.y) / 2,
                          (max.z - min.z) / 2,
                          0
                      )
                    : physics.raw.add_static_box(box.x, box.y + box.h / 2, box.z, box.w / 2, box.h / 2, box.d / 2, 0)
            if (id) byId.set(id, box)
            else extra.push(box)
        }
        return { physics, boxes, byId, extra }
    } catch (error) {
        physics.dispose()
        throw error
    }
}

// Broad phase only. Keep the precise collision checks in game coordinates.
export function nearbyBoxes(boxes, x, y, z, radius) {
    if (!boxes.length) return boxes
    if (current?.boxes !== boxes) {
        const next = build(boxes)
        current?.physics.dispose()
        current = next
    }
    const ids = current.physics.raw.query_sphere(x, y, z, radius + 0.0001, boxes.length)
    const result = current.extra.slice()
    for (const id of ids) result.push(current.byId.get(id))
    return result
}
