// From the Forma repository root: node --import tsx demo/toy-panic/room-build.mjs
import fs from "node:fs"
import path from "node:path"
import { emptyWorld } from "../../src/worlds/schema.ts"
import { latestRevision } from "../../src/worlds/store.ts"
const base = import.meta.dirname
process.env.FORMA_PROJECTS = path.join(base, "room-projects.json")
const { call } = await import("../../src/agents/ops.ts")
const map = "bedroom"
const world = emptyWorld("Toy Panic • Moonbase", "toypanic-bedroom")
world.ground.visible = false
// Forma has a minimum player height of 0.5 m, above the 0.3 m toy collider.
world.settings.player = { height: 0.5, eye: 0.3, radius: 0.12, step: 0.39, slope: 40 }
world.markers.push({ id: "start", kind: "spawn", position: [0, 0, 1] })
const palette = {
    board: "a96649",
    honey: "d88c5a",
    amber: "cc8054",
    caramel: "c2754e",
    dark: "532f42",
    pine: "915044",
    cream: "ffebbd",
    night: "25365f",
    sky: "456998",
    sea: "375789",
    ocean: "29406b",
    ink: "202847",
    ice: "80ccdf",
    gold: "ffc458",
    paper: "fff5dc",
    mint: "4dbcb2",
    jade: "257e87",
    pink: "ef6874",
    red: "b63a54",
    blue: "628ee7",
    lilac: "9272c5",
    dusk: "553e80",
    glow: "ffe197",
    glass: "4673bd",
    moon: "c0f6ff",
    bulb: "ffb650",
}
for (const [name, color] of Object.entries(palette)) world.materials[name] = { color: "#" + color, unlit: ["glow", "glass", "moon", "bulb"].includes(name) }
let section = "room"
const add = (x, y, z, w, h, d, material, shape = "box", options = {}) =>
    world.blocks.push({
        id: section + "-" + world.blocks.length,
        shape,
        position: [x, y, z],
        size: [w, h, d],
        material,
        collider: "none",
        // Mounted trim and furniture skins are visual only. Their supports are separate solids.
        decorative:
            ([
                "railway",
                "rocket",
                "slide",
                "race",
                "blanket",
                "maze",
                "trainyard",
                "postoffice",
                "steps",
                "dolls",
                "fort",
                "catwalk",
                "door",
                "wainscot",
                "station",
                "window",
                "bed",
                "lamp",
                "library",
                "desk",
            ].includes(section) &&
                y > 0) ||
            (section === "castle" && h < 0.4),
        ...options,
    })
