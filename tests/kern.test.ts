import assert from "node:assert/strict"
import test from "node:test"
import { emptyWorld, applyWorldEdits } from "../src/worlds/schema"
import { worldPack, type PackFile } from "../src/worlds/export"

const opts = { kern: true, entries: [], approved: () => undefined }
const read = (files: PackFile[], name: string) => JSON.parse(new TextDecoder().decode(files.find(f => f.name === name)!.data))
const base = emptyWorld("Kern", "kern_test")
test("Kern transforms, radii, shear and reproducible files", async () => {
    const w = applyWorldEdits(base, [
        {op:"add", coll:"groups", item:{id:"grp",position:[1,0,0],scale:[2,3,2]}},
        ...["box","sphere","capsule","cylinder"].map(shape => ({op:"add" as const,coll:"colliders" as const,item:{shape,id:shape,parent:"grp",position:[1,1,1],size:[1,4,1],scale:2}})),
        {op:"add",coll:"colliders",item:{shape:"box",id:"col1",parent:"grp",rotation:[0.5,0,0],position:[0,0,0],size:[1,1,1]}},
    ])
    const {files} = await worldPack(w,opts)
    assert.deepEqual(files,(await worldPack(w,opts)).files)
    const [,box,sphere,capsule,cylinder,hull] = read(files,"colliders.json").colliders
    assert.deepEqual(box.c,[3,3,2])
    assert.deepEqual(box.s,[4,24,4])
    assert.deepEqual(sphere.s,[6,6,6])
    assert.deepEqual(capsule.s,[4,24,4])
    assert.deepEqual(cylinder.s,box.s)
    assert.equal(hull.points.length,8)
    await assert.rejects(worldPack(w,{...opts,previousChunks:{}}),/complete/)
})
test("marker identity and scalar metadata survive edits, zones use feet", async () => {
    const w = applyWorldEdits(base, ["spawn","checkpoint","goal","trigger"].map(kind => ({
        op:"add",coll:"markers",item:{id:kind,kind,position:[1,2,3],yaw:1,data:{team:"red",index:2,active:true}}
    })))
    const {files} = await worldPack(applyWorldEdits(w,[{op:"update",coll:"markers",id:"checkpoint",patch:{id:"other",size:[4,6,2]}}]),opts)
    const markers = read(files,"markers.json").markers
    assert.deepEqual(markers[1].data,w.markers[1].data)
    const zones = read(files,"colliders.json").colliders.filter((c:{trigger:boolean})=>c.trigger)
    assert.deepEqual(zones.map((c:{id:string})=>c.id),["checkpoint","goal","trigger"])
    assert.deepEqual(zones[0].c,[1,5,3])
    assert.equal(zones[0].yaw,1)
})
import { TerrainState } from "../src/terrain/compose"
import { TileStore } from "../src/terrain/tiles"
import { runTerrainEdit } from "../src/terrain/edits"
test("navigation references solid geometry, excludes triggers and preserves terrain holes", async () => {
    const w = applyWorldEdits(base, [
        {op:"set_settings",settings:{navigation:{ground:"both"}}},
        {op:"add",coll:"markers",item:{id:"zone",kind:"trigger",position:[0,0,0]}},
        {op:"add",coll:"colliders",item:{id:"wall",position:[0,0,0],size:[1,2,3]}}
    ])
    const nav = read((await worldPack(w,opts)).files,"nav.json")
    assert.deepEqual(nav.nodes,["outside"])
    assert.deepEqual(nav.walkable,["col1"])
    assert.deepEqual(nav.drivable,nav.walkable)
    assert.deepEqual(nav.obstacles,["wall"])
    const terrain = new TerrainState(new TileStore())
    const flat = runTerrainEdit(base,"terrain_generate",{size:64,cell:1,chunk:16,seed:41,preset:"flat",water:false},terrain).world
    const hole = runTerrainEdit(flat,"terrain_sculpt",{tool:"hole",at:[4,4],radius:3,strength:1},terrain).world
    const {files} = await worldPack(hole,{...opts,terrain})
    const {colliders} = read(files,"colliders.json")
    assert.equal(colliders.length,1)
    assert.equal(colliders[0].holes,"terrain/holes.bin")
    assert.equal(read(files,"nav.json").terrain.nx,65)
})
test("surface coefficients are optional, nonnegative and profile-specific", async () => {
    const w = applyWorldEdits(base, [
        {op:"set_settings",settings:{surfaces:{grass:{friction:0,rollingResistance:0.03}}}},
        {op:"add",coll:"colliders",item:{id:"road",position:[0,0,0],size:[3,1,4],surface:"asphalt"}}
    ])
    const s = read((await worldPack(w,opts)).files,"surfaces.json")
    assert.deepEqual(s.materials.find((m:{id:string})=>m.id==="grass"),{id:"grass",friction:0,rollingResistance:0.03})
    assert.deepEqual(s.colliders,[{id:"col1",surface:"grass"},{id:"road",surface:"asphalt"}])
    assert.throws(()=>applyWorldEdits(w,[{op:"set_settings",settings:{surfaces:{grass:{friction:-1}}}}]))
    assert.ok(!(await worldPack(w,{...opts,kern:false})).files.some(f=>f.name==="surfaces.json"))
})
