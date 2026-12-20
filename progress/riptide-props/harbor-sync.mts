import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {call} from '../../src/agents/ops.ts'
import {get,save,latestRevision} from '../../src/worlds/store.ts'
import {rebuild} from './harbor.mts'
const maps=process.argv.includes('--plinth')?['hafen.8']:['hafen.7']
const project='riptide-shooter',dir=import.meta.dirname+'/',root=path.resolve('../shooter')
process.env.FORMA_PROJECTS=path.resolve('output/riptide-props/projects.json')
process.env.FORMA_LIBRARY=path.resolve('library')
process.env.FORMA_WORLDS=path.resolve('worlds')
await call('game_register',{id:project,path:root})
for(const key of maps){
 const [map,r]=key.split('.'),expectedPinned=+r,revision=+r+1,id='sh-'+map
 const target={project,map}
 const w=get(id,+r)
 if(expectedPinned===7)rebuild(w)
 else{
  const source=get(id,7)
  rebuild(source,2.06)
  w.meshes.find(m=>m.id==='merged-rest-hm46c1').data=source.meshes.find(m=>m.id==='merged-rest-hm46c1').data
 }
 if(!process.argv.includes('--sync'))continue
 const current=latestRevision(id)
 if(current===expectedPinned)save(w,expectedPinned)
 else assert.equal(current,revision)
 assert.deepEqual(get(id,revision),JSON.parse(JSON.stringify({...w,revision})))
 const pin=JSON.parse(fs.readFileSync(root+'/forma.config.json','utf8')).maps.find(x=>x.id===map).world.revision
 if(pin===revision)continue
 assert.equal(pin,expectedPinned)
 const perf=await call('world_performance',{id,revision,measure:true})
 fs.writeFileSync(dir+map+'-r'+revision+'-final-performance.json',JSON.stringify(perf,null,2))
 console.log(map,perf.measured,perf.suggestions?.slice(0,2))
 assert.ok(perf.measured.triangles>0)
 const diff=await call('game_diff',{...target,to:revision})
 fs.writeFileSync(dir+map+'-r'+revision+'-final-diff.json',JSON.stringify(diff,null,2))
 console.log(map,diff.files.changed,diff.other)
 assert.equal(diff.from,expectedPinned)
 assert.equal(diff.to,revision)
 assert.ok(!diff.files.changed.some(f=>['colliders.json','markers.json','nav.json'].includes(f)))
 assert.ok(!diff.files.removed.length)
 if(process.argv.includes('--sync')){
  const result=await call('game_sync',{...target,revision,expectedPinned})
  console.log(map,result.revision,result.errors)
  assert.equal(result.errors,0)
 }
}
