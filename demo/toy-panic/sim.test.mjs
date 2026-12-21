import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Game } from './sim.mjs'
import fs from 'node:fs'

function humans(boxes = []) {
    const g = new Game(boxes)
    for (const [i, p] of g.players.entries()) {
        assert.equal(g.join('p' + i, p.kind, p.kind), true)
        Object.assign(p, { x: 4, z: 4 })
    }
    g.decoys.forEach((p) => {
        p.x = 5
        p.z = 4
    })
    g.tick(10.1)
    assert.equal(g.phase, 'hunt')
    return g
}
function tap(g, p, key, extra = {}) {
    g.input(p.id, { [key]: true, ...extra })
    g.input(p.id, extra)
    g.tick(0.05)
}
test('roles, disconnected bot replacement and preserved player identity on reset', () => {
    const g = new Game()
    assert.equal(g.join('kid1', 'kid'), true)
    assert.equal(g.join('kid2', 'kid'), false)
    assert.equal(g.join('bad', 'boss'), false)
    assert.equal(g.join('toy1', 'teddy'), true)
    assert.equal(g.join('toy2', 'teddy'), true)
    g.leave('kid1')
    assert.equal(g.join('kid2', 'kid'), true)
    g.reset()
    assert.equal(g.find('toy2').kind, 'teddy')
    assert.equal(g.find('kid2').bot, false)
    assert.equal(g.snapshot().decoys.length, 50)
})
test('grabbing, chain, shake, capture and rescue', () => {
    const g = humans()
    const [kid, a, b] = g.players
    Object.assign(kid, { x: 0, z: 0, yaw: 0 })
    Object.assign(a, { x: 0, z: -1 })
    Object.assign(b, { x: 0, z: -1.45 })
    tap(g, a, 'grab')
    assert.equal(b.heldBy, a.id)
    tap(g, kid, 'grab')
    assert.equal(a.heldBy, kid.id)
    g.input(kid.id, { shake: true })
    g.tick(0.1)
    assert.equal(b.heldBy, null)
    Object.assign(kid, { x: -4, z: -2 })
    tap(g, kid, 'use')
    assert.equal(a.caged, true)
    Object.assign(b, { x: -4, z: -2 })
    tap(g, b, 'use')
    assert.equal(a.caged, false)
    assert.ok(g.open > 0)
})
test('battery transport, boarding, victory and replay', () => {
    const g = humans(),
        p = g.players[1]
    for (const b of g.batteries) {
        Object.assign(p, { x: b.x, z: b.z })
        tap(g, p, 'use')
        assert.equal(p.holding, b.id)
        Object.assign(p, { x: 4, z: -2 })
        g.tick(0.1)
        assert.equal(b.delivered, true)
    }
    assert.equal(g.phase, 'panic')
    g.tick(30)
    assert.equal(g.winner, 'toys')
    g.tick(10)
    assert.equal(g.phase, 'prep')
    assert.equal(Math.ceil(g.remaining), 10)
    assert.equal(g.delivered, 0)
})
test('dead mode, jump, grounded movement and throw', () => {
    const g = humans(),
        [k, t] = g.players
    Object.assign(k, { x: 0, z: 0, yaw: 0 })
    Object.assign(t, { x: 0, z: -0.9 })
    g.input(t.id, { dead: true, x: 1 })
    g.tick(0.5)
    assert.equal(t.x, 0)
    tap(g, k, 'grab')
    tap(g, k, 'throw')
    g.tick(0.3)
    assert.equal(t.heldBy, null)
    assert.ok(t.z < -1.5 && t.y > 0)
    g.tick(1)
    assert.equal(t.y, 0)
    tap(g, t, 'jump')
    assert.ok(t.y > 0)
})
test('real room bot soak, bounds and finite snapshots', () => {
    const boxes = JSON.parse(fs.readFileSync(new URL('./room-data.json', import.meta.url)))
    const g = new Game(boxes)
    for (let i = 0; i < 180; i++) {
        g.tick(1)
        for (const o of g.all) {
            assert.ok(Math.abs(o.x) <= 9 && Math.abs(o.z) <= 8 && o.y >= 0 && o.y <= 4.8, o.id)
            if (o.heldBy) assert.equal(g.find(o.heldBy).holding, o.id)
            if (o.holding) assert.equal(g.find(o.holding).heldBy, o.id)
        }
        assert.doesNotThrow(() => JSON.stringify(g.snapshot()))
    }
})
test('the kid stays at the door and the train stays locked during preparation', () => {
    const g = new Game()
    g.join('human', 'kid')
    g.join('toy', 'teddy')
    const k = g.find('human'),
        t = g.find('toy')
    const z = k.z
    g.input(k.id, { z: 1 })
    Object.assign(t, { x: 4, z: -2 })
    g.grab(t, g.batteries[0])
    assert.equal(g.remaining, 10)
    g.tick(9.98)
    assert.equal(k.z, z)
    assert.equal(g.delivered, 0)
    g.tick(0.02)
    assert.equal(g.phase, 'hunt')
    g.tick(0.1)
    assert.ok(k.z > z)
    assert.equal(g.delivered, 1)
})
test('no cyclic grips or trapping teammates, no kid-grabs through walls', () => {
    const g = humans([{ x: 0, z: -0.5, w: 1, d: 0.25, y: 0, h: 2.2 }]),
        [k, a, b] = g.players
    g.grab(a, b)
    g.grab(b, a)
    assert.equal(a.heldBy, null)
    tap(g, b, 'jump')
    assert.equal(b.heldBy, null)
    Object.assign(k, { x: 0, z: 0 })
    Object.assign(a, { x: 0, z: -1 })
    assert.equal(g.reachable(k, a, 1.65), false)
    tap(g, k, 'grab')
    assert.equal(k.holding, null)
})
test('ability cooldown, thrown battery recovery and kid victory', () => {
    const g = humans(),
        bunny = g.players[7],
        b = g.batteries[0]
    tap(g, bunny, 'skill')
    assert.ok(bunny.cooldown > 9 && bunny.vy > 5)
    Object.assign(b, { x: 0, y: 2, z: 0 })
    g.boxes.push({ x: 0, z: 0, w: 1, d: 1, y: 0, h: 2 })
    g.tick(9)
    assert.equal(b.x, -4)
    g.remaining = 0.01
    g.tick(0.2)
    assert.equal(g.winner, 'kid')
})

