import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {call} from '../../src/agents/ops.ts'
import {get,save,latestRevision} from '../../src/worlds/store.ts'
import {forms} from './forms.mts'
const maps=['zephyr.9','hafen.6']
const project='riptide-shooter',dir=import.meta.dirname+'/',root=path.resolve('../shooter')
process.env.FORMA_PROJECTS=path.resolve('output/riptide-props/projects.json')
process.env.FORMA_LIBRARY=path.resolve('library')
process.env.FORMA_WORLDS=path.resolve('worlds')
await call('game_register',{id:project,path:root})

for(const key of maps){
 const [map,r]=key.split('.'),expectedPinned=+r,revision=+r+1,id='sh-'+map
 const target={project,map}
 const w=get(id,+r)
 if(map==='zephyr'){
  let stripes=0
  for(const b of w.blocks.filter(b=>b.size[0]===5.98&&b.size[1]===1.47)){
   const [x,y,z]=b.position
   for(const a of w.blocks){
    const dx=a.position[0]-x,dz=Math.abs(a.position[2]-z)
    if(Math.abs(dx)>1.1||Math.abs(dz-1.71)>.01||Math.abs(a.size[1]-.112)>.001||a.size[2]!==.13)continue
    assert.equal(a.collider,'none')
    a.position[0]-=Math.sign(dx)*a.size[0]*.34
    a.size[0]*=.32
    stripes++
   }
  }
  assert.equal(stripes,24)
  for(const p of w.props.filter(p=>p.id.startsWith('rt-wing-')&&Math.abs(p.position[1]-.88)<.001)){
   p.position[2]-=Math.sign(p.yaw)*.69
   p.scale=.74
  }
 }else{
  const original=get(id,5)
  forms(original,map,()=>{})
  w.meshes=original.meshes
 }
 const current=latestRevision(id)
 if(current===expectedPinned)save(w,expectedPinned)
 else assert.equal(current,revision)
 assert.deepEqual(get(id,revision),JSON.parse(JSON.stringify({...w,revision})))
 const pin=JSON.parse(fs.readFileSync(root+'/forma.config.json','utf8')).maps.find(x=>x.id===map).world.revision
 if(pin===revision)continue
 assert.equal(pin,expectedPinned)
 const perf=await call('world_performance',{id,revision,measure:true})
 fs.writeFileSync(dir+map+'-polish-performance.json',JSON.stringify(perf,null,2))
 console.log(map,perf.measured,perf.suggestions?.slice(0,2))
 assert.ok(perf.measured.triangles>0)
 const diff=await call('game_diff',{...target,to:revision})
 fs.writeFileSync(dir+map+'-polish-diff.json',JSON.stringify(diff,null,2))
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
