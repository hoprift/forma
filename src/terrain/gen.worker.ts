/** Web Worker: procedural heights of one generate layer (same code as the Node side, so results are identical). */
import { generateHeights } from "./generate"
import type { Gen, Grid } from "./schema"

self.onmessage = (e: MessageEvent<{ id: number; gen: Gen; grid: Grid; terrain: { size: [number, number]; min: number; max: number } }>) => {
    const { id, gen, grid, terrain } = e.data
    const heights = generateHeights(gen, grid, terrain)
    ;(self as unknown as Worker).postMessage({ id, heights }, [heights.buffer])
}
