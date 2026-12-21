import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Matchmaker } from './party.mjs'

function setup() {
    const mm = new Matchmaker([])
    let next = 0
    function join(mode = 'party', room = '', kind = 'teddy') {
        const id = 'user' + ++next
        const events = []
        const client = mm.connect(id, (msg) => events.push(msg))
        const send = (type, data = {}) => client.receive({ type, ...data })
        send('join', { mode, room, kind, name: id })
        return {
            id,
            send,
            close: () => client.close(),
            ready: (ready = true) => send('ready', { ready }),
            lobby: () => events.findLast((e) => e.type === 'lobby'),
            starts: () => events.filter((e) => e.type === 'joined'),
            state: () => events.findLast((e) => e.players && e.type !== 'lobby'),
        }
    }
    function party(size, room = '') {
        const host = join('party', room)
        const code = host.lobby().code
        const guests = Array.from({ length: size - 1 }, () => join('party', code))
        guests.forEach((p) => p.ready())
        return [host, ...guests]
    }
    function waiting(group) {
        for (const p of group) assert.equal(p.starts().length, 0)
    }
    function started(group) {
        for (const p of group) assert.equal(p.starts().length, 1)
        mm.tick()
        const code = group[0].starts()[0].code
        const ids = group.map((p) => p.id).sort()
        assert.ok(code)
        for (const p of group) {
            const joined = p.starts()[0]
            assert.equal(joined.code, code)
            assert.equal(joined.id, p.id)
            const { players } = p.state()
            assert.deepEqual(
                players
                    .filter((q) => !q.bot)
                    .map((q) => q.id)
                    .sort(),
                ids
            )
            assert.equal(players.find((q) => q.id === p.id).kind, joined.kind)
            const kids = players.filter((q) => q.kind === 'kid')
            assert.equal(kids.length, 1)
            if (group.length > 1) assert.ok(ids.includes(kids[0].id))
        }
        return code
    }
    return { mm, join, party, waiting, started }
}

test('generated and explicit party codes, shared membership and no reserved kid', () => {
    const { join, waiting } = setup()
    const first = join(),
        second = join()
    assert.ok(first.lobby().code)
    assert.notEqual(first.lobby().code, second.lobby().code)
    const host = join('party', 'CODE', 'kid'),
        guest = join('party', 'CODE', 'bunny')
    for (const p of [host, guest]) {
        const lobby = p.lobby()
        assert.equal(lobby.code, 'CODE')
        assert.equal(lobby.id, p.id)
        assert.equal(lobby.host, host.id)
        assert.equal(lobby.players.length, 2)
        assert.ok(lobby.players.every((q) => q.kind !== 'kid'))
        assert.equal(lobby.players.find((q) => q.id === guest.id).kind, 'bunny')
    }
    waiting([first, second, host, guest])
})

test('only the host can start, with at least four and all guests ready', () => {
    const { join, party, waiting, started } = setup()
    const group = party(3)
    const [host, guest] = group
    host.send('start')
    waiting(group)
    const last = join('party', host.lobby().code)
    group.push(last)
    last.ready()
    last.ready(false)
    assert.equal(host.lobby().players.find((q) => q.id === last.id).ready, false)
    host.send('start')
    waiting(group)
    last.ready()
    guest.send('start')
    waiting(group)
    host.send('start')
    started(group)
})

test('host departure transfers control to a remaining member', () => {
    const { party, started } = setup()
    const [host, ...group] = party(5)
    host.close()
    const successor = group.find((p) => p.id === group[0].lobby().host)
    assert.ok(successor)
    for (const p of group) {
        assert.equal(p.lobby().host, successor.id)
        assert.equal(p.lobby().players.length, 4)
        if (p !== successor) p.ready()
    }
    successor.send('start')
    started(group)
})

test('cancel removes a group from search, joining again matches immediately', () => {
    const { party, join, waiting, started } = setup()
    const group = party(2)
    group[0].send('queue')
    assert.ok(group.every((p) => p.lobby().queued))
    group[0].send('cancel')
    assert.ok(group.every((p) => !p.lobby().queued))
    const others = [join('queue'), join('queue')]
    waiting([...group, ...others])
    group[0].send('queue')
    started([...group, ...others])
})