test('tear requires continuous input, resets on release and eliminates the toy until the next round', () => {
    const g = humans(),
        [kid, toy, friend] = g.players
    g.grab(toy, friend)
    g.grab(kid, toy)
    g.input(kid.id, { tear: true, yaw: 0, pitch: 0 })
    g.tick(0.7)
    assert.ok(Math.abs(g.snapshot().players[0].tear - 0.5) < 1e-6)
    assert.ok(Math.abs(toy.x - kid.x) < 1e-6)
    assert.ok(Math.abs(toy.z - kid.z + 0.596) < 1e-6)
    assert.ok(Math.abs(toy.y - 0.7) < 1e-6)
    g.input(kid.id, { tear: false })
    g.tick(0.05)
    assert.equal(kid.tear, 0)
    g.input(kid.id, { tear: true })
    g.tick(1.39)
    assert.equal(toy.torn, 0)
    g.tick(0.01)
    assert.equal(g.snapshot().players[1].torn, 1)
    assert.equal(kid.holding, null)
    assert.equal(friend.heldBy, null)
    g.grab(kid, toy)
    assert.equal(kid.holding, null)
    g.input(toy.id, { x: 1 })
    const x = toy.x
    g.tick(14.98)
    assert.equal(toy.x, x)
    assert.ok(toy.torn > 0)
    g.tick(0.05)
    assert.equal(toy.torn, 1)
    assert.equal(toy.x, x)
    assert.equal(g.snapshot().players[1].eliminated, true)
    g.reset()
    assert.equal(g.players[1].eliminated, false)
})
test('torn decoys return, incapacitated players count towards kid win', () => {
    const g = humans(),
        [kid, toy] = g.players
    const d = g.decoys[0]
    g.grab(kid, d)
    g.input(kid.id, { tear: true })
    g.tick(1.4)
    assert.equal(g.snapshot().decoys[0].torn, 15)
    g.tick(15.1)
    assert.equal(d.torn, 0)
    assert.equal(d.dead, true)
    for (const t of g.players.slice(2)) t.caged = true
    g.grab(kid, toy)
    g.tick(1.4)
    assert.equal(g.winner, 'kid')
})
test('stairs and overhead path connect distinct navigation layers, only toys fit underneath', () => {
    const boxes = Array.from({ length: 6 }, (_, i) => ({ x: 6.5, z: 2 + i * 0.5, y: 0, w: 1, d: 0.5, h: 0.387 * (i + 1) }))
    boxes.push({ x: 6.5, z: 5.25, w: 1, d: 1, y: 2.22, h: 0.102 })
    const g = new Game(boxes)
    assert.ok(g.navigation(false).high.some((n) => n.z === 5.25 && n.x === 6.5))
    const p = g.players[1]
    Object.assign(p, { x: 6.5, z: 1 })
    for (let i = 0; i < 165; i++) g.physics(p, 0.025, 0, 1)
    assert.ok(p.y > 2.31)
    assert.equal(g.blocked(6.5, 0, 5.25, 0.12, 0.3), false)
    assert.equal(g.blocked(6.5, 0, 4, 0.24, 1.8), true)
})
test('the kid bot always tears a toy instead of carrying it to the cage', () => {
    const g = humans()
    g.leave('p0')
    const [k, p] = g.players
    Object.assign(k, { x: 0, z: 0 })
    Object.assign(p, { x: 0, z: -0.85 })
    g.tick(3)
    assert.ok(p.eliminated)
})
test('bots can navigate from spawn to the Forma exploration markers', async () => {
    const { starSpawns } = await import('./room.js')
    const boxes = JSON.parse(fs.readFileSync(new URL('./room-data.json', import.meta.url)))
    const g = new Game(boxes)
    const p = g.players[1]
    for (const [x, y, z] of starSpawns) {
        Object.assign(p, { x: 0, z: 1, y: 0, vy: 0, ground: true, wait: 0, roam: { x, y, z }, roamUntil: 100, think: 0 })
        const remaining = () => Math.hypot(x - p.x, z - p.z, y - p.y)
        for (let i = 0; i < 2000 && remaining() > 0.41; i++) g.update(p, 1, 0.025)
        assert.ok(remaining() <= 0.41, 'unreachable marker at ' + [x, y, z])
    }
})
test('jump carries momentum, air jump only once and early landing input is buffered', () => {
    const g = humans(),
        p = g.players[1]
    g.input(p.id, { x: 1 })
    g.tick(0.2)
    tap(g, p, 'jump', { x: 1 })
    assert.equal(p.motion, 'jump')
    g.tick(0.23)
    tap(g, p, 'jump')
    assert.equal(p.motion, 'double')
    const v = p.vy
    tap(g, p, 'jump')
    assert.ok(p.vy < v)
    assert.ok(p.driveX > 0)
    for (let i = 0; i < 60 && p.y > 0.24; i++) g.tick(0.02)
    assert.ok(!p.ground)
    tap(g, p, 'jump')
    g.tick(0.07)
    assert.ok(p.vy > 2)
})
test('grace period jump after leaving a ledge keeps air jump', () => {
    const g = humans(),
        p = g.players[1]
    Object.assign(p, { x: 0, y: 1, z: 0 })
    g.boxes.push({ x: -0.4, y: 0, z: 0, w: 1, d: 1, h: 1 })
    g.input(p.id, { x: 1 })
    g.tick(0.24)
    assert.ok(!p.ground)
    tap(g, p, 'jump')
    assert.equal(p.motion, 'jump')
    assert.ok(p.airJump)
})
test('slide remains low under a tunnel then stands up, jump transfers slide speed', () => {
    const g = humans(),
        p = g.players[1]
    Object.assign(p, { x: 0, z: 0 })
    g.boxes.push({ x: 1.75, y: 0.23, z: 0, w: 2, d: 1, h: 0.7 })
    tap(g, p, 'slide', { x: 1 })
    g.tick(0.62)
    assert.equal(p.motion, 'slide')
    assert.ok(p.x > 1)
    tap(g, p, 'jump', { x: 1 })
    assert.equal(p.y, 0)
    g.tick(1.7)
    assert.ok(p.x > 2.9)
    assert.equal(p.motion, 'run')
    tap(g, p, 'slide', { x: 1 })
    tap(g, p, 'jump', { x: 1 })
    assert.ok(p.driveX > 2.1)
})
test('wall kick launches away and ledge assist climbs automatically without overlap', () => {
    const g = humans(),
        p = g.players[1]
    const wall = { x: 0.85, y: 0, z: 0, w: 1, d: 1, h: 3 }
    g.boxes.push(wall)
    Object.assign(p, { x: 0, z: 0 })
    tap(g, p, 'jump', { x: 1 })
    g.tick(0.22)
    tap(g, p, 'jump', { x: 1 })
    assert.equal(p.motion, 'wall')
    assert.ok(p.driveX < 0 && p.vy > 0)
    Object.assign(p, { x: 0, y: 0, z: 0, ground: true, kick: 0, driveX: 0, vy: 0 })
    wall.h = 1
    tap(g, p, 'jump', { x: 1 })
    let mantle = false
    for (let i = 0; i < 30; i++) {
        g.tick(0.025)
        assert.equal(g.blocked(p.x, p.y, p.z, 0.12, 0.3), false)
        if (p.motion === 'mantle') mantle = true
    }
    assert.ok(mantle)
    assert.ok(p.x > 0.35 && p.y >= 1)
})
test('kid grip offsets to the side near a wall', () => {
    const g = humans(),
        [k, t] = g.players
    Object.assign(k, { x: 0, z: 0, yaw: 0, pitch: -1 })
    g.boxes.push({ x: 0, y: 0, z: -0.5, w: 2, d: 0.4, h: 3 })
    g.grab(k, t)
    g.tick(0.1)
    assert.equal(g.blocked(t.x, t.y, t.z, 0.12, 0.3), false)
    assert.ok(Math.abs(t.x) > 0.55)
})
test('Forma rocket walls chain kicks and the tunnel accepts slides without penetration', () => {
    const g = humans(),
        p = g.players[1]
    g.boxes = JSON.parse(fs.readFileSync(new URL('./room-data.json', import.meta.url)))
    const step = (keys) => {
        g.input(p.id, keys)
        g.tick(0.025)
        assert.equal(g.blocked(p.x, p.y, p.z, 0.12, p.low ? 0.16 : 0.3), false)
    }
    Object.assign(p, { x: 2, z: -4.7 })
    for (let i = 0; i < 32; i++) step({ z: -1, slide: i === 0 })
    assert.ok(p.z < -5.95)
    assert.equal(p.low, false)
    Object.assign(p, { x: -2.56, z: -5.62, driveZ: 0 })
    for (let i = 0; i <= 40; i++) {
        step({ jump: [0, 15, 26].includes(i), x: i < 15 || i >= 26 ? 1 : -1 })
        if ([15, 26].includes(i)) assert.equal(p.motion, 'wall')
    }
    assert.ok(p.y > 2.3)
})
test('real cage and station preserve interactions, bot reaches train from behind wagon', () => {
    const g = new Game(JSON.parse(fs.readFileSync(new URL('./room-data.json', import.meta.url))))
    const [k, p, friend, runner] = g.players
    g.join('child', 'kid')
    g.join('toy', 'teddy')
    g.join('buddy', 'robot')
    g.phase = 'hunt'
    Object.assign(k, { x: -4, z: -2 })
    Object.assign(friend, { x: -3, z: -3 })
    g.grab(k, p)
    tap(g, k, 'use')
    assert.equal(p.caged, true)
    assert.equal(g.blocked(p.x, p.y, p.z, 0.12, 0.3), false)
    tap(g, friend, 'use')
    assert.equal(p.caged, false)
    assert.equal(g.blocked(p.x, p.y, p.z, 0.12, 0.3), false)
    Object.assign(runner, { x: 4, z: 0, wait: 0 })
    g.grab(runner, g.batteries[0])
    for (let i = 0; i < 240 && !g.delivered; i++) {
        g.tick(0.025)
        assert.equal(g.blocked(runner.x, runner.y, runner.z, 0.12, 0.3), false)
    }
    assert.equal(g.delivered, 1)
})
test('sprint is held, not toggled, for every role and stops for dead toys', () => {
    const g = humans()
    for (const p of g.players) g.input(p.id, { x: 1, sprint: true })
    g.tick(0.5)
    for (const p of g.snapshot().players) {
        const target = p.kind === 'kid' ? 3.75 : p.kind === 'car' ? 3.05 : 2.45
        assert.ok(p.sprinting)
        assert.ok(Math.abs(p.vx - target) < 0.01)
        g.input(p.id, { x: 1, dead: p.kind === 'teddy' })
    }
    g.tick(0.2)
    assert.ok(g.snapshot().players.every((p) => !p.sprinting))
    assert.equal(g.snapshot().players[1].vx, 0)
})
test('first jump is low, double jump can still reach high shelves', () => {
    const g = humans(),
        p = g.players[1]
    tap(g, p, 'jump')
    g.tick(0.22)
    assert.ok(p.y > 0.42 && p.y < 0.46)
    tap(g, p, 'jump')
    g.tick(0.33)
    assert.ok(p.y > 1.3 && p.y < 1.38)
})
test('moving engine pushes the kid and toy clear, carries riders and matches the client clock', async () => {
    const { getTrain, rail } = await import('./train.js')
    const g = new Game(JSON.parse(fs.readFileSync(new URL('./room-data.json', import.meta.url))))
    for (const [i, p] of g.players.entries()) g.join('pilot' + i, p.kind)
    g.phase = 'hunt'
    g.remaining = 240
    const [k, p, rider] = g.players
    const kidStart = getTrain(2.6),
        toyStart = getTrain(5.5),
        start = getTrain(0)
    Object.assign(k, { x: kidStart.x, z: kidStart.z })
    Object.assign(p, { x: toyStart.x, z: toyStart.z })
    const roof = rail.boxes.find((b) => b.z < 0)
    Object.assign(rider, { x: start.x + roof.x, z: start.z + roof.z, y: start.y + roof.y + roof.h })
    const turns = (2 * Math.PI * rail.radius) / rail.speed
    for (let n = 0; n < turns * 80; n++) {
        g.tick(0.025)
        const pose = getTrain(g.elapsed)
        for (const o of g.players) {
            assert.ok(!g.blocked(o.x, o.y, o.z, o === k ? 0.24 : 0.12, o === k ? 1.8 : 0.3), 'overlap ' + o.id + ' t=' + g.elapsed)
        }
        const expectedX = pose.x + Math.cos(pose.yaw) * roof.x + Math.sin(pose.yaw) * roof.z
        const expectedZ = pose.z - Math.sin(pose.yaw) * roof.x + Math.cos(pose.yaw) * roof.z
        assert.ok(Math.hypot(rider.x - expectedX, rider.z - expectedZ) < 0.005, 'rider drift at ' + g.elapsed)
    }
    assert.equal(g.snapshot().elapsed, g.elapsed)
    for (const [o, start] of [
        [k, kidStart],
        [p, toyStart],
    ]) {
        const d = Math.hypot(o.x - start.x, o.z - start.z)
        assert.ok(d > 0.25 && d < 1.5, 'stuck to train ' + d)
    }
    g.reset()
    assert.equal(g.snapshot().elapsed, 0)
})
test('the locomotive does not wedge a kid against the northwest blocks', () => {
    const g = new Game(JSON.parse(fs.readFileSync(new URL('./room-data.json', import.meta.url))))
    const k = g.players[0]
    Object.assign(k, { x: -1.293, z: -0.97 })
    g.join('user', 'kid')
    for (let i = 0; i < 440; i++) {
        const { x, z } = k
        g.tick(0.025)
        assert.ok(!g.blocked(k.x, k.y, k.z, 0.24, 1.8))
        assert.ok(Math.hypot(k.x - x, k.z - z) < 0.07)
    }
    assert.ok(Math.hypot(k.x + 1.293, k.z + 0.97) > 0.1)
})

