import type { Entry } from "../../catalog"
import { isUuid } from "../core/alias"
import { z } from "zod"
import { refString } from "../scenes/schema"
import { resolveAll } from "../scenes/validate"
import { parseWorld, sid, worldRefs, worldSchema, type World } from "../worlds/schema"
import { projectTexture, terrainData, type MediaReader } from "./project-media"
import { snapshot, type StoredLibrary } from "./resolve-prop"

export const worldRecord = z.strictObject({
    world: worldSchema,
    terrainRevision: z.number().int().positive().optional(),
    subject: z.string().min(1),
    at: z.iso.datetime(),
})
export type WorldRecord = z.infer<typeof worldRecord>
export type WorldSummary = Pick<WorldRecord, "subject" | "at" | "terrainRevision"> & {
    id: string
    name: string
    revision: number
    revisions: number[]
}
export type WorldReader = {
    get(id: string, revision?: number): WorldRecord | undefined
    list(): WorldSummary[]
    sharedProp(id: string, revision: number): Entry | undefined
}
export type WorldWriter = WorldReader & { archiveProp(e: Entry): void; latestRevision(id: string): number; add(record: WorldRecord): void }

export function requireWorld(reader: WorldReader, id: string, revision?: number) {
    sid.parse(id)
    z.number().int().positive().optional().parse(revision)
    const result = reader.get(id, revision)
    if (!result) throw Error("Missing project world or revision")
    return result
}

export function checkWorldMedia(media: MediaReader, record: WorldRecord) {
    const { world, terrainRevision } = record
    if (terrainRevision !== undefined && (!world.terrain || !media.terrain(world.id, terrainRevision))) throw Error("Missing project terrain")
    if (world.terrain) terrainData(media, world.terrain)
    const ids = new Set(Object.values(world.materials).flatMap((m) => (m.texture ? [m.texture.id] : [])))
    for (const id of ids) projectTexture(media, id)
}

type WorldContext = StoredLibrary & { worlds: WorldWriter }

// Only persisted references select archived recipes. Never expose the archive as a search catalog.
function sharedPins(world: World, privateIds: Set<string>) {
    const pins = new Map<string, { id: string; revision: number }>()
    for (const ref of worldRefs(world)) {
        if (ref.mode === "pinned" && ref.revision && isUuid(ref.asset) && !privateIds.has(ref.asset)) {
            pins.set(refString(ref), { id: ref.asset, revision: ref.revision })
        }
    }
    return pins
}

export function savedWorldLibrary(ctx: StoredLibrary, reader: WorldReader, world: World) {
    const entries = [...ctx.entries]
    const approvals = new Map<string, number>()
    let live: ReturnType<typeof snapshot> | undefined
    for (const { id, revision } of sharedPins(world, new Set(entries.map((e) => e.id))).values()) {
        let e = reader.sharedProp(id, revision)
        // Older projects may have been written before project snapshots existed.
        if (!e) {
            live ??= snapshot(ctx)
            e = live.entries.find((item) => item.id === id && item.revision === revision)
        }
        if (!e) throw Error("Missing shared prop revision " + id + "@" + revision)
        entries.push(e)
        approvals.set(id, revision)
    }
    return { entries, approved: (id: string) => approvals.get(id) }
}

export function archiveWorldProps(ctx: WorldContext) {
    const local = new Set(ctx.entries.map((e) => e.id))
    const seen = new Set<string>()
    const missing: string[] = []
    let archived = 0,
        existing = 0
    let live: ReturnType<typeof snapshot> | undefined
    for (const { id: worldId, revisions } of ctx.worlds.list())
        for (const version of revisions) {
            const { world } = requireWorld(ctx.worlds, worldId, version)
            for (const [key, { id, revision }] of sharedPins(world, local)) {
                if (seen.has(key)) continue
                seen.add(key)
                if (ctx.worlds.sharedProp(id, revision)) {
                    existing++
                    continue
                }
                live ??= snapshot(ctx)
                const item = live.entries.find((e) => e.id === id && e.revision === revision)
                if (!item) {
                    missing.push(key)
                    continue
                }
                ctx.worlds.archiveProp(item)
                archived++
            }
        }
    return { archived, existing, missing }
}

// Resolve mutable references on a parsed copy, including roads and foliage.
export function saveProjectWorld(
    ctx: StoredLibrary & { media: MediaReader; worlds: WorldWriter; subject: string },
    document: World,
    base: number,
    terrainRevision?: number
) {
    z.number().int().nonnegative().parse(base)
    z.number().int().positive().optional().parse(terrainRevision)
    const world = parseWorld(document)
    if (ctx.worlds.latestRevision(world.id) !== base) throw Error("World version conflict")
    world.revision = base + 1
    if (terrainRevision !== undefined) {
        const terrain = ctx.media.terrain(world.id, terrainRevision)
        if (!terrain) throw Error("Missing project terrain")
        world.terrain = terrain.terrain
    }
    const refs = worldRefs(world)
    if (refs.length) {
        const scope = snapshot(ctx)
        const resolved = resolveAll(refs, scope.entries, scope.approved)
        const archived = new Set<string>()
        let previous: Set<string> | undefined
        for (const ref of refs) {
            const r = resolved.get(refString(ref))!
            if (!r.ok && base && ref.mode === "pinned" && ref.revision) {
                // An edit can keep the exact pins already in this world's base revision.
                previous ??= new Set(sharedPins(requireWorld(ctx.worlds, world.id, base).world, scope.local).keys())
                if (previous.has(refString(ref)) && ctx.worlds.sharedProp(ref.asset, ref.revision)) continue
            }
            if (!r.ok || ref.asset !== r.id) throw Error("Missing or invalid project asset")
            if (!r.preset) {
                ref.mode = "pinned"
                ref.revision = r.revision
                if (!scope.local.has(r.id) && !archived.has(r.key)) {
                    ctx.worlds.archiveProp({ id: r.id, revision: r.revision!, asset: r.asset })
                    archived.add(r.key)
                }
            }
        }
    }
    const record: WorldRecord = {
        world,
        ...(terrainRevision === undefined ? {} : { terrainRevision }),
        subject: ctx.subject,
        at: new Date().toISOString(),
    }
    checkWorldMedia(ctx.media, record)
    ctx.worlds.add(record)
    return record
}
