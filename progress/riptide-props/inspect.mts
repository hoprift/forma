import {designs} from './recipes.mts'
import {schema} from '../../catalog.ts'
import {build} from '../../model.ts'
import {level,dispose,audit} from '../../quality.ts'
import {inspect,refs} from '../castaway-props/verify.mjs'
import {save,entriesForId} from '../../library.ts'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const dir=import.meta.dirname+'/',out='output/riptide-props/'
fs.mkdirSync(out,{recursive:true})
const items=[],pins=fs.existsSync(dir+'pins.json')?JSON.parse(fs.readFileSync(dir+'pins.json','utf8')):{}
for(const [key,recipe] of Object.entries(designs)){
 const asset=schema.parse(recipe)
 let best=Infinity,chosen=0
 for(const e of [.016,.012,.009,.006,.003,.001,0]){
  asset.lodError=e
  const mesh=build(asset)
  const [m,f]=[1,2].map(i=>{const a=level(mesh,i),report=audit(a);dispose(a);return report})
  dispose(mesh)
  if(m.warnings.length||f.warnings.length||f.triangles>m.triangles)continue
  if(m.triangles+f.triangles<best){best=m.triangles+f.triangles;chosen=e}
 }
 asset.lodError=chosen
 const levels=await inspect(asset)
 console.log(key,levels[0].size,levels.map(x=>x.triangles).join('/'),levels.flatMap(x=>x.warnings))
 items.push({key,asset,levels})
}
const file=out+'static.json',data=JSON.stringify({refs:refs(),items})
if(process.argv.includes('--save')){
 assert.equal(data===fs.readFileSync(file,'utf8'),true)
 assert.ok(items.every(x=>x.levels.every(l=>!l.warnings.length)))
 for(const {key,asset} of items){
  if(!pins[key]){
   const {id,revision}=save(asset,randomUUID(),0)
   pins[key]={asset:id,revision,mode:'pinned'}
   fs.writeFileSync(dir+'pins.json',JSON.stringify(pins,null,2))
  }
  assert.deepEqual(entriesForId(pins[key].asset).find(x=>x.revision===pins[key].revision).asset,JSON.parse(JSON.stringify(asset)))
 }
}
fs.writeFileSync(file,data)
fs.writeFileSync(dir+'models.json',JSON.stringify(items.map(({key,asset,levels})=>({key,name:asset.name,...pins[key],levels})),null,2))
