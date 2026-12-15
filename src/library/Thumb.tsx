import React, { useEffect, useState } from "react"
import type { Asset } from "../../catalog"
import { thumbnail, cachedThumbnail, cancelThumbnail } from "./thumbs"

/** Lazy thumbnail: requested on mount (virtualised lists only mount visible items), cancelled on unmount. */
export const Thumb = React.memo(function Thumb({ asset, size = 160, view = "angle" }: { asset: Asset; size?: number; view?: string }) {
    // Render at a few fixed sizes so the cache is shared across zoom levels.
    const res = size <= 96 ? 96 : size <= 160 ? 160 : 256
    const [url, setUrl] = useState(() => cachedThumbnail(asset, res, view))
    useEffect(() => {
        let live = true
        const hit = cachedThumbnail(asset, res, view)
        if (hit) setUrl(hit)
        else {
            setUrl(undefined)
            thumbnail(asset, res, view).then((u) => live && u && setUrl(u))
        }
        return () => {
            live = false
            if (!cachedThumbnail(asset, res, view)) cancelThumbnail(asset, res, view)
        }
    }, [asset, res, view])
    return url ? <img alt="" src={url} draggable={false} /> : <span className="thumb-wait" aria-hidden />
})
