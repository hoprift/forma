/**
 * Contract between the editor shell (main.tsx / src/editor/App.tsx) and the workspaces
 * Library, Model, Variants, Quality, Scene and Generators (nodes). Workspaces receive everything through these props and never
 * reach into the shell's state directly.
 */
import type { Asset, Entry } from "../../catalog"
import type { AssetMeta } from "../core/meta"
import type { LibraryState } from "../library/client"

export type WorkspaceId = "library" | "model" | "variants" | "quality" | "scene" | "nodes" | "world"
export type WorkspaceProps = {
    /** Asset of the active tab (may contain unsaved edits). */
    asset: Asset
    entry?: Entry
    library: LibraryState
    metaOf(id: string): AssetMeta | undefined
    /** Open an asset in a new or existing tab and switch to the Model workspace. */
    openAsset(asset: Asset, entry?: Entry, opts?: { workspace?: WorkspaceId; newTab?: boolean }): void
    /** Replace the active tab's asset as one undo step (used by Variants "apply" etc.). */
    applyToActive(asset: Asset): void
    /** Select parts in the Model workspace (used by Quality findings). Switches workspace and frames the selection. */
    selectParts(ids: string[]): void
    refreshLibrary(): Promise<void>
    notify(message: string, kind?: "info" | "error"): void
    download(data: Blob | string, name: string): void
    /** True while this workspace is visible. Hidden workspaces should pause render loops. */
    active: boolean
}
