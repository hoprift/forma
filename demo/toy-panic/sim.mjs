import { getTrain, rail } from './train.js'
import { nearbyBoxes } from './kern.js'
export const kinds = ['kid', 'teddy', 'robot', 'monkey', 'car', 'dino', 'soldier', 'bunny', 'clown']
const cage = { x: -4, z: -3 },
    train = { x: 4, z: -3 }
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi))
const number = (x) => (Number.isFinite(x) ? x : 0)
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const nearest = (a, list) => list.reduce((best, p) => (!best || distance(a, p) < distance(a, best) ? p : best), null)
const buttons = ['jump', 'grab', 'throw', 'use', 'skill', 'slide']
const timers = ['cooldown', 'active', 'stun', 'wait', 'think']
const prepSeconds = 10
const maxStep = 0.39
const ceiling = 4.8
const body = (id, x, z) => ({ id, x, y: 0, z, vx: 0, vy: 0, vz: 0, heldBy: null })
function actor(id, kind, name, x, z, bot = true) {
    return {
        ...body(id, x, z),
        kind,
        name,
        bot,
        yaw: kind === 'kid' ? Math.PI : 0,
        pitch: 0,
        dead: false,
        caged: false,
        holding: null,
        shake: false,
        tear: 0,
        torn: 0,
        eliminated: false,
        motion: 'idle',
        sprinting: false,
        motionTime: 0,
        driveX: 0,
        driveZ: 0,
        slide: 0,
        low: false,
        grace: 0,
        buffer: 0,
        airJump: true,
        kick: 0,
        wallGrace: 0,
        wallRun: 0,
        runningUp: false,
        slideLock: 0,
        airTime: 0,
        spawn: { x, z },
        cooldown: 0,
        active: 0,
        stun: 0,
        wait: 0,
        think: 0,
        keys: {},
        pressed: {},
        ground: true,
    }
}
function overlaps(box, x, z, r) {
    if (box.moving) {
        const dx = x - box.x,
            dz = z - box.z
        const u = Math.abs(dx * box.cos - dz * box.sin) - box.w / 2
        const v = Math.abs(dx * box.sin + dz * box.cos) - box.d / 2
        if (u <= 0 && v <= 0) return true
        return Math.max(0, u) ** 2 + Math.max(0, v) ** 2 < r * r
    }
    return Math.abs(x - box.x) < box.w / 2 + r && Math.abs(z - box.z) < box.d / 2 + r
}
function inside(x, z, r) {
    return Math.abs(x) <= 9 - r && Math.abs(z) <= 8 - r
}

