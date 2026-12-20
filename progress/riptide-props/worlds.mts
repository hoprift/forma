import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {call} from '../../src/agents/ops.ts'
import {get,save,latestRevision} from '../../src/worlds/store.ts'
import {forms} from './forms.mts'
const maps=['sirocco.10','nordkai.12','zephyr.8','pelagos.5','hafen.5','frostwerk.8']
const project='riptide-shooter',dir=import.meta.dirname+'/',root=path.resolve('../shooter')
process.env.FORMA_PROJECTS=path.resolve('output/riptide-props/projects.json')
process.env.FORMA_LIBRARY=path.resolve('library')
process.env.FORMA_WORLDS=path.resolve('worlds')
await call('game_register',{id:project,path:root})
const pins=JSON.parse(fs.readFileSync(dir+'pins.json','utf8'))

const models=JSON.parse(fs.readFileSync(dir+'models.json','utf8'))
const dims=Object.fromEntries(models.map(m=>[m.key,m.levels[0].size]))
const used=new Set()
for(const key of maps){
 const [map,r]=key.split('.'),expectedPinned=+r,revision=+r+1,id='sh-'+map
 const target={project,map}
 const w=get(id,+r),counts={},removed=new Set(),supports=new Set()
 const count=k=>counts[k]=(counts[k]||0)+1
 forms(w,map,k=>count('mesh-'+k))
 const both=[-1,1]
 for(const [i,b] of w.blocks.entries()){
  const [x,y,z]=b.position,[width,h,d]=b.size
  const size=b.size.map(n=>+n.toFixed(2)).join()
  const prev=w.blocks[i-1]
  function put(k,position,yaw=0,extra={},replace=false){
   assert.ok(pins[k]&&position.every(Number.isFinite))
   assert.ok(!b.dynamic)
   used.add(k)
   supports.add(b.id)
   const n=count(k)
   if(replace){
    assert.equal(b.collider,'none')
    removed.add(b.id)
   }
   w.props.push({id:replace?b.id:'rt-'+k+'-'+n,ref:pins[k],position,yaw,scale:1,collider:'none',...b.parent&&{parent:b.parent},...extra})
  }
  function face(k,side,dy,offset=0,axis=2,lip=0,replace=false){
   const p=[x,y+dy,z]
   p[axis]+=side*((replace?-b.size[axis]:b.size[axis])/2+dims[k][2]/2+lip-.014)
   p[2-axis]+=offset
   put(k,p,axis===0?side*Math.PI/2:side<0?Math.PI:0,{},replace)
  }
  function lid(k,top,dz=0){
   const [,height,depth]=dims[k]
   put(k,[x,top+depth/2-.016,z+dz+height/2],0,{rotation:[-Math.PI/2,0,0]})
  }
  if(map==='sirocco'){
   if(size==='0.075,0.94,0.09')b.position[2]=w.blocks[i-2].position[2]-Math.sign(z-w.blocks[i-2].position[2])*.1
   if(size==='1.24,2.1,0.09'||size==='1.08,0.94,0.09'){
    face(h<1?'window':b.color==='#087784'?'teal':'cedar',Math.sign(z-prev.position[2]),0,0,2,0,true)
   }
   if(size==='0.08,1.4,1.1')face('shutter',Math.sign(x-prev.position[0]),.043,0,0)
   for(const s of both){
    if(/^well[ab]$/.test(b.id)||size==='2.16,0.77,2.16')face('tile',s,(h-.61)/2)
    if(size==='2.48,1.31,1.51')face('souk',s,.07)
   }
  }
  if(map==='nordkai'){
   for(const s of both){
    if(/^(cargo|shed|stock)-[ab]$/.test(b.id)){
     for(const a of both)face('locker',s,.35,a*(width/2-.59),2,.008)
     face('serial',s,h-1,0,2,.07)
    }
    if(/^winch-[ab]$/.test(b.id))face('winch',s,.14)
    if(/^(dock|nets)-[ab]$/.test(b.id))face('net',s,.19)
    if(size==='1.47,1.12,2.68')face('net',s,.12,0,0)
    if(size==='2.17,1.14,1.5')face('crane',s,.07)
   }
   if(size==='0.46,2.88,0.5')face('buoyplate',-Math.sign(x),.31-y,0,0)
  }
  if(map==='hafen'){
   if(size==='0.72,0.69,0.72')put('lamp',[x,y-h,z],0,{scale:[1.35,1.413,1.35]},true)
   for(const s of both){
    if(size==='1.15,1.06,1.15')for(const a of both)face('shoe',s,.084,a*.41,2,.04)
    if(size==='1.14,0.68,1.14')face('ceramic',s,-.53,0,2,-.073)
    if(size==='3.85,1.04,1.3')face('fruit',s,.313,0,2,.04)
    if(size==='0.68,1.32,0.68')face('shoe',s,.81)
   }
  }

  if(map==='pelagos'){
   if(size==='1.58,1.84,1.58'){
    lid('valve',3.39)
    face('meter',Math.abs(x)>8?Math.sign(x):-Math.sign(x),.61,0,0,-.045)
   }
   if(size==='0.96,1.86,0.06')face('lever',Math.sign(z)*(Math.abs(z)>12.8?1:-1),.072)
   for(const s of both){
    if(['1.51,0.96,1.55','3.75,0.92,3.55','3.15,0.95,1.3','1.95,0.95,2.45','2.17,2.18,2.94','3.94,2.6,4'].includes(size))face('vent',s,.193)
    if(['5.35,2.42,1.75','3.18,2,2.14','3.94,2.6,4'].includes(size))face('grip',s,h*.58,0,0)
   }
  }
  if(map==='zephyr'){
   for(const s of both){
    if(['2.45,0.99,2.05','3.65,2.01,2.25','4.35,2.26,2.4','1.78,1,2.19','4.27,1,1.58'].includes(size)){
     face('lock',s,h*.6-.21,0,2,.048)
     face('handle',s,h*.49-.19,0,0)
    }
    if(size==='5.98,1.47,3.36'){
     face('counter',s,.51,1.61*s)
     face('wing',s,.54,-1.61*s)
    }
    if(size==='3.76,1.21,7.94'){
     lid('hvac',3.6,s*1.94)
     face('coupler',s,-.28,0,2,.078)
     face('wing',s,.42,2.14*s,0)
    }
    if(size==='1.44,1.14,4.4')face('wing',s,.33,0,0)
    if(size==='2.55,4.7,2.55')face('wing',s,3.56)
    if(size==='2.48,2.28,0.45')face('wing',s,1.72,0,2)
   }
  }
 }
 w.blocks=w.blocks.filter(b=>!removed.has(b.id))
 const report={map,revision,counts,blocks:supports.size,replaced:removed.size,added:w.props.length-get(id,+r).props.length}
 console.log(report)
 fs.writeFileSync(dir+map+'-coverage.json',JSON.stringify(report,null,2))
 if(!process.argv.includes('--sync'))continue
 const current=latestRevision(id)
 if(current===expectedPinned)save(w,expectedPinned)
 else assert.equal(current,revision)
 assert.deepEqual(get(id,revision),JSON.parse(JSON.stringify({...w,revision})))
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



assert.deepEqual([...used].sort(),Object.keys(pins).sort())
