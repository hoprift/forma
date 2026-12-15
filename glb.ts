import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js"
import { optimized } from "./quality"
import type { Asset } from "./catalog"
export async function glb(a: Asset, lod = 0) {
    if (typeof FileReader === "undefined")
        Object.assign(globalThis, {
            FileReader: class {
                result?: ArrayBuffer
                onloadend?: () => void
                async readAsArrayBuffer(blob: Blob) {
                    this.result = await blob.arrayBuffer()
                    this.onloadend?.()
                }
            },
        })
    const m = await optimized(a, lod)
    // Editor-only mapping data (part ranges, primitive starts, recipe frame) stays out of the exported file.
    const { ranges: _r, shapes: _s, frame: _f, ...extras } = m.userData
    m.userData = extras
    try {
        return (await new GLTFExporter().parseAsync(m, { binary: true })) as ArrayBuffer
    } finally {
        m.material.dispose()
        m.geometry.dispose()
    }
}
