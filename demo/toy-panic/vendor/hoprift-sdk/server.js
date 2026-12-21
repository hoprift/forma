// Runs in the game's authenticated middleware. Never forward a platform key to the browser.
export async function progress(request, endpoint, key, session) {
    const headers = { 'Cache-Control':'private, no-store', 'Content-Type':'application/json', 'X-Content-Type-Options':'nosniff' }
    const fail = status => new Response(null,{status,headers})
    const write = request.method === 'PUT'
    if (!write && request.method !== 'GET') return fail(405)
    if (!session || request.headers.get('x-hoprift-sdk') !== '1') return fail(403)
    if (write && (request.headers.get('origin') !== new URL(request.url).origin ||
        !request.headers.get('content-type')?.startsWith('application/json'))) return fail(403)
    if (Number(request.headers.get('content-length')) > 131072) return fail(413)
    const body = write ? await request.arrayBuffer() : undefined
    if (body && body.byteLength > 131072) return fail(413)
    const response = await fetch(endpoint + 'progress', {
        method:request.method, redirect:'error', cache:'no-store', signal:AbortSignal.timeout(15000),
        headers:{Authorization:'Bearer '+key,'X-Game-Session':session,'Content-Type':'application/json'}, body
    })
    if (!response.ok) return fail(response.status)
    return new Response(response.body,{headers})
}

export function createGameMiddleware({game,origin,secret,next}) {
    const lobby = 'https://hoprift.com'
    const api = 'https://hoprift-api.onrender.com/internal/games/' + game + '/'
    const cookie = '__Host-hoprift-game'
    const headers = {
        'Cache-Control': 'private, no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
    }

    function reply(status, message, extra = {}) {
        return new Response(message, { status, headers: { ...headers, ...extra } })
    }

    function denied() {
        return reply(401, '<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Anmeldung erforderlich</title><body style="background:#100f1d;color:white;font:18px system-ui;text-align:center;padding:15vh 1rem"><h1>Anmeldung erforderlich</h1><a style="color:#b9adff" href="' + lobby + '/?play=' + game + '">Bei Hoprift anmelden und spielen</a></body></html>', {
            'Content-Type': 'text/html; charset=utf-8',
        })
    }

    async function call(path, key, session, ticket) {
        return fetch(api + path, {
            method: ticket ? 'POST' : 'GET',
            headers: {
                Authorization: 'Bearer ' + key,
                ...(session ? { 'X-Game-Session': session } : {}),
                ...(ticket ? { 'Content-Type': 'application/json' } : {}),
            },
            body: ticket ? JSON.stringify({ ticket }) : undefined,
            redirect: 'error',
            cache: 'no-store',
            signal: AbortSignal.timeout(15000),
        })
    }

    // Only coalesce concurrent asset requests. Never retain a completed authorization.
    const pending = new Map()
    async function validate(key, session) {
        const response = await call('progress', key, session)
        await response.body?.cancel()
        if (response.status === 401 || response.status === 403) return false
        if (response.status !== 200 || !response.headers.get('content-type')?.includes('application/json'))
            throw Error('Session service unavailable')
        return true
    }

    return async function middleware(request) {
        const url = new URL(request.url)
        const key = secret()
        if (url.origin !== origin) return denied()
        const unavailable = () => reply(503, 'Hoprift ist gerade nicht erreichbar. Bitte versuche es erneut.')
        if (!key || key.length < 32) return unavailable()
        try {
            if (url.pathname === '/hoprift/start') {
                if (request.method !== 'POST' || request.headers.get('origin') !== lobby)
                    return reply(403, 'Bitte über Hoprift starten.')
                if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded') ||
                    Number(request.headers.get('content-length')) > 256) return reply(400, 'Ungültige Anfrage.')
                const ticket = new URLSearchParams(await request.text()).get('ticket')
                if (!ticket || !/^[a-f0-9]{32}$/.test(ticket)) return denied()
                const response = await call('redeem', key, null, ticket)
                if (response.status === 401 || response.status === 403) return denied()
                if (!response.ok) return unavailable()
                const { session } = await response.json()
                if (typeof session !== 'string' || !/^[a-f0-9]{32}$/.test(session)) return unavailable()
                return reply(303, null, {
                    Location: url.origin + '/',
                    'Set-Cookie': cookie + '=' + session + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=7200',
                })
            }
            const session = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-hoprift-game=([a-f0-9]{32})(?:;|$)/)?.[1]
            if (!session) return denied()
            if (url.pathname === '/hoprift/progress') return await progress(request, api, key, session)
            if (!pending.has(session)) {
                pending.set(session, validate(key, session).finally(() => pending.delete(session)))
            }
            if (!await pending.get(session)) return denied()
            if (url.pathname === '/hoprift/session') return reply(204, null)
            return next({ headers })
        } catch {
            return unavailable()
        }
    }
}
