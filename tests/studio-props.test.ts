import { encodePng } from "../src/terrain/png"
import { terrainSchema } from "../src/terrain/schema"
import { blobHash, encodeTile, newF32, newU8 } from "../src/terrain/tiles"
import { putTexture } from "../src/textures/store"
import { DatabaseSync } from "node:sqlite"

import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test, { type TestContext } from "node:test"
import { setTimeout as delay } from "node:timers/promises"
import { fixture, lampId, privateRecipe } from "../tools/studio-targets"
import { sqliteRevisions } from "../src/library/sqlite-revisions"
import { studioProps, type StudioIdentity } from "../src/library/studio-props"
import { emptyWorld, parseWorld } from "../src/worlds/schema"

const q = { query: "Quay Seat" }
function setup(t: TestContext) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "forma-private-"))
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    const { a } = fixture(root)
    const directory = path.join(root, "databases")
    const admin = sqliteRevisions(directory)
    admin.create("alpha")
    admin.create("beta")
    let enabled = true
    const identity: StudioIdentity<string> = {
        async authenticate(token) {
            return enabled && ["alice", "bob", "viewer"].includes(token) ? token : null
        },
        async membership(subject, projectId) {
            if (projectId !== (subject === "bob" ? "beta" : "alpha")) return null
            return { subject, projectId, role: subject === "viewer" ? "reader" : "editor" }
        },
    }
    const connect = (folder = directory) => studioProps(identity, sqliteRevisions(folder).store, a.shared)
    const api = connect()
    return {
        root,
        admin,
        connect,
        api,
        alice: api("alice", "alpha"),
        bob: api("bob", "beta"),
        revoke() {
            enabled = false
        },
    }
}

