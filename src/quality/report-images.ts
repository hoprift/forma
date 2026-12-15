/** Node only: renders report preview images through the headless /render page. Kept out of report.ts so the browser bundle never pulls in Playwright. */
import { withRenderPage } from "../agents/browser"

/** Preview images for a report (Node only, starts a headless browser). */
export async function renderReportImages(asset: unknown) {
    return withRenderPage(async (page) => {
        const out: Record<string, string> = {}
        for (const [label, view, lod] of [
            ["Angle LOD 0", "angle", 0],
            ["Front", "front", 0],
            ["Side", "side", 0],
            ["Top", "top", 0],
            ["Angle LOD 1", "angle", 1],
            ["Angle LOD 2", "angle", 2],
        ] as const)
            out[label] = await page.evaluate(
                ([a, v, l]) => (window as unknown as { preview: (...x: unknown[]) => string }).preview(a, v, 400, l),
                [asset, view, lod] as const
            )
        return out
    })
}