test('a lone party host can find three independent players', () => {
    const { join, waiting, started } = setup()
    const host = join()
    host.send('queue')
    const group = [host, join('queue'), join('queue')]
    waiting(group)
    group.push(join('queue'))
    started(group)
})

test('nine players fit together without splitting either party', () => {
    const { party, started } = setup()
    const a = party(3),
        b = party(6)
    a[0].send('queue')
    b[0].send('queue')
    started([...a, ...b])
})

test('an oversized combination never splits a party across games', () => {
    const { party, join, started } = setup()
    const small = party(3),
        large = party(7)
    small[0].send('queue')
    large[0].send('queue')
    const code = started(large)
    const otherCode = started([...small, join('queue')])
    assert.notEqual(code, otherCode)
})

test('solo games are isolated and may choose the kid or a toy', () => {
    const { join, started } = setup()
    const a = join('solo', 'CODE', 'kid'),
        b = join('solo', 'CODE', 'robot')
    assert.notEqual(started([a]), started([b]))
    assert.equal(a.starts()[0].kind, 'kid')
    assert.equal(b.starts()[0].kind, 'robot')
})

test('after a public round, parties return separately with their original toy skins and can queue again', () => {
    const { mm, party, started } = setup()
    const first = party(2),
        second = party(2)
    first[1].send('skin', { kind: 'bunny' })
    assert.equal(first[0].lobby().players[1].ready, false)
    first[1].ready()
    first[0].send('queue')
    second[0].send('queue')
    started([...first, ...second])
    const match = [...mm.matches][0]
    match.game.finish('toys')
    for (let i = 0; i < 201; i++) mm.tick()
    assert.equal(mm.matches.size, 0)
    for (const group of [first, second]) {
        assert.deepEqual(
            group[0].lobby().players.map((p) => p.id),
            group.map((p) => p.id)
        )
        assert.ok(group[0].lobby().players.every((p) => !p.ready && p.kind !== 'kid'))
        group[1].ready()
        group[0].send('queue')
    }
    assert.equal(first[1].lobby().players[1].kind, 'bunny')
    assert.ok([...first, ...second].every((p) => p.starts().length === 2))
})
test('disconnecting below four ends multiplayer and keeps remaining party members together', () => {
    const { mm, party, started } = setup()
    const group = party(4)
    group[0].send('start')
    started(group)
    group[0].close()
    assert.equal(mm.matches.size, 0)
    assert.equal(group[1].lobby().host, group[1].id)
    assert.equal(group[1].lobby().players.length, 3)
})

test('results are reported once per human and round, never for bots or solo', () => {
    const { mm, party, join } = setup()
    const reports = []
    mm.report = (id, result) => reports.push({ id, ...result })
    const group = party(4)
    group[0].send('start')
    const match = [...mm.matches][0]
    match.game.delivered = 3
    match.game.finish('toys')
    join('solo')
    const solo = [...mm.matches].find((m) => m.solo)
    solo.game.finish('kid')
    for (let i = 0; i < 30; i++) mm.tick()
    assert.deepEqual(reports.map((p) => p.id).sort(), group.map((p) => p.id).sort())
    assert.equal(new Set(reports.map((p) => p.match_id)).size, 1)
    assert.equal(reports.filter((p) => p.won && p.score === 150).length, 3)
    assert.equal(reports.find((p) => p.id === match.game.players[0].id).won, false)
})

test('queued Hoprift groups wait for all invited players and respond to membership changes', () => {
    const { mm } = setup()
    let last
    const leader = mm.connect('leader', (msg) => {
        if (msg.type === 'lobby') last = msg
    })
    const send = (type, extra = {}) => leader.receive({ type, ...extra })
    send('join', { mode: 'party', social: true, size: 2 })
    send('queue')
    assert.ok(!last.queued)
    send('resize', { size: 1 })
    send('queue')
    assert.ok(last.queued)
    send('resize', { size: 3 })
    assert.ok(!last.queued)
})
