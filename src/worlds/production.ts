import { z } from "zod"
import {
    navArea,
    bodySettings,
    streamingSettings,
    audioSettings,
    vec3,
    sid,
    material,
    matName,
    DEFAULT_MATERIALS,
    block,
    marker,
    prop,
    worldLight,
    nextId,
    usedIds,
    parseWorld,
    sideLine,
    type RoomFunction,
    type World,
    type Vec3,
} from "./schema"
import { architecture } from "./architecture"
import { prng, furnish } from "./generate"
import { elementBounds, navGraph } from "./analyze"
import { placeLinked, checkGraph } from "./prefabs"
import type { Options } from "./navigation"

const seed = z.number().int().default(1),
    position = vec3.default([0, 0, 0]),
    amount = z.number().min(0).max(1)
export const production = z.discriminatedUnion("op", [
    z.object({
        op: z.literal("venue"),
        position,
        seed,
        use: z.enum(["studio", "cafe", "inn", "academy"]),
        width: z.number().min(14).max(48).default(18),
        depth: z.number().min(10).max(40).default(12),
        floors: z.number().int().min(1).max(6).default(2),
        interiors: z.boolean().default(true),
    }),
    z.object({
        op: z.literal("remodel"),
        id: sid,
        roof: z.enum(["flat", "gable", "shed", "none"]).optional(),
        pitch: z.number().min(5).max(60).optional(),
        part: z.enum(["facade", "roof", "trim", "balcony", "stairs", "gutter", "window"]).optional(),
        material: matName.optional(),
        steps: z.number().int().min(3).max(100).optional(),
        awnings: z.boolean().optional(),
        balconyDepth: z.number().min(0.7).max(2).optional(),
    }),
    z.object({ op: z.literal("navmesh"), area: navArea }),
    z.object({ op: z.literal("optimize"), settings: streamingSettings }),
    z.object({ op: z.literal("body"), id: sid, item: bodySettings.nullable() }),
    z.object({ op: z.literal("audio"), name: sid, item: audioSettings.nullable() }),
    z.object({
        op: z.literal("district"),
        layout: z.enum(["standard", "offset", "close", "wide"]).default("standard"),
        theme: z.enum(["harbor", "industrial", "residential", "market", "mixed"]),
        position,
        seed,
        span: z.number().min(56).max(350).default(96),
        rows: z.number().int().min(1).max(5).default(2),
        floors: z.number().int().min(1).max(6).default(2),
        prefab: sid.optional(),
        interiors: z.boolean().default(true),
        spawns: z.boolean().default(true),
    }),
    z.object({
        op: z.literal("interior"),
        aisles: z.boolean().optional(),
        rooms: z.array(sid).optional(),
        seed,
        density: z.enum(["sparse", "normal", "full"]).default("normal"),
        replace: z.boolean().default(false),
    }),
    z.object({
        op: z.literal("arrange"),
        target: sid,
        relation: z.enum(["chairs", "stack", "lamps", "beside"]),
        count: z.number().int().min(1).max(32).default(4),
        prefab: sid.optional(),
    }),
    z.object({
        op: z.literal("grove"),
        position,
        seed,
        count: z.number().int().min(1).max(500).default(25),
        radius: z.number().positive().max(800).default(12),
        species: z.enum(["trees", "shrubs", "grass", "mixed"]).default("mixed"),
    }),
    z.object({
        op: z.literal("decal"),
        position,
        yaw: z.number().default(0),
        vertical: z.boolean().default(false),
        design: z.enum(["stripe", "warning", "impact", "stain", "graffiti"]),
        scale: z.number().min(0.2).max(20).default(1),
        color: z
            .string()
            .regex(/^#[0-9a-f]{6}$/i)
            .default("#edbd48"),
        seed,
    }),
    z.object({
        op: z.literal("finish"),
        name: matName,
        pattern: z.enum(["rust", "dirt", "grain", "concrete", "wear"]),
        amount: amount.default(0.55),
        scale: z.number().min(0.01).max(100).default(2),
        seed,
        target: sid.optional(),
    }),
    z.object({
        op: z.literal("particles"),
        position,
        kind: z.enum(["smoke", "embers", "fireflies", "remove"]),
        scale: z.number().min(0.1).max(10).default(1),
    }),
    z.object({
        op: z.literal("sky"),
        weather: z.enum(["clear", "rain", "snow", "overcast"]).optional(),
        hour: z.number().min(0).max(24),
        wind: z.number().min(0).max(5).default(0.5),
        mist: amount.default(0.15),
        bake: z.boolean().default(false),
        maxShadows: z.number().int().min(0).max(12).default(2),
    }),
])
type Command = z.infer<typeof production>
export function produce(input: World, a: Command, opts: Options = {}) {
    let w = structuredClone(input)
    const ids = usedIds(w),
        rng = prng("seed" in a ? a.seed : 1)
    function add(position: Vec3, size: Vec3, color: string, name: string, shape: "box" | "cone" | "cylinder" | "sphere" = "box", yaw = 0, solid = false) {
        const id = nextId(ids, "fx" + ids.size + "_")
        w.blocks.push(
            block.parse({
                id,
                position,
                size,
                color,
                shape,
                name,
                yaw,
                decorative: !solid,
                material: name.startsWith("wind ") ? "foliage" : "wood",
                segments: 8,
                collider: solid ? "auto" : "none",
            })
        )
    }
    switch (a.op) {
        case "navmesh":
            w.navigation = a.area
            break
        case "optimize":
            w.streaming = a.settings
            break
        case "body": {
            if (Object.hasOwn(Object.prototype, a.id)) throw Error("Reserved ID")
            const obj = [...w.blocks, ...w.groups, ...w.meshes].find((e) => e.id === a.id)
            if (!obj) throw Error("Select a block, mesh or group")
            if (!a.item) {
                if (w.bodies) delete w.bodies[a.id]
                break
            }
            if (!a.item.axis.some(Boolean)) throw Error("Motion axis cannot be zero")
            if (a.item.kind === "switch" && !a.item.target) throw Error("A switch needs a target body")
            if (a.item.target && (!ids.has(a.item.target) || a.item.target === a.id)) throw Error("Invalid target")
            if (a.item.kind === "breakable" && !w.blocks.some((b) => b.id === a.id && b.shape === "box" && !b.parent && !b.quaternion && !b.rotation))
                throw Error("Fracture requires an unparented box")
            obj.dynamic = true
            ;(w.bodies ??= {})[a.id] = a.item
            break
        }
        case "audio": {
            if (Object.hasOwn(Object.prototype, a.name)) throw Error("Reserved zone ID")
            if (a.item) {
                if (a.item.kind === "source" && !a.item.clip) throw Error("Source requires a clip")
                ;(w.audioZones ??= {})[a.name] = a.item
            } else if (w.audioZones) delete w.audioZones[a.name]
            break
        }
        case "remodel": {
            const b = w.buildings.find((b) => b.id === a.id)
            if (!b) throw Error("Choose a building")
            if (a.roof) b.roof.type = a.roof
            if (a.pitch) b.roof.pitch = a.pitch
            const parts = w.blocks.filter((p) => p.building === b.id)
            const stairs = w.modules.filter((m) => m.building === b.id && m.kind === "stairs")
            if (a.steps !== undefined) {
                if (!stairs.length) throw Error("No stairs")
                for (const m of stairs) {
                    if (m.size[1] / a.steps > w.settings.player.step) throw Error("Risers exceed player step height")
                    m.steps = a.steps
                }
            }
            if (a.material && a.part) {
                if (!Object.hasOwn(DEFAULT_MATERIALS, a.material) && !Object.hasOwn(w.materials, a.material)) throw Error("Unknown material")
                if (a.part === "window")
                    for (const r of w.rooms) if (r.building === b.id) for (const o of r.openings) if (o.kind === "window") o.frameMaterial = a.material
                if (a.part === "facade") b.facade = a.material
                if (a.part === "roof") b.roof.material = a.material
                if (a.part === "stairs") for (const m of stairs) m.material = a.material
                for (const p of parts)
                    if (p.detail === a.part || (a.part === "facade" && p.detail === "shell")) {
                        p.material = a.material
                        delete p.color
                    }
            }
            if (a.balconyDepth !== undefined) {
                const balcony = parts.filter((p) => p.detail === "balcony")
                const slab = balcony.find((p) => p.collider === "auto")
                if (!slab) throw Error("No generated balcony")
                const edge = b.min[1] + b.size[1] + (b.shell ? 0 : w.settings.wall / 2)
                const factor = a.balconyDepth / slab.size[2]
                for (const p of balcony) {
                    p.position[2] = edge + (p.position[2] - edge) * factor
                    if (p.size[2] > 0.3) p.size[2] *= factor
                }
            }
            if (a.awnings !== undefined) {
                const existing = parts.filter((p) => p.name === "Window canopy")
                if (!a.awnings) w.blocks = w.blocks.filter((p) => !existing.includes(p))
                else if (!existing.length) {
                    for (const r of w.rooms.filter((r) => r.building === b.id))
                        for (const o of r.openings) {
                            if (o.kind !== "window") continue
                            const line = sideLine(r, o.side),
                                outer = sideLine(b, o.side)
                            if (Math.abs(line.fixed - outer.fixed) > 0.01) continue
                            const n = o.side === "n" || o.side === "w" ? -1 : 1,
                                along = line.a + o.at
                            const h = r.y + o.sill + o.height + 0.14,
                                edge = line.fixed + n * (w.settings.wall / 2 + 0.34)
                            const axis = o.side === "s" || o.side === "n"
                            w.blocks.push(
                                block.parse({
                                    id: nextId(ids, "canopy"),
                                    name: "Window canopy",
                                    building: b.id,
                                    detail: "trim",
                                    position: axis ? [along, h, edge] : [edge, h, along],
                                    size: axis ? [o.width + 0.35, 0.09, 0.7] : [0.7, 0.09, o.width + 0.35],
                                    material: a.material ?? "metal",
                                    decorative: true,
                                    collider: "none",
                                })
                            )
                        }
                }
            }
            break
        }
        case "venue": {
            const [x, y, z] = a.position
            for (const b of elementBounds(w, opts).values())
                if (
                    b.max[1] > y &&
                    b.min[1] < y + 4 * a.floors + 3 &&
                    b.max[0] > x - a.width / 2 - 1 &&
                    b.min[0] < x + a.width / 2 + 1 &&
                    b.max[2] > z - a.depth / 2 - 1 &&
                    b.min[2] < z + a.depth / 2 + 1
                )
                    throw Error("Occupied venue footprint. Move the origin.")
            return planVenue(w, a)
        }
        case "interior":
            return furnish(w, a.rooms, {
                ...a,
                obstacles: a.aisles
                    ? [...elementBounds(w, opts)]
                          .filter(
                              ([k]) =>
                                  /^(blocks|meshes|props|colliders):/.test(k) &&
                                  !(
                                      a.replace &&
                                      k.startsWith("props:") &&
                                      w.props.some((p) => p.id === k.slice(6) && p.room && (!a.rooms?.length || a.rooms.includes(p.room)))
                                  )
                          )
                          .map(([, b]) => b)
                    : undefined,
            }).world
        case "particles": {
            const at = (w.atmosphere ??= { hour: 12, wind: 0.5, mist: 0, bake: false })
            const emitters = (at.emitters ??= [])
            if (a.kind === "remove") {
                const distance = (p: Vec3) => Math.hypot(...p.map((n, i) => n - a.position[i]))
                const nearest = [...emitters].sort((a, b) => distance(a.position) - distance(b.position))[0]
                if (!nearest || distance(nearest.position) > 1) throw Error("Pick within 1 m of an emitter")
                emitters.splice(emitters.indexOf(nearest), 1)
            } else emitters.push({ kind: a.kind, scale: a.scale, position: a.position })
            break
        }
        case "sky": {
            const { hour, wind, mist, bake } = a
            w.atmosphere = { ...w.atmosphere, hour, wind, mist, bake, ...(a.weather ? { weather: a.weather } : {}) }
            const angle = ((hour - 6) * Math.PI) / 12,
                day = Math.max(0, Math.sin(angle))
            const night = day < 0.01,
                dusk = day < 0.4
            w.environment = {
                ...w.environment,
                preset: night ? "night" : dusk ? "sunset" : "day",
                presetLights: false,
                background: night ? "#17233b" : dusk ? "#edb68d" : "#b3d8f4",
                fogColor: night ? "#22334a" : dusk ? "#f4ccb0" : "#cfe1ee",
                fog: { enabled: mist > 0, density: mist * 0.035 },
                shadows: a.maxShadows ? "high" : "off",
            }
            w.lights = w.lights.filter((l) => l.id !== "studioSun" && l.id !== "studioSky")
            w.lights.unshift(
                worldLight.parse({
                    id: "studioSun",
                    kind: "directional",
                    position: [Math.cos(angle) * 80, Math.max(6, day * 100), 30],
                    color: night ? "#90abef" : dusk ? "#ffbb75" : "#fff3df",
                    intensity: 0.3 + day * 2,
                    castShadow: true,
                }),
                worldLight.parse({
                    id: "studioSky",
                    kind: "hemisphere",
                    intensity: 0.35 + day,
                    color: night ? "#6582ba" : "#daefff",
                    groundColor: "#92775d",
                })
            )
            if (w.atmosphere.weather && w.atmosphere.weather !== "clear") {
                const snow = w.atmosphere.weather === "snow"
                w.environment.background = night ? "#192134" : snow ? "#dce4ec" : "#7e919f"
                w.environment.fogColor = night ? "#24334b" : snow ? "#edf4fa" : "#96a6b1"
                w.lights[0].intensity *= 0.4
                w.lights[1].intensity *= snow ? 1.35 : 1.05
            }
            let budget = a.maxShadows
            for (const l of w.lights) if (l.castShadow) l.castShadow = budget-- > 0
            break
        }
        case "finish": {
            const { name, pattern, amount, scale, seed } = a
            if (Object.hasOwn(Object.prototype, name)) throw Error("Reserved slot name")
            const base = w.materials[name] ?? DEFAULT_MATERIALS[name] ?? { color: "#888888" }
            w.materials[name] = material.parse({
                ...base,
                roughness: pattern === "wear" ? 0.45 : 0.88,
                metalness: pattern === "rust" ? 0.47 : base.metalness,
                finish: {
                    pattern,
                    amount,
                    scale,
                    seed,
                    color: { rust: "#993c19", dirt: "#413224", grain: "#684024", concrete: "#bbb9b6", wear: "#e8e2cf" }[pattern],
                },
            })
            if (a.target) {
                const b = [...w.blocks, ...w.meshes].find((b) => b.id === a.target)
                if (!b) throw Error("Select block or editable mesh")
                b.material = name
                if ("data" in b) b.dynamic = true
                delete b.color
            }
            break
        }
        case "district": {
            const [x, y, z] = a.position,
                D = a.span,
                step = (D - 18) / a.rows
            if (!w.terrain && w.ground.visible) {
                const [cx, cz] = w.ground.center
                w.ground.size = [Math.max(w.ground.size[0], D + 2 * Math.abs(cx - x)), Math.max(w.ground.size[1], D + 2 * Math.abs(cz - z))]
            }
            if (step < 14) throw Error("Increase span or reduce rows")
            const industrial = ["harbor", "industrial"].includes(a.theme)
            const layout = industrial ? "warehouse" : a.theme === "market" ? "shop" : "house"
            const old = elementBounds(w, opts)
            const blocked = (x: number, z: number, r: number, d: number) =>
                [...old.values()].some((b) => x + r > b.min[0] && x - r < b.max[0] && z + d > b.min[2] && z - d < b.max[2])
            const W = Math.min(22, D * 0.24),
                L = Math.min(18, step - 4)
            for (let row = 0; row < a.rows; row++)
                for (const side of [-1, 1]) {
                    const X = x + side * D * 0.275,
                        Z = z + (row - (a.rows - 1) / 2) * step
                    if (blocked(X, Z, W / 2 + 1, L / 2 + 1)) throw Error("Occupied district footprint. Move the origin.")
                    if (a.theme === "mixed") {
                        const uses = ["studio", "cafe", "inn", "academy"] as const
                        const use = uses[(row * 2 + (side === 1 ? 1 : 0) + Math.abs(a.seed)) % uses.length]
                        w = planVenue(w, {
                            position: [X, opts.height?.(X, Z) ?? y, Z],
                            use,
                            width: Math.max(13, W - 2 * rng()),
                            depth: Math.max(9, L - 2 * rng()),
                            floors: 1 + Math.floor(rng() * a.floors),
                            seed: a.seed + row * 2 + side,
                            interiors: a.interiors,
                        })
                        continue
                    }
                    w = architecture(w, {
                        position: [X, opts.height?.(X, Z) ?? y, Z],
                        width: W,
                        depth: L,
                        type: layout,
                        floors: a.floors,
                        style: industrial ? "industrial" : a.theme === "market" ? "mediterranean" : "modern",
                        facade: "facade",
                        roof: industrial ? "flat" : "gable",
                        seed: a.seed + row * 2 + side,
                        shell: false,
                        furnish: a.interiors,
                    })
                }
            // Keep both spawn approaches sheltered while leaving side exits.
            if (a.spawns)
                for (const side of [-1, 1]) {
                    const spawn = z + side * (D / 2 - 4),
                        Z = spawn - side * 2.7
                    const harbor = a.theme === "harbor",
                        length = harbor ? 6 : 4,
                        depth = harbor ? 2.4 : 0.5,
                        h = harbor ? 2.55 : 2.1
                    if (blocked(x, Z, length / 2 + 0.1, depth / 2 + 0.1) || blocked(x, spawn, 0.6, 0.6)) throw Error("Spawn approach occupied")
                    const Y = opts.height?.(x, Z) ?? y
                    const color = harbor ? (side === 1 ? "#a14b32" : "#2d6379") : industrial ? "#7a8084" : a.theme === "market" ? "#caa877" : "#adaea6"
                    add([x, Y, Z], [length, h, depth], color, harbor ? "Freight container" : "Approach wall", "box", 0, true)
                    if (harbor) {
                        for (const face of [-1, 1])
                            for (let n = -9; n <= 9; n++)
                                add([x + n * 0.3, Y, Z + face * 1.225], [0.08, h, 0.05], side === 1 ? "#87402b" : "#205064", "Container rib")
                        for (const end of [-1, 1])
                            for (const offset of [-0.65, 0.65]) add([x + end * 3.025, Y, Z + offset], [0.05, h, 0.07], "#b8b8b2", "Door lock")
                    }
                }
            // Streets are flat drafting surfaces. Leave sculpted terrain to the terrain road system.
            if (!opts.height) {
                const deck = industrial ? "#888985" : a.theme === "market" ? "#d1b894" : "#a1a39a"
                add([x, y - 0.025, z], [D, 0.03, D], deck, "District paving")
                const street = (X: number, Z: number, width: number, depth: number) => add([X, y + 0.006, Z], [width, 0.012, depth], "#505761", "Road")
                street(x, z, 7, D)
                for (const side of [-1, 1]) {
                    const X = x + side * (D * 0.275 - W / 2 - 2)
                    street(X, z, 3.4, D - 8)
                    add([x + side * 3.35, y + 0.02, z], [0.1, 0.01, D], "#e5e0bb", "Road edge")
                    for (let j = 0; j < a.rows; j++) {
                        const Z = z + (j - (a.rows - 1) / 2) * step
                        add([x + side * D * 0.275, y + 0.01, Z], [W + 1, 0.014, L + 2], "#b8b5a7", "Apron")
                        for (const dz of [-1, 1]) {
                            const lx = x + side * (D * 0.275 - W / 2 - 0.6),
                                lz = Z + (dz * L) / 2
                            add([lx, y, lz], [0.13, 4.1, 0.13], "#363e47", "Street pole", "cylinder", 0, true)
                            add([lx - side * 0.38, y + 4, lz], [0.86, 0.13, 0.22], "#333d43", "Lamp arm")
                            add([lx - side * 0.66, y + 3.9, lz], [0.34, 0.1, 0.2], "#fae09c", "Lamp glass")
                        }
                    }
                }
                for (let i = -Math.floor((D / 2 - 8) / 4); i <= Math.floor((D / 2 - 8) / 4); i++)
                    add([x, y + 0.02, z + 4 * i], [0.11, 0.01, 1.9], "#efcd7e", "Center line")
                for (let i = 0; i <= a.rows; i++) {
                    const Z = z + (i - a.rows / 2) * step
                    street(x, Z, D - 6, 3)
                    for (let j = -3; j <= 3; j++) add([x + j * 0.84, y + 0.031, Z + 1.9], [0.45, 0.01, 1.35], "#e1ddc2", "Crossing")
                }
                if (a.theme === "harbor") {
                    const quay = x + D / 2 - 2
                    add([quay, y + 0.01, z], [3.9, 0.016, D], "#387a91", "Quay water")
                    add([quay - 2.15, y, z], [0.35, 0.28, D], "#646672", "Quay curb", "box", 0, true)
                    for (let k = 0; k < Math.floor(D / 5); k++)
                        add([quay - 2.2, y + 0.28, z - D / 2 + 2 + k * 5], [0.4, 0.54, 0.4], "#e39e3b", "Mooring bollard", "cylinder", 0, true)
                    for (const sign of [-1, 1]) {
                        const cx = quay - 3.7,
                            cz = z + sign * D * 0.28
                        add([cx, y, cz], [1.5, 1.05, 1.5], "#3d4d57", "Crane footing", "box", 0, true)
                        for (const u of [-0.42, 0.42]) for (const v of [-0.42, 0.42]) add([cx + u, y + 1.05, cz + v], [0.18, 7, 0.18], "#d88628", "Crane tower")
                        for (let j = 1; j <= 7; j++) add([cx, y + j + 0.05, cz], [1.08, 0.12, 1.08], "#e59b33", "Crane brace")
                        add([cx + 1.3, y + 8.05, cz], [8.6, 0.6, 1], "#eab244", "Crane boom")
                        add([cx - 2, y + 7.15, cz], [1.68, 0.9, 1.15], "#52636d", "Counterweight")
                        add([cx + 0.94, y + 6.85, cz], [0.85, 1.2, 1.18], "#375467", "Crane cab")
                        add([cx + 4.7, y + 4, cz], [0.06, 4.05, 0.06], "#31383b", "Cable")
                        add([cx + 4.7, y + 3.65, cz], [0.42, 0.36, 0.38], "#e8a12c", "Hook block")
                    }
                }
            }
            if (a.theme === "mixed") {
                // Plant only in the verge between the main street and the service lanes.
                const verge = D * 0.275 - W / 2 - 3.7
                if (verge > 8)
                    for (const side of [-1, 1])
                        for (let row = 0; row < a.rows; row++) {
                            const X = x + side * (verge - 1.6)
                            const center = z + (row - (a.rows - 1) / 2) * step
                            for (const offset of [-0.24, 0, 0.24]) {
                                const Z = center + step * offset
                                if (blocked(X, Z, 1.5, 1.5)) continue
                                const Y = opts.height?.(X, Z) ?? y
                                const h = 2.2 + rng() * 0.6
                                add([X, Y, Z], [1.75, 0.28, 1.75], "#b7a993", "Planter", "cylinder", 0, true)
                                add([X, Y + 0.28, Z], [0.32, h, 0.32], "#74533a", "Trunk", "cylinder", 0, true)
                                add([X, Y + h, Z], [2.65, 2.4, 2.65], "#376554", "wind crown", "sphere")
                                add([X + 0.18, Y + h + 1.15, Z], [2.1, 1.65, 2.1], "#608853", "wind crown", "sphere")
                            }
                        }
                // Mirrored chicanes interrupt the main sightline without closing either sidewalk.
                for (const side of [-1, 1]) {
                    const offset = a.layout === "offset" ? 1.5 : a.layout === "wide" ? -0.45 : 0.6
                    const Z = z + side * D * (a.layout === "close" ? 0.12 : a.layout === "wide" ? 0.27 : 0.19)
                    const Y = opts.height?.(x, Z) ?? y
                    if (blocked(x, Z, 3.8, 1)) throw Error("Main road occupied")
                    add([x + side * offset, Y, Z], [6, 2.1, 1.3], "#526878", "Road barrier", "box", 0, true)
                    for (const dz of [-1, 1])
                        for (const dx of [-2, 0, 2]) add([x + side * offset + dx, Y + 1.6, Z + dz * 0.66], [1.2, 0.17, 0.025], "#efd194", "Reflector")
                }
            }
            const generated = usedIds(w)
            if (a.prefab && checkGraph(w, a.prefab) * a.rows * 2 > 2000) throw Error("District prefab too large")
            for (let i = 0; i < 2 * a.rows; i++) {
                const X = x + (i % 2 ? 1 : -1) * D * 0.055,
                    Z = z + ((i + 0.5 - a.rows) * step) / 2
                const p: Vec3 = [X, opts.height?.(X, Z) ?? y, Z]
                if (blocked(X, Z, 2, 2)) continue
                if (a.prefab) placeLinked(w, a.prefab, p, (i % 2) * Math.PI, generated)
                else
                    w.props.push(
                        prop.parse({
                            id: nextId(generated, "district"),
                            position: p,
                            kit: industrial ? (i % 2 ? "pallet" : "crate_stack") : a.theme === "market" ? "shop_shelf" : "bench_indoor",
                            yaw: rng() * 0.3,
                        })
                    )
            }
            if (a.spawns)
                for (const side of [-1, 1]) {
                    const Z = z + side * (D / 2 - 4)
                    w.markers.push(
                        marker.parse({
                            id: nextId(generated, "spawn"),
                            kind: "spawn",
                            position: [x, opts.height?.(x, Z) ?? y, Z],
                            yaw: side > 0 ? Math.PI - 0.98 : -0.98,
                        })
                    )
                }
            w.navigation = { center: [x, z], size: [D, D], cell: Math.max(0.5, D / 360) }
            break
        }
        case "arrange": {
            const bounds = elementBounds({ ...w, blocks: w.blocks.filter((b) => !b.decorative) }, opts),
                entry = [...bounds].find(([k]) => k.endsWith(":" + a.target))
            if (!entry) throw Error("Unknown anchor")
            const [key, b] = entry,
                x = (b.min[0] + b.max[0]) / 2,
                z = (b.min[2] + b.max[2]) / 2
            const doors = navGraph(w).edges.map((e) => e.at)
            let count = 0
            if (a.prefab && checkGraph(w, a.prefab) * a.count > 2000) throw Error("Placement budget exceeded")
            for (let i = 0; i < a.count; i++) {
                const angle = (Math.PI * 2 * i) / a.count,
                    stack = a.relation === "stack",
                    lamp = a.relation === "lamps"
                const X = stack ? x : lamp ? b.max[0] + 0.7 : x + Math.sin(angle) * ((b.max[0] - b.min[0]) / 2 + 0.55)
                const Z = stack ? z : lamp ? b.min[2] + ((i + 0.5) * (b.max[2] - b.min[2])) / a.count : z + Math.cos(angle) * ((b.max[2] - b.min[2]) / 2 + 0.55)
                const p: Vec3 = [X, stack ? b.max[1] : (opts.height?.(X, Z) ?? b.min[1]), Z]
                const before = usedIds(w),
                    candidate = structuredClone(w),
                    yaw = angle - Math.PI
                if (a.prefab) placeLinked(candidate, a.prefab, p, yaw, before)
                else
                    candidate.props.push(
                        prop.parse({
                            id: nextId(before, "arranged"),
                            position: p,
                            yaw,
                            kit: stack ? "crate_stack" : lamp ? "lamp_floor" : a.relation === "chairs" ? "chair" : "plant",
                        })
                    )
                const boxes = elementBounds({ ...candidate, blocks: candidate.blocks.filter((b) => !b.decorative) }, opts),
                    newBoxes = [...boxes].filter(([k]) => !bounds.has(k))
                if (
                    !newBoxes.length ||
                    newBoxes.some(
                        ([, n]) =>
                            doors.some(
                                (d) =>
                                    d[0] > n.min[0] - 0.45 &&
                                    d[0] < n.max[0] + 0.45 &&
                                    d[2] > n.min[2] - 0.45 &&
                                    d[2] < n.max[2] + 0.45 &&
                                    Math.abs(d[1] - p[1]) < 2
                            ) ||
                            [...bounds].some(
                                ([k, t]) =>
                                    !k.startsWith("rooms:") &&
                                    !k.startsWith("buildings:") &&
                                    n.min.every((v, j) => v < t.max[j] - 0.002 && n.max[j] > t.min[j] + 0.002)
                            )
                    )
                )
                    continue
                w = candidate
                count++
                for (const [k, n] of newBoxes) bounds.set(k, n)
                if (stack) break
            }
            if (!count) throw Error("No unobstructed placement around " + key)
            break
        }
        case "grove": {
            const occupied = [...elementBounds({ ...w, blocks: w.blocks.filter((b) => !b.decorative) }, opts).values()]
            const spots: number[][] = []
            for (let i = 0; i < a.count * 12 && spots.length < a.count; i++) {
                const t = rng() * Math.PI * 2,
                    r = Math.sqrt(rng()) * a.radius,
                    x = a.position[0] + Math.cos(t) * r,
                    z = a.position[2] + Math.sin(t) * r,
                    y = opts.height?.(x, z) ?? a.position[1]
                const kind = a.species === "mixed" ? ["grass", "shrubs", "trees"][Math.floor(rng() * 3)] : a.species
                const s = 0.7 + rng() * 0.6,
                    d = kind === "trees" ? 1.2 * s : kind === "grass" ? 0.12 : 0.5 * s
                if (
                    spots.some(([u, v, f]) => Math.hypot(u - x, v - z) < d + f) ||
                    occupied.some((b) => x + d > b.min[0] && x - d < b.max[0] && z + d > b.min[2] && z - d < b.max[2])
                )
                    continue
                spots.push([x, z, d])
                if (kind === "trees") {
                    add([x, y, z], [0.32 * s, 2.4 * s, 0.32 * s], "#674533", "trunk", "cylinder", 0, true)
                    for (let j = 0; j < 3; j++)
                        add(
                            [x, y + (1.45 + j * 0.72) * s, z],
                            [(2.4 - j * 0.51) * s, 1.9 * s, (2.4 - j * 0.51) * s],
                            ["#305a40", "#43734b", "#658948"][j],
                            "wind foliage",
                            "cone",
                            rng() * 3
                        )
                } else if (kind === "shrubs") add([x, y, z], [1.3 * s, 0.9 * s, s], "#568047", "wind shrub", "sphere")
                else for (let j = 0; j < 3; j++) add([x + (j - 1) * 0.07, y, z], [0.08, (0.2 + rng() * 0.3) * s, 0.08], "#779144", "wind grass", "cone")
            }
            if (!spots.length) throw Error("No free planting sites")
            w.atmosphere ??= { hour: 12, wind: 0.5, mist: 0, bake: false }
            break
        }
        case "decal": {
            const [x, y, z] = a.position,
                c = Math.cos(a.yaw),
                s = Math.sin(a.yaw)
            const mark = (u: number, v: number, width: number, h: number) => {
                const d = a.scale
                add(
                    [x + u * d * c + (a.vertical ? 0.006 : v * d) * s, y + (a.vertical ? v * d : 0.003), z - u * d * s + (a.vertical ? 0.006 : v * d) * c],
                    a.vertical ? [width * d, h * d, 0.01] : [width * d, 0.01, h * d],
                    a.color,
                    "decal " + a.design,
                    "box",
                    a.yaw
                )
            }
            if (a.design === "stripe") mark(0, 0, 2, 0.14)
            else if (a.design === "warning") for (let j = -3; j <= 3; j++) mark(j * 0.3, 0, 0.15, 0.55)
            else if (a.design === "graffiti") for (let j = 0; j < 9; j++) mark((j - 4) * 0.1, Math.cos(j * 0.85) * 0.2, 0.085, 0.18 + rng() * 0.34)
            else
                for (let j = 0; j < 10; j++) {
                    const d = a.design === "impact" ? 0.1 : 0.45
                    mark((rng() - 0.5) * d, (rng() - 0.5) * d, 0.04 + rng() * d * 0.6, 0.05 + rng() * d * 0.6)
                }
            break
        }
    }
    return parseWorld(w)
}

const venues = {
    studio: { style: "industrial", ground: ["workshop", "storage", "office"], upper: ["workshop", "meeting", "office"] },
    cafe: { style: "mediterranean", ground: ["dining", "kitchen", "storage"], upper: ["dining", "bathroom", "meeting"] },
    inn: { style: "japanese", ground: ["lobby", "dining", "kitchen"], upper: ["bedroom", "bathroom", "bedroom"] },
    academy: { style: "modern", ground: ["lobby", "classroom", "office"], upper: ["classroom", "meeting", "bathroom"] },
} as const
function planVenue(w: World, a: Omit<Extract<Command, { op: "venue" }>, "op">) {
    const plan = venues[a.use],
        rand = prng(a.seed)
    const capacity = Math.min(8, Math.floor(Math.max(a.width, a.depth) / 4) * 2)
    const program = Array.from({ length: a.floors }, (_, floor) => {
        const rooms: RoomFunction[] = [...(floor ? plan.upper : plan.ground)]
        const count = Math.min(capacity, Math.floor((a.width * a.depth) / 50 + rand()))
        while (rooms.length < count) rooms.push(rooms[0])
        if (rand() < 0.5) rooms.reverse()
        return rooms
    })
    const start = w.rooms.length
    const built = architecture(w, {
        ...a,
        type: "custom",
        style: plan.style,
        program,
        facade: "facade",
        shell: false,
        furnish: false,
        roof: plan.style === "modern" || plan.style === "industrial" ? "flat" : "gable",
    })
    built.buildings.at(-1)!.name = a.use + " " + built.buildings.at(-1)!.id
    return a.interiors
        ? furnish(
              built,
              built.rooms.slice(start).map((r) => r.id),
              { seed: a.seed, aisles: true }
          ).world
        : built
}
