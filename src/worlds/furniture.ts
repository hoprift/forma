/**
 * Built-in interior kit furniture. Each piece is a few boxes and cylinders in metres, built around the bottom centre
 * with its back towards local -z (the wall side) and its front towards +z. Sizes follow common real-world dimensions
 * so the player reference reads correctly (door 2.1 m, seat 0.45 m, table 0.75 m, counter 0.9 m).
 */
import type { Furniture, Vec3 } from "./schema"

export type FPart = { kind: "box" | "cyl"; c: Vec3; s: Vec3; mat: string }
export type FurnitureDef = {
    size: Vec3
    /** Default main material (replaced by prop.material). */
    main: string
    /** wall: back against a wall; center: free standing in the room; corner: prefers a corner. */
    place: "wall" | "center" | "corner" | "floor"
    /** Clearance in front (+z) that must stay free, in metres. */
    front: number
    build(w: number, h: number, d: number, main: string): FPart[]
}
const box = (c: Vec3, s: Vec3, mat: string): FPart => ({ kind: "box", c, s, mat })
const cyl = (c: Vec3, s: Vec3, mat: string): FPart => ({ kind: "cyl", c, s, mat })
/** Four legs inset by i from the corners. */
function legs(w: number, d: number, h: number, t: number, i: number, mat: string) {
    const x = w / 2 - i - t / 2,
        z = d / 2 - i - t / 2
    return [
        [-x, -z],
        [x, -z],
        [-x, z],
        [x, z],
    ].map(([px, pz]) => box([px, h / 2, pz], [t, h, t], mat))
}
function table(w: number, h: number, d: number, m: string) {
    const top = 0.04
    return [box([0, h - top / 2, 0], [w, top, d], m), box([0, h - top - 0.05, 0], [w - 0.16, 0.08, d - 0.16], m), ...legs(w, d, h - top, 0.06, 0.05, m)]
}
function chair(w: number, h: number, d: number, m: string, seatMat = m) {
    const seat = 0.46
    return [
        box([0, seat - 0.025, 0.02], [w, 0.05, d - 0.04], seatMat),
        box([0, (seat + h) / 2, -d / 2 + 0.03], [w, h - seat, 0.04], m),
        ...legs(w, d, seat - 0.05, 0.04, 0.02, m),
    ]
}
function cabinet(w: number, h: number, d: number, m: string, doors = 2) {
    const parts = [box([0, h / 2 + 0.04, 0], [w, h - 0.08, d], m), box([0, 0.02, 0.02], [w - 0.04, 0.04, d - 0.04], "steel_dark"), box([0, h - 0.015, 0], [w + 0.02, 0.03, d + 0.02], m)]
    const step = w / doors
    for (let i = 0; i < doors; i++) {
        const cx = -w / 2 + step * (i + 0.5)
        parts.push(box([cx, h / 2 + 0.04, d / 2 + 0.005], [step - 0.02, h - 0.14, 0.012], m))
        parts.push(box([cx + (i % 2 ? -1 : 1) * (step / 2 - 0.06), h * 0.55, d / 2 + 0.025], [0.02, 0.14, 0.02], "metal"))
    }
    return parts
}
function shelf(w: number, h: number, d: number, m: string, boards = 4) {
    const t = 0.025
    const parts = [box([-w / 2 + t / 2, h / 2, 0], [t, h, d], m), box([w / 2 - t / 2, h / 2, 0], [t, h, d], m), box([0, h / 2, -d / 2 + 0.006], [w - 2 * t, h, 0.012], m)]
    for (let i = 0; i <= boards; i++) parts.push(box([0, 0.05 + ((h - 0.08) * i) / boards, 0], [w - 2 * t, t, d], m))
    return parts
}
function bed(w: number, h: number, d: number, m: string) {
    return [
        box([0, 0.2, 0], [w, 0.22, d], m),
        box([0, 0.41, 0.03], [w - 0.06, 0.2, d - 0.1], "linen"),
        box([0, 0.53, 0.25], [w - 0.04, 0.05, d * 0.62], "fabric"),
        box([0, 0.56, -d / 2 + 0.3], [w * 0.8, 0.1, 0.36], "linen"),
        box([0, (h + 0.1) / 2, -d / 2 + 0.03], [w + 0.04, h - 0.1, 0.06], m),
        ...legs(w, d, 0.09, 0.07, 0.02, "wood_dark"),
    ]
}
function sofa(w: number, h: number, d: number, m: string) {
    const arm = 0.18
    return [
        box([0, 0.2, 0.04], [w, 0.24, d - 0.08], m),
        box([0, 0.38, 0.08], [w - 2 * arm, 0.14, d - 0.3], m),
        box([0, (h + 0.3) / 2, -d / 2 + 0.11], [w, h - 0.3, 0.22], m),
        box([-w / 2 + arm / 2, 0.31, 0.04], [arm, 0.42, d - 0.08], m),
        box([w / 2 - arm / 2, 0.31, 0.04], [arm, 0.42, d - 0.08], m),
        ...legs(w, d - 0.08, 0.08, 0.05, 0.04, "wood_dark"),
    ]
}