test("Studio authorizes every action, isolates IDs and validates scoped exports", async (t) => {
    const { api, alice, bob } = setup(t)
    const reader = api("viewer", "alpha")
    assert.throws(() => api("alice", "../alpha"))
    for (const denied of [api("alice", "beta"), api("forged", "alpha")]) {
        await assert.rejects(denied.resolve(q), /Access denied/)
        await assert.rejects(denied.load(lampId), /Access denied/)
    }
    await assert.rejects(reader.resolve(q, privateRecipe), /Access denied/)
    const r = await alice.resolve(q, privateRecipe)
    assert.equal(r.status, "created")
    const { id } = r.hit
    assert.equal((await reader.load(id)).revision, 1)
    await assert.rejects(reader.revise(id, 1, privateRecipe()), /Access denied/)
    await assert.rejects(alice.revise(lampId, 1, privateRecipe()), /Unknown private/)
    assert.equal((await bob.resolve(q)).status, "missing")
    await assert.rejects(bob.load(id, 1), /Unknown asset/)
    const w = parseWorld({
        ...emptyWorld("Studio", "studio"),
        revision: 1,
        props: [id, lampId].map((asset, i) => ({ id: "prop" + i, ref: { asset, revision: 1, mode: "pinned" }, position: [i ? 4 : -4, 0, 0] })),
        markers: [{ id: "start", kind: "spawn", position: [0, 0, 0] }],
    })
    const pack = await reader.exportKern(w)
    assert.equal((pack.manifest.stats as { libraryProps: number }).libraryProps, 2)
    await assert.rejects(bob.exportKern(w), /missing asset/)
})
test("Independent connections serialize the same request and stale updates", async (t) => {
    const { connect, alice, admin } = setup(t)
    let calls = 0
    const model = async () => {
        calls++
        await delay(60)
        return privateRecipe()
    }
    const other = connect()("alice", "alpha")
    const results = await Promise.all([alice.resolve(q, model), other.resolve(q, model), alice.resolve(q, model)])
    assert.equal(calls, 1)
    assert.deepEqual(results.map((r) => r.status).sort(), ["created", "exact", "exact"])
    const [saved] = await admin.store.read("alpha")
    for (const r of results) {
        assert.ok("hit" in r)
        assert.equal(r.hit.id, saved.id)
        assert.equal(r.hit.revision, 1)
    }
    const edits = await Promise.allSettled([alice.revise(saved.id, 1, privateRecipe()), other.revise(saved.id, 1, privateRecipe())])
    assert.equal(edits.filter((e) => e.status === "fulfilled").length, 1)
    assert.match(String(edits.find((e) => e.status === "rejected")?.reason), /Version conflict/)
    assert.equal((await admin.store.read("alpha")).length, 2)
})
test("A failed modeller releases the writer, revoked access rolls back staged data", async (t) => {
    const { alice, admin, revoke } = setup(t)
    await assert.rejects(
        alice.resolve(q, () => {
            throw Error("broken")
        }),
        /broken/
    )
    await assert.rejects(
        alice.resolve(q, () => {
            revoke()
            return privateRecipe()
        }),
        /Access denied/
    )
    assert.deepEqual(await admin.store.read("alpha"), [])
    await assert.rejects(alice.resolve(q), /Access denied/)
})
test("Reopen, verify and restore all revisions without overwriting an existing project", async (t) => {
    const { root, admin, alice, connect } = setup(t)
    const r = await alice.resolve(q, privateRecipe)
    assert.equal(r.status, "created")
    const id = r.hit.id
    await alice.revise(id, 1, { ...privateRecipe(), width: 1.5 })
    assert.equal((await connect()("alice", "alpha").load(id)).revision, 2)
    const target = path.join(root, "backup.json")
    const checksum = admin.backup("alpha", target)
    const folder = path.join(root, "restored")
    const recovery = sqliteRevisions(folder)
    await assert.rejects(recovery.store.read("alpha"), /unavailable/)
    assert.throws(() => recovery.restore("beta", target, checksum), /Wrong backup/)
    assert.throws(() => recovery.restore("alpha", target, "wrong"), /checksum/)
    recovery.restore("alpha", target, checksum)
    assert.throws(() => recovery.restore("alpha", target, checksum), /EEXIST/)
    assert.deepEqual(await recovery.store.read("alpha"), await admin.store.read("alpha"))
    const restored = connect(folder)("alice", "alpha")
    assert.equal((await restored.load(id, 2)).asset.width, 1.5)
    const retry = await restored.resolve(q, () => assert.fail("duplicate"))
    assert.equal(retry.status, "exact")
    assert.equal(retry.hit.revision, 1)
})

test("Writer timeout never invokes the modeller or blocks another project", async (t) => {
    const { root, admin, bob, connect } = setup(t)
    const impatient = sqliteRevisions(path.join(root, "databases"), 5)
    await admin.store.write("alpha", "alice", async () => {
        await assert.rejects(
            impatient.store.write("alpha", "alice", async () => assert.fail("unexpected write")),
            /busy/
        )
        assert.equal((await bob.resolve(q, privateRecipe)).status, "created")
    })
    const session = connect()("alice", "alpha")
    assert.equal((await session.resolve(q)).status, "missing")
})
function terrainFixture() {
    const png = encodePng(4, 4, new Uint8Array(64).fill(177), { bits: 8, channels: 4 })
    const heights = newF32()
    heights[4 * 64 + 4] = 2
    const hole = newU8()()
    hole[8 * 64 + 8] = 1
    const paint = newU8(2)()
    paint.set([1, 255], 2 * 6)
    const tiles = [encodeTile(heights), encodeTile(hole), encodeTile(paint, 2)]
    const blobs = new Map(tiles.map((bytes) => [blobHash(bytes), bytes]))
    const [rise, gap, color] = [...blobs.keys()]
    const terrain = terrainSchema.parse({
        size: [32, 32],
        origin: [0, 0],
        cell: 1,
        chunk: 16,
        style: "smooth",
        holes: { "0_0": gap },
        protect: { "0_0": gap },
        layers: [
            { id: "ridge", name: "Ridge", kind: "sculpt", tiles: { "0_0": rise } },
            { id: "paint", name: "Paint", kind: "paint", tiles: { "0_0": color } },
        ],
    })
    terrain.materials[0].texture = blobHash(png)
    return { terrain, png, blobs, rise }
}

