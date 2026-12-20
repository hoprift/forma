import fs from 'node:fs'
import {build,recipes} from '../../model.ts'
import {dispose,level,audit} from '../../quality.ts'
import {inspect} from '../castaway-props/verify.mjs'
import all from './source.json' with {type:'json'}
const out='output/apex-props/v2/'
function trim(parts,threshold,span){
 return parts.filter((p,i)=>{
  if(i===0||!p.size||p.snapshot||p.type==='mesh'||p.type==='extrude'||p.type==='pipe'||p.type==='lathe')return true
  const [s,m,l]=[...p.size].sort((a,b)=>a-b)
  if(/text|letter|glyph|number|arrow|headlight|glass|lens|eye|window|leg|wheel|mast|trunk|cable|rope|lamp|pillar|post|brace|beam|frame|hand|head|wing|face|neck|body|hull|roof|floor|board|step|sail|strut|pole|spoke/i.test(p.name??''))return true
  if(/pin|screw|badge|buckle|strap|stud|rivet|reflector|gusset|bright inlay|toe plate|binding|raised bead|binding|flank marking|welt|joint|reflective trim|muntin|gilt seam|bolt|lip|rib|shutter|floret|bloom|trim|baluster|petal|earring|lanyard|button|vent|catchlight|transom/i.test(p.name??''))return false
  return Math.sqrt(m*l)>span*threshold||l>span*.38
 })
}
for(const course of [...new Set(all.map(x=>x.course))]){
 if(!process.argv.includes(course)&&!process.argv.includes('all'))continue
 const file=out+course+'.json',data=JSON.parse(fs.readFileSync(file))
 let before=0,after=0
 for(const x of data.items){
  const {asset,levels}=x
  before+=levels[2].triangles
  if(!asset.distanceModel||x.rig||levels[2].triangles<160||levels[2].triangles<levels[0].triangles*.2){after+=levels[2].triangles;continue}
  const dist=asset.distanceModel
  const span=Math.max(...x.levels[0].size)
  const base=build(asset),copy=recipes.get(base).distanceModel
  let best=levels[2].triangles,chosen
  for(const fraction of [.038,.085,.14]){
   const parts=trim(dist.parts,fraction,span)
   if(parts.length===dist.parts.length||parts.length<3)continue
   copy.parts=parts
   for(const cap of [.1,.032,.018,.009,.003]){
    copy.lodError=cap
    const m=level(base,2),r=audit(m);dispose(m)
    if(r.triangles>=best)break
    if(r.warnings.length||r.size.some((s,k)=>Math.abs(s-levels[0].size[k])>Math.max(.06,levels[0].size[k]*.085)))continue
    const mid=level(base,1),t=audit(mid);dispose(mid)
    if(t.warnings.length||t.size.some((s,k)=>Math.abs(s-levels[0].size[k])>Math.max(.05,levels[0].size[k]*.06)))continue
    best=r.triangles;chosen={...dist,parts,lodError:cap};break
   }
   if(best<levels[0].triangles*.17)break
  }
  dispose(base)
  if(chosen){
   asset.distanceModel=chosen
   x.levels=await inspect(asset)
   if(x.levels.some(l=>l.warnings.length))throw Error(x.name)
  }
  after+=best
 }
 fs.writeFileSync(file,JSON.stringify(data))
 console.log(course,before,after)
}
