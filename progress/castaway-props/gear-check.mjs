import {exportsList} from '../../../castaway/tools/prop-recipes.mts'
import {gearIds,upgradeGear} from '../../../castaway/tools/upgrade-gear.mts'
import {preset,schema} from '../../catalog.ts'
import {build,stats} from '../../model.ts'
import {ready,level,audit} from '../../quality.ts'
import {glb} from '../../glb.ts'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import fs from 'node:fs'
await ready
upgradeGear(exportsList)
const items=[]
for (const id of gearIds) {
 try{
 const asset=schema.parse({...preset('assembly'),...exportsList.get(id).asset})
 const m=build(asset)
 const lods=[]
 for(let i=0;i<3;i++){
 const r=audit(i?level(m,i):m)
 const {scene}=await new GLTFLoader().parseAsync(await glb(asset,i),'')
 const g=scene.children[0].geometry
 if(!g.attributes.color||(g.index?.count??g.attributes.position.count)/3!==r.triangles)throw Error('reimport failed')
 lods.push(r)
 }
 console.log(id,stats(m).size,lods.map(r=>r.triangles),m.userData.floating,lods.flatMap(r=>r.warnings))
 items.push({asset,lods})
 } catch(e){console.error(id,e.message.slice(0,200))}
}
fs.writeFileSync('output/gear-audit.json',JSON.stringify(items))