test("Project terrain and both PNG reference formats survive reopen and backup with identical Kern output", async (t) => {
    const { root, alice, admin, connect, api, bob } = setup(t)
    const { terrain, png, blobs } = terrainFixture()
    const { texture, created } = await alice.putTexture(png, "Slate")
    assert.equal(created, true)
    assert.equal(texture.hash, terrain.materials[0].texture)
    assert.equal((await alice.putTexture(png)).created, false)
    const reader = api("viewer", "alpha")
    await assert.rejects(reader.putTexture(png), /Access denied/)
    await assert.rejects(reader.saveTerrain("island", 0, terrain, blobs), /Access denied/)
    assert.equal((await alice.saveTerrain("island", 0, terrain, blobs)).revision, 1)
    const latest = await alice.saveTerrain("island", 1, { ...terrain, holes: {} })
    assert.equal(latest.revision, 2)
    assert.equal((await reader.loadTerrain("island")).revision, 2)
    const loaded = await connect()("alice", "alpha").loadTerrain("island", 1)
    assert.deepEqual(loaded.terrain, terrain)
    assert.deepEqual(loaded.blobs.get(texture.hash), png)
    for (const [hash, bytes] of blobs) assert.deepEqual(loaded.blobs.get(hash), bytes)
    const world = parseWorld({
        ...emptyWorld("Island", "island"),
        revision: 1,
        terrain: loaded.terrain,
        materials: { paving: { color: "#ffffff", texture: { id: texture.id, tile: [2, 2] } } },
        blocks: [{ id: "floor", position: [12, 0, 12], size: [2, 0.2, 2], material: "paving" }],
        markers: [{ id: "start", kind: "spawn", position: [16, 0, 16] }],
    })
    const pack = await reader.exportKern(world)
    const bytes = (name: string) => Buffer.from(pack.files.find((f) => f.name === name)!.data)
    assert.ok(bytes("world.glb").includes(png))
    assert.ok(bytes("terrain/textures/" + texture.hash + ".png").equals(png))
    assert.ok(bytes("terrain/holes.bin").some(Boolean))
    assert.ok(bytes("terrain/heights.bin").some(Boolean))
    assert.ok(JSON.parse(bytes("colliders.json").toString()).colliders.some((c: { shape: string }) => c.shape === "heightfield"))
    await assert.rejects(bob.loadTerrain("island", 1), /Missing project terrain/)
    await assert.rejects(bob.getTexture(texture.id), /Missing project texture/)
    assert.deepEqual(await bob.listTextures(), [])
    await assert.rejects(bob.exportKern(world), /Missing project texture/)
    await bob.putTexture(png, "Other name")
    await assert.rejects(bob.exportKern(world), /Missing project terrain blob/)
    await bob.saveTerrain("island", 0, terrainSchema.parse({ size: [32, 32] }))
    assert.equal((await bob.loadTerrain("island")).blobs.size, 0)
    assert.equal((await reader.listTextures())[0].name, "Slate")
    const dest = path.join(root, "terrain-backup.json")
    const sum = admin.backup("alpha", dest)
    const folder = path.join(root, "new")
    sqliteRevisions(folder).restore("alpha", dest, sum)
    const restored = connect(folder)("alice", "alpha")
    assert.deepEqual((await restored.getTexture(texture.id)).bytes, png)
    assert.deepEqual(await restored.loadTerrain("island", 1), loaded)
    assert.equal((await restored.loadTerrain("island")).revision, 2)
    assert.deepEqual((await restored.exportKern({ ...world, terrain: undefined }, 1)).files, pack.files)
    await assert.rejects(restored.exportKern(world, 3), /Missing project terrain/)
    const second = await restored.exportKern(world, 2)
    assert.ok(!second.files.some((f) => f.name === "terrain/holes.bin"))
})

