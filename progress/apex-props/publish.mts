import fs from 'node:fs'
import assert from 'node:assert/strict'
import {call} from '../../src/agents/ops'
import {entriesForId,save} from '../../library.ts'
import {sync} from '../../../racing/forma-sync/sync.js'
import all from './source.json' with {type:'json'}
process.env.FORMA_PROJECTS='progress/racing-environment/projects.json'
const root='../racing/',dir='progress/apex-props/',config=root+'forma.config.json'
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const write=(p,x)=>fs.writeFileSync(p,JSON.stringify(x,null,2)+'\n')
const project='apex-rush'
const source=new Map()
for(const course of new Set(all.map(x=>x.course))){
 const batch=read('output/apex-props/v2/'+course+'.json')
 assert.equal(batch.errors.length,0)
 for(const x of batch.items)source.set(x.id,x)
}
const inventory=all.map(x=>source.get(x.id))
const writeReport=course=>{
 const items=inventory.filter(x=>x.course===course)
 write(dir+course+'.json',items.map(({asset,original,...x})=>x))
}
const index=(await call('world_list',{})).worlds
for(const course of process.argv.slice(2)){
 const map='props-'+course,id='apex-'+map,pack='forma-collections/'+course
 const items=inventory.filter(x=>x.courses.includes(course))
 assert.ok(items.length)
 const game=root+'forma-sync/'+course+'.json'
 const before=read(game)
 assert.equal(Object.keys(before).length,items.length)
 for(const x of items){
  assert.ok(fs.existsSync(root+'progress/props/studio/'+x.course+'-0.jpg'))
  assert.ok(x.done.length&&x.levels.every(l=>!l.warnings.length))
  assert.equal(before[x.name].id,x.id)
  assert.ok([x.revision,x.next].includes(before[x.name].revision))
  const history=entriesForId(x.id)
  const existing=history.find(e=>e.revision===x.next)
  if(existing)assert.deepEqual(existing.asset,x.asset)
  else{
   assert.equal(x.course,course)
   assert.equal(history[0].revision,x.next-1)
   assert.deepEqual(history.find(e=>e.revision===x.revision).asset,x.original)
   save(x.asset,x.id,x.next-1)
  }
  assert.deepEqual(entriesForId(x.id).find(e=>e.revision===x.next).asset,x.asset)
 }
 writeReport(course)
 console.log(course,'saved',items.length)
 // Isolate concurrent changes to the other games from both sides of the diff.
 const scope='output/apex-props/library-'+course
 fs.mkdirSync(scope+'/meta',{recursive:true})
 for(const {id,revision,next} of items){
  for(const n of [revision,next])fs.copyFileSync('library/'+id+'.'+n+'.json',scope+'/'+id+'.'+n+'.json')
  if(fs.existsSync('library/meta/'+id+'.json'))fs.copyFileSync('library/meta/'+id+'.json',scope+'/meta/'+id+'.json')
 }
 process.env.FORMA_LIBRARY=scope
 const data=read(config)
 let entry=data.maps.find(m=>m.id===map)
 const head=index.find(w=>w.id===id)?.revision??0
 for(const revision of [1,2]){
  const world=read('worlds/apex-daylight.1.json')
  Object.assign(world,{id,revision:revision-1,name:'Apex Rush / '+course+' / Props'})
  world.ground.visible=false
  world.environment.fog.enabled=false
  // A display grid for the Studio only. The game consumes the refs and
  // retains its road-relative instance transforms and animation pivots.
  world.groups=[{id:'actors',name:'Runtime instances',dynamic:true}]
  world.props=items.map((x,i)=>({
   id:'model-'+x.id,name:x.name,ref:{asset:x.id,mode:'pinned',revision:revision===1?x.revision:x.next},
   parent:'actors',collider:'none',position:[(i%10-4.5)*12,0,Math.floor(i/10)*12],
   scale:Math.min(1,10/Math.max(...x.levels[0].size))
  }))
  if(head<revision)await call('world_save',{world,expectedRevision:revision-1})
  const saved=read('worlds/'+id+'.'+revision+'.json')
  assert.deepEqual(saved.props.map(p=>p.ref),world.props.map(p=>p.ref))
 }
 if(!entry){
  entry={id:map,name:'Models / '+course,world:{id,revision:1},pack}
  data.maps.push(entry)
  write(config,data)
 }
 assert.equal(entry.world.id,id)
 const report=dir+map+'-bridge.json'
 if(!fs.existsSync(report)){
  const perf=await call('world_performance',{id,revision:2,measure:true})
  const diff=await call('game_diff',{project,map,to:2})
  const result=await call('game_sync',{project,map,revision:2,expectedPinned:entry.world.revision})
  console.log(course,'bridge',result.revision,perf.measured)
  write(report,{perf,diff,result})
 }
 delete process.env.FORMA_LIBRARY
 const pins=read(root+pack+'/world.json')
 assert.equal(pins.revision,2)
 await sync('library',game,course,true)
 const after=read(game)
 for(const x of items){
  const y=after[x.name]
  assert.equal(y.id,x.id)
  assert.equal(y.revision,x.next)
  assert.equal(y.lods.length,3)
  if(before[x.name].revision!==y.revision){
   const same=(a,b)=>a.lods[0].position.length===b.lods[0].position.length&&a.lods[0].position.every((v,i)=>v===b.lods[0].position[i])
   if(same(y,before[x.name])&&Object.entries(y.joints??{}).every(([k,j])=>same(j,before[x.name].joints[k])))console.log('CHECK GEOMETRY',x.name)
  }
 }
}
