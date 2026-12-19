import { backupSharedProps, initSharedProps, backupWorlds, initWorlds, sqliteWorlds } from "./sqlite-worlds"
import { worldRecord, checkWorldMedia, type WorldRecord } from "./project-worlds"
import { parseWorld, worldRefs } from "../worlds/schema"
import { backupMedia, initMedia, mediaArchive, restoreMedia, sqliteMedia } from "./sqlite-media"
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { setTimeout as delay } from "node:timers/promises"
import { z } from "zod"
import { entry, type Entry } from "../../catalog"
import { projectKey, type RevisionStore } from "./studio-props"

const digest = (text: string) => createHash("sha256").update(text).digest("hex")
const record = z.strictObject({ data: entry, subject: z.string().min(1), at: z.iso.datetime() })
const legacy = z.strictObject({ version: z.literal(1), projectId: projectKey, records: z.array(record) })
const v2 = legacy.extend({ version: z.literal(2), media: mediaArchive })
const v3 = v2.extend({ version: z.literal(3), worlds: z.array(worldRecord) })
const archive = z.discriminatedUnion("version", [legacy, v2, v3, v3.extend({ version: z.literal(4), sharedProps: z.array(entry) })])
type RecordRow = z.infer<typeof record>

function rows(db: DatabaseSync) {
    return db
        .prepare("SELECT id, revision, recipe, subject, at FROM revisions ORDER BY id, revision")
        .all()
        .map((row) =>
            record.parse({ data: { id: row.id, revision: row.revision, asset: JSON.parse(String(row.recipe)) }, subject: row.subject, at: row.at })
        )
}

function append(db: DatabaseSync, { data, subject, at }: RecordRow) {
    const { id, revision, asset } = data
    const latest = db.prepare("SELECT COALESCE(MAX(revision),0) AS n FROM revisions WHERE id=?").get(id)
    if (latest?.n !== revision - 1) throw Error("Version conflict")
    db.prepare("INSERT INTO revisions VALUES(?,?,?,?,?)").run(id, revision, JSON.stringify(asset), subject, at)
}

