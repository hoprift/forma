import { entry, type Entry } from "../../catalog"
import type { DatabaseSync, SQLOutputValue } from "node:sqlite"
import { parseWorld } from "../worlds/schema"
import { worldRecord, type WorldWriter, type WorldRecord, type WorldSummary } from "./project-worlds"

export function initWorlds(db: DatabaseSync) {
    db.exec(`CREATE TABLE worlds (
        id TEXT NOT NULL, revision INTEGER NOT NULL, name TEXT NOT NULL, subject TEXT NOT NULL,
        at TEXT NOT NULL, terrainRevision INTEGER, document TEXT NOT NULL, PRIMARY KEY(id,revision)
    );
    UPDATE identity SET version=3;`)
}

export function initSharedProps(db: DatabaseSync) {
    db.exec(`CREATE TABLE shared_props (
        id TEXT NOT NULL, revision INTEGER NOT NULL, recipe TEXT NOT NULL, PRIMARY KEY(id,revision)
    );
    UPDATE identity SET version=4;`)
}

function decodeProp(row: Row) {
    return entry.parse({ id: row.id, revision: row.revision, asset: JSON.parse(String(row.recipe)) })
}

export function backupSharedProps(db: DatabaseSync) {
    return db.prepare("SELECT * FROM shared_props ORDER BY id,revision").all().map(decodeProp)
}

type Row = Record<string, SQLOutputValue>
function decode(row: Row): WorldRecord {
    const world = parseWorld(JSON.parse(String(row.document)))
    if (world.id !== row.id || world.revision !== row.revision || world.name !== row.name) throw Error("Inconsistent project world")
    return {
        world,
        subject: String(row.subject),
        at: String(row.at),
        ...(row.terrainRevision === null ? {} : { terrainRevision: Number(row.terrainRevision) }),
    }
}

export function sqliteWorlds(db: DatabaseSync): WorldWriter {
    const current = db.prepare("SELECT version FROM identity").get()?.version === 4
    return {
        sharedProp(id, revision) {
            if (!current) return undefined
            const row = db.prepare("SELECT * FROM shared_props WHERE id=? AND revision=?").get(id, revision)
            return row && decodeProp(row)
        },
        archiveProp({ id, revision, asset }: Entry) {
            const recipe = JSON.stringify(asset)
            const saved = db.prepare("INSERT OR IGNORE INTO shared_props VALUES(?,?,?)").run(id, revision, recipe)
            if (!saved.changes && db.prepare("SELECT recipe FROM shared_props WHERE id=? AND revision=?").get(id, revision)?.recipe !== recipe)
                throw Error("Conflicting shared prop revision")
        },
        latestRevision(id) {
            return Number(db.prepare("SELECT MAX(revision) AS latest FROM worlds WHERE id=?").get(id)?.latest ?? 0)
        },
        get(id, revision) {
            const row =
                revision === undefined
                    ? db.prepare("SELECT * FROM worlds WHERE id=? ORDER BY revision DESC LIMIT 1").get(id)
                    : db.prepare("SELECT * FROM worlds WHERE id=? AND revision=?").get(id, revision)
            return row && decode(row)
        },
        list() {
            const out = new Map<string, WorldSummary>()
            for (const row of db.prepare("SELECT id, revision, name, subject, at, terrainRevision FROM worlds ORDER BY id, revision").all()) {
                const id = String(row.id),
                    revision = Number(row.revision)
                const revisions = out.get(id)?.revisions ?? []
                revisions.push(revision)
                out.set(id, {
                    id,
                    revision,
                    revisions,
                    name: String(row.name),
                    subject: String(row.subject),
                    at: String(row.at),
                    ...(row.terrainRevision === null ? {} : { terrainRevision: Number(row.terrainRevision) }),
                })
            }
            return [...out.values()]
        },
        add({ world, subject, at, terrainRevision }) {
            db.prepare("INSERT INTO worlds VALUES(?,?,?,?,?,?,?)").run(
                world.id,
                world.revision,
                world.name,
                subject,
                at,
                terrainRevision ?? null,
                JSON.stringify(world)
            )
        },
    }
}

export function backupWorlds(db: DatabaseSync) {
    return db
        .prepare("SELECT * FROM worlds ORDER BY id, revision")
        .all()
        .map((row) => worldRecord.parse(decode(row)))
}
