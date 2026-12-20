import fs from 'node:fs'
import {inspect} from '../castaway-props/verify.mjs'
import {entriesForId,save} from '../../library.ts'
import assert from 'node:assert/strict'
import {call} from '../../src/agents/ops'
import {sync} from '../../../racing/forma-sync/sync.js'
const file='output/apex-props/v2/fleet.json',read=p=>JSON.parse(fs.readFileSync(p))
const data=read(file),van=data.items.find(x=>x.name==='Breakers Surf Van')
if(!process.argv.includes('--save')){
 for(const i of [5,35])van.asset.parts[i]=van.original.parts[i]
 van.done=van.done.filter(([i])=>![5,35].includes(i))
 van.levels=await inspect(van.asset)
 van.next=entriesForId(van.id)[0].revision+1
 console.log(van.levels,van.next)
 fs.writeFileSync(file,JSON.stringify(data))
}else{
 assert.ok(van.levels.every(l=>!l.warnings.length))
 const id='apex-props-fleet',scope='output/apex-props/library-fleet'
 const prev=read('worlds/'+id+'.2.json')
 const ref=prev.props.find(p=>p.ref.asset===van.id).ref
 assert.equal(ref.revision,van.next-1)
 const exists=entriesForId(van.id).find(e=>e.revision===van.next)
 if(!exists)save(van.asset,van.id,ref.revision)
 assert.deepEqual(entriesForId(van.id)[0].asset,van.asset)
 ref.revision=van.next
 fs.copyFileSync('library/'+van.id+'.'+van.next+'.json',scope+'/'+van.id+'.'+van.next+'.json')
 process.env.FORMA_LIBRARY=scope
 process.env.FORMA_PROJECTS='progress/racing-environment/projects.json'
 if(!fs.existsSync('worlds/'+id+'.3.json'))await call('world_save',{world:prev,expectedRevision:2})
 const perf=await call('world_performance',{id,revision:3,measure:true})
 const map='props-fleet',project='apex-rush'
 const diff=await call('game_diff',{project,map,to:3})
 const result=await call('game_sync',{project,map,revision:3,expectedPinned:2})
 fs.writeFileSync('progress/apex-props/props-fleet-bridge-3.json',JSON.stringify({perf,diff,result},null,2))
 delete process.env.FORMA_LIBRARY
 await sync('library','../racing/forma-sync/fleet.json','fleet',true)
 fs.writeFileSync('progress/apex-props/fleet.json',JSON.stringify(data.items.map(({asset,original,...x})=>x),null,2))
}
