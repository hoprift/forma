/**
 * Headless rendering for agents. The page /render exposes window.preview, window.contactSheet, window.labeledSheet,
 * window.visualDiff and (once loaded) window.scenePreview.
 *
 * By default every call starts one short-lived Vite server and browser and closes them again. With
 * FORMA_RENDER_KEEPALIVE=<ms> (the MCP server sets 120000) the page stays warm between calls and closes after that
 * idle time, so a render inside a session costs one page call instead of a browser start. Calls are serialized.
 */
import type { Page, Browser } from "playwright"

type Warm = { page: Page; browser: Browser; close(): Promise<void> }
let warm: Promise<Warm> | undefined
let queue: Promise<unknown> = Promise.resolve()
let idle: ReturnType<typeof setTimeout> | undefined
export const renderStats = { starts: 0, calls: 0 }

async function start(): Promise<Warm> {
    renderStats.starts++
    const { chromium } = await import("playwright")
    const { createServer } = await import("vite")
    const server = await createServer({
        logLevel: "silent",
        configFile: false,
        server: { host: "127.0.0.1", port: 0, hmr: false },
        cacheDir: "node_modules/.preview-cache",
    })
    await server.listen()
    let browser: Browser | undefined
    try {
        browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined, args: ["--enable-unsafe-swiftshader"] })
        const page = await browser.newPage()
        await page.goto(server.resolvedUrls!.local[0] + "render")
        await page.waitForFunction(() => typeof (window as unknown as { preview?: unknown }).preview === "function", undefined, { timeout: 60000 })
        const b = browser
        return {
            page,
            browser: b,
            close: async () => {
                await b.close().catch(() => {})
                await server.close().catch(() => {})
            },
        }
    } catch (e) {
        await browser?.close().catch(() => {})
        await server.close().catch(() => {})
        throw e
    }
}
/** Close a kept-alive render page now (tests, shutdown). */
export async function closeRenderPage() {
    if (idle) clearTimeout(idle)
    idle = undefined
    const w = warm
    warm = undefined
    if (w) await (await w.catch(() => undefined))?.close()
}

export async function withRenderPage<R>(fn: (page: Page) => Promise<R>): Promise<R> {
    renderStats.calls++
    const keep = Number(process.env.FORMA_RENDER_KEEPALIVE ?? 0)
    if (!keep) {
        const w = await start()
        try {
            return await fn(w.page)
        } finally {
            await w.close()
        }
    }
    const run = queue.then(async () => {
        if (idle) clearTimeout(idle)
        warm ??= start()
        let w: Warm
        try {
            w = await warm
        } catch (e) {
            warm = undefined
            throw e
        }
        try {
            return await fn(w.page)
        } catch (e) {
            // A crashed page is replaced on the next call.
            if (w.page.isClosed()) warm = undefined
            throw e
        } finally {
            idle = setTimeout(() => void closeRenderPage(), keep)
        }
    })
    queue = run.catch(() => undefined)
    return run
}
export const dataUrlToBuffer = (data: string) => Buffer.from(data.split(",")[1], "base64")
