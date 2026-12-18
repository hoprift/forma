// Forma shared runtime. Source: Forma src/runtime/game-cache.js
// Entries are immutable CPU data. Eviction only releases the cache's own reference.
export class AssetCache {
    constructor(limit = 32 * 1024 * 1024) {
        if (!Number.isSafeInteger(limit) || limit < 0) throw Error("Invalid cache limit")
        this.limit = limit
        this.bytes = 0
        this.entries = new Map()
        this.pending = new Map()
    }
    get(key) {
        const hit = this.entries.get(key)
        if (!hit) return
        this.entries.delete(key)
        this.entries.set(key, hit)
        return hit.value
    }
    set(key, value, bytes) {
        if (!Number.isSafeInteger(bytes) || bytes < 0) throw Error("Invalid entry size")
        this.delete(key)
        if (bytes > this.limit) return value
        while (this.bytes + bytes > this.limit) this.delete(this.entries.keys().next().value)
        this.entries.set(key, { value, bytes })
        this.bytes += bytes
        return value
    }
    delete(key) {
        this.bytes -= this.entries.get(key)?.bytes ?? 0
        this.entries.delete(key)
        this.pending.delete(key)
    }
    clear() {
        this.entries.clear()
        this.pending.clear()
        this.bytes = 0
    }
    load(key, read) {
        const hit = this.get(key)
        if (hit !== undefined) return Promise.resolve(hit)
        if (this.pending.has(key)) return this.pending.get(key)
        const task = Promise.resolve()
            .then(read)
            .then(({ value, bytes }) => {
                if (this.pending.get(key) === task) this.set(key, value, bytes)
                return value
            })
            .finally(() => {
                if (this.pending.get(key) === task) this.pending.delete(key)
            })
        this.pending.set(key, task)
        return task
    }
    // Return a fresh Response for each reader. Do not retain failures or partial responses.
    fetcher(request = globalThis.fetch) {
        return async (url, options) => {
            if (typeof url !== "string" || options) return request(url, options)
            const item = await this.load(url, async () => {
                const r = await request(url)
                if (r.status !== 200 || /no-store/i.test(r.headers.get("cache-control") ?? "")) {
                    return { value: { response: r }, bytes: this.limit + 1 }
                }
                const data = await r.arrayBuffer()
                return { value: { data, headers: r.headers }, bytes: data.byteLength }
            })
            return item.response ? item.response.clone() : new Response(item.data, { headers: item.headers })
        }
    }
}

// Shooter motion and sight use axis-aligned bounds; keep the exact collision contract.
export function boxDimensions(c, allowYaw = true) {
    if (c.shape !== "box" || c.trigger || c.q || c.tilt || (!allowYaw && c.yaw)) throw Error("Unsupported collider " + c.id)
    const cos = Math.abs(Math.cos(c.yaw || 0)),
        sin = Math.abs(Math.sin(c.yaw || 0))
    return [cos * c.s[0] + sin * c.s[2], c.s[1], sin * c.s[0] + cos * c.s[2]]
}
