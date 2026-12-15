/**
 * Audit runner for the browser: auditAsset in a module Web Worker, main thread fallback when the worker cannot start
 * or crashes. Only the latest request per runner resolves; superseded requests reject with "superseded".
 */
import type { Asset } from "../../catalog"
import type { BudgetOverride } from "../core/budgets"
import type { AssetAudit } from "./audit"

export type AuditOptions = { assetType?: string; budget?: BudgetOverride; roundTrip?: boolean }
export type AuditRequest = { id: number; asset: Asset; opts: AuditOptions }
export type AuditResponse = { id: number; audit?: AssetAudit; error?: string }
export type AuditMode = "worker" | "main"

export class AuditRunner {
    private worker?: Worker
    private failed = false
    private seq = 0
    private pending = new Map<number, { resolve: (a: AssetAudit) => void; reject: (e: Error) => void }>()
    mode: AuditMode = "worker"

    private ensure() {
        if (this.worker || this.failed) return this.worker
        try {
            const w = new Worker(new URL("./audit.worker.ts", import.meta.url), { type: "module" })
            w.onmessage = (e: MessageEvent<AuditResponse>) => {
                const p = this.pending.get(e.data.id)
                if (!p) return
                this.pending.delete(e.data.id)
                if (e.data.audit) p.resolve(e.data.audit)
                else p.reject(Error(e.data.error ?? "Audit failed"))
            }
            w.onerror = (e) => {
                e.preventDefault()
                this.fallback()
            }
            this.worker = w
        } catch {
            this.failed = true
            this.mode = "main"
        }
        return this.worker
    }
    /** Worker died or could not load its module: switch to the main thread and re-run what was waiting. */
    private fallback() {
        this.worker?.terminate()
        this.worker = undefined
        this.failed = true
        this.mode = "main"
        const waiting = [...this.pending.entries()]
        this.pending.clear()
        for (const [, p] of waiting) p.reject(Error("retry"))
    }
    async run(asset: Asset, opts: AuditOptions): Promise<AssetAudit> {
        const id = ++this.seq
        for (const [k, p] of this.pending) if (k < id) p.reject(Error("superseded"))
        const w = this.ensure()
        if (w) {
            try {
                return await new Promise<AssetAudit>((resolve, reject) => {
                    this.pending.set(id, { resolve, reject })
                    w.postMessage({ id, asset, opts } satisfies AuditRequest)
                })
            } catch (e) {
                if ((e as Error).message !== "retry") throw e
            }
        }
        const { auditAsset } = await import("./audit")
        const audit = await auditAsset(asset, opts)
        if (id !== this.seq) throw Error("superseded")
        return audit
    }
    dispose() {
        this.worker?.terminate()
        this.worker = undefined
        for (const p of this.pending.values()) p.reject(Error("disposed"))
        this.pending.clear()
    }
}
