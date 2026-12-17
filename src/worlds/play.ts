import type { Compiled } from "./kit"
import type { World, Vec3 } from "./schema"
import type { TerrainState } from "../terrain/compose"

// Riptide supplies its y=0 floor in movement code. Replicate that contract
// only in the preview, without adding geometry or changing exported colliders.
export function implicitFloor(world: World) {
    return !world.terrain && !world.ground.visible && world.imports.some((record) => record.source.startsWith("riptide-shooter/"))
}

// Load the optional SDK only when Play is requested. Never write into Kern.
export async function loadKern(base = import.meta.env.BASE_URL + "kern-sdk/", bytes?: Uint8Array) {
    const load = (path: string) => import(/* @vite-ignore */ new URL(path, new URL(base, import.meta.url)).href)
    const [sdk, adapter, collision] = await Promise.all([load("index.js"), load("forma/package.js"), load("collision.js")])
    const kern = await sdk.init(bytes)
    return (world: World, compiled: Compiled, spawn: Vec3, terrain?: TerrainState, drive = false, yaw = 0) => {
        const sim = kern.physics(60)
        const raw = sim.raw
        try {
            const shapes = adapter.convertColliders(compiled.colliders)
            const result = collision.addStatics(raw, shapes.statics)
            if (implicitFloor(world)) {
                const {
                    center: [x, z],
                    size: [width, depth],
                } = world.ground
                if (!raw.add_static_box(x, -0.1, z, width / 2, 0.1, depth / 2, 0)) throw Error("Kern rejected the preview floor")
            }
            if (shapes.skipped.length || result.rejected.length)
                throw Error("Kern rejected colliders: " + JSON.stringify([...shapes.skipped, ...result.rejected].slice(0, 2)))
            if (terrain) {
                const { nx, nz, cell, origin } = terrain.grid
                if (!raw.set_terrain(nx, nz, cell, ...origin, terrain.heights, terrain.holes)) throw Error("Invalid Kern heightfield")
            }
            const player = world.settings.player
            const startY = spawn[1] + collision.VEHICLE_SPAN.base
            const id = drive ? raw.spawn_vehicle(spawn[0], startY, spawn[2], yaw) : raw.spawn_character(...spawn, yaw, [])
            if (!id) throw Error("Kern spawn failed")
            if (drive) {
                const { base, step, height } = collision.VEHICLE_SPAN
                const { radius, restitution } = collision.VEHICLE_COLLIDER
                if (!raw.set_collider_sphere(id, radius, restitution, true) || !raw.set_collider_span(id, base, step, height))
                    throw Error("Invalid vehicle collider")
            } else {
                const config = raw.character_config(id)
                config[0] = player.radius
                config[1] = player.height
                config[2] = Math.min(player.height, config[2])
                config[11] = player.step
                config[12] = player.slope
                if (!raw.set_character_config(id, config)) throw Error("Invalid player dimensions")
            }
            let elapsed = 0
            return {
                dispose: () => sim.dispose(),
                drive,
                heading: yaw,
                paused: false,
                reset() {
                    if (drive) raw.reset_vehicle(id, spawn[0], startY, spawn[2], yaw)
                    else raw.respawn_character(id)
                    elapsed = 0
                },
                step(dt: number, x: number, z: number, run: boolean, jump: boolean): Vec3 {
                    if (!this.paused) elapsed += Math.min(0.1, dt)
                    while (elapsed >= 1 / 60) {
                        const n = Math.max(1, Math.hypot(x, z))
                        if (drive) raw.set_input(x, z, jump ? sdk.ACTION_HANDBRAKE : 0)
                        else raw.set_input(x / n, -z / n, (run ? sdk.CHARACTER_ACTION.run : 0) | (jump ? sdk.CHARACTER_ACTION.jump : 0))
                        raw.step()
                        elapsed -= 1 / 60
                    }
                    const p = raw.entity_info(id)
                    if (drive) this.heading = 2 * Math.atan2(p[4], p[6])
                    return [p[0], p[1], p[2]]
                },
            }
        } catch (e) {
            sim.dispose()
            throw e
        }
    }
}
export type PlaySession = ReturnType<Awaited<ReturnType<typeof loadKern>>>
