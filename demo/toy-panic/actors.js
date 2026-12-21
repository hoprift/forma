import * as THREE from "three"
import { strideTargets } from "@kern/runtime"

// Model units are centimetres for toys. The child uses the same rig enlarged.
// Bake each rigid part into a single vertex-coloured mesh shared by all players.
const sphere = new THREE.SphereGeometry(1, 10, 7)
const bead = new THREE.SphereGeometry(1, 6, 4)
const cube = new THREE.BoxGeometry()
const pipe = new THREE.CylinderGeometry(1, 1, 1, 12)
const spike = new THREE.ConeGeometry(1, 1, 8)
const fabric = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 })
const plastic = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36 })
const ink = 0x291e34,
    ivory = 0xffefcf,
    red = 0xe63c49,
    yellow = 0xffc448,
    sky = 0x63dcf9
const skin = 0xffae83,
    hair = 0x522430,
    blue = 0x2545a6
const sides = [-1, 1]
const models = new Map(),
    mannequins = new Map()

function node(parent, name, x = 0, y = 0, z = 0) {
    const n = new THREE.Group()
    n.name = name
    n.position.set(x, y, z)
    parent.add(n)
    return n
}
function part(parent, shape, c, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(shape, fabric)
    m.userData.tint = c
    m.scale.set(w, h, d)
    m.position.set(x, y, z)
    m.rotation.set(rx, ry, rz)
    parent.add(m)
}
const ball = (p, ...args) => part(p, sphere, ...args)
const dot = (p, ...args) => part(p, bead, ...args)
const box = (p, ...args) => part(p, cube, ...args)
const drum = (p, ...args) => part(p, pipe, ...args)
function bake(root, material) {
    const positions = [],
        colors = [],
        normals = [],
        indices = []
    const v = new THREE.Vector3(),
        tint = new THREE.Color()
    root.updateWorldMatrix(true, true)
    const inverse = root.matrixWorld.clone().invert()
    root.traverse((m) => {
        if (!m.isMesh) return
        const mat = inverse.clone().multiply(m.matrixWorld)
        const nm = new THREE.Matrix3().getNormalMatrix(mat)
        const { position, normal, color } = m.geometry.attributes
        const base = positions.length / 3
        for (let i = 0; i < position.count; i++) {
            v.fromBufferAttribute(position, i).applyMatrix4(mat)
            positions.push(v.x, v.y, v.z)
            v.fromBufferAttribute(normal, i).applyNormalMatrix(nm)
            normals.push(v.x, v.y, v.z)
            if (color) tint.fromBufferAttribute(color, i)
            else tint.set(m.userData.tint)
            colors.push(tint.r, tint.g, tint.b)
        }
        for (const i of m.geometry.index.array) indices.push(i + base)
    })
    const g = new THREE.BufferGeometry()
    for (const [name, data] of Object.entries({ position: positions, color: colors, normal: normals }))
        g.setAttribute(name, new THREE.Float32BufferAttribute(data, 3))
    g.setIndex(indices)
    const mesh = new THREE.Mesh(g, material)
    mesh.castShadow = mesh.receiveShadow = true
    root.clear().add(mesh)
}
function face(p, x, y, z, r) {
    for (const s of sides) {
        ball(p, ink, x * s, y, z, r, r * 1.14, r * 0.66)
        dot(p, 0xffffff, x * s - r * 0.27, y + r * 0.4, z + 0.54 * r, r * 0.27, r * 0.29, r * 0.18)
    }
}
function bow(p, y, z, c) {
    for (const s of sides) ball(p, c, s * 1.65, y, z, 1.9, 1.44, 0.85, 0, 0, s * 0.22)
    ball(p, yellow, 0, y, z + 0.38, 1.05, 1.1, 0.95)
}
function plush(p, k, c) {
    const bunny = k === "bunny",
        monkey = k === "monkey",
        dino = k === "dino"
    const lining = monkey ? 0xffbf89 : bunny ? 0xf78ea0 : 0xffd49f
    ball(p, c, 0, 0, 0, 8.65, 7.58, 7.2)
    if (dino) {
        for (let i = 0; i < 5; i++) {
            const a = i * 0.47
            part(p, spike, yellow, 0, 7.55 * Math.cos(a), -7 * Math.sin(a), 1.58, 3.98, 1.55, -a)
        }
        ball(p, 0x83dca2, 0, -1.7, 6, 6.63, 3.52, 4)
        for (const s of sides) {
            dot(p, 0x205d60, s * 2.7, -0.35, 9.3, 0.68, 0.45, 0.5)
            part(p, spike, ivory, s * 3, -4.76, 7, 0.9, 2.4, 0.84, Math.PI)
        }
        face(p, 3.81, 2, 5.75, 1.5)
        return
    }
    for (const s of sides) {
        const x = (monkey ? 8 : bunny ? 3.5 : 6.12) * s,
            y = monkey ? 0.74 : bunny ? 8 : 5.09
        const h = bunny ? 5.53 : 3.34
        ball(p, c, x, y, 0, 3.23, h, 2.19, 0, 0, -s * 0.23)
        ball(p, lining, x, y, 1.34, 2.1, h * 0.72, 1.07, 0, 0, -s * 0.23)
        if (monkey) ball(p, lining, s * 2.5, 0.9, 4.52, 4.14, 4.69, 2.74)
        else dot(p, 0xf08874, s * 5.45, -1.37, 5.28, 1.4, 0.76, 0.58, 0, s * 0.64)
    }
    face(p, 3.62, 0.92, monkey ? 7 : 6.29, 1.42)
    ball(p, monkey ? lining : ivory, 0, -1.97, 6.15, 3.94, 2.97, 2.42)
    ball(p, bunny ? 0xce516d : ink, 0, -1.02, 8.34, 1.43, 1.01, 0.8)
    for (const s of sides) box(p, ink, 0.61 * s, -2.81, 8.45, 1.5, 0.22, 0.21, 0, 0, 0.4 * s)
    if (k === "teddy") {
        for (let i = 0; i < 5; i++) {
            const a = 0.39 + i * 0.24
            box(p, ivory, 0, 7.55 * Math.sin(a), 7.2 * Math.cos(a), 0.8, 0.29, 0.26, -a)
        }
    }
}
function child(p) {
    ball(p, skin, 0, -0.8, 0, 7.68, 7.34, 6.85)
    ball(p, hair, 0, 2.21, -0.85, 8.21, 6.6, 7.49)
    for (const s of sides) {
        ball(p, skin, s * 7.42, -1.57, 0, 1.73, 2.26, 1.47)
        ball(p, 0xe47565, s * 7.89, -1.45, 0.94, 0.87, 1.23, 0.49)
        ball(p, hair, s * 6.69, 1.71, 2.3, 1.21, 3.14, 1.84, 0, 0, 0.22 * s)
        ball(p, ivory, s * 3.1, -0.77, 5.51, 2.67, 2.91, 1.72)
        ball(p, 0x417273, s * 2.91, -0.77, 6.85, 1.66, 2, 0.87)
        ball(p, hair, s * 3.64, 2.28, 6.12, 1.98, 0.44, 0.53, 0, 0.31 * s, -0.2 * s)
        ball(p, 0xf57973, s * 4.68, -3.3, 4.82, 1.55, 0.98, 0.44, 0, s * 0.7)
        for (let i = 0; i < 3; i++) dot(p, 0xbd5041, s * (3.92 + i * 0.65), -3.18 + (i % 2) * 0.48, 5.87 - i * 0.51, 0.17, 0.17, 0.17)
    }
    face(p, 2.85, -0.69, 7.36, 1.27)
    ball(p, 0xf69571, 0, -2.62, 6.48, 0.93, 0.97, 0.86)
    ball(p, ink, 0, -4.71, 5.38, 3.38, 1.91, 0.73, -0.6)
    ball(p, 0xf15962, 0, -5.51, 5.43, 1.87, 0.66, 0.49, -0.6)
    for (let i = -2; i <= 2; i++) if (i !== 1) box(p, ivory, i * 1.03, -4.19 + i * i * 0.066, 6.18 - i * i * 0.11, 0.96, 0.96, 0.52, -0.55, i * 0.11)
    for (let i = -2; i <= 2; i++) ball(p, i % 2 ? 0x733035 : hair, i * 2.62, 5.22 - i * 0.35, 4.67 - i * i * 0.37, 2.11, 3.41, 2.05, 0.34, 0.2 * i, -0.65)
    ball(p, hair, 1.69, 7.83, -1, 1.34, 3.2, 1.14, 0, 0, -1)
}
function costume(p, k, c) {
    if (k === "robot") {
        box(p, c, 0, 0, 0, 16, 12, 11)
        box(p, 0x236182, 0, 0, 5.5, 14, 9, 1.5)
        box(p, ink, 0, 0, 6.18, 13, 8, 1)
        for (const s of sides) {
            drum(p, yellow, s * 8, 0, 0, 2.77, 2, 2.77, 0, 0, Math.PI / 2)
            box(p, sky, s * 3, 1, 6.75, 2, 3.8, 0.4)
            box(p, red, s * 4.8, -1.7, 6.75, 1.56, 0.59, 0.4)
        }
        box(p, sky, 0, -1.83, 6.74, 3.4, 0.51, 0.4)
        drum(p, ink, 0, 7, 0, 0.53, 3, 0.53)
        ball(p, red, 0, 9, 0, 1.56, 1.56, 1.56)
    } else if (k === "soldier") {
        ball(p, 0x9d6943, 0, 0, 0, 7.44, 7.32, 6.78)
        face(p, 3, -0.25, 6.13, 1.34)
        box(p, ink, 0, -3.24, 6.18, 3, 0.51, 0.54, 0, 0, 0.18)
        drum(p, 0x27463b, 0, 2.51, 0.54, 8.84, 1.34, 8.84)
        ball(p, c, 0, 3.48, 0, 8.26, 5.26, 8.19)
        box(p, yellow, 0, 4.32, 8.09, 2.4, 2.4, 0.39, 0, 0, 0.785)
    } else {
        ball(p, ivory, 0, 0, 0, 8, 7.55, 7)
        for (const s of sides) {
            for (let j = 0; j < 3; j++) ball(p, j === 1 ? 0xff8046 : red, s * (7 + (j % 2)), j * 3 - 2, -0.25, 3, 3.14, 3.41)
            ball(p, sky, s * 3, 0.91, 6, 2.15, 3.22, 0.81)
        }
        face(p, 3, 1.28, 6.73, 1.18)
        ball(p, red, 0, -2.61, 6.59, 3.91, 2.21, 0.56)
        ball(p, ivory, 0, -2.26, 7, 3, 1.52, 0.41)
        ball(p, red, 0, -0.81, 7.93, 2.68, 2.37, 2.31)
        part(p, spike, blue, -2.48, 8.53, 0, 3.45, 7, 3.45, 0, 0, 0.36)
        ball(p, yellow, -3.84, 11.76, 0, 1.64, 1.64, 1.64)
    }
}
function vehicle(p, c) {
    box(p, c, 0, 8, 0, 19, 8, 30)
    box(p, ivory, 0, 9, 0, 4, 8.24, 30.5)
    box(p, 0x284278, 0, 16, -2, 16, 9, 16)
    box(p, sky, 0, 16, 6.18, 15, 7, 0.6)
    box(p, c, 0, 21, -2, 18, 2, 18)
    box(p, ivory, 0, 22, -2, 4, 1.24, 18.16)
    box(p, ink, 0, 6, 15.2, 17, 3, 2)
    face(p, 4, 16, 6.59, 1.88)
    box(p, c, 0, 15, -14, 22, 1.42, 5)
    for (const s of sides) {
        box(p, ink, s * 6, 12, -13, 1, 5, 1)
        drum(p, yellow, s * 6, 10, 15, 1.9, 1, 1.9, Math.PI / 2)
        box(p, red, s * 6, 9, -15, 4, 3, 1)
    }
}
// Toy-local metres: +Z points towards the child's eyes. Both wrists use
// exactly the same anatomical pose for the first- and third-person view.
const facingChild = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)
const toyScale = {
    teddy: 0.01054,
    robot: 0.00983,
    monkey: 0.01081,
    bunny: 0.00904,
    dino: 0.01014,
    clown: 0.00903,
    soldier: 0.0104,
}
export function gripPose(kind = "teddy", tear = 0) {
    const t = THREE.MathUtils.clamp(tear, 0, 1)
    if (kind === "car") return { width: 0.148 + 0.087 * t, height: 0.104, depth: 0.087 }
    const unit = toyScale[kind] ?? toyScale.teddy
    // Follow the centre of each arm as the shoulders and sleeves spread.
    const arc = 0.36 + 1.23 * t
    const radius = 4.73 * (1 + 0.69 * t)
    return {
        width: (5.58 + 3.1 * t + radius * Math.sin(arc) + 2.36) * unit + 0.032,
        height: (14 - radius * Math.cos(arc)) * unit + 0.011 - 0.015 * t,
        depth: 0.078,
    }
}
const fingerLengths = [4.12, 4.52, 4.19, 3.54]
export function createHand(side, sleeve = true) {
    const wrist = new THREE.Group(),
        hand = node(wrist, "palm")
    wrist.userData.side = side
    // The wrist stays fixed while the thumb opposes the four fingers.
    ball(hand, skin, 0, 0, -3.3, 2.52, 5.36, 5.72)
    ball(hand, skin, -side * 0.71, 1.56, -3.67, 2.53, 3.31, 4.01)
    ball(hand, skin, 0, 0, 0.4, 2.96, 3.84, 3.09)
    if (sleeve) {
        const arm = node(hand, "sleeve", 0, 0, 1.55)
        arm.rotation.set(0.72, side * 0.55, 0)
        drum(arm, blue, 0, 0, 23, 4.76, 46, 4.76, Math.PI / 2)
        drum(arm, sky, 0, 0, 1.65, 4.96, 2.38, 4.96, Math.PI / 2)
        drum(arm, blue, 0, 0, 1.28, 5.01, 0.36, 5.01, Math.PI / 2)
    }
    bake(hand, fabric)
    for (let i = 0; i < 4; i++) {
        const r = 1.27 - i * 0.051
        const len = fingerLengths[i]
        const joint = node(hand, "finger" + i, 0.1 * side, 3.45 - i * 2.35, -7.12 + Math.abs(i - 1) * 0.39)
        ball(joint, skin, 0, 0, -len * 0.44, r, r, len * 0.76)
        bake(joint, fabric)
        const middle = node(joint, "middle", 0, 0, -len)
        ball(middle, skin, 0, 0, -len * 0.35, r * 0.95, r * 0.93, len * 0.61)
        bake(middle, fabric)
        const tip = node(middle, "tip", 0, 0, -len * 0.68)
        ball(tip, skin, 0, 0, -len * 0.3, r * 0.94, r * 0.91, len * 0.56)
        bake(tip, fabric)
    }
    const thumb = node(hand, "thumb", -side * 1.25, 2.1, -1.62)
    ball(thumb, skin, -side * 1.77, 0, 0, 3.64, 1.87, 1.91)
    bake(thumb, fabric)
    const tip = node(thumb, "tip", -side * 4.21, 0, 0)
    ball(tip, skin, -side * 1.37, 0, 0, 2.84, 1.58, 1.55)
    bake(tip, fabric)
    wrist.scale.setScalar(0.01)
    gripHand(wrist, 0)
    return wrist
}
export function gripHand(wrist, amount, kind = "teddy", tear = 0) {
    const g = THREE.MathUtils.clamp(amount, 0, 1)
    const s = wrist.userData.side
    const [, f0, f1, f2, f3, thumb] = wrist.children[0].children
    const wide = kind === "car"
    const squeeze = THREE.MathUtils.clamp(tear, 0, 1) * g
    const tighten = wide ? 0 : squeeze
    for (const [i, f] of [f0, f1, f2, f3].entries()) {
        const middle = f.children[1],
            tip = middle.children[1]
        const slack = Math.abs(i - 1.1)
        f.rotation.set((1.44 - i) * (0.108 - 0.07 * g - 0.119 * tighten), s * (0.057 + g * ((wide ? 0.135 : 0.26) + 0.071 * slack)), 0)
        middle.rotation.y = s * (0.11 + g * (wide ? 0.44 : 0.74) + 0.24 * tighten)
        tip.rotation.y = s * (0.073 + g * (0.58 + i * 0.044) + 0.64 * tighten)
    }
    thumb.rotation.set(0, -s * (0.79 - 0.58 * g + 0.18 * tighten), -s * (0.83 - 0.77 * g - 0.11 * tighten))
    thumb.children[1].rotation.set(0, -s * (0.29 + g * (wide ? 0.16 : 0.36) + 0.46 * tighten), s * 0.12)
}
const palette = {
    kid: blue,
    teddy: 0xc57138,
    bunny: 0xffe6dc,
    monkey: 0x854433,
    robot: 0x36b0d1,
    dino: 0x30ab82,
    soldier: 0x549055,
    clown: 0xb961e8,
    car: 0xf43842,
}
function rig(k) {
    const g = new THREE.Group()
    g.name = k
    const c = palette[k],
        kid = k === "kid",
        car = k === "car",
        hard = car || k === "robot"
    const pivot = node(g, "pivot"),
        body = node(pivot, "body"),
        head = node(pivot, "head", 0, 22, 0)
    if (car) vehicle(body, c)
    else {
        if (kid) child(head)
        else if (["soldier", "robot", "clown"].includes(k)) costume(head, k, c)
        else plush(head, k, c)
        if (k === "robot") {
            box(body, c, 0, 11, 0, 12, 10, 8)
            for (let i = 0; i < 3; i++) box(body, [yellow, red, ivory][i], i * 3 - 3, 11, 4.2, 2.1, 3, 1)
        } else {
            ball(body, c, 0, 11.36, 0, kid ? 5.27 : 6.11, kid ? 6.48 : 6.68, 4.98)
            if (kid) {
                drum(body, sky, 0, 6.9, 0, 5.18, 1.5, 4.77)
                for (let i = 0; i < 3; i++) ball(body, yellow, 0, 9 + i * 2, 4.8, 0.52, 0.52, 0.42)
                for (const s of sides) box(body, sky, 3 * s, 11.75, 4.16, 1.7, 1.7, 0.45, 0, 0.41 * s, 0.785)
            } else if (k === "soldier") {
                box(body, ink, 0, 9, 0, 11.8, 2, 10)
                box(body, yellow, 0, 9, 5, 2.9, 2.55, 0.62)
            } else {
                ball(body, ivory, 0, 10.64, 2.71, 4.26, 4.94, 2.54)
                bow(body, 14.23, 5.34, k === "bunny" ? blue : red)
            }
            if (k === "monkey" || k === "dino") ball(body, c, 0, 8, -7, 2.36, 2.27, 6.66, 0.35)
            else ball(body, c, 0, 8, -4.76, 2, 2, 2)
        }
        bake(head, hard ? plastic : fabric)
    }
    bake(body, hard ? plastic : fabric)
    for (let i = 0; i < 4; i++) {
        const s = i % 2 ? 1 : -1,
            arm = i < 2
        const limb = node(pivot, "limb" + i, s * (car ? 10 : arm ? 5.58 : 3.34), car ? 5 : arm ? 14 : 7, car ? (arm ? 9 : -9) : 0)
        if (car) {
            for (const [color, r, x] of [
                [ink, 5, 0],
                [ivory, 3, 2.14],
                [yellow, 1.8, 2.52],
            ])
                drum(limb, color, x * s, 0, 0, r, x ? 1 : 4.19, r, 0, 0, Math.PI / 2)
        } else if (kid && arm) {
            ball(limb, c, 0, -2.86, 0, 1.56, 4.36, 1.56)
            drum(limb, sky, 0, -6.45, 0, 1.14, 0.91, 1.14)
            drum(limb, blue, 0, -6.56, 0, 1.15, 0.12, 1.15)
            bake(limb, fabric)
            const wrist = node(limb, "wrist", 0, -7)
            wrist.add(createHand(-s, false))
            continue
        } else {
            const r = arm ? 2.36 : 2.79
            if (hard) drum(limb, ink, 0, -2, 0, 1.52, 7, 1.52)
            else ball(limb, c, 0, -2.39, 0, r, 4.64, r)
            ball(limb, kid ? sky : hard ? yellow : c, 0, -4.73, arm ? 0.26 : 1, r, 2.27, arm ? r : 3.7)
            if (!kid && !hard) {
                ball(limb, ivory, 0, -4.81, arm ? 2.09 : 4.11, 1.58, 1.53, 0.61)
            }
        }
        bake(limb, hard ? plastic : fabric)
    }
    pose(g, {})
    const bounds = new THREE.Box3().setFromObject(g, true)
    g.scale.setScalar((kid ? 1.85 : car ? 0.229 : 0.32) / (bounds.max.y - bounds.min.y))
    g.userData.depth = 0
    g.userData.rest = -bounds.min.y
    pose(g, { dead: true })
    g.userData.depth = -new THREE.Box3().setFromObject(g, true).min.y / g.scale.y
    g.userData.metresPerUnit = g.scale.y
    return g
}
export function createActor(kind = "teddy") {
    if (!Object.hasOwn(palette, kind)) kind = "teddy"
    if (!models.has(kind)) models.set(kind, rig(kind))
    const g = models.get(kind).clone()
    delete g.userData.motion
    pose(g, {})
    return g
}
// Phase is measured in steps, with contacts at integer boundaries. Integrating
// distance avoids wheel drift and phase jumps when a player changes speed.
export function pose(
    g,
    {
        time = 0,
        dt,
        speed = 0,
        dead = false,
        held = false,
        grab = false,
        shake = false,
        tear = 0,
        pullApart = 0,
        holdingKind = "teddy",
        motion = "idle",
        motionTime = 0,
        lowClearance = false,
        sprinting = false,
        vx = 0,
        vy = 0,
        vz = 0,
    } = {}
) {
    const p = g.children[0],
        [body, h, ...limbs] = p.children
    const kid = g.name === "kid",
        car = g.name === "car",
        state = g.userData
    const elapsed = THREE.MathUtils.clamp(dt ?? time - (state.lastTime ?? time), 0, 0.1)
    state.lastTime = time
    const down = dead && !held,
        limp = down || held
    const tension = held ? THREE.MathUtils.clamp(tear, 0, 1) : 0
    body.rotation.set(0, 0, 0)
    body.position.set(0, 0, 0)
    h.position.set(0, 22, 0)
    for (const arm of [limbs[0], limbs[1]]) {
        arm.position.y = car ? 5 : 14
        arm.position.z = car ? 9 : 0
    }
    const stunt = !limp && !kid && stunts.has(motion)
    const velocity = limp || (stunt && !car) ? 0 : Math.max(0, speed)
    const last = state.motion
    state.motion = motion
    // Keep fast spins smooth between server snapshots. Extrapolate at most
    // one 20 Hz snapshot, and never rewind when the next packet arrives.
    if (stunt) {
        const age = last === motion ? state.stuntAge + elapsed : motionTime
        state.stuntAge = THREE.MathUtils.clamp(age, motionTime, motionTime + 0.05)
        motionTime = state.stuntAge
    } else state.stuntAge = 0
    if (!limp && !kid && !stunt && stunts.has(last)) state.landing = time
    if (limp || stunt) state.landing = undefined
    const landed = (time - (state.landing ?? -1)) / 0.17
    const squash = landed >= 0 && landed < 1 ? 0.13 * Math.sin(Math.PI * landed) ** 2 : 0
    p.position.set(0, 0, 0)
    p.scale.set(1 + squash * 0.56, 1 - squash, 1 + squash * 0.56)
    // Body yaw follows the look direction. Project displacement on the
    // ground to turn feet independently for strafing and backing away.
    const dx = g.position.x - (state.previousX ?? g.position.x)
    const dz = g.position.z - (state.previousZ ?? g.position.z)
    state.previousX = g.position.x
    state.previousZ = g.position.z
    const distance = Math.hypot(dx, dz)
    if (velocity && distance > 0.00001 && distance < 0.75) {
        const angle = Math.atan2(dx, dz) - g.rotation.y
        const follow = state.forward === undefined ? 1 : 1 - Math.exp(-elapsed * 18)
        state.forward = THREE.MathUtils.lerp(state.forward ?? 1, Math.cos(angle), follow)
        state.side = THREE.MathUtils.lerp(state.side ?? 0, Math.sin(angle), follow)
    } else if (!velocity) {
        state.forward = state.side = undefined
    }
    const forward = state.forward ?? 1,
        lateral = state.side ?? 0
    const run = Math.min(velocity / (kid ? 2.4 : 1.26), 1)
    const sprint = sprinting && !stunt ? (kid ? (grab ? 0 : 0.58) : 1) * run : 0
    const stride = (kid ? 0.3 + 0.64 * run : 0.07 + 0.185 * run + 0.084 * sprint) * Math.max(0.00001, Math.min(velocity / (kid ? 0.5 : 0.23), 1))
    state.steps = (state.steps ?? 0) + (velocity * elapsed) / stride
    const phase = state.steps % 2
    const swing = Math.cos(Math.PI * phase)
    const jitter = shake ? Math.sin(25 * time) : 0
    const sway = held ? (1 - tension) * Math.sin(3.2 * time) : 0
    p.position.y = down && !car ? state.depth : limp ? 0 : state.rest || 0
    p.rotation.set(down && !car ? -Math.PI / 2 : 0.12 * sway, 0, jitter * 0.16)
    body.scale.set(1 + (car ? 0.71 : 0.41) * tension, 1 - 0.075 * tension, 1 - 0.06 * tension)
    if (car) {
        state.roll = ((state.roll ?? 0) + (forward * velocity * elapsed) / (5 * g.scale.x)) % (2 * Math.PI)
        for (const [i, l] of limbs.entries()) {
            l.position.x = (i % 2 ? 1 : -1) * (10 + 8.6 * tension)
            l.rotation.y = 0
            l.rotation.x = down || (stunt && motion === "slide") ? 0 : state.roll
        }
        body.rotation.x = 0.095 * sprint
        body.position.y = 1.21 * sprint
        if (motion === "slide" && stunt) return slidePose(g, motionTime, lowClearance, grab)
        if (stunt) animateStunt(g, motion, motionTime, vx, vy, vz, grab)
        return
    }
    h.rotation.set(
        limp ? -0.21 : 0.028 * Math.sin(time * 2.7) + run * 0.065,
        limp ? 0 : 0.057 * Math.sin(time * 1.34) * (1 - run),
        limp ? 0.18 * (1 - tension) : swing * run * 0.03
    )
    const lift = run * (kid ? 0.47 : 0.84) * Math.sin(Math.PI * phase) ** 2
    p.position.y += lift
    if (sprint) {
        body.rotation.set(0.31 * sprint * forward, swing * 0.22 * sprint, -0.25 * sprint * lateral)
        body.position.set(-1.9 * sprint * lateral, 0.41 * sprint, -2.14 * sprint * forward)
        h.position.set(3.9 * sprint * lateral, 22 - 0.86 * sprint, 4.14 * sprint * forward)
        h.rotation.z -= 0.18 * sprint * lateral
        h.rotation.x += 0.12 * sprint * forward
    }
    // Keep feet level during stance. Feet travel backwards at ground speed
    // there, then arc forward during recovery. The airborne interval grows
    // for the short-legged plush toys when sprinting.
    const span = Math.min(stride / g.scale.x, kid ? 9.1 : 8.6)
    const contact = (span * g.scale.x) / stride
    for (const [i, l] of limbs.entries()) {
        const s = i % 2 ? 1 : -1,
            arm = i < 2
        l.position.x = s * (arm ? 5.58 + 3.1 * tension : 3.34)
        l.rotation.z = s * (down ? (arm ? 1.17 : 0.37) : held ? (arm ? 0.36 + 1.23 * tension : 0.18) + 0.08 * sway : arm ? (grab ? -0.06 : 0.42) : 0.05)
        if (arm) {
            l.rotation.x = limp
                ? held
                    ? (0.19 * sway + jitter * 0.5) * (1 - tension)
                    : 0
                : grab
                  ? -1.4 + jitter * 0.46
                  : -s * swing * run * forward * (kid ? 0.52 : 0.7)
            if (sprint) {
                l.position.z = sprint * (2.15 * forward - s * 1.04 * swing)
                if (!grab) l.rotation.x -= sprint * (0.25 + 0.64 * swing * s * forward)
            }
            l.scale.y = 1 + 0.69 * tension
            if (kid) {
                const wrist = l.children[1],
                    hand = wrist.children[0]
                // Cancel sleeve stretch before orienting the fingers. Hand
                // dimensions in metres are identical in both camera views.
                hand.scale.setScalar(0.01 / (g.userData.metresPerUnit ?? 0.058))
                wrist.rotation.set(0, 0, 0)
                if (grab) {
                    const pull = pullApart > 0 ? 1 : tear
                    const target = gripPose(holdingKind, pull)
                    const dx = ((target.width + 0.29 * pullApart) * s) / g.scale.x - l.position.x
                    const dy = (0.7 + target.height + 0.06 * pullApart) / g.scale.y - p.position.y - l.position.y
                    const dz = (0.596 - target.depth - 0.11 * pullApart) / g.scale.z
                    const length = Math.hypot(dx, dy, dz)
                    l.rotation.set(Math.atan2(-dz, -dy), 0, Math.asin(dx / length))
                    l.scale.y = length / 7
                    hand.quaternion.copy(l.quaternion).invert().multiply(facingChild)
                    hand.rotateY(-s * 0.45 * pullApart)
                    gripHand(hand, 1 - 0.42 * pullApart, holdingKind, pull)
                } else {
                    hand.quaternion.copy(facingChild)
                    hand.rotateX(-Math.PI / 2)
                    gripHand(hand, 0.16)
                }
                wrist.scale.y = 1 / l.scale.y
            }
            continue
        }
        l.scale.y = 1
        const u = (phase + (i === 2 ? 0 : 1)) % 2
        // Map the rig's variable support time onto Kern's two half-cycles.
        const gait = u < contact ? u / (2 * contact) : 0.5 + (u - contact) / (2 * (2 - contact))
        const [, height, reach] = strideTargets(gait, 2, 1, 0, 0.5)[0]
        const rise = (2 * height) ** 2
        const travel = limp || !velocity ? 0 : span * reach
        const turn = 0.86 * lateral * run * (forward < 0 ? -1 : 1)
        l.rotation.y = turn
        l.position.x = s * 3.34 * Math.cos(turn) + travel * lateral
        l.position.z = -s * 3.34 * Math.sin(turn) + travel * forward
        l.position.y = 7 - lift + run * rise * (kid ? 1.58 : 2.06 + 1.23 * sprint)
        l.rotation.x = held ? 0.22 * sway + jitter * 0.39 : run * rise * (0.38 + 0.52 * sprint)
    }
    if (motion === "slide" && stunt) return slidePose(g, motionTime, lowClearance, grab)
    if (stunt) animateStunt(g, motion, motionTime, vx, vy, vz, grab)
}

