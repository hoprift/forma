// Shared by Forma exports and standalone games. Loaders own their Three.js objects.
// The runtime owns the lifetime of mounted scenes and immutable CPU packages.
import { AssetCache } from "./game-cache.js"

export function createGameRuntime({ budget = 32 * 1024 * 1024, cacheRequests = true, request = (...args) => globalThis.fetch(...args) } = {}) {
    const cache = new AssetCache(budget),
        resident = new Map(),
        pending = new Map(),
        mounts = new Set()
    const fetcher = cacheRequests ? cache.fetcher(request) : request
    let disposed = false
    function active() {
        if (disposed) throw Error("Forma runtime disposed")
    }
    function get(id) {
        return resident.get(id) ?? cache.get("package:" + id)
    }
    // A caller can keep a package (e.g. the player's fleet) across level changes.
    function prepare(id, read, { keep = false, onError } = {}) {
        active()
        if (get(id) !== undefined) return
        if (pending.has(id)) return pending.get(id)
        const task = Promise.resolve()
            .then(read)
            .then(({ value, bytes }) => {
                if (disposed || pending.get(id) !== task) return
                if (keep) resident.set(id, value)
                else {
                    if (bytes > budget) throw Error("Package exceeds cache budget: " + id)
                    cache.set("package:" + id, value, bytes)
                }
            })
            .catch((error) => {
                if (!onError) throw error
                onError(error)
            })
            .finally(() => {
                if (pending.get(id) === task) pending.delete(id)
            })
        pending.set(id, task)
        return task
    }
    // Use loadWorld for a world pack or createForma for a prop manifest.
    async function mount(loader, scene, source, { bind, ...options } = {}) {
        active()
        const world = await loader(scene, source, { fetch: fetcher, ...options })
        const cleanups = [() => world.dispose()]
        let closed = false
        const handle = {
            world,
            binding: undefined,
            update(camera, time) {
                if (!closed) return world.update(camera, time)
            },
            dispose() {
                if (closed) return
                closed = true
                mounts.delete(handle)
                const errors = []
                for (const release of cleanups.reverse()) {
                    try {
                        release()
                    } catch (e) {
                        errors.push(e)
                    }
                }
                if (errors.length) throw new AggregateError(errors, "Forma cleanup failed")
            },
        }
        try {
            active()
            handle.binding = bind?.(world, (release) => cleanups.push(release))
            if (handle.binding?.dispose) cleanups.push(() => handle.binding.dispose())
            active()
            mounts.add(handle)
            return handle
        } catch (error) {
            handle.dispose()
            throw error
        }
    }
    return {
        mount,
        get,
        prepare,
        release(id) {
            pending.delete(id)
            resident.delete(id)
            cache.delete("package:" + id)
        },
        stats: () => ({ mounted: mounts.size, pending: pending.size + cache.pending.size, resident: resident.size, bytes: cache.bytes, budget }),
        dispose() {
            if (disposed) return
            disposed = true
            pending.clear()
            resident.clear()
            cache.clear()
            const errors = []
            for (const handle of mounts)
                try {
                    handle.dispose()
                } catch (e) {
                    errors.push(e)
                }
            if (errors.length) throw new AggregateError(errors, "Forma shutdown failed")
        },
    }
}