const orb = (x, y, z, w, h, d, m) => add(x, y, z, w, h, d, m, "sphere", { segments: 12 })
const disk = (x, y, z, w, h, d, m, n = 24) => add(x, y, z, w, h, d, m, "cylinder", { segments: n })
function solid(x, y, z, w, h, d) {
    world.colliders.push({ id: "c-" + section + "-" + world.colliders.length, position: [x, y + h / 2, z], size: [w, h, d] })
}
function wall(side, u, y, w, h, t, offset, m) {
    const xside = side === "e" || side === "w",
        sign = side === "e" || side === "s" ? 1 : -1
    const a = ((xside ? 9 : 8) - offset - t / 2) * sign
    add(xside ? a : u, y, xside ? u : a, xside ? t : w, h, xside ? w : t, m)
}
const choose = (arr, i) => arr[i % arr.length]
const toy = ["pink", "gold", "mint", "blue", "lilac", "cream"]
section = "oak"
add(0, -0.14, 0, 18, 0.12, 16, "dark")
for (let i = 0; i < 32; i++) {
    let a = -9
    for (let b = -8.4 + ((i * 1.3) % 3); b < 13; b += 3.8) {
        b = b > 8.95 ? 9 : b
        add((a + b) / 2, -0.08, -7.75 + i * 0.5, b - a - 0.014, 0.08, 0.487, choose(["amber", "caramel", "honey", "amber", "caramel"], i + Math.round(b + 10)))
        a = b
        if (b === 9) break
    }
}
section = "wainscot"
add(0, 4.8, 0, 18, 0.2, 16, "ocean")
for (const s of ["n", "s", "e", "w"]) {
    const l = "ew".includes(s) ? 16 : 18
    wall(s, 0, 0, l, 4.8, 0.15, -0.15, "sky")
    wall(s, 0, 0, l, 1.14, 0.04, 0, "ocean")
    for (let i = 0; i < l * 2; i++) wall(s, i * 0.5 - l / 2 + 0.25, 0.12, 0.445, 0.94, 0.02, 0.04, "sea")
    wall(s, 0, 0, l, 0.16, 0.1, 0.06, "cream")
    wall(s, 0, 1.07, l, 0.11, 0.08, 0.04, "cream")
    wall(s, 0, 1.18, l, 0.04, 0.06, 0.02, "gold")
    wall(s, 0, 4.57, l, 0.13, 0.09, 0, "ice")
    wall(s, 0, 4.7, l, 0.1, 0.14, 0, "cream")
    for (let i = 0; i < l; i++) {
        const u = i - l / 2 + 0.5
        wall(s, u, 1.26, 0.28, 0.05, 0.016, 0, choose(toy, i))
        for (let j = 0; j < 2; j++) {
            const h = 1.75 + j * 1.36 + Math.sin(7 * i + j * 4) * 0.39
            const x = u + (j - 0.5) * 0.49
            const c = i % 4 ? "ice" : "glow"
            wall(s, x, h, 0.054, 0.21, 0.012, 0, c)
            wall(s, x, h + 0.078, 0.165, 0.054, 0.012, 0.012, c)
        }
    }
}
section = "door"
wall("n", 0, 0, 2.14, 3.8, 0.18, 0, "cream")
wall("n", 0, 0, 1.89, 3.62, 0.02, 0.18, "dark")
wall("n", 0, 0.055, 1.82, 3.54, 0.022, 0.2, "mint")
for (const x of [-0.42, 0.42])
    for (const y of [0.27, 1.72]) {
        wall("n", x, y, 0.69, y < 1 ? 1.1 : 1.64, 0.055, 0.222, "jade")
        wall("n", x, y + 0.05, 0.59, y < 1 ? 1 : 1.54, 0.055, 0.23, "mint")
    }
wall("n", 0.67, 1.37, 0.19, 0.38, 0.04, 0.222, "pine")
orb(0.67, 1.45, -7.66, 0.25, 0.25, 0.25, "gold")
wall("n", 0, 0, 1.8, 0.054, 0.02, 0.205, "glow")
section = "window"
wall("e", 0, 1.44, 3.84, 2.8, 0.1, 0, "cream")
wall("e", 0, 1.57, 3.56, 2.52, 0.04, 0.1, "glass")
orb(8.85, 3.14, -0.96, 0.053, 0.68, 0.68, "moon")
for (let i = 0; i < 21; i++) {
    const h = 0.24 + 0.39 * Math.abs(Math.sin(i * 15))
    wall("e", (i - 10) * 0.166, 1.57, 0.167, h, 0.03, 0.14, "night")
    wall("e", (i - 10) * 0.166, 1.57 + h - 0.12, 0.046, 0.054, 0.02, 0.17, i % 3 ? "ice" : "glow")
    wall("e", (i - 10) * 0.16, 2.46 + (1.53 * ((i * 17) % 21)) / 21, 0.04, 0.04, 0.02, 0.14, "moon")
}
wall("e", 0, 1.57, 0.1, 2.52, 0.09, 0.19, "paper")
wall("e", 0, 2.77, 3.56, 0.1, 0.09, 0.19, "paper")
wall("e", 0, 1.33, 4, 0.13, 0.35, 0, "cream")
wall("e", 0, 4.31, 5, 0.075, 0.09, 0.26, "gold")
for (const sign of [-1, 1])
    for (let i = 0; i < 5; i++) {
        disk(8.69 + 0.055 * (i % 2), 0.38, sign * (1.55 + i * 0.19), 0.26, 3.95, 0.27, i % 2 ? "red" : "pink", 8)
    }