// Project vertices onto Y only for the joints making contact. This keeps
// the palm, heel and different tail shapes on the floor without a physics rig.
function extentY(joint, sign = -1) {
    joint.updateMatrix()
    const m = joint.matrix.elements,
        pos = joint.children[0].geometry.attributes.position.array
    let extent = -Infinity
    for (let i = 0; i < pos.length; i += 3) extent = Math.max(extent, sign * (pos[i] * m[1] + pos[i + 1] * m[5] + pos[i + 2] * m[9]))
    return extent
}
function slidePose(g, t, low, grab) {
    const p = g.children[0],
        [body, head, brace, reach, heel, knee] = p.children
    const { smoothstep, lerp } = THREE.MathUtils
    const enter = smoothstep(t, 0, 0.13),
        exit = low ? 0 : smoothstep(t, 0.46, 0.62)
    const slide = low ? 1 : enter * (1 - exit)
    const drift = Math.sin(t * 7)
    p.position.set(0, 0, 0)
    p.rotation.y = 0.08 + 0.16 * slide
    if (g.name === "car") {
        // Countersteer while the rear breaks away.
        p.rotation.y += 0.51 * slide
        body.rotation.z = -0.106 * slide
        body.position.y = 1.1 * slide
        for (const wheel of [brace, reach]) wheel.rotation.y = -0.59 * slide
        if (low) p.scale.y = 0.89
        return
    }
    const lean = slide * (low ? 0.87 : 0.49 + 0.043 * drift)
    body.rotation.set(-lean, -0.2 * slide, -0.125 * slide)
    body.position.z = 11 * Math.sin(lean)
    body.position.y = lerp(0, extentY(body), slide)
    const torsoY = body.position.y + 11 * Math.cos(lean)
    head.position.set(0.9 * slide, torsoY + 10.9 * Math.cos(lean), -10.3 * Math.sin(lean))
    head.rotation.set(0.025 - 0.1 * slide, -0.11 * slide, -0.12 * slide)
    // One arm trails on the floor, the other points along the slide.
    if (!grab) {
        brace.rotation.set(0.79 * slide, 0, -0.42 - 0.15 * slide)
        brace.scale.y = 1 + 0.17 * slide
        brace.position.set(-5.3, lerp(14, extentY(brace), slide), -2.95 * slide)
        reach.rotation.set(-1.35 * slide, 0, 0.42 + 0.14 * slide)
        reach.position.set(5.5, lerp(14, torsoY + 2.36, slide), 0.7 * slide)
    }
    heel.rotation.set(-1.38 * slide, 0, -0.11)
    heel.scale.y = 1 + 0.32 * slide
    heel.position.set(-3.24, extentY(heel), 4.4 * slide)
    knee.rotation.set(-0.84 * slide, 0.2 * slide, 0.29 * slide)
    knee.position.set(3.34, extentY(knee) + 1.3 * slide, 2.77 * slide)
    // Leave room for tall ears without affecting the foot contact.
    p.scale.y = Math.min(1, (low ? 0.227 : 0.299) / (g.userData.metresPerUnit * (head.position.y + extentY(head, 1))))
}
// All rotations happen around the toy centre. The network owns the root
// translation, so the camera and hitbox remain stable through flips.
const stunts = new Set(["jump", "double", "fall", "wall", "wallrun", "mantle", "slide"])
function animateStunt(g, motion, age, vx, vy, vz, grab) {
    const p = g.children[0],
        [, head, ...limbs] = p.children
    const car = g.name === "car"

    const { clamp, smoothstep } = THREE.MathUtils
    const lateral = vx * Math.cos(g.rotation.y) - vz * Math.sin(g.rotation.y)
    const side = clamp(lateral / 2, -1, 1)
    const rise = clamp(vy / 5, 0, 1)
    const drop = clamp(-vy / 6, 0, 1)
    const arc = smoothstep(age, 0, 0.38)
    const pulse = Math.sin(Math.PI * arc)
    let pitch = 0,
        roll = 0,
        twist = 0,
        spread = 0,
        reach = 0,
        kick = 0,
        split = 0,
        nod = 0
    switch (motion) {
        case "jump": {
            const lift = 0.48 + 0.52 * smoothstep(age, 0, 0.11)
            pitch = -0.16 * rise
            roll = -0.13 * side
            spread = lift * 1.74
            reach = -0.39
            kick = -0.23
            split = lift * 0.79
            nod = -0.13
            break
        }
        case "double":
            pitch = Math.PI * 2 * arc
            roll = -side * 0.19 * pulse
            spread = 1.6 - 1.08 * pulse
            reach = -0.41 - 1.03 * pulse
            kick = -0.25 - 1.38 * pulse
            split = 0.49 * (1 - pulse)
            nod = 0.35 * pulse
            break
        case "fall":
            pitch = 0.09 + 0.16 * drop
            roll = -0.14 * side
            spread = 1.68 + 0.54 * drop + 0.076 * Math.sin(age * 12)
            reach = 0.16
            kick = 0.19 + 0.36 * drop
            split = 0.3 * Math.cos(age * 7)
            nod = 0.08 * drop
            break
        case "wallrun": {
            // Two alternating pushes up the wall, then release for the vault.
            const t = clamp(age / 0.4, 0, 1)
            const contact = smoothstep(t, 0, 0.16) * (1 - smoothstep(t, 0.84, 1))
            const step = Math.sin(t * Math.PI * 2) * contact
            pitch = car ? -Math.PI * 0.48 * contact : -0.44 * contact
            roll = 0.13 * step
            twist = -0.21 * step
            spread = 1.52 - 1.29 * contact
            reach = -0.52 - 1.18 * contact
            kick = -0.31 - 0.54 * contact
            split = 0.78 * step
            nod = 0.18 * contact
            break
        }
        case "wall": {
            const direction = Math.abs(side) > 0.1 ? Math.sign(side) : 1
            roll = -direction * 0.91 * pulse
            twist = direction * 0.66 * pulse
            pitch = -0.26 * pulse
            spread = 1.7 + 0.35 * pulse
            reach = -0.53
            kick = -0.37
            split = direction * (0.34 + 0.87 * pulse)
            nod = -0.18
            break
        }
        case "mantle": {
            const pull = smoothstep(age, 0, 0.23)
            pitch = 0.63 * Math.sin(Math.PI * pull)
            reach = -2.64 + 2.35 * pull
            spread = 0.18
            kick = -0.27
            split = 1.06 * Math.sin(Math.PI * pull)
            nod = -0.32
            break
        }
    }
    p.rotation.set(pitch, twist, roll)
    const centre = car ? 10 : 14
    p.position.set(0, -centre, 0).applyQuaternion(p.quaternion)
    p.position.y += centre
    if (car) return
    head.rotation.set(nod, 0, -roll * 0.21)
    for (const [i, l] of limbs.entries()) {
        const s = i % 2 ? 1 : -1
        if (i < 2) {
            if (!grab) l.rotation.set(reach - (motion === "wallrun" ? s * split : 0), 0, s * spread)
        } else {
            l.rotation.set(kick + s * split, 0, s * 0.21)
        }
    }
}
// Direct children are centre-pivoted meshes. Like actors the root sits at
// floor level and faces +Z. Positions and vertex coordinates are in metres.
// Loose parts are modelled in centimetres and kept inside the intact toy
// until the caller scatters the direct mesh children of createScraps().
function looseParts(group, kind) {
    const machine = kind === "robot" || kind === "car"
    const metal = 0x9caec6
    function add(label, make, material = plastic) {
        const part = new THREE.Group()
        make(part)
        bake(part, material)
        const mesh = part.children[0]
        mesh.geometry.scale(0.01, 0.01, 0.01)
        mesh.geometry.center()
        mesh.name = "detail" + label
        const n = group.children.length
        mesh.position.set(0.019 * Math.cos(n * 2.39), 0.112 + (n % 5) * 0.016, 0.013 * Math.sin(n * 2.39))
        group.add(mesh)
    }
    for (const i of [0, 1, 2, 3]) {
        if (machine) {
            add("Screw" + i, (p) => {
                drum(p, metal, 0, 0, 0, 0.49, 2.77, 0.49)
                drum(p, ink, 0, 1.3, 0, 0.97, 0.68, 0.97)
                box(p, metal, 0, 1.67, 0, 1.44, 0.09, 0.24)
                box(p, metal, 0, 1.67, 0, 0.24, 0.1, 1.44)
            })
        } else {
            add(
                "Stuffing" + i,
                (p) => {
                    ball(p, ivory, 0, 0, 0, 1.42, 1.28, 1.19)
                    dot(p, 0xfffcf4, 0.96, 0.62, 0, 1, 1.19, 1)
                    dot(p, 0xfffcf4, -0.92, 0.1, -0.28, 1.24, 0.74, 0.96)
                    dot(p, 0xfffcf4, 0.14, -0.65, 0.42, 0.79, 0.87, 0.79)
                },
                fabric
            )
        }
    }
    for (const i of [0, 1]) {
        if (machine) {
            add("Spring" + i, (p) => {
                const points = []
                for (let j = 0; j <= 32; j++) points.push(new THREE.Vector3(Math.cos(j * 0.785), j * 0.119, Math.sin(j * 0.785)))
                const spring = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, 0.18, 5, false)
                part(p, spring, metal, 0, 0, 0, 1, 1, 1)
            })
        } else {
            add("Button" + i, (p) => {
                drum(p, ink, 0, 0, 0, 1.57, 0.62, 1.57)
                drum(p, i ? red : palette[kind], 0, 0.23, 0, 1.28, 0.42, 1.28)
                for (const s of sides) for (const d of sides) drum(p, ink, 0.5 * s, 0.46, 0.5 * d, 0.205, 0.15, 0.205)
                for (const s of sides) box(p, ivory, 0, 0.58, 0, 1.56, 0.15, 0.16, 0, s * 0.785)
            })
            add(
                "Thread" + i,
                (p) => {
                    for (let j = 0; j < 7; j++) box(p, i ? red : ivory, 0.32 * Math.sin(j), j * 0.62, 0, 0.22, 0.85, 0.23, 0, 0, -0.52 * Math.cos(j))
                },
                fabric
            )
        }
    }
    if (kind === "robot")
        add("Antenna", (p) => {
            drum(p, metal, 0, 0, 0, 0.4, 3.8, 0.4)
            ball(p, red, 0, 2, 0, 1.28, 1.28, 1.28)
        })
    if (kind === "car")
        for (const i of [0, 1])
            add("Hub" + i, (p) => {
                drum(p, ink, 0, 0, 0, 1.98, 0.83, 1.98)
                drum(p, yellow, 0, 0.48, 0, 1.58, 0.42, 1.58)
                drum(p, metal, 0, 0.81, 0, 0.62, 0.47, 0.62)
            })
    if (kind === "clown") add("Pompon", (p) => ball(p, red, 0, 0, 0, 2, 2, 2), fabric)
    if (kind === "soldier") add("Badge", (p) => box(p, yellow, 0, 0, 0, 2.5, 2.5, 0.51, 0, 0, 0.785))
    if (kind === "dino") add("Spike", (p) => part(p, spike, yellow, 0, 0, 0, 1.6, 4, 1.6), fabric)
    if (["teddy", "bunny", "monkey"].includes(kind)) add("Bow", (p) => bow(p, 0, 0, kind === "bunny" ? blue : red), fabric)
}
const scraps = new Map()
export function createScraps(kind = "teddy", stretched = false) {
    if (!Object.hasOwn(palette, kind)) kind = "teddy"
    const cacheKey = stretched ? kind + "-stretched" : kind
    if (!scraps.has(cacheKey)) {
        const actor = createActor(kind),
            group = new THREE.Group()
        if (stretched) pose(actor, { held: true, tear: 1 })
        actor.updateMatrixWorld(true)
        for (const joint of actor.children[0].children) {
            const original = joint.children[0]
            if (!original) continue
            const geometry = original.geometry.clone().applyMatrix4(original.matrixWorld)
            geometry.computeBoundingBox()
            const mesh = new THREE.Mesh(geometry, original.material)
            geometry.boundingBox.getCenter(mesh.position)
            geometry.center()
            mesh.name = joint.name
            mesh.castShadow = mesh.receiveShadow = true
            group.add(mesh)
        }
        if (kind !== "kid") looseParts(group, kind)
        scraps.set(cacheKey, group)
    }
    return scraps.get(cacheKey).clone()
}
export function createDecoy(kind = "teddy", dead = true) {
    const key = kind + dead
    if (!mannequins.has(key)) {
        const g = createActor(kind)
        pose(g, { dead })
        bake(g, g.children[0].children[0].children[0].material)
        mannequins.set(key, g)
    }
    return mannequins.get(key).clone()
}

