export const rail = {
    x: -0.08,
    z: 0.25,
    radius: 1.57,
    y: 0.052,
    speed: 0.9,
    gauge: 0.27,
    boxes: [
        { x: 0, y: 0, z: 0, w: 0.36, h: 0.18, d: 0.72 },
        { x: 0, y: 0.18, z: -0.18, w: 0.35, h: 0.29, d: 0.32 },
        { x: 0, y: 0.18, z: 0.14, w: 0.223, h: 0.18, d: 0.37 },
        { x: 0, y: 0.36, z: 0.195, w: 0.105, h: 0.11, d: 0.105 },
    ],
}
export function layRail({ world, add, orb, disk, solid, panel }) {
    const { x, z, radius, y, speed, gauge, boxes } = rail
    const origin = [x + radius, y, z]
    world.groups.push({ id: "orbiter", name: "Sunbeam Express", position: origin, dynamic: true })
    world.markers.push({ id: "rail-loop", kind: "waypoint", position: [x, y, z], data: { radius, speed, gauge } })
    boxes.forEach(({ x, y, z, w, h, d }, i) => world.colliders.push({ id: "orbiter-" + i, parent: "orbiter", position: [x, y + h / 2, z], size: [w, h, d] }))

    // Each brass strip follows the tangent. Adjacent ends meet on the angle bisector.
    const count = 72
    for (let i = 0; i < count; i++) {
        const a = (i * Math.PI * 2) / count
        const radial = (r, b, w, h, d, m) => add(x + Math.cos(a) * r, b, z + Math.sin(a) * r, w, h, d, m, "box", { yaw: -a, decorative: true })
        radial(radius, 0.011, 0.417, 0.02, 0.081, i % 3 ? "pine" : "honey")
        for (const s of [-1, 1]) {
            const r = radius + (s * gauge) / 2
            radial(r, 0.031, 0.034, 0.021, 2 * (r + 0.017) * Math.tan(Math.PI / count), "gold")
            if (i % 2 === 0) radial(r + s * 0.044, 0.031, 0.025, 0.013, 0.024, "cream")
        }
    }
    // Tiny timber station with a ticket window, illuminated departure clock, and parcel hatch.
    const X = -2.85,
        Z = 0.32
    panel(X, 0, Z, 0.57, 0.084, 1.3, "pine")
    panel(X, 0.084, Z, 0.477, 0.548, 0.88, "mint")
    for (const s of [-1, 1]) {
        add(X + 0.008, 0.088, Z + s * 0.395, 0.51, 0.51, 0.055, "cream")
        add(X + 0.248, 0.236, Z + s * 0.179, 0.03, 0.31, 0.267, "pine")
        add(X + 0.269, 0.259, Z + s * 0.179, 0.022, 0.261, 0.215, "glow")
        add(X + 0.284, 0.258, Z + s * 0.179, 0.022, 0.26, 0.026, "cream")
        add(X + 0.284, 0.373, Z + s * 0.179, 0.022, 0.026, 0.214, "cream")
        add(X + 0.27, 0.209, Z + s * 0.179, 0.14, 0.037, 0.302, "honey")
        add(X, 0.15, Z + s * 0.45, 0.265, 0.423, 0.04, "jade")
        add(X, 0.198, Z + s * 0.476, 0.197, 0.318, 0.018, "pine")
        orb(X + 0.055, 0.318, Z + s * 0.498, 0.04, 0.04, 0.04, "gold")
    }
    // Staggered tile courses.
    for (let i = 0; i < 5; i++) {
        const w = 0.728 - i * 0.122
        add(X, 0.632 + 0.057 * i, Z, w, 0.058, 1.06, i % 2 ? "red" : "pink")
    }
    solid(X, 0.632, Z, 0.73, 0.106, 1.061)
    solid(X, 0.738, Z, 0.393, 0.179, 1.061)
    panel(X - 0.021, 0.804, Z - 0.256, 0.127, 0.234, 0.15, "pine")
    add(X - 0.021, 1.038, Z - 0.256, 0.166, 0.046, 0.183, "cream")
    orb(X + 0.326, 0.568, Z, 0.091, 0.285, 0.285, "gold")
    orb(X + 0.358, 0.593, Z, 0.07, 0.234, 0.234, "paper")
    add(X + 0.394, 0.71, Z, 0.018, 0.089, 0.017, "night")
    add(X + 0.394, 0.703, Z + 0.031, 0.018, 0.017, 0.081, "night")
    panel(X, 0.084, Z + 0.543, 0.149, 0.134, 0.139, "gold")
    add(X, 0.084, Z + 0.543, 0.036, 0.14, 0.145, "red")
    // Two-aspect signal on the south curve with cast-iron foot and lamp hoods.
    const sx = 0.62,
        sz = 2.92
    disk(sx, 0, sz, 0.281, 0.067, 0.281, "night")
    disk(sx, 0.067, sz, 0.184, 0.073, 0.184, "gold")
    disk(sx, 0.14, sz, 0.073, 0.439, 0.073, "night")
    solid(sx, 0, sz, 0.252, 0.14, 0.252)
    solid(sx, 0.14, sz, 0.078, 0.439, 0.078)
    panel(sx, 0.526, sz, 0.155, 0.395, 0.215, "ink")
    for (const [h, m] of [
        [0.643, "moon"],
        [0.801, "red"],
    ]) {
        for (const s of [-1, 1]) {
            orb(sx + s * 0.083, h - 0.067, sz, 0.042, 0.134, 0.134, m)
            add(sx + s * 0.12, h + 0.066, sz, 0.104, 0.026, 0.168, "night")
        }
    }
    orb(sx, 0.919, sz, 0.108, 0.103, 0.108, "gold")
    // Hanging miniature planets over the loop. Strings are thin, toy-sized planets solid.
    for (const [px, pz, py, r, m] of [
        [-0.85, 0.1, 3.54, 0.23, "lilac"],
        [0.2, 0.32, 3.95, 0.32, "bulb"],
        [1.13, 0.53, 3.38, 0.186, "ice"],
    ]) {
        disk(px, py + r, pz, 0.019, 4.8 - py - r, 0.019, "cream", 6)
        orb(px, py - r, pz, r * 2, r * 2, r * 2, m)
        solid(px, py - r * 0.86, pz, r * 1.72, r * 1.72, r * 1.72)
        if (m === "lilac") {
            disk(px, py, pz, r * 3.41, 0.03, r * 3.41, "gold", 24)
            solid(px, py, pz, r * 3, 0.03, r * 3)
        }
        if (m === "bulb") {
            for (const s of [-1, 1]) orb(px + s * 0.101, py - 0.004, pz + 0.3, 0.055, 0.081, 0.038, "ink")
            for (let i = -2; i <= 2; i++) orb(px + i * 0.037, py - 0.129 + 0.011 * i * i, pz + 0.288, 0.045, 0.04, 0.041, "ink")
        }
    }
}

// The Game Bridge stores group colliders in world space. Keep them out of
// the stationary array and convert them to local dimensions for the server.
export function exportRail(colliders, markers) {
    const {
        position: [x, y, z],
        data: { radius, speed, gauge },
    } = markers.find((m) => m.id === "rail-loop")
    const round = (v) => +v.toFixed(5)
    const boxes = colliders
        .filter((c) => c.id.startsWith("orbiter-"))
        .map(({ c: [cx, cy, cz], s: [w, h, d] }) => ({
            x: round(cx - x - radius),
            y: round(cy - y - h / 2),
            z: round(cz - z),
            w,
            h,
            d,
        }))
    return { x, z, radius, y, speed, gauge, boxes }
}
