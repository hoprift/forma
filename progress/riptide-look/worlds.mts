import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {call} from '../../src/agents/ops.ts'
import {get,save,latestRevision} from '../../src/worlds/store.ts'
import {maps} from './inventory.mts'
const project='riptide-shooter',dir=import.meta.dirname+'/',root=path.resolve('../shooter')
process.env.FORMA_PROJECTS=path.resolve('output/riptide-look/projects.json')
process.env.FORMA_LIBRARY=path.resolve('library')
process.env.FORMA_WORLDS=path.resolve('worlds')
await call('game_register',{id:project,path:root})
const pins=JSON.parse(fs.readFileSync(dir+'pins.json','utf8'))
const styles={
 hafen:{preset:'tropical',sunColor:'#fff0cc',shallowColor:'#54dfcd',deepColor:'#116596',wind:.75,haze:.87},
 sirocco:{preset:'golden',sunColor:'#ffe4b2',shadowColor:'#aedfff',wind:1.04,haze:.88},
 nordkai:{preset:'neutral',sunColor:'#ffeacd',shadowColor:'#acd7ff',shallowColor:'#52cad2',deepColor:'#164774',wind:1.2,waveStrength:1.24,haze:.94},
 momiji:{preset:'golden',sunColor:'#ffca98',shadowColor:'#b9baff',wind:.74,haze:.86,saturation:1.04},
 frostwerk:{preset:'neutral',sunColor:'#cdeaff',shadowColor:'#92baff',haze:.91,exposure:1.09,saturation:1.08},
 pelagos:{preset:'tropical',sunColor:'#bdfff5',shadowColor:'#88ceff',wind:.28,waveStrength:.8,haze:.88,exposure:1.12},
 zephyr:{preset:'golden',sunColor:'#ffdaac',shadowColor:'#b9c9ff',wind:1.35,haze:.88}
}
for(const key of maps){
 const [map,r]=key.split('.'),expectedPinned=+r,revision=+r+1,id='sh-'+map
 const target={project,map}
 const w=get(id,+r)
 w.environment.style={sunIntensity:1.09,fillIntensity:.95,saturation:1.09,contrast:1.085,bloom:.52,exposure:1.055,...styles[map]}
 for(const p of w.props)if(pins[p.ref.asset])p.ref.revision=pins[p.ref.asset]
 if(map==='hafen'||map==='nordkai'){
  const b=w.blocks.find(b=>b.id===(map==='hafen'?'box-5ayqeh':'sea'))
  w.materials.riptide_sea={color:'#ffffff',roughness:.27,metalness:.08,opacity:1}
  b.material='riptide_sea'
 }
 const current=latestRevision(id)
 if(current===expectedPinned)save(w,expectedPinned)
 else assert.equal(current,revision)
 assert.deepEqual(get(id,revision),{...w,revision})
 const pin=JSON.parse(fs.readFileSync(root+'/forma.config.json','utf8')).maps.find(x=>x.id===map).world.revision
 if(pin===revision)continue
 assert.equal(pin,expectedPinned)
 const perf=await call('world_performance',{id,revision,measure:true})
 fs.writeFileSync(dir+map+'-performance.json',JSON.stringify(perf,null,2))
 console.log(map,perf.measured,perf.suggestions?.slice(0,2))
 assert.ok(perf.measured.triangles>0)
 const diff=await call('game_diff',{...target,to:revision})
 fs.writeFileSync(dir+map+'-diff.json',JSON.stringify(diff,null,2))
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
