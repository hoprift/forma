import fs from 'node:fs'
import {call} from '../../src/agents/ops.ts'
import {entriesForId} from '../../library.ts'
export const maps=['hafen.4','sirocco.9','nordkai.11','momiji.8','frostwerk.7','pelagos.4','zephyr.7']
export const ids=new Map()
for(const key of maps){
 const w=JSON.parse(fs.readFileSync('worlds/sh-'+key+'.json','utf8'))
 for(const {ref} of w.props)ids.set(ref.asset,ref.revision)
}
if(process.argv[1].endsWith('inventory.mts')){
 console.log(await call('assets_similar',{query:'Sirocco palm'}))
 const refs=[...ids].map(([id,r])=>id+'@'+r)
 for(let i=0;i<refs.length;i+=40)await call('assets_outline',{ids:refs.slice(i,i+40)})
 for(const [id,r] of ids){
 const entries=entriesForId(id),a=entries.find(x=>x.revision===r).asset
 console.log(id.slice(0,5),r,Math.max(...entries.map(e=>e.revision)),a.name,a.width,a.height,a.depth,a.sunlight,a.bakedLight,a.lodError,a.parts.map(p=>p.name||p.type).filter((v,i,a)=>a.indexOf(v)===i).join('/').slice(0,90))
 }
}
