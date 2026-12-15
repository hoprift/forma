/// <reference lib="webworker" />
/**
 * Runs auditAsset off the main thread. Messages: { id, asset, opts } -> { id, audit } | { id, error }.
 */
import { auditAsset } from "./audit"
import type { AuditRequest, AuditResponse } from "./auditClient"

const scope = self as unknown as DedicatedWorkerGlobalScope
scope.onmessage = async (e: MessageEvent<AuditRequest>) => {
    const { id, asset, opts } = e.data
    let msg: AuditResponse
    try {
        msg = { id, audit: await auditAsset(asset, opts) }
    } catch (err) {
        msg = { id, error: String(err instanceof Error ? err.message : err) }
    }
    scope.postMessage(msg)
}
