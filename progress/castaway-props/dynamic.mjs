import {inspect,refs,out} from './verify.mjs'
import {exportsList} from '../../../castaway/tools/prop-recipes.mts'
import {upgradeCamp} from '../../../castaway/tools/upgrade-camp.mts'
import {upgradeGear} from '../../../castaway/tools/upgrade-gear.mts'
import {upgradeItems} from '../../../castaway/tools/upgrade-items.mts'
import {build,stats} from '../../model.ts'
import {ready,audit,level,dispose} from '../../quality.ts'
import {schema,preset} from '../../catalog.ts'
import fs from 'node:fs'
import assert from 'node:assert/strict'
await ready
const copy=structuredClone(exportsList)
const changes=new Map(), tuning={}
for(const [group,fn] of Object.entries({camp:upgradeCamp,gear:upgradeGear,items:upgradeItems})){
 const before=structuredClone(copy)
 fn(copy)
 for(const [id,value] of copy){
   if(JSON.stringify(before.get(id))!==JSON.stringify(value)){
     assert.ok(!changes.has(id),id)
     changes.set(id,group)
   }
 }
}
console.log('Excluded', [...copy.keys()].filter(id=>!changes.has(id)).join(' '))
const items=[]
const recipe=(id,x)=>({...preset('assembly'),...x,parts:id==='campfire'?x.parts.slice(0,15):x.parts})
for(const [id,group] of changes){
 const asset=recipe(id,copy.get(id).asset)
 const orig=recipe(id,exportsList.get(id).asset)
 const before=stats(build(orig))
 asset.bakedLight??=.38
 asset.sunlight??=.69
 let valid=schema.safeParse(asset)
 if(!valid.success){console.log('INVALID',id,valid.error.issues[0]);continue}
 const m=build(asset), report=audit(m)
 if(report.warnings.length)console.log(id,report.warnings)
 if(report.size.some((n,k)=>Math.abs(n-before.size[k])>Math.max(.05,before.size[k]*.13)))console.log('delta',id,before.size, report.size)
 for(const e of [asset.lodError??.1,.07,.05,.038,.03,.025,.02,.015,.012,.01,.008,.006,.003,.001,.0001]){
    asset.lodError=e
    const base=build(asset)
    const ok=[1,2].every(i=>{const mesh=level(base,i);const clean=!audit(mesh).warnings.length;dispose(mesh);return clean})
    dispose(base)
    if(ok)break
 }
 tuning[id]=asset.lodError
 const levels=await inspect(asset)
 if(levels.some(l=>l.warnings.length))console.log('warn',id,levels.map(l=>l.warnings))
 items.push({id,group,asset,before,levels})
}
console.log('Verified',items.length)
fs.writeFileSync(out+'dynamic.json',JSON.stringify({refs:refs(),items}))
fs.writeFileSync(out+'tuning.json',JSON.stringify(tuning))
fs.writeFileSync(import.meta.dirname+'/dynamic-report.json',JSON.stringify(items.map(({asset,...x})=>x),null,2))