section = "station"
wall("n", 4, 0, 1.94, 1.69, 0.06, 0.18, "gold")
wall("n", 4, 0, 1.72, 1.55, 0.05, 0.24, "red")
wall("n", 4, 0, 1.5, 1.45, 0.02, 0.29, "ink")
for (let i = -2; i <= 2; i++) wall("n", 4 + i * 0.29, 1.57, 0.065, 0.065, 0.04, 0.24, "glow")

section = "rug"
disk(0, 0.001, 0, 5.5, 0.014, 5.5, "jade", 48)
disk(0, 0.015, 0, 5.34, 0.011, 5.34, "cream", 48)
disk(0, 0.026, 0, 5.15, 0.011, 5.15, "mint", 48)
disk(0, 0.037, 0, 4.35, 0.011, 4.35, "jade", 48)
disk(0, 0.048, 0, 4.24, 0.011, 4.24, "mint", 48)
for (let i = 0; i < 32; i++) {
    const a = (i * Math.PI) / 16
    add(Math.sin(a) * 2.36, 0.037, Math.cos(a) * 2.36, 0.155, 0.01, 0.155, i % 2 ? "cream" : "gold", "box", { yaw: a + 0.785 })
}
for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    add(Math.sin(a) * 0.83, 0.059, Math.cos(a) * 0.83, 0.49, 0.01, 0.49, "cream", "box", { yaw: a + 0.785 })
}
disk(0, 0.059, 0, 1.7, 0.012, 1.7, "cream")
disk(0, 0.071, 0, 1.54, 0.011, 1.54, "gold")
for (const x of [-0.31, 0.31]) disk(x, 0.082, -0.06, 0.107, 0.01, 0.16, "ink", 12)
for (let i = -2; i <= 2; i++) disk(i * 0.105, 0.082, 0.29 - i * i * 0.021, 0.108, 0.01, 0.066, "ink", 8)

section = "bed"
add(-4.84, 0.63, 0.61, 2.1, 0.19, 3.06, "pine")
add(-4.84, 0.82, 0.61, 2.07, 0.23, 3, "paper")
solid(-4.84, 0.63, 0.61, 2.1, 0.55, 3.06)
for (const z of [-0.91, 2.13]) {
    for (const x of [-5.79, -3.89]) {
        add(x, 0, z, 0.18, 1.36, 0.18, "honey")
        orb(x, 1.36, z, 0.25, 0.25, 0.25, "gold")
        solid(x, 0, z, 0.18, 1.52, 0.18)
    }
    add(-4.84, 0.32, z, 1.74, 1.03, 0.12, "board")
    solid(-4.84, 0.32, z, 1.74, 1.03, 0.12)
    for (let i = 0; i < 5; i++) add(-3.99 - 0.34 * (i + 0.5), 0.44, z, 0.28, 0.8, 0.132, "honey")
}
orb(-4.84, 1.03, -0.43, 1.8, 0.26, 0.78, "cream")
add(-4.84, 1.05, 1, 2.12, 0.14, 2, "blue")
add(-4.84, 1.12, 0.08, 2.16, 0.14, 0.26, "ice")
for (let i = 0; i < 5; i++) {
    add(-3.785, 0.63, 0.22 + i * 0.391, 0.084, 0.56, 0.39, i % 2 ? "sky" : "blue")
    for (let j = 0; j < 4; j++) add(-5.6 + j * 0.5, 1.19, 0.33 + i * 0.36, 0.125, 0.01, 0.125, i % 2 ? "ice" : "gold", "box", { yaw: 0.785 })
}
section = "lamp"
add(-5.12, 0, -1.47, 1.1, 0.85, 0.85, "jade")
add(-5.12, 0.85, -1.47, 1.16, 0.1, 0.91, "cream")
solid(-5.12, 0, -1.47, 1.16, 0.95, 0.91)
for (const y of [0.08, 0.47]) {
    add(-4.56, y, -1.47, 0.05, 0.31, 0.74, "mint")
    orb(-4.51, y + 0.1, -1.47, 0.12, 0.12, 0.12, "gold")
}
disk(-5.12, 0.95, -1.47, 0.51, 0.1, 0.51, "pink")
disk(-5.12, 1.05, -1.47, 0.1, 0.41, 0.1, "gold")
add(-5.12, 1.34, -1.47, 0.78, 0.54, 0.78, "bulb", "cylinder", { taper: 0.62, segments: 12 })
disk(-5.12, 1.33, -1.47, 0.8, 0.066, 0.8, "glow", 12)