test("Missing, malformed or conflicting project data cannot be saved or resolved from global stores", async (t) => {
    const { root, alice } = setup(t)
    const { terrain, png, blobs, rise } = terrainFixture()
    const old = process.env.FORMA_TEXTURES
    t.after(() => {
        if (old === undefined) delete process.env.FORMA_TEXTURES
        else process.env.FORMA_TEXTURES = old
    })
    process.env.FORMA_TEXTURES = path.join(root, "global")
    const { texture } = putTexture(png)
    const corrupt = png.slice()
    corrupt[32] ^= 1
    await assert.rejects(alice.putTexture(corrupt), /Invalid PNG chunk/)
    const w = parseWorld({
        ...emptyWorld("Test", "test"),
        revision: 1,
        materials: { paving: { color: "#ffffff", texture: { id: texture.id, tile: [1, 1] } } },
    })
    await assert.rejects(alice.exportKern(w), /Missing project texture/)
    await assert.rejects(alice.putTexture(png.subarray(0, 24)), /PNG/)
    await assert.rejects(alice.saveTerrain("test", 0, terrain, blobs), /Missing project terrain blob/)
    await assert.rejects(alice.loadTerrain("test"), /Missing project terrain/)
    blobs.set(blobHash(png), png)
    await assert.rejects(alice.saveTerrain("test", 0, terrain, new Map(blobs).set(rise, png)), /hash mismatch/)
    await assert.rejects(alice.saveTerrain("test", 0, { ...terrain, holes: { "0_0": rise } }, blobs), /layout/)
    const results = await Promise.allSettled([alice.saveTerrain("test", 0, terrain, blobs), alice.saveTerrain("test", 0, terrain, blobs)])
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1)
    assert.match(String(results.find((r) => r.status === "rejected")?.reason), /version conflict/)
    assert.equal((await alice.loadTerrain("test")).revision, 1)
})

