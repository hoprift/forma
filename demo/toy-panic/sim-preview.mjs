import { chromium } from 'playwright'
import { readFile, writeFile } from 'node:fs/promises'
import { Game } from './sim.mjs'
const boxes = JSON.parse(await readFile(new URL('./room-data.json', import.meta.url)))
const states = []
const game = new Game(boxes)
while (game.phase !== 'end') {
    game.tick(0.1)
    const { players, phase, batteries, delivered, message } = game.snapshot()
    states.push({ players, phase, batteries, delivered, message })
}
console.log(states.length / 10, game.winner)
const browser = await chromium.launch({ channel: 'msedge' })
try {
    const page = await browser.newPage()
    const data = await page.evaluate(
        async ({ states, boxes, decoys }) => {
            const c = document.createElement('canvas')
            c.width = 960
            c.height = 576
            document.body.appendChild(c)
            const ctx = c.getContext('2d')
            const paper = '#edf1fa',
                gold = '#ffc756',
                mint = '#5de9c7',
                red = '#ff6478',
                dim = '#97a8c6'
            const rect = (x, y, w, h, r, col) => {
                ctx.beginPath()
                ctx.roundRect(x, y, w, h, r)
                ctx.fillStyle = col
                ctx.fill()
            }
            const text = (x, y, t, size, col = paper) => {
                ctx.font = 'bold ' + size + 'px Segoe UI'
                ctx.fillStyle = col
                ctx.fillText(t, x, y)
            }
            const X = (p) => 300 + 44 * p.x,
                Z = (p) => 302 + 44 * p.z
            const dot = (p, r, col) => {
                ctx.fillStyle = col
                ctx.beginPath()
                ctx.arc(X(p), Z(p), r, 0, Math.PI * 2)
                ctx.fill()
            }
            const phaseTitles = { prep: 'Vorbereitung', hunt: 'Jagd', panic: 'Flucht', end: 'Endstand' }
            function draw(i) {
                const s = states[i]
                rect(0, 0, 960, 576, 0, '#101722')
                text(32, 49, 'TOY PANIC', 28, paper)
                text(209, 47, 'KI-SIMULATION   /   ZEITRAFFER', 16, dim)
                rect(32, 78, 536, 448, 21, '#455875')
                rect(36, 82, 528, 440, 18, '#202d42')
                for (const b of boxes) rect(X(b) - b.w * 22, Z(b) - b.d * 22, b.w * 44, b.h === 0 ? 1 : b.d * 44, 4, '#40516d')
                for (const d of decoys) dot(d, 3, '#63779a')
                rect(94, 187, 60, 54, 9, '#793d5e')
                text(104, 218, 'Kiste', 16)
                rect(452, 168, 48, 92, 9, '#197463')
                text(462, 218, 'Zug', 16)
                for (const [j, p] of s.players.entries()) {
                    const color = j ? mint : red
                    if (p.caged) continue
                    for (let k = 1; k < 16 && i >= k; k++) {
                        ctx.globalAlpha = 0.5 - k / 32
                        dot(states[i - k].players[j], j ? 3 : 6, color)
                    }
                    ctx.globalAlpha = 1
                    dot(p, j ? 9 : 16, '#0e1421')
                    dot(p, j ? 7 : 14, p.dead ? dim : color)
                    if (!j) text(X(p) - 5, Z(p) + 5, 'K', 14, '#291831')
                }
                for (const b of s.batteries) if (!b.delivered) rect(X(b) - 5, Z(b) - 9, 10, 18, 3, gold)
                text(614, 116, phaseTitles[s.phase], 36)
                text(614, 151, Math.floor(i / 10) + ' Sekunden gespielt', 18, dim)
                text(614, 225, s.delivered + ' / 3   Batterien', 24, gold)
                text(614, 272, s.players.filter((p) => p.caged).length + ' / 8   Gefangene', 24, red)
                text(614, 319, s.players.slice(1).filter((p) => !p.caged && !p.heldBy).length + ' / 8   Freie Spielzeuge', 24, mint)
                text(614, 393, 'EREIGNIS', 14, dim)
                const words = s.message.split(' ')
                let line = '',
                    y = 433
                for (const w of words) {
                    if ((line + w).length > 24) {
                        text(614, y, line, 21)
                        line = ''
                        y += 27
                    }
                    line += w + ' '
                }
                text(614, y, line, 21)
                rect(32, 546, 896, 4, 2, '#263349')
                rect(32, 546, (896 * (i + 1)) / states.length, 4, 2, mint)
            }
            draw(0)
            const chunks = []
            const rec = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8' })
            rec.ondataavailable = (e) => chunks.push(e.data)
            const result = new Promise((resolve) => {
                rec.onstop = () => {
                    const r = new FileReader()
                    r.onload = () => resolve(r.result.split(',')[1])
                    r.readAsDataURL(new Blob(chunks))
                }
            })
            rec.start()
            const start = performance.now()
            await new Promise((resolve) => {
                function animate() {
                    const t = (performance.now() - start) / 18000
                    draw(Math.min(states.length - 1, Math.floor(t * states.length)))
                    if (t < 1) requestAnimationFrame(animate)
                    else resolve()
                }
                animate()
            })
            await new Promise((r) => setTimeout(r, 2000))
            rec.stop()
            return result
        },
        { states, boxes, decoys: game.decoys }
    )
    await writeFile(new URL('./media/KI-Runde.webm', import.meta.url), Buffer.from(data, 'base64'))
} finally {
    await browser.close()
}
