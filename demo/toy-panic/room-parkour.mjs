// Geometry and collision for the side courses and the moving props at their home positions.
export function finishRoom({ world, add, solid, disk, orb, panel, flag, change }) {
    function moving(id, parts) {
        world.groups.push({ id, dynamic: true, position: [0, 0, 0] })
        for (const [name, x, y, z, w, h, d] of parts)
            world.colliders.push({
                id: id + "-" + name,
                position: [x, y + h / 2, z],
                size: [w, h, d],
                parent: id,
            })
    }
    moving("cage", [
        ["latch", -4, 0.58, -2.485, 0.238, 0.272, 0.028],
        ["body", -4, 0, -3, 1.434, 0.787, 1.01],
        ["lid", -4, 0.787, -3, 1.46, 0.209, 1.052],
        ["right", -3.255, 0.45, -3, 0.067, 0.14, 0.322],
        ["left", -4.745, 0.45, -3, 0.067, 0.14, 0.322],
    ])
    moving("train", [
        ["frame", 4, 0, -3.417, 0.858, 0.368, 1.444],
        ["bumper", 4, 0.177, -4.18, 0.633, 0.15, 0.11],
        ["boiler", 4, 0.368, -3.697, 0.496, 0.416, 0.77],
        ["lamp", 4, 0.393, -4.136, 0.302, 0.312, 0.115],
        ["stack", 4, 0.735, -3.914, 0.261, 0.288, 0.261],
        ["dome", 4, 0.735, -3.559, 0.158, 0.205, 0.168],
        ["drive-wheels", 4, 0.36, -3.055, 0.851, 0.07, 0.29],
        ["cab", 4, 0.368, -3.019, 0.747, 0.516, 0.599],
        ["roof", 4, 0.884, -3.016, 0.826, 0.144, 0.734],
        ["wagon", 4, 0, -2.186, 0.855, 0.456, 0.862],
        ["sockets", 4, 0.456, -2.187, 0.676, 0.052, 0.216],
        ["hitch", 4, 0.177, -2.65, 0.133, 0.079, 0.26],
    ])
    change("trim")
    // Door casing, handle, window sill and curtain pleats.
    solid(0, 0, -7.86, 2.14, 3.8, 0.28)
    solid(0.67, 1.45, -7.66, 0.25, 0.25, 0.25)
    solid(8.824, 1.33, 0, 0.352, 0.13, 4)
    solid(8.89, 1.46, 0, 0.22, 2.8, 3.84)
    for (const s of [-1, 1]) {
        solid(8.72, 0.38, s * 1.93, 0.309, 3.95, 1.04)
        solid(s * 8.92, 0, 0, 0.16, 0.16, 16)
        solid(0, 0, s * 7.92, 18, 0.16, 0.16)
    }
    // Bedside light, pillow, stationery, side drawers and shelves.
    solid(-5.12, 0.95, -1.47, 0.51, 0.1, 0.51)
    solid(-5.12, 1.05, -1.47, 0.105, 0.29, 0.105)
    solid(-5.12, 1.33, -1.47, 0.708, 0.55, 0.708)
    solid(-4.84, 1.18, -0.46, 1.5, 0.108, 0.54)
    solid(5.11, 1.3, 0.8, 0.659, 0.374, 0.545)
    solid(5.25, 1.3, -0.88, 0.34, 0.3, 0.34)
    solid(5.25, 1.6, -0.88, 0.255, 0.481, 0.255)
    solid(0, 0, 3.953, 3.64, 2.3, 0.136)
    solid(0, 2.3, 4.42, 3.72, 0.02, 0.98)
    for (const s of [-1, 1]) {
        for (const x of [3.73, 6.91]) {
            solid(s * x, 3.06, 6.4, 0.62, 0.066, 0.62)
            if (s < 0) {
                solid(-x, 3.126, 6.4, 0.62, 0.39, 0.62)
                solid(-x, 3.516, 6.4, 0.34, 0.5, 0.34)
            } else {
                solid(x, 3.126, 6.4, 0.592, 0.19, 0.592)
                solid(x, 3.316, 6.4, 0.05, 0.57, 0.05)
            }
        }
        for (const y of [0, 1.16]) {
            solid(s * 4.712, y + 0.817, 4.949, 2.194, 0.203, 0.232)
            for (const x of [4.57, 6.51]) solid(s * x, y + 0.18, 6.52, 0.671, 0.655, 0.13)
        }
        for (const x of [2.26, 3.02, 3.81]) solid(s * x, 1.79, 3.966, 0.155, 0.171, 0.155)
        solid(s * 5.32, 2.44, 6.62, 2.62, 0.12, 0.19)
    }
    for (const x of [-7.16, -4.41]) for (const z of [-6.4, -5.03]) solid(x, 1.31, z, 0.184, 0.198, 0.184)
    solid(8.695, 4.31, 0, 0.09, 0.075, 5)
    solid(-5.79, 1.15, -5.715, 2.87, 0.055, 1.59)
    solid(4, 1.53, -6.04, 1.73, 0.16, 1.17)
    solid(4, 0, -7.845, 1.94, 1.69, 0.31)
    solid(5.47, 1.28, -4.98, 0.058, 0.735, 0.058)
    // The portal is tall enough for toys, and has a solid roof along the complete run.
    change("trainyard")
    panel(4, 1.31, -7.17, 1.76, 0.18, 1.08, "red")
    for (const x of [3.25, 4.75]) {
        panel(x, 0, -7.17, 0.25, 1.31, 1.08, "night")
        add(x, 1.49, -7.17, 0.26, 0.055, 1.06, "gold")
    }
    change("rocket")
    // A small launch pad. The gantry has two parallel walls for chained jumps.
    const rx = -2.56,
        rz = -6.93
    function ring(y, h, w, m) {
        disk(rx, y, rz, w, h, w, m, 12)
        solid(rx, y, rz, w * 0.902, h, w * 0.902)
    }
    ring(0, 0.18, 1.72, "night")
    ring(0.18, 0.08, 1.66, "gold")
    ring(0.26, 0.26, 0.49, "dusk")
    ring(0.52, 0.29, 0.715, "red")
    ring(0.81, 1.74, 0.94, "paper")
    solid(rx, 1.56, rz + 0.495, 0.5, 0.54, 0.18)
    ring(2.55, 0.14, 0.95, "jade")
    ring(2.69, 0.2, 0.91, "pink")
    add(rx, 2.89, rz, 0.91, 0.9, 0.91, "red", "cone", { segments: 12 })
    solid(rx, 2.89, rz, 0.66, 0.45, 0.66)
    solid(rx, 3.34, rz, 0.29, 0.45, 0.29)
    orb(rx, 3.74, rz, 0.126, 0.126, 0.126, "gold")
    for (const [w, z, m] of [
        [0.66, 0.395, "gold"],
        [0.525, 0.46, "night"],
        [0.39, 0.51, "glass"],
    ])
        orb(rx, 1.83 - w / 2, rz + z, w, w, 0.16, m)
    orb(rx - 0.082, 1.88, rz + 0.59, 0.108, 0.108, 0.039, "moon")
    for (const s of [-1, 1]) {
        panel(rx + s * 0.509, 0.26, rz, 0.225, 0.83, 0.236, "red")
        panel(rx + s * 0.678, 0.26, rz, 0.119, 0.45, 0.23, "pink")
        for (let i = 0; i < 4; i++) add(rx + s * 0.305, 1.02 + i * 0.22, rz + 0.36, 0.052, 0.052, 0.054, "jade")
        const x = rx + s * 0.671,
            h = s < 0 ? 2.36 : 1.55
        panel(x, 0, -5.62, 0.39, h, 1.014, "jade")
        panel(x, h, -5.62, 0.455, 0.12, 1.084, "gold")
        add(x, 0.14, -5.107, 0.306, h - 0.24, 0.038, "night")
        for (let j = 0; j < 3; j++) {
            const y = 0.42 + j * 0.38
            for (const a of [-1, 1]) add(x + a * 0.058, y, -5.077, 0.158, 0.057, 0.032, "glow", "box", { rotation: [0, 0, -a * 0.59] })
        }
        for (const z of [-5.98, -5.27]) add(x, 0.055, z, 0.42, h - 0.055, 0.079, "mint")
    }
    panel(-3.71, 2.36, -6.8, 0.47, 0.12, 1.96, "gold")
    panel(-3.71, 0, -7.58, 0.26, 2.36, 0.26, "jade")
    panel(-3.53, 2.36, -5.94, 0.39, 0.12, 0.24, "gold")
    flag(-3.74, 2.48, -7.56, "pink")
    solid(-3.74, 2.48, -7.56, 0.058, 0.72, 0.058)
    // Low tunnel with striped hazard markings and a stair of signal boxes.
    change("slide")
    for (const x of [1.435, 2.565]) {
        panel(x, 0, -5.4, 0.33, 0.77, 0.41, "blue")
        add(x, 0.224, -5.19, 0.24, 0.37, 0.025, "night")
        for (let j = 0; j < 3; j++) orb(x, 0.26 + j * 0.109, -5.16, 0.077, 0.077, 0.068, ["mint", "glow", "pink"][j])
    }
    panel(2, 0.23, -5.4, 0.8, 0.54, 0.41, "jade")
    panel(2, 0.77, -5.4, 1.54, 0.092, 0.48, "gold")
    for (let j = 0; j < 8; j++) {
        const x = 1.65 + j * 0.1
        add(x, 0.25, -5.184, 0.093, 0.106, 0.028, j % 2 ? "gold" : "ink")
        add(x, 0.61, -5.184, 0.093, 0.106, 0.028, j % 2 ? "ink" : "gold")
    }
    for (const s of [-1, 1]) add(2 + s * 0.095, 0.413, -5.178, 0.225, 0.055, 0.038, "cream", "box", { rotation: [0, 0, 0.49 * s] })
    for (let i = 0; i < 3; i++) {
        const y = 0.4 * (i + 1),
            x = 1.53 + i * 0.498
        panel(x, 0, -6.75, 0.489, y, 0.652, ["mint", "blue", "dusk"][i])
        add(x, y - 0.07, -6.75, 0.5, 0.057, 0.667, "glow")
        for (let j = 0; j <= i; j++) disk(x, 0.025 + j * 0.4, -6.75, 0.48, 0.082, 0.66, "cream", 8)
    }
    change("race")
    // Smooth toy track with a two-sided checker gantry, lap lights and staggered jump platforms.
    add(0, 0.001, 7.292, 16.75, 0.011, 1.06, "night")
    for (const s of [-1, 1]) {
        add(0, 0.012, 7.292 + s * 0.5, 16.75, 0.018, 0.052, "gold")
        for (let j = 0; j < 3; j++) {
            const x = s * (2.18 + j * 1.52),
                y = 0.46 + j * 0.38
            panel(x, y - 0.125, 7.29, 1.07, 0.125, 0.86, ["mint", "pink", "blue"][j])
            panel(x, 0, 7.62, 0.69, y - 0.125, 0.116, "pine")
            for (let k = 0; k < 3; k++) add(x + 0.27 * (k - 1), y, 7.29, 0.095, 0.013, 0.72, "cream")
        }
    }
    for (let i = 0; i < 35; i++) add((i - 17) * 0.48, 0.012, 7.292, 0.238, 0.011, 0.036, "cream")
    for (const z of [6.875, 7.707]) panel(-0.06, 0, z, 0.123, 1.04, 0.105, "red")
    panel(-0.06, 1.04, 7.292, 0.16, 0.28, 0.962, "cream")
    for (const s of [-1, 1])
        for (let i = 0; i < 10; i++) {
            add(-0.06 + s * 0.085, 1.046 + 0.13 * (i % 2), 6.862 + i * 0.095, 0.02, 0.128, 0.096, "ink")
        }
    for (let j = 0; j < 3; j++) orb(-0.06, 1.32, 7.09 + j * 0.202, 0.159, 0.149, 0.159, ["pink", "gold", "mint"][j])
    solid(-0.06, 1.32, 7.292, 0.16, 0.15, 0.57)
}