test('rocket tower: one jump runs up the wall and clears the projecting rim', () => {
    const g = humans(),
        p = g.players[1]
    g.boxes = JSON.parse(fs.readFileSync(new URL('./room-data.json', import.meta.url)))
    Object.assign(p, { x: -2.56, z: -5.62 })
    const moves = new Set()
    for (let i = 0; i < 38; i++) {
        g.input(p.id, { x: 1, jump: i === 0 })
        g.tick(0.025)
        moves.add(p.motion)
        assert.equal(g.blocked(p.x, p.y, p.z, 0.12, 0.3), false)
    }
    assert.ok(moves.has('wallrun') && moves.has('mantle') && !moves.has('wall'))
    assert.ok(p.ground && Math.abs(p.y - 1.67) < 0.001)
})
test('diagonal jump at a reachable lip consumes the jump without kicking off or jumping on landing', () => {
    const g = humans(),
        p = g.players[1]
    g.boxes.push({ x: 0, y: 0, z: -0.85, w: 2, d: 1, h: 1.5 })
    Object.assign(p, { x: 0, y: 1, z: -0.2, ground: false, canClimb: true, vy: 3.5 })
    tap(g, p, 'jump', { x: 1, z: -1 })
    assert.equal(p.motion, 'mantle')
    tap(g, p, 'jump')
    g.tick(0.2)
    assert.ok(p.ground && p.y === 1.5 && p.z < -0.35 && !p.buffer)
})
test('wall running requires held direction and has a finite budget until landing', () => {
    const g = humans(),
        p = g.players[1]
    g.boxes.push({ x: 0.85, y: 0, z: 0, w: 1, d: 2, h: 4 })
    Object.assign(p, { x: 0.22, z: 0 })
    tap(g, p, 'jump', { x: 1 })
    assert.equal(p.motion, 'wallrun')
    g.input(p.id, {})
    g.tick(0.05)
    assert.notEqual(p.motion, 'wallrun')
    g.input(p.id, { x: 1 })
    g.tick(0.5)
    assert.ok(!p.runningUp && p.wallRun === 0 && p.y < 1.6)
    g.tick(1)
    assert.ok(p.ground && p.y === 0)
})
test('low overhead clearance blocks mantle and ends the run', () => {
    const g = humans(),
        p = g.players[1]
    g.boxes.push({ x: 0.85, y: 0, z: 0, w: 1, d: 2, h: 1 }, { x: 0, y: 1.15, z: 0, w: 3, d: 2, h: 0.1 })
    Object.assign(p, { x: 0.22, z: 0 })
    tap(g, p, 'jump', { x: 1 })
    for (let i = 0; i < 60; i++) {
        g.tick(0.025)
        assert.ok(!p.mantle && p.y <= 0.851)
    }
    assert.ok(p.ground)
})