section = "desk"
add(5.25, 1.16, 0, 1.31, 0.14, 2.75, "honey")
solid(5.25, 1.16, 0, 1.31, 0.14, 2.75)
for (const z of [-1.22, 1.22]) {
    add(5.25, 0, z, 1.17, 1.16, 0.13, "cream")
    solid(5.25, 0, z, 1.17, 1.16, 0.13)
}
for (let i = 0; i < 4; i++) {
    add(5.11, 1.3 + i * 0.094, 0.8, 0.59, 0.092, 0.46, toy[i], "box", { yaw: i * 0.18 })
}
disk(5.25, 1.3, -0.88, 0.34, 0.3, 0.34, "gold", 10)
for (let i = 0; i < 5; i++) {
    const x = 5.25 + Math.sin(i * 1.257) * 0.106,
        z = -0.88 + Math.cos(i * 1.257) * 0.106
    disk(x, 1.59, z, 0.062, 0.28 + i * 0.052, 0.062, toy[i], 6)
    add(x, 1.87 + i * 0.052, z, 0.062, 0.073, 0.062, "cream", "cone", { segments: 6 })
}
add(5, 1.3, 0, 0.65, 0.012, 0.76, "paper", "box", { yaw: 0.19 })
section = "library"
add(0, 0, 4.45, 3.66, 2.3, 0.86, "pine")
solid(0, 0, 4.45, 3.66, 2.3, 0.86)
for (const y of [0, 0.74, 1.48, 2.22]) add(0, y, 4.42, 3.72, 0.1, 0.98, "cream")
for (let i = -2; i <= 2; i++) add(i * 0.9, 0, 4.44, 0.084, 2.31, 0.95, "cream")
for (let row = 0; row < 3; row++)
    for (let col = 0; col < 4; col++) {
        const x = -1.35 + 0.9 * col,
            y = 0.1 + row * 0.74
        if ((row + col) % 2) {
            add(x, y, 3.98, 0.73, 0.52, 0.18, toy[row + col])
            add(x, y + 0.34, 3.88, 0.23, 0.06, 0.04, "ink")
        } else
            for (let j = 0; j < 5; j++) {
                const h = 0.37 + ((j * 3 + row + col) % 5) * 0.045
                add(x - 0.31 + j * 0.153, y, 3.99, 0.138, h, 0.1, choose(toy, j + row + col))
                add(x - 0.31 + j * 0.153, y + 0.09, 3.933, 0.133, 0.035, 0.02, "cream")
            }
    }
