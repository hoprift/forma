import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { saveMedia } from "../src/agents/media-ops"

// Original short shoe impact with a delayed sole slap and filtered grit.
const rate = 24000,
    count = 4800
const wav = Buffer.alloc(44 + 2 * count)
wav.write("RIFF")
wav.writeUInt32LE(wav.length - 8, 4)
wav.write("WAVEfmt ", 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(rate, 24)
wav.writeUInt32LE(rate * 2, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write("data", 36)
wav.writeUInt32LE(count * 2, 40)
let seed = 17,
    low = 0
for (let i = 0; i < count; i++) {
    const t = i / rate
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const noise = seed / 2147483648 - 1
    low += 0.35 * (noise - low)
    const body = 0.48 * Math.sin(2 * Math.PI * (84 * t + 1.5 * (1 - Math.exp(-60 * t)))) * Math.exp(-32 * t)
    const grit = (low + 0.13 * noise) * (0.65 * Math.exp(-52 * t) + 0.4 * Math.exp(-95 * Math.abs(t - 0.034)))
    wav.writeInt16LE(Math.round(26500 * (body + grit) * Math.min(1, t * 900)), 44 + 2 * i)
}
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "forma-step-"))
const file = path.join(folder, "step.wav")
try {
    fs.writeFileSync(file, wav)
    saveMedia({ id: "step-dry", expectedRevision: 0, file })
} finally {
    fs.unlinkSync(file)
    fs.rmdirSync(folder)
}
saveMedia({
    id: "run",
    expectedRevision: 0,
    motion: {
        duration: 0.64,
        thigh: [30, 14, -10, -24, -12, 14, 42, 45],
        shin: [-20, -32, -22, -12, -53, -96, -82, -42],
        arm: [-38, -25, -4, 18, 26, 15, -8, -30],
        forearm: [72, 76, 80, 85, 87, 83, 80, 75],
        cues: [
            { phase: 0, side: "left", sound: "step-dry@1" },
            { phase: 0.5, side: "right", sound: "step-dry@1" },
        ],
    },
})
