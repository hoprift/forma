import {exportsList} from '../../../castaway/tools/prop-recipes.mts'
import {upgradeItems} from '../../../castaway/tools/upgrade-items.mts'
import {preset,schema} from '../../catalog.ts'
import {inspect} from './verify.mjs'
import assert from 'node:assert/strict'
const copy=structuredClone(exportsList)
if(copy.get('plank').asset.parts.length===1)upgradeItems(copy)
const ids=[...copy.keys()]
const range=(start,end)=>ids.slice(ids.indexOf(start),ids.indexOf(end)+1)
const targets=[...range('wood','plank'), ...range('mushroom','egg'),'rubble','log',...range('gold','compostSoil'),...range('treasure','herbalSalve'),'pearl','kelpHeart','vine','coil','cog','emerald','ruby',...range('yam','saltedCaps')]
assert.equal(targets.length,107)
const results=[]
for(const id of targets){
 const asset=schema.parse({...preset('assembly'),...copy.get(id).asset})
 const reports=await inspect(asset)
 assert.deepEqual(reports[0].warnings,[],id)
 results.push({id,lods:reports.map(r=>r.triangles),simplifierWarnings:reports.slice(1).map(r=>r.warnings)})
}
console.log("Verified",results.length,"assemblies including GLB reimport for all LODs.")
console.log("Default simplifier warnings (non-shipping LODs):",results.filter(r=>r.simplifierWarnings.flat().length).length)