section = "castle"
for (const [x, z, n] of [
    [-2.67, -1.56, 3],
    [-1.88, -1.56, 2],
    [2.5, 1.43, 2],
    [2.5, 0.7, 3],
    [2.5, 0, 1],
    [-2.15, 2.39, 1],
]) {
    for (let i = 0; i < n; i++) {
        const y = i * 0.41,
            m = choose(toy, i + n)
        add(x, y, z, 0.61, 0.41, 0.61, m)
        for (const s of [-1, 1]) {
            add(x, y + 0.055, z + s * 0.31, 0.47, 0.3, 0.021, "cream")
            add(x, y + 0.125, z + s * 0.33, 0.16, 0.16, 0.021, m)
            add(x + s * 0.31, y + 0.055, z, 0.021, 0.3, 0.47, "cream")
            add(x + s * 0.33, y + 0.125, z, 0.021, 0.16, 0.16, m)
        }
    }
    if (n === 3) {
        solid(x, 1.23, z, 0.6, 0.29, 0.6)
        solid(x, 1.52, z, 0.29, 0.33, 0.29)
    }
    if (n === 3) add(x, n * 0.41, z, 0.81, 0.62, 0.81, "pink", "cone", { segments: 8 })
    solid(x, 0, z, 0.65, 0.41 * n, 0.65)
}

