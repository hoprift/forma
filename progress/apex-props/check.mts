import fs from 'node:fs'
import assert from 'node:assert/strict'
import {schema} from '../../catalog.ts'
import {build,recipes} from '../../model.ts'
import {dispose,level,audit} from '../../quality.ts'
import {entriesForId,save} from '../../library.ts'
import {inspect,refs} from '../castaway-props/verify.mjs'
import {design} from './design.mjs'
import {sections} from '../../../racing/forma-sync/rigs.js'
import {vehicle} from '../../../racing/forma-sync/vehicle.js'
import all from './source.json' with {type:'json'}
const out='output/apex-props/v2/',args=process.argv.slice(2)
fs.mkdirSync(out,{recursive:true})
const files=fs.readdirSync('library')
const read=file=>JSON.parse(fs.readFileSync(file))
function test(a){
 const m=build(a),r=audit(m)
 const frame=m.userData.frame?.slice(12,15)
 const positions=m.geometry.attributes.position.array
 dispose(m)
 return {...r,frame,positions}
}
for(const course of [...new Set(all.map(x=>x.course))]){
 if(!args.includes('all')&&!args.includes(course))continue
 const file=out+course+'.json',items=args.includes('repair')?read(file).items:[],errors=[]
 for(const x of all.filter(y=>y.course===course)){
  if(items.some(i=>i.id===x.id))continue
  try{
   const original=read('library/'+x.id+'.'+x.revision+'.json').asset
   const head=Math.max(...files.filter(f=>f.startsWith(x.id+'.')).map(f=>+f.split('.')[1]))
   const before=test(original)
   let result,reason
   for(const limit of [7,5,3,2,1,-1,-2,-3,-5,-7,-9]){
    const {a,done}=design(original,x,limit)
    const asset=schema.parse(a)
    const r=test(asset)
    const delta=r.size.map((s,i)=>+(s-before.size[i]).toFixed(4))
    const issues=r.warnings.filter(w=>!before.warnings.includes(w))
    if(!done.length||r.positions.length===before.positions.length&&r.positions.every((p,i)=>p===before.positions[i])){reason='unchanged';break}
    if(issues.length||delta.some((d,i)=>Math.abs(d)>Math.max(.05,before.size[i]*.012))||r.triangles>Math.max(before.triangles*1.52,850)&&r.triangles>before.triangles+530){
     reason=JSON.stringify({issues,delta,tris:[before.triangles,r.triangles]});continue
    }
    const parts=vehicle(asset)?.groups??sections(asset)
    if(parts)for(const [key,group] of Object.entries(parts)){
     const m=build({...asset,parts:group});assert.ok(m.geometry.attributes.position.count,key);dispose(m)
    }

    const dist=asset.distanceModel??asset
    const base=build(asset)
    for(const error of [dist.lodError??.1,.035,.025,.016,.012,.008,.005,.003,.001,0]){
     dist.lodError=error
     const copy=recipes.get(base)
     ;(copy.distanceModel??copy).lodError=error
     const ok=[2,1].every(i=>{const m=level(base,i),r=audit(m);dispose(m);return !r.warnings.length})
     if(ok)break
    }
    dispose(base)
    const levels=await inspect(asset)
    result={...x,next:head+1,original,asset,before:statsOnly(before),levels,delta,done}
    break
   }
   if(!result)throw Error(reason)
   items.push(result)
  }catch(e){errors.push([x.name,e.message.slice(0,230)])}
 }
 function statsOnly({positions,...rest}){return rest}
 fs.writeFileSync(file,JSON.stringify({refs:refs(),items,errors}))
 console.log(course,items.length,'errors',errors.length,JSON.stringify(errors),'warnings',items.filter(i=>i.levels.some(l=>l.warnings.length)).length)
}
