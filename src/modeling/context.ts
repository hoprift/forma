import type React from "react"
import type { Asset, Entry } from "../../catalog"
import type { ModelEngine } from "./engine"

/** Everything the Model workspace components need from the shell. */
export type ModelCtx = {
    asset: Asset
    entry?: Entry
    selection: string[]
    /** Apply a recipe change. Outside a transaction this is one undo step. */
    change(a: Asset): void
    begin(): void
    commit(): void
    cancel(): void
    select(ids: string[]): void
    engine: React.RefObject<ModelEngine | null>
    notify(message: string, kind?: "info" | "error"): void
    /** Display-only isolation (outliner). */
    isolate: string[] | undefined
    setIsolate(ids: string[] | undefined): void
}