test("Existing v1 project database upgrades without replacing its prop revisions", async (t) => {
    const { root, alice } = setup(t)
    const r = await alice.resolve(q, privateRecipe)
    assert.equal(r.status, "created")
    const dir = path.join(root, "databases")
    for (const file of fs.readdirSync(dir)) {
        const db = new DatabaseSync(path.join(dir, file))
        try {
            db.exec(
                "DROP TABLE shared_props; DROP TABLE worlds; DROP TABLE blobs; DROP TABLE textures; DROP TABLE terrains; UPDATE identity SET version=1"
            )
        } finally {
            db.close()
        }
    }
    assert.deepEqual(await alice.listTextures(), [])
    assert.deepEqual(await alice.listWorlds(), [])
    await alice.saveWorld(emptyWorld("Legacy", "legacy"), 0)
    assert.equal((await alice.loadWorld("legacy")).world.revision, 1)
    await alice.putTexture(terrainFixture().png)
    assert.equal((await alice.listTextures()).length, 1)
    assert.equal((await alice.load(r.hit.id)).revision, 1)
})
test("Full project world history pins dependencies and survives restore with byte-identical Kern files", async (t) => {
    const { root, alice, api, bob, admin, connect } = setup(t)
    const reader = api("viewer", "alpha")
    const r = await alice.resolve(q, privateRecipe)
    assert.equal(r.status, "created")
    const { id } = r.hit
    const { terrain, png, blobs } = terrainFixture()
    const { texture } = await alice.putTexture(png, "Basalt")
    await alice.saveTerrain("island", 0, terrain, blobs)
    const world = parseWorld({
        ...emptyWorld("Island", "island"),
        materials: { paving: { color: "#ffffff", texture: { id: texture.id, tile: [2, 2] } } },
        groups: [{ id: "plaza", position: [12, 0, 12] }],
        blocks: [{ id: "floor", position: [0, 0, 0], parent: "plaza", size: [2, 0.2, 2], material: "paving" }],
        props: [
            { id: "seat", position: [14, 0, 12], ref: { asset: id, mode: "latest" } },
            { id: "lamp", position: [10, 0, 12], ref: { asset: lampId, mode: "approved" } },
        ],
        markers: [
            { id: "start", kind: "spawn", position: [16, 0, 16] },
            ...[8, 12, 16].map((x) => ({ id: "goal" + x, kind: "goal", position: [x, 0, 20], size: [1, 2, 1] })),
        ],
        colliders: [{ id: "barrier", position: [24, 1, 24], size: [2, 2, 2] }],
    })
    await assert.rejects(reader.saveWorld(world, 0, 1), /Access denied/)
    await assert.rejects(alice.saveWorld(world, 0, 2), /Missing project terrain/)
    assert.deepEqual(await reader.listWorlds(), [])
    const first = await alice.saveWorld(world, 0, 1)
    assert.equal(first.subject, "alice")
    assert.equal(first.world.revision, 1)
    assert.equal(first.terrainRevision, 1)
    assert.equal(world.props[0].ref?.mode, "latest")
    for (const p of first.world.props) assert.deepEqual(p.ref, { asset: p.id === "seat" ? id : lampId, mode: "pinned", revision: 1 })
    assert.deepEqual(await reader.loadWorld("island"), first)
    const pack = await reader.exportWorldKern("island", 1)
    assert.deepEqual(pack.files, (await alice.exportKern(first.world)).files)
    const colliders = JSON.parse(Buffer.from(pack.files.find((f) => f.name === "colliders.json")!.data).toString()).colliders
    assert.ok(colliders.some((c: { id: string }) => c.id === "barrier"))
    assert.ok(colliders.some((c: { shape: string }) => c.shape === "heightfield"))
    assert.deepEqual(await bob.listWorlds(), [])
    await assert.rejects(bob.loadWorld("island"), /Missing project world/)
    await assert.rejects(bob.exportWorldKern("island", 1), /Missing project world/)
    await assert.rejects(bob.saveWorld(world, 0), /project asset/)
    const beta = await bob.saveWorld(emptyWorld("Private beta", "island"), 0)
    assert.deepEqual(await bob.loadWorld("island"), beta)
    assert.equal((await bob.loadWorld("island")).world.name, "Private beta")
    await alice.revise(id, 1, { ...privateRecipe(), width: 1.5 })
    await alice.saveTerrain("island", 1, { ...terrain, holes: {} })
    const second = await alice.saveWorld({ ...world, name: "Island II", revision: 1 }, 1, 2)
    assert.equal(second.world.props[0].ref?.revision, 2)
    assert.deepEqual((await reader.listWorlds())[0], {
        id: "island",
        name: "Island II",
        revision: 2,
        revisions: [1, 2],
        terrainRevision: 2,
        subject: "alice",
        at: second.at,
    })
    assert.deepEqual((await connect()("alice", "alpha").exportWorldKern("island", 1)).files, pack.files)
    const target = path.join(root, "worlds.json")
    const checksum = admin.backup("alpha", target)
    const dir = path.join(root, "restored-worlds")
    sqliteRevisions(dir).restore("alpha", target, checksum)
    const restored = connect(dir)("viewer", "alpha")
    assert.deepEqual(await restored.loadWorld("island", 1), first)
    assert.deepEqual(await restored.loadWorld("island"), second)
    assert.deepEqual((await restored.exportWorldKern("island", 1)).files, pack.files)
    assert.deepEqual((await restored.exportWorldKern("island")).files, (await reader.exportWorldKern("island", 2)).files)
})
test("World updates reject conflicts, malformed documents and missing project dependencies", async (t) => {
    const { alice, connect, revoke } = setup(t)
    const world = emptyWorld("Garden", "garden")
    await alice.saveWorld(world, 0)
    const other = connect()("alice", "alpha")
    const updates = await Promise.allSettled([alice.saveWorld({ ...world, name: "A" }, 1), other.saveWorld({ ...world, name: "B" }, 1)])
    assert.equal(updates.filter((x) => x.status === "fulfilled").length, 1)
    assert.match(String(updates.find((x) => x.status === "rejected")?.reason), /version conflict/)
    await assert.rejects(alice.loadWorld("garden", 3), /Missing project world/)
    await assert.rejects(alice.saveWorld({ ...world, id: "../invalid" }, 0))
    await assert.rejects(alice.saveWorld({ ...world, terrain: terrainFixture().terrain }, 2), /Missing project terrain blob/)
    const missing = parseWorld({ ...world, materials: { test: { color: "#aaaaaa", texture: { id: "a".repeat(64), tile: [1, 1] } } } })
    await assert.rejects(alice.saveWorld(missing, 2), /Missing project texture/)
    assert.deepEqual((await alice.listWorlds())[0].revisions, [1, 2])
    revoke()
    await assert.rejects(alice.loadWorld("garden"), /Access denied/)
    await assert.rejects(alice.listWorlds(), /Access denied/)
    await assert.rejects(alice.exportWorldKern("garden"), /Access denied/)
    await assert.rejects(alice.saveWorld(world, 2), /Access denied/)
})
test("A v2 backup and live database can both acquire worlds without losing media", async (t) => {
    const { root, alice, admin, connect } = setup(t)
    const { png, blobs, terrain } = terrainFixture()
    const { texture } = await alice.putTexture(png)
    await alice.saveTerrain("shore", 0, terrain, blobs)
    const dir = path.join(root, "databases")
    for (const file of fs.readdirSync(dir)) {
        const db = new DatabaseSync(path.join(dir, file))
        try {
            db.exec("DROP TABLE shared_props; DROP TABLE worlds; UPDATE identity SET version=2")
        } finally {
            db.close()
        }
    }
    assert.deepEqual(await alice.listWorlds(), [])
    const target = path.join(root, "v2.json")
    const sum = admin.backup("alpha", target)
    const recovered = path.join(root, "from-v2")
    sqliteRevisions(recovered).restore("alpha", target, sum)
    for (const session of [alice, connect(recovered)("alice", "alpha")]) {
        await session.saveWorld(emptyWorld("Shore", "shore"), 0, 1)
        assert.deepEqual((await session.loadWorld("shore")).world.terrain, terrain)
        assert.deepEqual((await session.getTexture(texture.id)).bytes, png)
    }
})
function lampWorld(id = "square") {
    return parseWorld({
        ...emptyWorld("Square", id),
        props: [{ id: "streetlight", position: [4, 0, 0], ref: { asset: lampId, mode: "approved" } }],
        markers: [{ id: "spawn", kind: "spawn", position: [0, 0, 0] }],
    })
}
function setApproval(root: string, approvedRevision?: number) {
    fs.writeFileSync(
        path.join(root, "shared", "meta", lampId + ".json"),
        JSON.stringify({ id: lampId, status: approvedRevision ? "Approved" : "Archived", approvedRevision })
    )
}

