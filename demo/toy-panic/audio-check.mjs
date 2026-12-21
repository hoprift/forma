import { chromium } from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
    channel: process.platform === 'win32' ? 'msedge' : undefined,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('http://localhost/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html><body></body>' }))
    await page.goto('http://localhost/')
    await page.addScriptTag({ content: fs.readFileSync(new URL('./audio.js', import.meta.url), 'utf8').replace('export function', 'function') })
    await page.evaluate(async () => {
        const pcs = []
        window.RTCPeerConnection = class extends RTCPeerConnection {
            constructor() {
                super()
                pcs.push(this)
            }
        }
        window.pcs = pcs
        const players = ['a', 'b'].map((id, i) => ({ id, kind: i ? 'teddy' : 'kid', x: i, y: 0, z: 0, yaw: 0 }))
        const clients = {}
        window.clients = clients
        for (const { id } of players) {
            clients[id] = createAudio(null, ({ to, data }) => setTimeout(() => clients[to].signal({ from: id, data: JSON.parse(JSON.stringify(data)) }), 10))
            clients[id].start()
            if (!(await clients[id].voice(true))) throw Error('Fake microphone failed')
        }
        const durations = []
        const start = AudioBufferSourceNode.prototype.start
        AudioBufferSourceNode.prototype.start = function (...args) {
            durations.push(this.buffer.duration)
            return start.apply(this, args)
        }
        const decoys = [{ id: 'prop', x: 1, y: 0, z: 0 }]
        const check = (step) => clients.a.update({ phase: 'hunt', players, decoys }, 'a', step)
        check(0)
        check(0.8)
        check(1)
        players[0].x = 3
        check(1.6)
        check(2)

        players[1].torn = 1
        players[1].motion = 'out'
        for (let i = 0; i < 60; i++) check(2)
        decoys[0].torn = 15
        check(2)
        check(2)
        if (durations.map((t) => t.toFixed(2)).join() !== '0.27,0.27,0.48,0.48') throw Error('Incorrect step/tear triggers ' + durations)
        durations.length = 0
        players[1].torn = 0
        for (const motion of ['jump', 'double', 'fall', 'slide', 'mantle', 'wall', 'wall', 'run', 'idle']) {
            players[1].motion = motion
            for (const motionTime of [0, 0.04, 0.08, 0.12]) {
                players[1].motionTime = motionTime
                check(2)
            }
        }
        if (durations.map((t) => t.toFixed(2)).join() !== '0.30,0.58,0.35,0.24,0.24') throw Error('Incorrect movement triggers ' + durations)
        durations.length = 0
        for (const kind of ['robot', 'car', 'bunny', 'monkey', 'dino', 'soldier', 'clown']) {
            players[1].kind = kind
            players[1].torn = 1
            check(2)
            check(2)
            players[1].torn = 0
            check(2)
        }
        for (const sprinting of [true, true, false, true, true]) {
            players[0].sprinting = sprinting
            check(2)
        }
        if (durations.map((t) => t.toFixed(2)).join() !== '0.55,0.55,0.63,0.63,0.36,0.36,0.49,0.29,0.29')
            throw Error('Material or sprint triggers ' + durations)
        durations.length = 0
        const pans = []
        const connect = StereoPannerNode.prototype.connect
        StereoPannerNode.prototype.connect = function (...args) {
            pans.push(this.pan.value)
            return connect.apply(this, args)
        }
        const train = { x: 1, z: 0 }
        for (const x of [1, 1, 1.7, 2.4, 3.1, 3.1, 13, 14]) {
            train.x = x
            clients.a.update({ phase: 'hunt', players, train }, 'a', 2)
        }
        if (durations.map((t) => t.toFixed(2)).join() !== '0.31,0.31,0.31' || pans[0] >= 0 || pans[2] <= 0)
            throw Error('Train pass ' + durations + ' pan ' + pans)
        StereoPannerNode.prototype.connect = connect
        AudioBufferSourceNode.prototype.start = start
        for (const { id } of players) clients[id].update({ phase: 'hunt', players }, id, 2)
    })
    await page.waitForFunction(() => pcs.length === 2 && pcs.every((pc) => pc.connectionState === 'connected'), null, { timeout: 10000 })
    console.log('WebRTC connected, step, spectator, material, sprint, movement and spatial rail checks passed')
    await page.evaluate(() => Object.values(clients).forEach((c) => c.dispose()))
    assert.deepEqual(errors, [])
} finally {
    await browser.close()
}
