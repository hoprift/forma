/**
 * Headless rendering for agents. Starts one short-lived Vite server and browser, runs several page calls and closes.
 * The page /render exposes window.preview, window.contactSheet and (once loaded) window.scenePreview.
 */
import type { Page } from "playwright"

export async function withRenderPage<R>(fn: (page: Page) => Promise<R>): Promise<R> {
    const { chromium } = await import("playwright")
    const { createServer } = await import("vite")
    const server = await createServer({
        logLevel: "silent",
        configFile: false,
        server: { host: "127.0.0.1", port: 0, hmr: false },
        cacheDir: "node_modules/.preview-cache",
    })
    try {
        await server.listen()
        const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined, args: ["--enable-unsafe-swiftshader"] })
        try {
            const page = await browser.newPage()
            await page.goto(server.resolvedUrls!.local[0] + "render")
            await page.waitForFunction(() => typeof (window as unknown as { preview?: unknown }).preview === "function", undefined, { timeout: 60000 })
            return await fn(page)
        } finally {
            await browser.close()
        }
    } finally {
        await server.close()
    }
}
export const dataUrlToBuffer = (data: string) => Buffer.from(data.split(",")[1], "base64")
