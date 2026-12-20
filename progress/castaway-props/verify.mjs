import fs from 'node:fs'
import assert from 'node:assert/strict'
import {build,stats} from '../../model.ts'
import {ready,level,audit,dispose} from '../../quality.ts'
import {schema,preset} from '../../catalog.ts'
import {entriesForId,save} from '../../library.ts'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {glb} from '../../glb.ts'
import {Vector3} from 'three'
await ready
export const out='output/prop-qa/'
fs.mkdirSync(out,{recursive:true})
const dir=import.meta.dirname+'/'
export async function inspect(asset) {
 const base=build(asset), results=[]
 for(let i=0;i<3;i++){
   const mesh=i?level(base,i):base, report=audit(mesh)
   const {scene}=await new GLTFLoader().parseAsync(await glb(asset,i),'')
   const g=scene.children[0].geometry
   assert.equal((g.index?.count??g.attributes.position.count)/3,report.triangles)
   assert.ok(g.attributes.color)
   dispose(scene.children[0])
   results.push(report)
   if(i)dispose(mesh)
 }
 dispose(base)
 return results
}
export function refs(){
 const names=fs.readdirSync('library')
 return [...['stall','bench','lamp'].map(preset),...['97b4ac','e41b94','86a048'].map(prefix=>entriesForId(names.find(n=>n.startsWith(prefix)).slice(0,36)).find(e=>e.revision===2).asset)]
}
if(process.argv[1].endsWith('verify.mjs')){
 const w=JSON.parse(fs.readFileSync('../castaway/forma/worlds/castaway.15.json'))
 const items=[], pins={}, saved=process.argv.includes('--read'), publish=process.argv.includes('--save')
 const prior=saved?JSON.parse(fs.readFileSync(dir+'pins.json')):{}
 for(const [i,id] of [...new Set(w.props.map(p=>p.ref.asset))].entries()){
   const instances=w.props.filter(p=>p.ref.asset===id)
   const rev=instances[0].ref.revision
   const entries=entriesForId(id), original=entries.find(e=>e.revision===rev).asset, latest=entries[0]
   const family=[2,4,10,12].includes(i)?'palms':[0,1,3,6,9,16].includes(i)?'flora':'trees'
   const asset=saved?entries.find(e=>e.revision===prior[id]).asset:schema.parse((await import('./'+family+'.mjs')).design(i,structuredClone(original),structuredClone(latest.asset)))
   if(!saved){
     const size=a=>build(a).geometry.boundingBox.getSize(new Vector3())
     for(const a of [asset,asset.distanceModel].filter(Boolean)){
       const s=size(original).divide(size(a))
       if(family==='flora'){
         for(const p of a.parts) for(const v of p.mesh.v){v[0]*=s.x;v[1]*=s.y;v[2]*=s.z}
       }else if(family==='palms'){a.width*=s.x;a.height*=s.y;a.depth*=s.z}
     }
     if(family==='flora')asset.distanceModel.lodError=({0:.038,1:.08,3:.013,6:.006,16:.014})[i]??asset.distanceModel.lodError
     schema.parse(asset)
   }
   const levels=await inspect(asset)
   const base=build(original), before=[0,1,2].map(n=>stats(n?level(base,n):base))
   const delta=levels[0].size.map((v,k)=>Math.abs(v-before[0].size[k]))
   console.log(i,asset.name,before.map(l=>l.triangles).join('/'),levels.map(l=>l.triangles).join('/'),delta.map(x=>+x.toFixed(2)),levels.flatMap(l=>l.warnings))
   assert.equal(asset.name,original.name)
   assert.ok(delta.every(d=>d<.055))
   items.push({id,instances:instances.length,rev,next:saved?prior[id]:latest.revision+1,original,asset,before,levels})
 }
 const report=items.map(({original,asset,...x})=>({...x,name:asset.name}))
 for(let i=0;i<3;i++)console.log('Weighted triangles',i,...['before','levels'].map(k=>items.reduce((s,x)=>s+x.instances*x[k][i].triangles,0)))
 if(publish){
   assert.deepEqual(JSON.parse(JSON.stringify(items)),JSON.parse(fs.readFileSync(out+'static.json')).items)
   for(const item of items){
     assert.ok(!item.levels.some(l=>l.warnings.length))
     pins[item.id]=save(item.asset,item.id,item.next-1).revision
   }
   fs.writeFileSync(dir+'pins.json',JSON.stringify(pins,null,2))
 }
 fs.writeFileSync(out+'static.json',JSON.stringify({refs:refs(),items}))
 fs.writeFileSync(dir+'static-report.json',JSON.stringify(report,null,2))
}

