import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {call} from '../../src/agents/ops.ts'
import {maps} from './inventory.mts'
import {get,latestRevision} from '../../src/worlds/store.ts'
import {entriesForId} from '../../library.ts'
import {setTimeout as wait} from 'node:timers/promises'
const project='riptide-shooter',dir=import.meta.dirname+'/',root=path.resolve('../shooter')
process.env.FORMA_PROJECTS=path.resolve('output/riptide-look/publish.json')
process.env.FORMA_LIBRARY=path.resolve('library')
process.env.FORMA_WORLDS=path.resolve('worlds')
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const pins=read(dir+'pins.json')
for(const x of read('output/riptide-look/static.json').items)
 assert.deepEqual(entriesForId(x.id).find(e=>e.revision===pins[x.id]).asset,x.asset)
await call('game_register',{id:project,path:root})
for(const key of maps){
 const [map,r]=key.split('.'),expectedPinned=+r,revision=+r+1,id='sh-'+map
 if(read(root+'/forma.config.json').maps.find(m=>m.id===map).world.revision===revision)continue
 const file=dir+map+'-diff.json'
 for(let i=0;i<240&&!fs.existsSync(file);i++)await wait(2000)
 const diff=read(file),p=read(dir+map+'-performance.json')
 assert.equal(p.revision,revision)
 assert.ok(p.measured.triangles>0)
 assert.equal(diff.world,id)
 assert.equal(diff.from,expectedPinned)
 assert.equal(diff.to,revision)
 assert.equal(latestRevision(id),revision)
 const world=get(id,revision)
 for(const prop of world.props)if(pins[prop.ref.asset])assert.equal(prop.ref.revision,pins[prop.ref.asset])
 assert.ok(diff.files.changed.every(f=>['world.json','props.glb','world.glb','forma-world.js','lights.json','manifest.json'].includes(f)))
 assert.ok(!diff.files.removed.length)
 const result=await call('game_sync',{project,map,revision,expectedPinned})
 console.log(map,result.revision,result.errors)
 assert.equal(result.errors,0)
 assert.equal(result.revision,revision)
}