test("Stored world exports survive changing approvals, withdrawal, removal and offline restore", async (t) => {
    const { root, alice, api, bob, admin, connect } = setup(t)
    const reader = api("viewer", "alpha")
    const first = await alice.saveWorld(lampWorld(), 0)
    const before = await reader.exportWorldKern("square", 1)
    assert.deepEqual(before.files, (await alice.exportKern(first.world)).files)
    setApproval(root, 2)
    const second = await alice.saveWorld(lampWorld(), 1)
    assert.equal(second.world.props[0].ref?.revision, 2)
    const after = await reader.exportWorldKern("square", 2)
    assert.deepEqual(after.files, (await alice.exportKern(second.world)).files)
    assert.deepEqual((await reader.exportWorldKern("square", 1)).files, before.files)
    setApproval(root)
    assert.equal((await alice.resolve({ query: "Lantern" })).status, "missing")
    await assert.rejects(alice.load(lampId, 1), /Unknown asset/)
    await assert.rejects(alice.revise(lampId, 1, privateRecipe()), /Unknown private/)
    await assert.rejects(alice.exportKern(first.world), /missing asset/)
    await assert.rejects(alice.saveWorld({ ...first.world, id: "other" }, 0), /project asset/)
    await assert.rejects(bob.saveWorld(first.world, 0), /project asset/)
    await assert.rejects(bob.exportWorldKern("square", 1), /Missing project world/)
    await assert.rejects(reader.archiveWorldProps(), /Access denied/)
    await alice.saveWorld({ ...second.world, name: "New square" }, 2)
    assert.deepEqual(await alice.archiveWorldProps(), { archived: 0, existing: 2, missing: [] })
    assert.deepEqual(await admin.store.read("alpha"), [])
    fs.renameSync(path.join(root, "shared"), path.join(root, "offline"))
    assert.deepEqual((await reader.exportWorldKern("square", 1)).files, before.files)
    const backup = path.join(root, "archived.json")
    const checksum = admin.backup("alpha", backup)
    const payload = JSON.parse(JSON.parse(fs.readFileSync(backup, "utf8")).payload)
    assert.equal(payload.version, 4)
    assert.equal(payload.sharedProps.length, 2)
    const folder = path.join(root, "offline-restore")
    sqliteRevisions(folder).restore("alpha", backup, checksum)
    const restored = connect(folder)("viewer", "alpha")
    assert.deepEqual((await restored.exportWorldKern("square", 1)).files, before.files)
    assert.deepEqual((await restored.exportWorldKern("square", 2)).files, after.files)
})

