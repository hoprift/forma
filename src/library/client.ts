/**
 * Browser client for the dev-server API. Same op names and inputs as CLI and MCP.
 * Errors arrive as { error: { code, message } } and are thrown as ApiError.
 */
import type { Entry } from "../../catalog"
import type { AssetMeta, Collection } from "../core/meta"

export class ApiError extends Error {
    constructor(
        public code: string,
        message: string,
        public details?: unknown
    ) {
        super(message)
    }
}
export async function api<T = unknown>(op: string, input: unknown = {}): Promise<T> {
    let res: Response
    try {
        res = await fetch("/api/forma/" + op, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) })
    } catch {
        throw new ApiError("OFFLINE", "Local library unavailable • run npm run dev")
    }
    const text = await res.text()
    let data: unknown
    try {
        data = JSON.parse(text)
    } catch {
        throw new ApiError("OFFLINE", "Local library unavailable • run npm run dev")
    }
    if (!res.ok || (data && typeof data === "object" && "error" in data)) {
        const e = (data as { error: { code: string; message: string; details?: unknown } }).error
        throw new ApiError(e?.code ?? "INTERNAL", e?.message ?? "Request failed", e?.details)
    }
    return data as T
}
export type ResolvedCollection = Collection & { auto: boolean; count: number; direct: number; members: string[] }
export type AssetSummary = { triangles: number; size: number[]; assetType: string; track?: string; updatedAt?: string }
export type LibraryState = { entries: Entry[]; meta: Record<string, AssetMeta>; collections: ResolvedCollection[]; summary: Record<string, AssetSummary> }
export const loadLibrary = () => api<LibraryState>("library_state")
/** Legacy save endpoint (kept for compatibility with the original editor and tests). */
export async function saveRevision(asset: unknown, id: string | undefined, base: number): Promise<Entry> {
    const res = await fetch("/api/library", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ asset, id, base }) })
    const e = await res.json()
    if (!res.ok) throw new ApiError(/conflict/i.test(e.error) ? "CONFLICT" : "INVALID", String(e.error))
    return e
}