export class Game {
    constructor(boxes = []) {
        this.loco = boxes.length ? rail.boxes.map((b) => ({ ...b, moving: true })) : []
        this.boxes = [...boxes, ...this.loco]
        this.roomBoxes = boxes
        this.cageTop = Math.max(0, ...boxes.filter((b) => b.dynamic === 'cage').map((b) => b.y + b.h))
        this.reset()
    }
    reset() {
        const humans = (this.players || []).filter((p) => !p.bot)
        this.phase = 'prep'
        this.remaining = prepSeconds
        this.winner = null
        this.open = this.elapsed = this.delivered = this.noticeTime = 0
        this.positionTrain()
        this.message = ''
        this.players = kinds.map((kind, i) => {
            const p = actor('bot' + i, kind, 'Bot ' + i, i ? (i - 4.5) * 0.24 : 0, i ? 1 : -4.6)
            p.wait = i * 1.6
            return p
        })
        this.decoys = Array.from({ length: 50 }, (_, i) => {
            let x, z
            for (let j = 0; j < 100; j++) {
                x = Math.random() * 17 - 8.5
                z = Math.random() * 15 - 7.5
                if (!this.boxes.some((b) => b.y < 0.32 && overlaps(b, x, z, 0.15)) && [train, cage, ...this.players].every((p) => distance(p, { x, z }) > 0.6))
                    break
            }
            const p = actor('decoy' + i, 'teddy', '', x, z)
            p.dead = true
            p.yaw = Math.random() * 6.28
            return p
        })
        this.batteries = [
            [-4, 3],
            [0, -2],
            [4, 3],
        ].map(([x, z], i) => ({ ...body('bat' + i, x, z), delivered: false }))
        this.all = [...this.players, ...this.decoys, ...this.batteries]
        for (const p of humans) this.join(p.id, p.kind, p.name)
    }
    find(id) {
        return id ? this.all.find((p) => p.id === id) : null
    }
    replace(p, id, name, bot) {
        for (const o of this.all) {
            if (o.heldBy === p.id) o.heldBy = id
            if (o.holding === p.id) o.holding = id
            o.target = null
        }
        Object.assign(p, { id, name, bot, keys: {}, pressed: {}, wait: 0, think: 0, tear: 0 })
    }
    join(id, kind, name) {
        if (!id || this.find(id) || !kinds.includes(kind)) return false
        const available = this.players.filter((p) => p.bot && (p.kind === 'kid') === (kind === 'kid'))
        const free = available.filter((p) => !p.caged && !p.heldBy && !p.torn)
        const p = free.find((p) => p.kind === kind) || free[0] || available[0]
        if (!p) return false
        this.replace(p, id, String(name || kind).slice(0, 22), false)
        p.kind = kind
        return true
    }
    leave(id) {
        const p = this.players.find((p) => p.id === id && !p.bot)
        if (!p) return
        const i = this.players.indexOf(p)
        this.replace(p, 'bot' + i, 'Bot ' + i, true)
        p.kind = kinds[i]
    }
    input(id, data) {
        const p = this.players.find((p) => p.id === id && !p.bot)
        if (!p || !data || p.eliminated) return
        for (const k of buttons) if (data[k] && !p.keys[k]) p.pressed[k] = true
        p.keys = data
    }
    notice(text) {
        this.message = text
        this.noticeTime = 3
    }
    phaseChange(phase, time, text) {
        this.phase = phase
        this.remaining = time
        this.notice(text)
    }
    finish(winner) {
        this.winner = winner
        this.phaseChange('end', 10, winner === 'kid' ? 'Das Kind hat gewonnen!' : 'Die Spielzeuge sind entkommen!')
    }
    drop(p, launch = false) {
        const obj = this.find(p.holding)
        if (!obj) return
        p.holding = obj.heldBy = null
        p.tear = 0
        const force = (p.kind === 'kid' ? 8 : 4.5) * (launch ? 1 : 0.1)
        obj.vx = -Math.sin(p.yaw) * force
        obj.vz = -Math.cos(p.yaw) * force
        obj.vy = launch ? 3 + Math.sin(p.pitch) * 2 : 0
        obj.ground = false
        if (obj.kind) obj.stun = launch && !(obj.kind === 'teddy' && obj.active > 0) ? 0.85 : 0.15
    }
    grab(p, target) {
        if (!target || target.heldBy || target.caged || target.torn || target.delivered || target.kind === 'kid' || p.holding) return
        for (let o = p; o; o = this.find(o.heldBy)) if (o === target) return
        if (p.kind === 'kid' && target.holding && this.batteries.includes(this.find(target.holding))) this.drop(target)
        Object.assign(target, {
            driveX: 0,
            driveZ: 0,
            slide: 0,
            low: false,
            mantle: null,
            buffer: 0,
            grace: 0,
            kick: 0,
            wallGrace: 0,
            wallRun: 0,
            runningUp: false,
            canClimb: false,
        })
        target.heldBy = p.id
        p.holding = target.id
    }
    reachable(p, obj, max) {
        const d = distance(p, obj)
        if (d > max || Math.abs(p.y - obj.y) > (p.kind === 'kid' ? 2 : 0.65)) return false
        const y = p.y + (p.kind === 'kid' ? 1.5 : 0.2)
        const end = obj.y + 0.12
        // Enclose the hand-to-target segment. The moving locomotive stays outside the shared index.
        const candidates = nearbyBoxes(this.roomBoxes, (p.x + obj.x) / 2, (y + end) / 2, (p.z + obj.z) / 2, Math.hypot(d, end - y) / 2)
        for (let i = 1; i < 10; i++) {
            const x = p.x + ((obj.x - p.x) * i) / 10,
                z = p.z + ((obj.z - p.z) * i) / 10
            const h = y + ((end - y) * i) / 10
            const occludes = (b) => h > b.y && h < b.y + b.h && overlaps(b, x, z, 0)
            if (candidates.some(occludes) || this.loco.some(occludes)) return false
        }
        return true
    }
    aim(p) {
        const kid = p.kind === 'kid'
        let best = null,
            score = Infinity
        for (const o of this.all) {
            if (o === p || o.heldBy || o.caged || o.torn || o.delivered || o.kind === 'kid' || (kid && !o.kind)) continue
            if (!this.reachable(p, o, kid ? 1.65 : 0.75)) continue
            const d = distance(p, o)
            const dot = -Math.sin(p.yaw) * (o.x - p.x) - Math.cos(p.yaw) * (o.z - p.z)
            if (dot < 0.25 * d && d > 0.32) continue
            const s = d - dot + 0.035 * d + Math.abs(p.pitch - Math.atan2(o.y - p.y - (kid ? 1.45 : 0.08), d)) * 0.16
            if (s < score) {
                score = s
                best = o
            }
        }
        return best
    }
    tearToy(kid, dt) {
        const toy = this.find(kid.holding)
        if (!toy?.kind) return
        kid.tear += dt / 1.4
        if (kid.tear < 1 - 1e-8) return
        this.drop(kid)
        this.drop(toy)
        const eliminated = this.players.includes(toy)
        Object.assign(toy, { torn: eliminated ? 1 : 15, eliminated, active: 0, stun: 0, dead: true, shake: false, vx: 0, vy: 0, vz: 0 })
        this.notice('Ein Spielzeug ist zerlegt!')
    }
    interact(p) {
        const obj = this.find(p.holding)
        const range = p.kind === 'robot' && p.active > 0 ? 3.5 : 1.28
        if (p.kind === 'kid') {
            if (!obj || distance(p, cage) > 1.65) return
            this.drop(p)
            this.drop(obj)
            Object.assign(obj, { caged: true, vx: 0, vy: 0, vz: 0, x: cage.x, y: this.cageTop, z: cage.z, dead: true, shake: false })
            this.notice('Ab in die Kiste!')
            return
        }
        if (distance(p, cage) < range && this.players.some((q) => q.caged)) {
            this.open = 2
            this.players.forEach((q, i) => {
                if (q.caged) Object.assign(q, { x: cage.x + (i - 4) * 0.1, y: 0.3, z: cage.z + 0.68, caged: false, stun: 0, vy: 2 })
            })
            this.notice('Kiste offen! Alle sind frei.')
        } else if (!obj) {
            this.grab(
                p,
                nearest(
                    p,
                    this.batteries.filter((b) => !b.delivered && !b.heldBy && this.reachable(p, b, 0.85))
                )
            )
        } else if (!obj.kind && distance(p, train) < range && this.phase !== 'prep') {
            this.drop(p)
            obj.delivered = true
            this.delivered++
            this.notice('Batterie eingesetzt! ' + this.delivered + ' / 3')
            if (this.delivered === 3) this.phaseChange('panic', 30, 'Zum Zug! Abfahrt in 30 Sekunden.')
        }
    }
    positionTrain() {
        const pose = (this.locoPose = getTrain(this.elapsed))
        const cos = Math.cos(pose.yaw),
            sin = Math.sin(pose.yaw)
        for (const [i, b] of this.loco.entries()) {
            const local = rail.boxes[i]
            b.cos = cos
            b.sin = sin
            b.x = pose.x + cos * local.x + sin * local.z
            b.z = pose.z - sin * local.x + cos * local.z
            b.y = pose.y + local.y
        }
    }
    moveTrain() {
        if (!this.loco.length) return
        const old = this.locoPose
        const contacts = []
        for (const p of this.all) {
            if (p.heldBy || p.torn || p.caged || p.delivered || distance(p, old) > 1.1) continue
            const r = p.kind === 'kid' ? 0.24 : 0.12
            const riding = p.ground && this.loco.some((b) => Math.abs(p.y - b.y - b.h) < 0.001 && overlaps(b, p.x, p.z, r))
            contacts.push({ p, r, riding })
        }
        this.positionTrain()
        const now = this.locoPose,
            cos = Math.cos(now.yaw - old.yaw),
            sin = Math.sin(now.yaw - old.yaw)
        for (const { p, r, riding } of contacts) {
            const h = p.kind === 'kid' ? 1.8 : !p.kind ? 0.18 : p.low ? 0.16 : 0.3
            const hit = this.blocked(p.x, p.y, p.z, r, h, this.loco)
            if (!hit && !riding) continue
            const dx = p.x - old.x,
                dz = p.z - old.z
            const x = now.x + cos * dx + sin * dz,
                z = now.z - sin * dx + cos * dz
            p.mantle = null
            // Carry riders in the train's local frame. Nudge other contacts
            // sideways so the nose cannot drag an idle player around the loop.
            if (!riding) {
                const side = dx * Math.cos(old.yaw) - dz * Math.sin(old.yaw) < 0 ? -1 : 1
                const u = x + side * Math.cos(now.yaw) * 0.027,
                    v = z - side * Math.sin(now.yaw) * 0.027
                if (!this.blocked(u, p.y, v, r, h)) {
                    p.x = u
                    p.z = v
                    continue
                }
            }
            if (!this.blocked(x, p.y, z, r, h)) {
                p.x = x
                p.z = z
                continue
            }
            if (!hit) continue
            // Tight clearance next to a block: find the closest free point
            // instead of forcing an actor through a wall.
            escape: for (let d = 0.025; d <= 0.85; d += 0.025) {
                for (let i = 0; i < 24; i++) {
                    const a = (i * Math.PI) / 12
                    const u = p.x + d * Math.cos(a),
                        v = p.z + d * Math.sin(a)
                    if (this.blocked(u, p.y, v, r, h)) continue
                    p.x = u
                    p.z = v
                    break escape
                }
            }
        }
    }
    blocked(x, y, z, r, h, boxes = this.boxes) {
        return !inside(x, z, r) || boxes.some((b) => y + h > b.y + 0.001 && y < b.y + b.h - 0.001 && overlaps(b, x, z, r))
    }
    touchWall(p, axis, sign) {
        p.wallGrace = 0.105
        p.wallX = axis === 'x' ? -sign : 0
        p.wallZ = axis === 'z' ? -sign : 0
        this.tryMantle(p, -p.wallX, -p.wallZ)
    }
    tryMantle(p, nx, nz) {
        if (p.mantle || p.low || p.stun || !p.canClimb || p.vy < -4.8) return
        const x = p.x + nx * 0.235,
            z = p.z + nz * 0.235
        if (!inside(x, z, 0.12)) return
        for (const box of this.boxes) {
            if (box.moving) continue
            const y = box.y + box.h
            if (y <= p.y + 0.001 || y > p.y + 0.59 || y + 0.3 > ceiling || !overlaps(box, x, z, 0.095)) continue
            // A projecting rim (e.g. the rocket tower) needs a small
            // outward shift before lifting. Keep both legs of the path clear.
            if (this.blocked(x, y, z, 0.12, 0.3)) continue
            let back = 0
            while (back <= 0.06 && this.blocked(p.x - nx * back, p.y, p.z - nz * back, 0.12, 0.3 + y - p.y)) back += 0.015
            if (back > 0.06) continue
            const liftX = p.x - nx * back,
                liftZ = p.z - nz * back
            if (this.blocked(liftX, y, liftZ, 0.12, 0.3) || this.blocked((x + liftX) / 2, y, (z + liftZ) / 2, 0.12, 0.3)) continue
            p.buffer = p.wallGrace = p.kick = p.airTime = p.wallRun = 0
            p.driveX = p.driveZ = p.vy = p.vx = p.vz = 0
            p.runningUp = false
            p.climbYaw = Math.atan2(-nx, -nz)
            p.mantle = { x, y, z, liftX, liftZ, fromX: p.x, fromY: p.y, fromZ: p.z, time: 0 }
            return
        }
    }
    moveToy(p, dt, pressed, keys, dx, dz) {
        for (const k of ['grace', 'buffer', 'kick', 'wallGrace', 'slideLock', 'slide', 'airTime']) p[k] = Math.max(0, p[k] - dt)
        p.runningUp = false
        if (p.dead) {
            p.mantle = null
            p.buffer = p.slide = p.driveX = p.driveZ = 0
            p.canClimb = false
            this.physics(p, dt)
            return
        }
        if (p.mantle) {
            const m = p.mantle
            m.time += dt
            const shiftTime = m.liftX === m.fromX && m.liftZ === m.fromZ ? 0 : 0.045
            const shift = shiftTime ? Math.min(1, m.time / shiftTime) : 1,
                lift = clamp((m.time - shiftTime) / (0.13 - shiftTime), 0, 1),
                reach = clamp((m.time - 0.13) / 0.1, 0, 1)
            p.y = m.fromY + (m.y - m.fromY) * (1 - (1 - lift) ** 2)
            p.x = m.fromX + (m.liftX - m.fromX) * shift + (m.x - m.liftX) * reach
            p.z = m.fromZ + (m.liftZ - m.fromZ) * shift + (m.z - m.liftZ) * reach
            p.driveX = p.driveZ = p.vy = p.vx = p.vz = 0
            if (m.time >= 0.23) {
                p.mantle = null
                p.ground = true
            }
            return
        }
        if (pressed.jump) p.buffer = 0.15
        if (p.ground) {
            p.grace = 0.12
            p.airJump = true
            p.canClimb = false
            p.airTime = p.wallGrace = 0
        }
        const wanted = Math.hypot(dx, dz)
        if (pressed.slide && p.ground && !p.slideLock && wanted > 0.2 && !p.low) {
            p.slide = 0.62
            p.slideLock = 0.93
            const boost = Math.max(Math.hypot(p.driveX, p.driveZ), 3.7)
            p.driveX = (dx * boost) / wanted
            p.driveZ = (dz * boost) / wanted
        }
        const canStand = !p.low || !this.blocked(p.x, p.y, p.z, 0.12, 0.3)
        // Find a landing before consuming a buffered jump. At a corner
        // check both faces, even if the previous frame touched only one.
        if (!p.ground && canStand && !p.stun && (p.canClimb || p.buffer)) {
            let contact = 0.25
            for (const [x, z] of [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
            ]) {
                const into = dx * x + dz * z
                if (into <= 0 && !p.buffer && p.driveX * x + p.driveZ * z <= 0) continue
                const px = p.x + x * 0.045,
                    pz = p.z + z * 0.045
                if (!this.blocked(px, p.y, pz, 0.12, 0.3)) continue
                if (into >= 0) {
                    this.tryMantle(p, x, z)
                    if (p.mantle) return
                }
                if (!p.wallGrace && !p.kick) {
                    p.wallX = -x
                    p.wallZ = -z
                    p.wallGrace = 0.045
                }
                // Only run on fixed surfaces, never on passing train cars.
                if (
                    into > contact &&
                    (!inside(px, pz, 0.12) || this.boxes.some((b) => !b.moving && b.y < p.y + 0.3 && b.y + b.h > p.y + 0.001 && overlaps(b, px, pz, 0.12)))
                ) {
                    contact = into
                    p.climbYaw = Math.atan2(-x, -z)
                }
            }
            if (contact > 0.25 && p.canClimb && p.wallRun > 0 && !p.kick && p.vy >= -2.5) {
                p.runningUp = true
                p.airTime = 0
                p.vy = Math.max(p.vy, 1.65 + 3.2 * p.wallRun + 12 * dt)
                p.wallRun = Math.max(0, p.wallRun - dt)
            }
        }
        if (p.buffer && canStand) {
            let type
            if (p.grace > 0) type = 'jump'
            else if (p.wallGrace && !p.kick) {
                type = 'wall'
                p.driveX = p.wallX * 3.25
                p.driveZ = p.wallZ * 3.25
                p.kick = 0.18
            } else if (p.airJump) {
                type = 'double'
                p.airJump = false
            }
            if (type) {
                if (type === 'jump') p.wallRun = 0.4
                p.runningUp = false
                p.airMove = type
                p.airTime = type === 'jump' ? 0.18 : 0.38
                p.vy = Math.max(p.vy, type === 'wall' ? 5.12 : type === 'double' ? 4.82 : 3.4)
                p.canClimb = true
                p.ground = false
                p.buffer = p.grace = p.wallGrace = p.slide = 0
            }
        }
        p.low = !!p.slide || !canStand
        if (p.slide) {
            const decay = Math.exp(-1.6 * dt)
            p.driveX = p.driveX * decay + dx * 0.49 * dt
            p.driveZ = p.driveZ * decay + dz * 0.49 * dt
        } else if (!p.kick) {
            // Preserve take-off momentum, including a slide into a jump.
            const rate = p.ground ? (wanted ? 17 : 24) : wanted ? 5.8 : 1.55
            const a = 1 - Math.exp(-rate * dt)
            p.driveX += (dx * (p.low ? 0.54 : 1) - p.driveX) * a
            p.driveZ += (dz * (p.low ? 0.54 : 1) - p.driveZ) * a
        }
        this.physics(p, dt, p.driveX, p.driveZ)
    }
    physics(p, dt, dx = 0, dz = 0) {
        const kid = p.kind === 'kid',
            r = kid ? 0.24 : 0.12,
            h = kid ? 1.8 : p.kind ? (p.low ? 0.16 : 0.3) : 0.18
        let blocked = false
        for (const axis of ['x', 'z']) {
            const key = 'v' + axis
            const old = p[axis]
            p[axis] += dt * ((axis === 'x' ? dx : dz) + p[key])
            if (this.blocked(p.x, p.y, p.z, r, h)) {
                let top = p.y
                if (!kid && p.kind && p.ground && !p.dead && !p.low && p.vy <= 0) {
                    for (const b of this.boxes) {
                        if (!b.moving && b.y + b.h <= p.y + maxStep && overlaps(b, p.x, p.z, r)) top = Math.max(top, b.y + b.h)
                    }
                }
                if (top > p.y && !this.blocked(p.x, top, p.z, r, h)) p.y = top
                else {
                    const sign = Math.sign(p[axis] - old)
                    p[axis] = old
                    if (!p.bot && p.kind && !kid) {
                        p[axis === 'x' ? 'driveX' : 'driveZ'] = 0
                        if (sign && !p.ground && !p.dead) this.touchWall(p, axis, sign)
                    }
                    p[key] *= -0.34
                    blocked = true
                    if (p.mantle) {
                        p.vy = 0
                        return
                    }
                }
            }
            p[key] *= Math.exp(-(p.ground ? 7 : 1.1) * dt)
        }
        if (blocked && p.kind === 'monkey' && p.active > 0) p.vy = 2.3
        if (blocked && p.bot && p.ground && (dx || dz)) p.vy = 3.9
        p.vy -= 12 * dt
        if (p.kind === 'soldier' && p.active > 0) p.vy = Math.max(-0.62, p.vy)
        let floor = 0,
            ceil = ceiling
        for (const b of this.boxes) {
            if (!overlaps(b, p.x, p.z, r)) continue
            if (p.y >= b.y + b.h - 0.001) floor = Math.max(floor, b.y + b.h)
            if (p.y + h <= b.y + 0.001) ceil = Math.min(ceil, b.y)
        }
        p.y += dt * p.vy
        if (p.y + h > ceil) {
            if (p.runningUp) {
                p.runningUp = false
                p.wallRun = 0
            }
            p.y = ceil - h
            p.vy = 0
        }
        p.ground = p.y <= floor
        if (p.ground) {
            p.y = floor
            p.vy = 0
        }
    }
    hold(p) {
        const obj = this.find(p.holding)
        if (!obj) return
        const kid = p.kind === 'kid'
        const d = kid ? 0.596 : obj.kind ? 0.25 : 0.24
        const right = kid ? 0 : obj.kind ? 0.045 : 0
        const height = kid ? 0.7 : obj.kind ? 0.14 : 0.31
        const y = clamp(p.y + height + (p.shake ? 0.04 * Math.cos(this.elapsed * 20) : 0), 0, ceiling - 0.3)
        let placed = false
        for (const offset of [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.65, -1.65, 2.1, -2.1, Math.PI]) {
            const angle = p.yaw + offset
            const x = p.x + Math.cos(angle) * right - Math.sin(angle) * d
            const z = p.z - Math.sin(angle) * right - Math.cos(angle) * d
            if (this.blocked(x, y, z, 0.12, 0.3) || this.blocked((p.x + x) / 2, y, (p.z + z) / 2, 0.12, 0.3)) continue
            Object.assign(obj, { x, y, z, vx: 0, vy: 0, vz: 0 })
            placed = true
            break
        }
        if (!placed) {
            this.drop(p)
            return
        }
        if (obj.kind) obj.yaw = p.yaw + Math.PI
        this.hold(obj)
    }
    // Keep stacked surfaces separate so toys can walk both under and over a bridge.
    // The kid cannot enter crawl spaces or climb toy stairs.
    navigation(kid) {
        const fixed = this.boxes.filter((b) => !b.moving)
        const r = kid ? 0.24 : 0.12,
            h = kid ? 1.8 : 0.3
        const grid = new Map(),
            high = [],
            walkable = []
        const key = (x, z) => Math.round(x * 4) + Math.round(z * 4) * 128
        for (let i = -35; i <= 35; i++)
            for (let j = -31; j <= 31; j++) {
                const x = i / 4,
                    z = j / 4
                const heights = new Set([0])
                if (!kid) for (const b of fixed) if (overlaps(b, x, z, r)) heights.add(b.y + b.h)
                const cell = []
                for (const y of heights) {
                    if (y + h > ceiling || this.blocked(x, y, z, r, h, fixed)) continue
                    const n = { x, y, z, links: [] }
                    cell.push(n)
                    walkable.push(n)
                }
                grid.set(key(x, z), cell)
            }
        for (const n of walkable)
            for (const offset of [1, -1, 128, -128]) {
                for (const next of grid.get(key(n.x, n.z) + offset) || []) {
                    if (next.y - n.y > maxStep) continue
                    if (next.y < n.y && this.blocked(next.x, n.y, next.z, r, h, fixed)) continue
                    n.links.push(next)
                }
            }
        // Only choose roaming destinations reachable from the center of the room.
        const queue = [grid.get(key(0, 1))?.[0] || walkable[0]].filter(Boolean)
        for (let i = 0; i < queue.length; i++) {
            const n = queue[i]
            n.connected = true
            if (n.y > 1) high.push(n)
            for (const next of n.links) {
                if (next.connected) continue
                next.connected = true
                queue.push(next)
            }
        }
        return { key, grid, high, queue, stamp: 0 }
    }
    waypoint(p, goal) {
        const kid = p.kind === 'kid'
        const nav = kid ? (this.kidNav ??= this.navigation(true)) : (this.toyNav ??= this.navigation(false))
        const id = nav.key(p.x, p.z)
        const candidates = [0, 1, -1, 128, -128, 127, -127, 129, -129].flatMap((k) => nav.grid.get(id + k) || [])
        const metric = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2 + (a.y - (b.y || 0)) ** 2
        let start = null
        for (const n of candidates) if (!start || metric(n, p) < metric(start, p)) start = n
        if (!start) return goal
        const stamp = ++nav.stamp
        start.stamp = stamp
        start.first = null
        const queue = [start]
        let best = start,
            dist = metric(best, goal)
        for (let i = 0; i < queue.length && dist > 0.045; i++) {
            const n = queue[i]
            for (const next of n.links) {
                if (next.stamp === stamp) continue
                next.stamp = stamp
                next.first = n.first || next
                queue.push(next)
                const d = metric(next, goal)
                if (d < dist) {
                    best = next
                    dist = d
                }
            }
        }
        if (kid && goal.kind && best === start && !this.reachable(p, goal, 1.02)) goal.hiddenUntil = this.elapsed + 4
        return best.first || goal
    }
    botMove(p, i) {
        if (p.wait > 0) return {}
        const kid = this.players[0],
            toys = this.players.slice(1).filter((t) => !t.caged && !t.heldBy && !t.torn)
        let goal
        if (!i) {
            if (p.holding) return { tear: true }
            {
                const loud = toys.find((t) => t.kind === 'clown' && t.active > 0)
                goal =
                    loud ||
                    nearest(
                        p,
                        toys.filter((t) => !t.dead && !(t.hiddenUntil > this.elapsed) && (!t.bot || !t.wait))
                    )
                if (goal && this.reachable(p, goal, 1.02)) {
                    this.grab(p, goal)
                    p.wait = 1.35
                    return {}
                }
            }
        } else {
            const panic = this.phase === 'panic'
            const danger = distance(p, kid)
            if (this.phase === 'hunt' && !p.holding && danger < 1.6 && !kid.holding && Math.sin(this.elapsed * 0.9 + i) > -0.45) return { dead: true }
            if (p.holding || panic) {
                if (panic && !p.seat) p.seat = { x: train.x + (i % 2 ? -1 : 1) * 0.84, z: train.z + (Math.floor((i - 1) / 2) - 1.5) * 0.51 }
                p.dock ??= { x: train.x + (p.x < train.x ? -0.82 : 0.82), z: train.z }
                goal = panic ? p.seat : p.dock
                if (distance(p, goal) < (panic ? 0.3 : 1.04)) {
                    this.interact(p)
                    return {}
                }
            } else if (this.players.some((t) => t.caged) && toys.filter((t) => t.bot && !t.holding)[0] === p) {
                goal = cage
                if (distance(p, cage) < 1.1) {
                    this.interact(p)
                    return {}
                }
            } else if (this.phase === 'hunt') {
                const available = this.batteries.filter((b) => !b.delivered && !b.heldBy)
                const runner = toys.filter((t) => t.bot && !t.holding).indexOf(p)
                if (runner >= 0 && runner < available.length && this.elapsed > prepSeconds + runner * 9) {
                    goal = available[runner]
                    if (this.reachable(p, goal, 0.48)) {
                        this.grab(p, goal)
                        return {}
                    }
                }
            }
        }
        if (!goal) {
            if (!p.roam || (distance(p, p.roam) < 0.4 && Math.abs(p.y - p.roam.y) < 0.2) || this.elapsed > p.roamUntil) {
                const nav = i ? (this.toyNav ??= this.navigation(false)) : (this.kidNav ??= this.navigation(true))
                const pool = nav.high.length && i >= 5 ? nav.high : nav.queue
                p.roam = pool[Math.floor(Math.random() * pool.length)] || { x: 0, z: 1, y: 0 }
                p.roamUntil = this.elapsed + (p.roam.y > 0 ? 28 : 8)
            }
            goal = p.roam
        }
        if (!p.think || goal !== p.target) {
            p.target = goal
            p.point = this.waypoint(p, goal)
            p.think = i ? 0.19 : 0.115
        }
        const x = p.point.x - p.x,
            z = p.point.z - p.z,
            d = Math.hypot(x, z) || 1
        const speed = i ? (goal === p.roam ? 0.33 : 0.63) : 0.61
        return { x: (x * speed) / d, z: (z * speed) / d, yaw: Math.atan2(-x, -z), pitch: i ? 0 : -0.48 }
    }
    update(p, i, dt) {
        for (const k of timers) p[k] = Math.max(0, p[k] - dt)
        const pressed = p.pressed
        p.pressed = {}
        p.shake = false
        p.sprinting = false
        if (p.caged || p.torn) return
        const kid = i === 0
        const keys = p.bot ? (p.heldBy || (kid && this.phase === 'prep') ? {} : this.botMove(p, i)) : p.keys
        p.dead = !kid && (!!keys.dead || p.stun > 0)
        if (p.heldBy) {
            const owner = this.find(p.heldBy)
            if (pressed.jump && owner.kind !== 'kid') this.drop(owner)
            return
        }
        if (Number.isFinite(keys.yaw)) p.yaw = keys.yaw % (2 * Math.PI)
        p.pitch = clamp(number(keys.pitch), -1.55, 1.55)
        if (kid && this.phase === 'prep') return
        if (!p.dead) {
            if (pressed.skill && !p.cooldown) {
                p.active = p.kind === 'bunny' ? 0.35 : 3
                p.cooldown = 10
                if (p.kind === 'bunny') p.vy = 6.7
                if (p.kind === 'robot') this.interact(p)
                if (p.kind === 'dino' && !p.holding) this.grab(p, this.aim(p))
                if (p.kind === 'clown') this.notice('HUUUP! Der Clown lenkt ab.')
            }
            if (pressed.grab) {
                if (p.holding) this.drop(p)
                else this.grab(p, this.aim(p))
            }
            if (pressed.throw) this.drop(p, true)
            if (pressed.use) this.interact(p)
            if (kid && keys.tear === true && p.holding) this.tearToy(p, dt)
            else p.tear = 0
            if (pressed.jump && p.ground && kid) p.vy = Math.max(p.vy, 4)
            p.shake = !!(p.holding && keys.shake)
            if (p.shake) {
                const o = this.find(p.holding)
                if (o?.kind && !(o.kind === 'dino' && o.active)) this.drop(o)
            }
        }
        if (!kid && this.phase !== 'prep' && this.batteries.includes(this.find(p.holding)) && distance(p, train) < 1.18) this.interact(p)
        const x = clamp(number(keys.x), -1, 1),
            z = clamp(number(keys.z), -1, 1)
        p.sprinting = keys.sprint === true && !p.dead && !p.low && !p.mantle && Math.hypot(x, z) > 0.05
        const base = kid ? 2.85 : p.kind === 'car' ? 2.15 : 1.55
        const boosted = p.active && (kid || p.kind === 'car')
        const speed = p.dead ? 0 : boosted ? (kid ? 4.7 : 4.15) : base + (p.sprinting ? 0.9 : 0)
        const scale = speed / Math.max(1, Math.hypot(x, z))
        if (!kid && !p.bot) this.moveToy(p, dt, pressed, keys, x * scale, z * scale)
        else {
            p.driveX = x * scale
            p.driveZ = z * scale
            this.physics(p, dt, p.driveX, p.driveZ)
        }
    }
    tick(dt) {
        if (!Number.isFinite(dt)) return
        while (dt > 1e-8) {
            const step = Math.min(1 / 30, dt)
            this.step(step)
            dt -= step
        }
    }
    step(dt) {
        if (this.phase !== 'end') this.elapsed += dt
        this.remaining -= dt
        this.open = Math.max(0, this.open - dt)
        this.noticeTime -= dt
        if (this.noticeTime <= 0) this.message = ''
        if (this.phase === 'end') {
            if (this.remaining <= 0) this.reset()
            return
        }
        if (this.phase === 'prep' && this.remaining <= 1e-8) this.phaseChange('hunt', 240, 'Das Kind ist da!')
        for (const p of this.all) {
            if (!p.torn || p.eliminated) continue
            p.torn -= dt
            if (p.torn < 1e-8) {
                Object.assign(p, p.spawn, { y: 0, ground: true, torn: 0, target: null, think: 0, dead: this.decoys.includes(p) })
            }
        }
        this.moveTrain()
        this.players.forEach((p, i) => {
            this.update(p, i, dt)
            const motion =
                p.torn || p.caged
                    ? 'out'
                    : p.dead || p.heldBy
                      ? 'idle'
                      : p.mantle
                        ? 'mantle'
                        : p.low
                          ? 'slide'
                          : !p.ground
                            ? p.runningUp
                                ? 'wallrun'
                                : p.airTime
                                  ? p.airMove
                                  : p.vy > 0
                                    ? 'jump'
                                    : 'fall'
                            : Math.hypot(p.driveX, p.driveZ) > 0.04
                              ? 'run'
                              : 'idle'
            p.sprinting = p.sprinting && motion === 'run'
            p.motionTime = motion === p.motion ? p.motionTime + dt : 0
            p.motion = motion
        })
        for (const p of this.players) if (!p.heldBy && p.holding) this.hold(p)
        for (const p of [...this.decoys, ...this.batteries]) {
            if (p.caged || p.torn || p.heldBy || p.delivered) continue
            if (!p.ground || Math.abs(p.vx) + Math.abs(p.vz) > 0.001) this.physics(p, dt)
            // Lost batteries on high furniture must remain obtainable by every team.
            if (!p.kind) {
                p.stranded = p.ground && p.y > 0.65 ? (p.stranded || 0) + dt : 0
                if (p.stranded > 8) {
                    const index = this.batteries.indexOf(p)
                    Object.assign(p, body(p.id, [-4, 0, 4][index], [3, -2, 3][index]), { stranded: 0 })
                    this.notice('Eine Batterie ist zum Startpunkt zurückgerollt.')
                }
            }
        }
        const free = this.players.slice(1).filter((p) => !p.caged && !p.torn)
        if (!free.length) this.finish('kid')
        else if (this.remaining <= 0) this.finish(this.phase === 'panic' && free.some((p) => !p.heldBy && distance(p, train) < 1.5) ? 'toys' : 'kid')
    }
    snapshot() {
        const actorState = ({
            id,
            name,
            kind,
            x,
            y,
            z,
            yaw,
            pitch,
            dead,
            heldBy,
            caged,
            holding,
            shake,
            cooldown,
            active,
            bot,
            tear,
            torn,
            eliminated,
            motion,
            motionTime,
            climbYaw,
            sprinting,
            vx,
            vy,
            vz,
            driveX,
            driveZ,
        }) => ({
            eliminated,
            motion,
            motionTime,
            climbYaw: motion === 'wallrun' || motion === 'mantle' ? climbYaw : undefined,
            sprinting,
            vx: vx + driveX,
            vy,
            vz: vz + driveZ,
            id,
            name,
            kind,
            x,
            y,
            z,
            yaw,
            pitch,
            dead,
            heldBy,
            caged,
            holding,
            shake,
            tear,
            torn,
            cooldown,
            active,
            bot,
        })
        const { phase, remaining, winner, delivered, message, open } = this
        return {
            elapsed: this.elapsed,
            phase,
            remaining,
            winner,
            delivered,
            message,
            open,
            players: this.players.map(actorState),
            decoys: this.decoys.map(actorState),
            batteries: this.batteries.map(({ id, x, y, z, heldBy, delivered }) => ({ id, x, y, z, heldBy, delivered })),
        }
    }
}