/** A local project database. Independent connections also coordinate separate Node processes. */
export function sqliteRevisions(directory: string, waitMs = 60000) {
    const root = path.resolve(directory)
    const file = (id: string) => path.join(root, digest(projectKey.parse(id)) + ".sqlite")
    function upgrade(db: DatabaseSync) {
        if (db.prepare("SELECT version FROM identity").get()?.version === 1) initMedia(db)
        if (db.prepare("SELECT version FROM identity").get()?.version === 2) initWorlds(db)
        if (db.prepare("SELECT version FROM identity").get()?.version === 3) initSharedProps(db)
    }
    function open(id: string, readOnly: boolean) {
        const name = file(id)
        if (!fs.existsSync(name)) throw Error("Project store unavailable")
        const db = new DatabaseSync(name, { readOnly })
        try {
            if (db.prepare("SELECT project FROM identity WHERE version IN (1,2,3,4)").get()?.project !== id) throw Error("Wrong project store")
            return db
        } catch (e) {
            db.close()
            throw e
        }
    }
    function readRows(id: string) {
        const db = open(id, true)
        try {
            return rows(db)
        } finally {
            db.close()
        }
    }
    // Reserve the filename exclusively. The project identity and its history become visible together.
    function provision(
        id: string,
        records: RecordRow[],
        media?: z.infer<typeof mediaArchive>,
        worlds: WorldRecord[] = [],
        sharedProps: Entry[] = []
    ) {
        const target = file(id)
        fs.mkdirSync(root, { recursive: true, mode: 0o700 })
        fs.writeFileSync(target, "", { flag: "wx", mode: 0o600 })
        try {
            const db = new DatabaseSync(target)
            try {
                db.exec(`BEGIN;
                    CREATE TABLE identity (project TEXT PRIMARY KEY, version INTEGER NOT NULL);
                    CREATE TABLE revisions (id TEXT NOT NULL, revision INTEGER NOT NULL, recipe TEXT NOT NULL,
                        subject TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(id,revision));`)
                db.prepare("INSERT INTO identity VALUES(?,1)").run(id)
                initMedia(db)
                initWorlds(db)
                initSharedProps(db)
                if (media) restoreMedia(db, media)
                for (const r of records) append(db, r)
                const history = sqliteWorlds(db)
                const latest = new Map<string, number>()
                const pins = new Set<string>()
                for (const r of worlds) {
                    const w = parseWorld(r.world)
                    if (w.revision !== (latest.get(w.id) ?? 0) + 1) throw Error("Invalid world revision sequence")
                    checkWorldMedia(sqliteMedia(db), r)
                    for (const ref of worldRefs(w)) if (ref.mode === "pinned") pins.add(ref.asset + "@" + ref.revision)
                    history.add(r)
                    latest.set(w.id, w.revision)
                }
                const privateIds = new Set(records.map((r) => r.data.id))
                for (const e of sharedProps) {
                    if (privateIds.has(e.id) || !pins.delete(e.id + "@" + e.revision)) throw Error("Invalid shared prop in backup")
                    history.archiveProp(e)
                }
                db.exec("COMMIT")
            } finally {
                db.close()
            }
        } catch (error) {
            fs.unlinkSync(target)
            throw error
        }
    }
    const store: RevisionStore = {
        async read(id) {
            return readRows(id).map((r) => r.data)
        },
        async readWorlds(id, fn) {
            const db = open(id, true)
            try {
                db.exec("BEGIN")
                if (Number(db.prepare("SELECT version FROM identity").get()?.version) < 3)
                    return fn({ get: () => undefined, list: () => [], sharedProp: () => undefined })
                return fn(sqliteWorlds(db))
            } finally {
                db.close()
            }
        },
        async readMedia(id, fn) {
            const db = open(id, true)
            try {
                db.exec("BEGIN")
                if (db.prepare("SELECT version FROM identity").get()?.version === 1)
                    return fn({ blob: () => undefined, texture: () => undefined, textures: () => [], terrain: () => undefined })
                return fn(sqliteMedia(db))
            } finally {
                db.close()
            }
        },
        async write(id, subject, fn) {
            const db = open(id, false)
            try {
                const end = Date.now() + waitMs
                for (;;) {
                    try {
                        db.exec("BEGIN IMMEDIATE")
                        break
                    } catch (e) {
                        if ((e as { errcode?: number }).errcode !== 5) throw e
                        if (Date.now() >= end) throw Error("Project writer busy")
                        await delay(25)
                    }
                }
                upgrade(db)
                const entries = rows(db).map((r) => r.data)
                const result = await fn({
                    entries,
                    media: sqliteMedia(db),
                    worlds: sqliteWorlds(db),
                    save(asset, assetId, base) {
                        const data = entry.parse({ id: assetId, asset, revision: base + 1 })
                        append(db, record.parse({ data, subject, at: new Date().toISOString() }))
                        return data
                    },
                })
                db.exec("COMMIT")
                return result
            } finally {
                // Closing an uncommitted connection rolls back all staged revisions.
                db.close()
            }
        },
    }
    return {
        store,
        create(id: string, initial: Entry[] = []) {
            const at = new Date().toISOString()
            provision(
                id,
                initial.map((data) => record.parse({ data, subject: "forma-import", at })).sort((a, b) => a.data.revision - b.data.revision)
            )
        },
        backup(id: string, destination: string) {
            const db = open(id, true)
            let payload: string
            try {
                db.exec("BEGIN")
                const records = rows(db)
                const version = db.prepare("SELECT version FROM identity").get()!.version
                payload = JSON.stringify({
                    version,
                    projectId: id,
                    records,
                    ...(version === 1 ? {} : { media: backupMedia(db) }),
                    ...(version === 3 || version === 4 ? { worlds: backupWorlds(db) } : {}),
                    ...(version === 4 ? { sharedProps: backupSharedProps(db) } : {}),
                })
            } finally {
                db.close()
            }
            const checksum = digest(payload)
            fs.writeFileSync(destination, JSON.stringify({ payload, checksum }), { flag: "wx", mode: 0o600, flush: true })
            return checksum
        },
        restore(id: string, source: string, checksum: string) {
            const data = JSON.parse(fs.readFileSync(source, "utf8"))
            if (data.checksum !== checksum || digest(data.payload) !== checksum) throw Error("Backup checksum mismatch")
            const saved = archive.parse(JSON.parse(data.payload))
            if (saved.projectId !== id) throw Error("Wrong backup project")
            provision(
                id,
                saved.records,
                saved.version === 1 ? undefined : saved.media,
                "worlds" in saved ? saved.worlds : [],
                saved.version === 4 ? saved.sharedProps : []
            )
        },
    }
}