// Books are also steps. The cover and gilded spine share one collision volume.
function book(x, y, z, w, h, d, m) {
    solid(x, y, z, w, h, d)
    add(x, y, z, w, 0.03, d, m)
    add(x, y + 0.03, z, w - 0.058, h - 0.06, d - 0.036, "paper")
    add(x, y + h - 0.03, z, w, 0.03, d, m)
    add(x, y + 0.024, z - d / 2 + 0.021, w - 0.012, h - 0.048, 0.05, m)
    for (const dir of [-1, 1]) add(x + dir * (w / 2 - 0.084), y + 0.025, z - d / 2 - 0.005, 0.024, h - 0.05, 0.015, "gold")
    add(x, y + 0.082, z - d / 2 - 0.008, w * 0.32, 0.085, 0.025, "cream")
}
function panel(x, y, z, w, h, d, m) {
    add(x, y, z, w, h, d, m)
    solid(x, y, z, w, h, d)
}
function flag(x, y, z, m) {
    disk(x, y, z, 0.04, 0.68, 0.04, "cream", 8)
    orb(x, y + 0.68, z, 0.09, 0.09, 0.09, "gold")
    for (let j = 0; j < 4; j++) add(x + 0.05 + 0.085 * j, y + 0.38 + 0.028 * j, z, 0.085, 0.22 - 0.053 * j, 0.04, m)
}
section = "steps"
for (const side of [-1, 1]) {
    const top = side === 1 ? 1.3 : 1.18
    const n = 4
    for (let i = 0; i < n; i++) {
        const w = (n - i) * 0.455
        book(side * (5.905 + w / 2), (top * i) / n, 0, w, top / n, 1.05, choose(toy, i + 2))
    }
    // Three steps to the living room, six to the parapet.
    for (const [x, count] of [
        [5, 3],
        [6.6, 6],
    ]) {
        for (let i = 0; i < count; i++) {
            const d = (count - i) * 0.49
            book(side * x, (2.32 * i) / 6, 5 - d / 2, 1.07, 2.32 / 6, d, choose(toy, i))
        }
    }
}
section = "dolls"
for (const side of [-1, 1]) {
    const house = side < 0
    const baseColor = house ? "pink" : "blue"
    const tint = house ? "red" : "night"
    // Open-sided gallery on two floors, with an exit into the hidden passage behind the bookshelf.
    for (const y of [0, 1.16]) {
        panel(side * 5.31, y + 1.02, 5.86, 3.8, 0.14, 1.72, baseColor)
        add(side * 5.31, y + 1.055, 4.994, 3.81, 0.056, 0.02, "cream")
        panel(side * 5.31, y, 6.65, 3.8, 1.02, 0.14, tint)
        for (const x of [3.51, 5.93, 7.11]) {
            panel(side * x, y, 5.14, 0.2, 1.02, 0.26, "cream")
            add(side * x, y + 0.82, 5.14, 0.255, 0.14, 0.28, "gold")
            add(side * x, y, 5.14, 0.255, 0.09, 0.28, baseColor)
        }
        panel(side * 7.11, y, 6.09, 0.2, 1.02, 0.99, "cream")
        // Only a short divider to leave a low escape route between rooms.
        panel(side * 5.93, y, 6.35, 0.2, 1.02, 0.46, "cream")
        for (const x of [4.57, 6.51]) {
            add(side * x, y + 0.2, 6.55, 0.65, 0.64, 0.078, "gold")
            add(side * x, y + 0.25, 6.5, 0.55, 0.54, 0.04, house ? "glow" : "glass")
            add(side * x, y + 0.25, 6.47, 0.038, 0.54, 0.036, "cream")
            add(side * x, y + 0.5, 6.47, 0.55, 0.038, 0.034, "cream")
            add(side * x, y + 0.18, 6.5, 0.76, 0.048, 0.22, "cream")
        }
        disk(side * 4.68, y, 5.86, 0.89, 0.013, 0.78, house ? "lilac" : "mint")
        disk(side * 4.68, y + 0.013, 5.86, 0.66, 0.012, 0.59, "gold")
        // Scalloped canopy over the double doorway
        for (let j = 0; j < 9; j++) {
            const xx = side * (3.74 + 0.243 * j)
            add(xx, y + 0.895, 4.95, 0.244, 0.124, 0.23, j % 2 ? baseColor : "paper")
            orb(xx, y + 0.817, 4.94, 0.242, 0.165, 0.2, j % 2 ? baseColor : "paper")
        }
    }
    // Rear corner towers leave the roof route unobstructed.
    for (const x of [3.73, 6.91]) {
        const X = x * side
        panel(X, 2.32, 6.4, 0.53, 0.74, 0.53, baseColor)
        add(X, 2.44, 6.129, 0.21, 0.39, 0.032, "cream")
        add(X, 2.48, 6.102, 0.145, 0.32, 0.022, "glow")
        add(X, 3.03, 6.4, 0.62, 0.095, 0.62, "cream")
        if (house) {
            add(X, 3.125, 6.4, 0.82, 0.8, 0.82, "red", "cone", { segments: 8 })
            orb(X, 3.925, 6.4, 0.12, 0.12, 0.12, "gold")
        } else {
            for (const a of [-1, 1]) for (const b of [-1, 1]) add(X + a * 0.215, 3.125, 6.4 + b * 0.215, 0.17, 0.19, 0.17, "blue")
            flag(X, 3.125, 6.4, "pink")
        }
    }
    for (let i = 0; i < 6; i++) add(side * (4.17 + i * 0.46), 2.32, 6.62, 0.31, 0.24, 0.18, house ? "cream" : "ice")
    panel(side * 5.32, 2.32, 6.62, 2.62, 0.12, 0.19, tint)
    // A plank walkway across the existing bookcase, open underneath.
    section = "catwalk"
    const min = 1.83,
        max = 4.23,
        span = max - min
    solid((side * (min + max)) / 2, 2.19, 4.465, span, 0.13, 1.07)
    for (let i = 0; i < 10; i++) {
        const x = side * (min + ((i + 0.5) * span) / 10)
        add(x, 2.19, 4.465, 0.235, 0.13, 1.07, i % 2 ? "board" : "honey")
        for (const z of [4, 4.92]) disk(x, 2.32, z, 0.043, 0.012, 0.043, "gold", 8)
    }
    for (const z of [4.02, 4.93]) add(side * 2.99, 2.105, z, 2.36, 0.085, 0.085, "pine")
    for (const x of [2.26, 3.02, 3.81]) {
        add(side * x, 1.91, 3.966, 0.035, 0.23, 0.035, "dark")
        orb(side * x, 1.79, 3.966, 0.16, 0.17, 0.16, "glow")
    }
    section = "fort"
}
section = "blanket"
for (const x of [-7.16, -4.41]) {
    for (const z of [-6.4, -5.03]) {
        panel(x, 0, z, 0.14, 1.31, 0.14, "honey")
        orb(x, 1.31, z, 0.2, 0.2, 0.2, "gold")
    }
}
panel(-5.79, 1.04, -5.715, 2.93, 0.11, 1.58, "dusk")
for (let i = 0; i < 11; i++) {
    const x = -7.09 + i * 0.26,
        m = i % 2 ? "lilac" : "blue"
    add(x, 1.15, -5.715, 0.26, 0.055, 1.59, m)
    add(x, 0.76, -4.925, 0.26, 0.398, 0.065, m)
    add(x, 0.77, -4.925, 0.248, 0.05, 0.077, "gold")
}
solid(-5.79, 0.76, -4.92, 2.85, 0.29, 0.07)
panel(-5.79, 0, -6.41, 2.72, 1.04, 0.1, "dusk")
panel(-6.52, 0, -5.07, 1.21, 0.76, 0.13, "lilac")
panel(-4.81, 0, -5.07, 0.83, 0.76, 0.13, "lilac")
for (let i = 0; i < 11; i++) {
    const x = -7.03 + i * 0.249,
        y = 0.71 + 0.17 * Math.cos(i * 0.63)
    add(x, y, -6.34, 0.026, 1.04 - y, 0.034, "dark")
    orb(x, y - 0.07, -6.32, 0.1, 0.1, 0.1, i % 2 ? "glow" : "moon")
}
disk(-5.8, 0, -5.72, 1.32, 0.014, 0.96, "pink")
disk(-5.8, 0.014, -5.72, 1.18, 0.012, 0.82, "dusk")
for (const x of [-6.86, -4.72]) {
    orb(x, 0, -5.93, 0.41, 0.3, 0.56, "cream")
    orb(x, 0.21, -5.96, 0.5, 0.21, 0.48, "mint")
    solid(x, 0, -5.93, 0.41, 0.38, 0.48)
}
for (let i = 0; i < 3; i++) book(-7.07, 0.36 * i, -4.9 + (3 - i) * 0.205, 1.07, 0.36, (3 - i) * 0.41, toy[4 - i])
section = "trainyard"
// Toy tunnel arch and sleepers extend the station towards its new wall.
for (let i = 0; i < 13; i++) add(4, 0, -4.32 - i * 0.28, 0.87, 0.019, 0.084, "pine")
for (const x of [3.74, 4.26]) add(x, 0.019, -5.95, 0.054, 0.024, 3.47, "gold")
for (const x of [3.25, 4.75]) {
    panel(x, 0, -6.04, 0.28, 1.31, 1.18, "red")
    for (let i = 0; i < 5; i++) add(x, 0.08 + i * 0.246, -5.446, 0.3, 0.12, 0.028, "pink")
}
panel(4, 1.31, -6.04, 1.8, 0.22, 1.18, "gold")
for (let j = 0; j < 7; j++) add(3.24 + j * 0.253, 1.53, -6.04, 0.19, 0.16, 1.17, "red")
section = "maze"
for (const [x, z, w, d, n] of [
    [5.47, -5.54, 0.48, 2.02, 4],
    [6.28, -4.63, 1.15, 0.39, 3],
    [6.19, -6.46, 1.88, 0.39, 2],
    [6.29, -5.19, 0.28, 0.8, 2],
    [7.56, -5.75, 0.31, 1.42, 3],
    [6.19, -3.56, 1.99, 0.4, 2],
]) {
    for (let j = 0; j < n; j++) book(x, 0.32 * j, z, w, 0.32, d, choose(toy, n + j))
}
flag(5.47, 1.28, -4.98, "pink")
// A pair of hiding spots behind the original bookcase.
section = "postoffice"
for (const side of [-1, 1]) {
    const x = side * 1.35
    panel(x, 0, 5.75, 0.72, 0.69, 0.74, side < 0 ? "pink" : "blue")
    panel(x, 0.69, 5.75, 0.78, 0.08, 0.78, "cream")
    add(x, 0.56, 5.376, 0.49, 0.063, 0.022, "ink")
    add(x, 0.56, 5.35, 0.35, 0.03, 0.19, "paper")
    add(x, 0.19, 5.366, 0.32, 0.24, 0.048, "gold")
}
for (let i = 0; i < 7; i++) {
    const x = (i - 3) * 0.51
    add(x, 0.87, 7.925, 0.38, 0.45, 0.054, i % 2 ? "paper" : "gold")
    add(x, 0.9, 7.889, 0.32, 0.39, 0.02, choose(toy, i))
    for (const s of [-1, 1]) add(x + s * 0.068, 1.09, 7.87, 0.034, 0.063, 0.023, "ink")
    add(x, 0.99, 7.869, 0.092, 0.032, 0.024, "ink")
}
import { finishRoom } from "./room-parkour.mjs"
finishRoom({
    world,
    add,
    solid,
    disk,
    orb,
    panel,
    flag,
    change(name) {
        section = name
    },
})
import { layRail, exportRail } from "./room-rail.mjs"
section = "railway"
layRail({ world, add, solid, panel, disk, orb })
const stars = [
    [-4.68, 1.16, 5.86],
    [5.16, 2.32, 5.82],
    [0, 0, 5.45],
    [-5.8, 0, -5.7],
    [6.62, 0, -5.7],
]
stars.forEach((position, i) => world.markers.push({ id: "star-" + (i + 1), kind: "item", position }))

