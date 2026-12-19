import { randomBytes } from 'node:crypto'

// Server-side only. Set OPS_INGEST_URL to the full /api/ops/ingest endpoint and
// OPS_INGEST_TOKEN to the bearer credential. Missing config disables delivery.
// const ops = createEmitter('Game server') // Platform, Forma, Kern or any service
// const request = ops.observe(req, res, 'http.request', { gameId, playerId, sessionId })
// const call = ops.start('scene.build', { traceparent: request.traceparent, retry: attempt > 1 })
// Pass { traceparent: call.traceparent } as headers to a trusted downstream service.
// call.end({ statusCode: result.status }) // or call.end({ error, timeout: true })
// ops.log('server.ready', { level: 'info', gameId })
// await ops.flush() during graceful shutdown. Delivery is best effort. Check ops.dropped.
// Only use static event names and opaque entity IDs. Never pass tickets as IDs.

const capacity = 500
const batchSize = 50
const id = /^[a-zA-Z0-9._~-]{1,160}$/
const event = /^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$/
const parent = /^00-([a-f0-9]{32})-([a-f0-9]{16})-([a-f0-9]{2})$/

// Only recognized labels may leave the service, never arbitrary error text, paths or stack traces.
const types = new Set(['AbortError', 'TimeoutError', 'RangeError', 'SyntaxError', 'TypeError', 'ReferenceError'])
const codes = new Set(['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN'])

function traceContext(value) {
    const match = typeof value === 'string' && parent.exec(value)
    const valid = match && !/^0+$/.test(match[1]) && !/^0+$/.test(match[2])
    const traceId = valid ? match[1] : randomBytes(16).toString('hex')
    const spanId = randomBytes(8).toString('hex')
    const flags = valid ? match[3] : '01'
    return {
        traceId,
        spanId,
        parentSpanId: valid ? match[2] : undefined,
        traceparent: `00-${traceId}-${spanId}-${flags}`,
    }
}

function endpoint(value) {
    if (!value || !URL.canParse(value)) return
    const url = new URL(value)
    if (url.username || url.password || url.search || url.hash) return
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    if (url.protocol === 'https:' || (url.protocol === 'http:' && local)) return url.href
}

export function createEmitter(service, { env = process.env, fetch = globalThis.fetch } = {}) {
    if (typeof service !== 'string' || !/^[a-zA-Z][a-zA-Z0-9 ._-]{0,63}$/.test(service)) {
        throw new TypeError('Expected a static service name')
    }
    const url = endpoint(env.OPS_INGEST_URL)
    const token = env.OPS_INGEST_TOKEN
    const enabled = Boolean(url && token)
    const queue = []
    let timer
    let pending
    let dropped = 0

    async function send(logs) {
        const body = JSON.stringify({ logs })
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const response = await fetch(url, {
                    method: 'POST',
                    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
                    body,
                    redirect: 'error',
                    signal: AbortSignal.timeout(3000),
                })
                await response.body?.cancel()
                if (response.ok) return
                if (response.status < 500 && response.status !== 429) break
            } catch {
                // Transport errors must never interrupt the service or expose credentials.
            }
            if (!attempt) await new Promise((resolve) => setTimeout(resolve, 250))
        }
        dropped += logs.length
    }

    async function drain() {
        while (queue.length) await send(queue.splice(0, batchSize))
    }

    function flush() {
        clearTimeout(timer)
        timer = undefined
        if (pending) return pending
        if (!queue.length) return Promise.resolve()
        pending = drain().finally(() => {
            pending = undefined
            if (queue.length) return flush()
        })
        return pending
    }

    function record(name, context, { traceId, spanId, parentSpanId }, result, durationMs) {
        if (!enabled) return
        if (queue.length >= capacity || typeof name !== 'string' || !event.test(name)) {
            dropped++
            return
        }
        const { statusCode: status, error } = result
        const statusCode = Number.isInteger(status) && status >= 100 && status <= 599 ? status : undefined
        const type = error?.name
        const code = error?.code
        const timeout =
            result.timeout === true ||
            statusCode === 408 ||
            statusCode === 504 ||
            type === 'TimeoutError' ||
            code === 'ETIMEDOUT'
        const failed = timeout || error != null || statusCode >= 500 || result.level === 'error'
        const warning = statusCode >= 400 || result.level === 'warn'
        const entry = {
            at: Date.now(),
            service,
            message: name,
            level: failed ? 'error' : warning ? 'warn' : 'info',
            traceId,
            spanId,
            parentSpanId,
            durationMs,
            statusCode,
            retry: context.retry === true,
            timeout,
        }
        if (error != null) {
            entry.exception = {
                type: types.has(type) ? type : 'Error',
                code: codes.has(code) ? code : undefined,
                message: timeout ? 'Operation timed out' : 'Operation failed',
            }
        }
        for (const key of ['gameId', 'playerId', 'sessionId']) {
            const value = context[key]
            if (typeof value === 'string' && id.test(value)) entry[key] = value
        }
        queue.push(entry)
        if (!timer && !pending) timer = setTimeout(flush, 250).unref()
    }

    function start(name, context = {}) {
        const trace = traceContext(context.traceparent)
        const started = performance.now()
        let ended = false
        return {
            ...trace,
            end(result = {}) {
                if (ended) return
                ended = true
                record(name, context, trace, result, Math.round(performance.now() - started))
            },
        }
    }

    function observe(req, res, name = 'http.request', context = {}) {
        const span = start(name, { ...context, traceparent: context.traceparent ?? req.headers.traceparent })
        res.once('finish', () => span.end({ statusCode: res.statusCode }))
        res.once('close', () => span.end({ statusCode: res.writableFinished ? res.statusCode : 499 }))
        return span
    }

    return {
        enabled,
        get dropped() {
            return dropped
        },
        log(name, context = {}) {
            record(name, context, traceContext(context.traceparent), context)
        },
        start,
        observe,
        flush,
    }
}
