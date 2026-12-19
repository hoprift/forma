import { z } from "zod"
import { schema, type Asset, type Entry } from "../../catalog"
import { buildWorldPack, libraryProps, type WorldLibrary } from "../agents/world-ops"
import { validateWorld } from "../worlds/analyze"
import { parseWorld, sid, type World } from "../worlds/schema"
import { auditDraft, loadProp, resolveProp, snapshot, type PropRequest, type StoredLibrary } from "./resolve-prop"

import {
    exportMedia,
    projectTexture,
    putProjectTexture,
    saveTerrainData,
    terrainData,
    type MediaReader,
    type MediaWriter,
    type TerrainBlobs,
} from "./project-media"
import type { Terrain } from "../terrain/schema"

import { archiveWorldProps, savedWorldLibrary, requireWorld, saveProjectWorld, type WorldReader, type WorldWriter } from "./project-worlds"

type WriteContext = StoredLibrary & Required<Pick<StoredLibrary, "save">> & { media: MediaWriter; worlds: WorldWriter; subject: string }
export type RevisionStore = {
    read(projectId: string): Promise<Entry[]>
    readWorlds<T>(projectId: string, fn: (reader: WorldReader) => T): Promise<T>
    readMedia<T>(projectId: string, fn: (media: MediaReader) => T): Promise<T>
    // The store serializes writers, reads after acquiring the lock and publishes only on success.
    write<T>(projectId: string, subject: string, fn: (tx: Pick<WriteContext, "entries" | "save" | "media" | "worlds">) => Promise<T>): Promise<T>
}
export type Access = { subject: string; projectId: string; role: "reader" | "editor" }
export type StudioIdentity<Credential> = {
    authenticate(credential: Credential): Promise<string | null>
    membership(subject: string, projectId: string): Promise<Access | null>
}
export const projectKey = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/)

/** Server-only. The credential comes from the transport, the modeller from trusted Forma code. */
export function studioProps<C>(identity: StudioIdentity<C>, store: RevisionStore, shared: string, sharedIds?: string[]) {
    return (credential: C, projectId: string) => {
        projectKey.parse(projectId)
        async function authorize(write = false) {
            const subject = await identity.authenticate(credential)
            if (!subject?.trim()) throw Error("Access denied")
            const grant = await identity.membership(subject, projectId)
            if (grant?.subject !== subject || grant.projectId !== projectId || !(grant.role === "editor" || (!write && grant.role === "reader")))
                throw Error("Access denied")
            return subject
        }
        async function read() {
            await authorize()
            return { projectId, shared, sharedIds, entries: await store.read(projectId) }
        }
        async function write<T>(work: (ctx: WriteContext) => Promise<T>) {
            const subject = await authorize(true)
            return store.write(projectId, subject, async (tx) => {
                if ((await authorize(true)) !== subject) throw Error("Access denied")
                const result = await work({ projectId, shared, sharedIds, ...tx, subject })
                // Access may have been revoked while waiting or modelling. Throw to roll back.
                if ((await authorize(true)) !== subject) throw Error("Access denied")
                return result
            })
        }
        async function loadWorld(id: string, revision?: number) {
            await authorize()
            return store.readWorlds(projectId, (reader) => requireWorld(reader, id, revision))
        }
        async function exportKern(document: World, terrainRevision?: number) {
            return packWorld(document, snapshot(await read()), terrainRevision)
        }
        async function packWorld(document: World, scope: WorldLibrary, terrainRevision?: number, prepared?: ReturnType<typeof exportMedia>) {
            const w = parseWorld(document)
            const media =
                prepared ??
                (await store.readMedia(projectId, (m) => {
                    if (terrainRevision !== undefined) {
                        const pinned = m.terrain(w.id, z.number().int().positive().parse(terrainRevision))
                        if (!pinned) throw Error("Missing project terrain")
                        w.terrain = pinned.terrain
                    }
                    return exportMedia(m, w)
                }))
            const lib = await libraryProps(w, scope)
            const report = validateWorld(w, { boundsOf: lib.boundsOf, propTriangles: lib.propTriangles })
            if (lib.missing.length || report.errors.length) throw Error("Invalid world or missing asset")
            const { pack } = await buildWorldPack(w, { kern: true, reproducible: true }, scope, media)
            return pack
        }
        return {
            async resolve(q: PropRequest, model?: () => Asset | Promise<Asset>) {
                const result = model ? await write((ctx) => resolveProp(ctx, q, model)) : await resolveProp(await read(), q)
                return result.status === "search_error" ? { status: "search_error" as const, message: "Library unavailable" } : result
            },
            async load(id: string, revision?: number) {
                return loadProp(await read(), id, revision)
            },
            async revise(id: string, base: number, recipe: Asset) {
                z.string().uuid().parse(id)
                z.number().int().positive().parse(base)
                return write(async (ctx) => {
                    if (!ctx.entries.some((e) => e.id === id)) throw Error("Unknown private asset")
                    const asset = schema.parse(recipe)
                    const audit = await auditDraft(asset)
                    return { entry: ctx.save(asset, id, base), audit }
                })
            },
            async putTexture(bytes: Uint8Array, name?: string) {
                return write(async (ctx) => putProjectTexture(ctx.media, bytes, name))
            },
            async getTexture(id: string) {
                await authorize()
                return store.readMedia(projectId, (m) => projectTexture(m, id))
            },
            async listTextures() {
                await authorize()
                return store.readMedia(projectId, (m) => m.textures())
            },
            async saveTerrain(worldId: string, base: number, terrain: Terrain, uploads: TerrainBlobs = new Map()) {
                return write(async (ctx) => saveTerrainData(ctx.media, ctx.subject, worldId, base, terrain, uploads))
            },
            async loadTerrain(worldId: string, revision?: number) {
                await authorize()
                sid.parse(worldId)
                z.number().int().positive().optional().parse(revision)
                return store.readMedia(projectId, (m) => {
                    const record = m.terrain(worldId, revision)
                    if (!record) throw Error("Missing project terrain")
                    return { ...record, blobs: terrainData(m, record.terrain) }
                })
            },

            // Commit terrain, archived dependencies and world together, only after Kern export succeeds.
            async saveTerrainWorld(document: World, base: number, terrain: Terrain, uploads: TerrainBlobs) {
                return write(async (ctx) => {
                    const t = saveTerrainData(ctx.media, ctx.subject, document.id, ctx.media.terrain(document.id)?.revision ?? 0, terrain, uploads)
                    const saved = saveProjectWorld(ctx, document, base, t.revision)
                    const scope = savedWorldLibrary(ctx, ctx.worlds, saved.world)
                    await packWorld(saved.world, scope, undefined, exportMedia(ctx.media, saved.world))
                    return saved
                })
            },
            async saveWorld(document: World, base: number, terrainRevision?: number) {
                return write(async (ctx) => saveProjectWorld(ctx, document, base, terrainRevision))
            },
            loadWorld,
            async listWorlds() {
                await authorize()
                return store.readWorlds(projectId, (reader) => reader.list())
            },
            async archiveWorldProps() {
                return write(async (ctx) => archiveWorldProps(ctx))
            },
            async exportWorldKern(id: string, revision?: number) {
                const ctx = await read()
                const { world, scope } = await store.readWorlds(projectId, (reader) => {
                    const { world } = requireWorld(reader, id, revision)
                    return { world, scope: savedWorldLibrary(ctx, reader, world) }
                })
                return packWorld(world, scope)
            },
            exportKern,
        }
    }
}