export const FURNITURE_DEFS: Record<Furniture, FurnitureDef> = {
    bed: { size: [1.6, 0.9, 2.1], main: "wood", place: "wall", front: 0.7, build: bed },
    bed_single: { size: [0.95, 0.85, 2.05], main: "wood", place: "wall", front: 0.6, build: bed },
    cot: { size: [0.8, 0.5, 1.95], main: "steel_dark", place: "wall", front: 0.5, build: (w, h, d, m) => [...bed(w, h, d, m)].slice(0, 4) },
    nightstand: { size: [0.45, 0.55, 0.4], main: "wood", place: "wall", front: 0.3, build: (w, h, d, m) => cabinet(w, h, d, m, 1) },
    wardrobe: { size: [1.2, 2.1, 0.6], main: "wood", place: "wall", front: 0.8, build: (w, h, d, m) => cabinet(w, h, d, m, 2) },
    cabinet: { size: [0.9, 0.9, 0.45], main: "wood", place: "wall", front: 0.6, build: (w, h, d, m) => cabinet(w, h, d, m, 2) },
    locker: { size: [0.9, 1.9, 0.5], main: "metal", place: "wall", front: 0.7, build: (w, h, d, m) => cabinet(w, h, d, m, 3) },
    desk: {
        size: [1.4, 0.75, 0.7],
        main: "wood",
        place: "wall",
        front: 0.9,
        build: (w, h, d, m) => [...table(w, h, d, m), box([w / 2 - 0.22, h / 2, 0], [0.4, h - 0.06, d - 0.06], m)],
    },
    chair: { size: [0.45, 0.9, 0.5], main: "wood", place: "center", front: 0.3, build: (w, h, d, m) => chair(w, h, d, m) },
    office_chair: {
        size: [0.6, 1.05, 0.6],
        main: "fabric",
        place: "center",
        front: 0.3,
        build: (w, h, d, m) => [
            cyl([0, 0.04, 0], [w, 0.06, w], "steel_dark"),
            cyl([0, 0.26, 0], [0.06, 0.4, 0.06], "metal"),
            box([0, 0.49, 0.02], [w - 0.08, 0.08, d - 0.1], m),
            box([0, 0.8, -d / 2 + 0.07], [w - 0.14, 0.48, 0.07], m),
        ],
    },
    table: { size: [1.2, 0.75, 0.8], main: "wood", place: "center", front: 0.6, build: table },
    dining_table: { size: [1.8, 0.75, 0.9], main: "wood", place: "center", front: 0.7, build: table },
    meeting_table: { size: [3, 0.75, 1.2], main: "wood_dark", place: "center", front: 0.8, build: table },
    coffee_table: { size: [1.0, 0.42, 0.55], main: "wood_dark", place: "center", front: 0.4, build: table },
    sofa: { size: [2.0, 0.85, 0.9], main: "fabric", place: "wall", front: 0.8, build: sofa },
    armchair: { size: [0.85, 0.85, 0.85], main: "fabric_warm", place: "corner", front: 0.6, build: sofa },
    shelf: { size: [1.0, 1.9, 0.35], main: "wood", place: "wall", front: 0.7, build: (w, h, d, m) => shelf(w, h, d, m, 5) },
    shop_shelf: { size: [1.8, 1.6, 0.5], main: "metal", place: "wall", front: 1.0, build: (w, h, d, m) => shelf(w, h, d, m, 4) },
    tv_stand: {
        size: [1.6, 0.5, 0.42],
        main: "wood_dark",
        place: "wall",
        front: 1.5,
        build: (w, h, d, m) => [...cabinet(w, h, d, m, 3), box([0, h + 0.36, -d / 2 + 0.08], [w * 0.75, 0.66, 0.05], "steel_dark"), box([0, h + 0.03, -d / 2 + 0.12], [0.3, 0.06, 0.2], "steel_dark")],
    },
    counter: {
        size: [2.4, 0.9, 0.62],
        main: "wood",
        place: "wall",
        front: 1.0,
        build: (w, h, d, m) => [...cabinet(w, h - 0.04, d - 0.02, m, Math.max(2, Math.round(w / 0.6))), box([0, h - 0.02, 0.01], [w + 0.02, 0.04, d + 0.02], "stone")],
    },
    stove: {
        size: [0.6, 0.9, 0.62],
        main: "ceramic",
        place: "wall",
        front: 1.0,
        build: (w, h, d, m) => [
            box([0, h / 2, 0], [w, h, d], m),
            box([0, h - 0.005, 0], [w - 0.04, 0.012, d - 0.06], "steel_dark"),
            box([0, h * 0.45, d / 2 + 0.006], [w - 0.08, h * 0.5, 0.012], "steel_dark"),
            box([0, h * 0.78, d / 2 + 0.03], [w - 0.12, 0.025, 0.03], "metal"),
        ],
    },
    fridge: {
        size: [0.7, 1.85, 0.68],
        main: "ceramic",
        place: "wall",
        front: 1.0,
        build: (w, h, d, m) => [
            box([0, h / 2, 0], [w, h, d], m),
            box([0, h * 0.68, d / 2 + 0.004], [w - 0.02, 0.012, 0.01], "metal"),
            box([w / 2 - 0.08, h * 0.82, d / 2 + 0.03], [0.025, 0.3, 0.03], "metal"),
            box([w / 2 - 0.08, h * 0.45, d / 2 + 0.03], [0.025, 0.4, 0.03], "metal"),
        ],
    },
    sink: {
        size: [0.8, 0.9, 0.6],
        main: "wood",
        place: "wall",
        front: 0.9,
        build: (w, h, d, m) => [...cabinet(w, h - 0.04, d, m, 2), box([0, h - 0.02, 0], [w + 0.02, 0.04, d + 0.02], "metal"), cyl([0, h + 0.12, -d / 2 + 0.1], [0.04, 0.24, 0.04], "metal")],
    },
    washbasin: {
        size: [0.6, 0.85, 0.45],
        main: "ceramic",
        place: "wall",
        front: 0.7,
        build: (w, h, d, m) => [box([0, h - 0.08, 0], [w, 0.16, d], m), box([0, (h - 0.16) / 2, -d / 2 + 0.08], [0.16, h - 0.16, 0.14], m), box([0, h + 0.5, -d / 2 + 0.01], [w * 0.9, 0.6, 0.02], "glass")],
    },
    toilet: {
        size: [0.4, 0.8, 0.7],
        main: "ceramic",
        place: "wall",
        front: 0.6,
        build: (w, h, d, m) => [
            box([0, h - 0.2, -d / 2 + 0.09], [w, 0.4, 0.18], m),
            cyl([0, 0.2, 0.08], [w, 0.4, d * 0.65], m),
            box([0, 0.415, 0.08], [w + 0.02, 0.03, d * 0.66], m),
        ],
    },
    shower: {
        size: [0.9, 2.1, 0.9],
        main: "tile",
        place: "corner",
        front: 0.7,
        build: (w, h, d, m) => [box([0, 0.03, 0], [w, 0.06, d], m), box([w / 2 - 0.01, h / 2, 0], [0.02, h, d], "glass"), box([0, h / 2, d / 2 - 0.01], [w - 0.4, h, 0.02], "glass"), cyl([0, h - 0.15, -d / 2 + 0.15], [0.2, 0.03, 0.2], "metal")],
    },
    bathtub: {
        size: [1.7, 0.58, 0.75],
        main: "ceramic",
        place: "wall",
        front: 0.7,
        build: (w, h, d, m) => [
            box([0, 0.05, 0], [w, 0.1, d], m),
            box([0, h / 2, -d / 2 + 0.04], [w, h, 0.08], m),
            box([0, h / 2, d / 2 - 0.04], [w, h, 0.08], m),
            box([-w / 2 + 0.04, h / 2, 0], [0.08, h, d - 0.16], m),
            box([w / 2 - 0.04, h / 2, 0], [0.08, h, d - 0.16], m),
            box([0, h * 0.55, 0], [w - 0.16, 0.02, d - 0.16], "water"),
        ],
    },
    rug: { size: [2.0, 0.015, 1.4], main: "carpet", place: "floor", front: 0, build: (w, h, d, m) => [box([0, h / 2, 0], [w, h, d], m)] },
    plant: {
        size: [0.5, 1.2, 0.5],
        main: "grass",
        place: "corner",
        front: 0.2,
        build: (w, h, d, m) => [cyl([0, 0.17, 0], [w * 0.7, 0.34, d * 0.7], "brick"), cyl([0, 0.34 + (h - 0.34) * 0.5, 0], [w, h - 0.34, d], m)],
    },
    crate_stack: {
        size: [1.2, 1.2, 1.0],
        main: "wood",
        place: "corner",
        front: 0.5,
        build: (w, h, d, m) => [box([-w / 4, h / 4, 0], [w / 2 - 0.02, h / 2, d], m), box([w / 4, h / 4, 0], [w / 2 - 0.02, h / 2, d], m), box([-w / 8, (3 * h) / 4, 0], [w / 2 - 0.04, h / 2 - 0.02, d - 0.06], m)],
    },
    pallet: {
        size: [1.2, 0.9, 0.8],
        main: "wood",
        place: "floor",
        front: 0.5,
        build: (w, h, d, m) => [box([0, 0.07, 0], [w, 0.14, d], m), box([0, 0.14 + (h - 0.14) / 2, 0], [w - 0.1, h - 0.14, d - 0.1], "linen")],
    },
    barrel: { size: [0.6, 0.9, 0.6], main: "wood_dark", place: "corner", front: 0.3, build: (w, h, d, m) => [cyl([0, h / 2, 0], [w, h, d], m), cyl([0, h * 0.25, 0], [w + 0.02, 0.04, d + 0.02], "metal"), cyl([0, h * 0.75, 0], [w + 0.02, 0.04, d + 0.02], "metal")] },
    workbench: {
        size: [2.0, 0.9, 0.75],
        main: "wood",
        place: "wall",
        front: 1.0,
        build: (w, h, d, m) => [...table(w, h, d, m), box([0, 0.2, 0], [w - 0.2, 0.03, d - 0.2], m), box([0, h + 0.4, -d / 2 + 0.02], [w, 0.8, 0.03], "wood_dark")],
    },
    checkout: {
        size: [1.6, 1.0, 0.7],
        main: "wood_dark",
        place: "center",
        front: 1.0,
        build: (w, h, d, m) => [box([0, h / 2, 0], [w, h, d], m), box([0, h - 0.015, 0], [w + 0.04, 0.03, d + 0.04], "stone"), box([w / 4, h + 0.15, 0], [0.35, 0.3, 0.25], "steel_dark")],
    },
    reception: {
        size: [2.4, 1.1, 0.8],
        main: "wood",
        place: "center",
        front: 1.2,
        build: (w, h, d, m) => [box([0, h / 2, 0.1], [w, h, 0.12], m), box([0, 0.75, -0.1], [w, 0.04, d - 0.2], m), box([0, h - 0.015, 0.1], [w + 0.04, 0.03, 0.3], "stone")],
    },
    bench_indoor: { size: [1.6, 0.45, 0.4], main: "wood", place: "wall", front: 0.6, build: (w, h, d, m) => [box([0, h - 0.025, 0], [w, 0.05, d], m), ...legs(w, d, h - 0.05, 0.06, 0.04, "steel_dark")] },
    lamp_floor: {
        size: [0.4, 1.7, 0.4],
        main: "linen",
        place: "corner",
        front: 0.2,
        build: (w, h, d, m) => [cyl([0, 0.02, 0], [w * 0.7, 0.04, d * 0.7], "steel_dark"), cyl([0, h / 2, 0], [0.03, h - 0.3, 0.03], "steel_dark"), cyl([0, h - 0.15, 0], [w, 0.3, d], m)],
    },
    whiteboard: { size: [1.8, 1.9, 0.06], main: "ceramic", place: "wall", front: 1.2, build: (w, h, d, m) => [box([0, h - 0.6, 0], [w, 1.1, d], m), box([0, h - 1.17, 0.04], [w, 0.04, 0.08], "metal")] },
}