// Keep the plush pile below 2 cm so paws sit on the play surface.
for (const b of world.blocks.filter((b) => b.id.startsWith("rug-"))) {
    b.position[1] = (b.position[1] + b.size[1]) * 0.18 - 0.01
    b.size[1] = 0.01
}
const id = world.id
const expectedRevision = latestRevision(id)
const { revision, check } = await call("world_save", { world, expectedRevision })
console.log({ revision, check })
const performance = await call("world_performance", { id, measure: true })
console.log(JSON.stringify(performance).slice(0, 1100))
const config = JSON.parse(fs.readFileSync(path.join(base, "forma.config.json")))
const expectedPinned = config.maps[0].world.revision
console.log(await call("game_diff", { map, to: revision }))
console.log(await call("game_sync", { map, revision, expectedPinned }))
console.log(await call("game_validate", { map, reexport: true }))
const { colliders } = JSON.parse(fs.readFileSync(path.join(base, map, "colliders.json")))
const moving = new Map(world.colliders.filter((c) => c.parent).map((c) => [c.id, c.parent]))
const { markers } = JSON.parse(fs.readFileSync(path.join(base, map, "markers.json")))
const route = exportRail(colliders, markers)
if (route.boxes.length !== 4 || route.boxes.some((b) => Math.abs(b.x) > 0.0001)) throw Error("Invalid locomotive transform")
fs.writeFileSync(path.join(base, "rail-data.json"), JSON.stringify(route, null, 2))
const boxes = colliders
    .filter((c) => !c.id.startsWith("orbiter-"))
    .map(({ id, c: [x, y, z], s: [w, h, d] }) => ({
        x,
        y: +(y - h / 2).toFixed(4),
        z,
        w,
        h,
        d,
        ...(moving.has(id) ? { dynamic: moving.get(id) } : {}),
    }))
fs.writeFileSync(path.join(base, "room-data.json"), JSON.stringify(boxes, null, 2))

const roomFile = path.join(base, "room.js")
const positions = world.markers.filter((m) => m.kind === "item").map((m) => m.position)
fs.writeFileSync(
    roomFile,
    fs.readFileSync(roomFile, "utf8").replace(/export const starSpawns = \[[\s\S]*?\n?\]\s*$/, "export const starSpawns = " + JSON.stringify(positions) + "\n")
)
