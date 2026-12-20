import fs from 'node:fs'
import assert from 'node:assert/strict'
import {call} from '../../src/agents/ops'

const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const project='apex-rush',map='props-specials',id='apex-'+map
const world=read('worlds/'+id+'.2.json')
const models='../racing/forma-sync/models.json',list=read(models)
for(const [course,name] of [['cairo','Cairo Desert Grass'],['rio','Rio Channel Boulder']]){
 const original=read('../racing/forma-collections/'+course+'/world.json').props.find(p=>p.name===name)
 assert.equal(original.ref.mode,'pinned')
 const i=world.props.length
 world.props.push({...original,position:[(i%10-4.5)*12,0,Math.floor(i/10)*12]})
 if(!list.specials.includes(name))list.specials.push(name)
}
const scope='output/apex-props/verge-library'
fs.mkdirSync(scope+'/meta',{recursive:true})
for(const {ref:{asset,revision}} of world.props){
 for(const path of [asset+'.'+revision+'.json','meta/'+asset+'.json']){
  if(fs.existsSync('library/'+path))fs.copyFileSync('library/'+path,scope+'/'+path)
 }
}
process.env.FORMA_LIBRARY=scope
process.env.FORMA_PROJECTS='progress/racing-environment/projects.json'
if(!fs.existsSync('worlds/'+id+'.3.json'))await call('world_save',{world,expectedRevision:2})
assert.deepEqual(read('worlds/'+id+'.3.json').props.map(p=>p.ref),world.props.map(p=>p.ref))
const perf=await call('world_performance',{id,revision:3,measure:true})
console.log(JSON.stringify(perf).slice(-850))
const diff=await call('game_diff',{project,map,to:3})
console.log(JSON.stringify(diff).slice(0,480))
if(process.argv.includes('--sync')){
 const result=await call('game_sync',{project,map,revision:3,expectedPinned:2})
 fs.writeFileSync('progress/apex-props/props-specials-bridge-3.json',JSON.stringify({perf,diff,result},null,2))
 delete process.env.FORMA_LIBRARY
 list.specials.sort()
 fs.writeFileSync(models,JSON.stringify(list,null,2)+'\n')
 const {sync}=await import('../../../racing/forma-sync/sync.js')
 await sync('library','../racing/forma-sync/specials.json','specials',true)
}