test("Archive v3 worlds only at exact approved revisions, including terrain-only references", async (t) => {
    const { root, alice, admin, connect } = setup(t)
    const world = parseWorld({
        ...emptyWorld("Park", "park"),
        terrain: { size: [32, 32], foliage: [{ id: "lights", name: "Lamp", assets: [{ ref: { asset: lampId, mode: "approved" } }] }] },
    })
    await alice.saveWorld(world, 0)
    const before = await alice.exportWorldKern("park")
    for (const file of fs.readdirSync(path.join(root, "databases"))) {
        const db = new DatabaseSync(path.join(root, "databases", file))
        try {
            db.exec("DROP TABLE shared_props; UPDATE identity SET version=3")
        } finally {
            db.close()
        }
    }
    const target = path.join(root, "v3.json")
    const checksum = admin.backup("alpha", target)
    const recovery = path.join(root, "v3-restored")
    sqliteRevisions(recovery).restore("alpha", target, checksum)
    const restored = connect(recovery)("alice", "alpha")
    setApproval(root, 2)
    assert.deepEqual(await alice.archiveWorldProps(), { archived: 0, existing: 0, missing: [lampId + "@1"] })
    await assert.rejects(alice.exportWorldKern("park"), /Missing shared prop revision/)
    setApproval(root, 1)
    for (const session of [alice, restored]) {
        assert.deepEqual(await session.archiveWorldProps(), { archived: 1, existing: 0, missing: [] })
        assert.deepEqual(await session.archiveWorldProps(), { archived: 0, existing: 1, missing: [] })
    }
    setApproval(root)
    assert.deepEqual((await restored.exportWorldKern("park")).files, before.files)
    assert.deepEqual((await alice.exportWorldKern("park")).files, before.files)
})

test("World and shared props commit together or roll back together", async (t) => {
    const { alice, admin, root } = setup(t)
    const world = lampWorld()
    world.terrain = terrainFixture().terrain
    await assert.rejects(alice.saveWorld(world, 0), /Missing project terrain blob/)
    const backup = path.join(root, "rollback.json")
    admin.backup("alpha", backup)
    const data = JSON.parse(JSON.parse(fs.readFileSync(backup, "utf8")).payload)
    assert.deepEqual(data.sharedProps, [])
    assert.deepEqual(data.worlds, [])
})
