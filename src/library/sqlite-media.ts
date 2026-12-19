import type { DatabaseSync } from "node:sqlite"
import { z } from "zod"
import { blobHash } from "../terrain/tiles"
import { projectTexture, terrainData, terrainRecord, textureRecord, type MediaWriter } from "./project-media"

export const mediaArchive = z.strictObject({
    blobs: z.array(z.tuple([z.string(), z.base64()])),
    textures: z.array(textureRecord),
    terrains: z.array(terrainRecord),
})
type Archive = z.infer<typeof mediaArchive>

export function initMedia(db: DatabaseSync) {
    db.exec(`CREATE TABLE blobs (hash TEXT PRIMARY KEY, bytes BLOB NOT NULL);
        CREATE TABLE textures (id TEXT PRIMARY KEY, meta TEXT NOT NULL);
        CREATE TABLE terrains (world TEXT NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(world,revision));
        UPDATE identity SET version=2;`)
}

export function sqliteMedia(db: DatabaseSync): MediaWriter {
    return {
        blob(hash) {
            return db.prepare("SELECT bytes FROM blobs WHERE hash=?").get(hash)?.bytes as Uint8Array | undefined
        },
        texture(id) {
            const row = db.prepare("SELECT meta FROM textures WHERE id=?").get(id)
            return row && textureRecord.parse(JSON.parse(String(row.meta)))
        },
        textures() {
            return db
                .prepare("SELECT meta FROM textures ORDER BY id")
                .all()
                .map((row) => textureRecord.parse(JSON.parse(String(row.meta))))
        },
        terrain(world, revision) {
            const row =
                revision === undefined
                    ? db.prepare("SELECT data FROM terrains WHERE world=? ORDER BY revision DESC LIMIT 1").get(world)
                    : db.prepare("SELECT data FROM terrains WHERE world=? AND revision=?").get(world, revision)
            return row && terrainRecord.parse(JSON.parse(String(row.data)))
        },
        addBlob(hash, bytes) {
            if (blobHash(bytes) !== hash) throw Error("Invalid blob hash")
            db.prepare("INSERT INTO blobs VALUES(?,?)").run(hash, bytes)
        },
        addTexture(meta) {
            db.prepare("INSERT INTO textures VALUES(?,?)").run(meta.id, JSON.stringify(meta))
        },
        addTerrain(record) {
            db.prepare("INSERT INTO terrains VALUES(?,?,?)").run(record.worldId, record.revision, JSON.stringify(record))
        },
    }
}

export function backupMedia(db: DatabaseSync): Archive {
    const blobs = db.prepare("SELECT hash,bytes FROM blobs ORDER BY hash").all()
    const terrains = db.prepare("SELECT data FROM terrains ORDER BY world,revision").all()
    return {
        blobs: blobs.map((row) => [String(row.hash), Buffer.from(row.bytes as Uint8Array).toString("base64")]),
        textures: sqliteMedia(db).textures(),
        terrains: terrains.map((row) => terrainRecord.parse(JSON.parse(String(row.data)))),
    }
}
export function restoreMedia(db: DatabaseSync, archive: Archive) {
    const media = sqliteMedia(db)
    for (const [hash, base64] of archive.blobs) media.addBlob(hash, Buffer.from(base64, "base64"))
    for (const meta of archive.textures) {
        media.addTexture(meta)
        projectTexture(media, meta.id)
    }
    const latest = new Map<string, number>()
    for (const record of archive.terrains) {
        if (record.revision !== (latest.get(record.worldId) ?? 0) + 1) throw Error("Invalid terrain revision sequence")
        terrainData(media, record.terrain)
        media.addTerrain(record)
        latest.set(record.worldId, record.revision)
    }
}
