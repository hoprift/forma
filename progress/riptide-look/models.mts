import fs from 'node:fs'
import assert from 'node:assert/strict'
import {ids} from './inventory.mts'
import {entriesForId,save} from '../../library.ts'
import {schema} from '../../catalog.ts'
import {build,stats} from '../../model.ts'
import {level,dispose,audit} from '../../quality.ts'
import {inspect,refs} from '../castaway-props/verify.mjs'
const out='output/riptide-look/'
fs.mkdirSync(out,{recursive:true})
const items=[],pins={}
function design(a){
 const n=a.name
 const frost=n.startsWith('Frostwerk'), temple=n.startsWith('Momiji')
 a.sunlight=frost?.62:temple?.68:.71
 a.bakedLight=frost?.36:temple?.44:.4
 a.lodError=/lamp|marker|lantern|lift|trolley|scooter|spire/i.test(n)?.03:.065
 function detail(parts){
  for(const p of parts){
   if(p.snapshot){detail(p.snapshot.parts??[]);continue}
   if(p.finish||!p.size||p.modifiers)continue
   const [s,m,l]=[...p.size].sort((a,b)=>a-b)
   if(p.type==='box'&&s>=.055&&m>=.13&&(p.repeat??1)<6&&!/stripe|tile|paper|screen|snow|canvas/i.test(p.name??p.id??'')){
    p.finish=/window|glass|lens/i.test(p.name??p.id??'')?'glass':'chamfer'
   }
   if(p.type==='cylinder'&&s>.09&&l/m<1.6&&!p.repeat)p.finish='rim'
  }
 }
 if(!/Produce Cart|Pennants/.test(n))detail(a.parts)
 const box=(name,at,size,color,more={})=>a.parts.push({type:'box',name,at,size,color,...more})
 const ring=(name,y,d,h,color,more={})=>a.parts.push({type:'cylinder',name,at:[0,y,0],size:[d,h,d],color,finish:'rim',...more})
 switch(n){
 case 'Sirocco fountain':
  ring('Turquoise neck',1.8,.69,.14,'#14626c')
  ring('Gilt lip',1.89,.71,.055,'#ffb643')
  ring('Ceramic foot',1.06,1.58,.11,'#126477')
  ring('Finial socket',3.09,.45,.12,'#147d81')
  break
 case 'Lobby Luggage Trolley':
  box('Leather grip',[0,2.93,0],[.85,.18,.18],'#723633',{finish:'chamfer'})
  box('Grip ferrule',[.42,2.93,0],[.075,.2,.2],1,{mirror:true,finish:'chamfer'})
  box('Lock plate',[.484,1.126,.495],[.134,.115,.025],2)
  box('Turn key',[.484,1.126,.519],[.092,.039,.037],0)
  box('Luggage tag',[.73,1.36,.497],[.15,.22,.036],1,{roll:-.19})
  box('Tag stripe',[.72,1.305,.518],[.148,.045,.02],'#cb3f29',{roll:-.19})
  break
 case 'Momiji gate':
  box('Cloisonne',[0,4.79,.281],[.53,.81,.046],1,{finish:'chamfer',mirror:true,mirrorAxis:'z'})
  box('Temple crest',[0,4.79,.31],[.32,.32,.045],2,{roll:.7854,mirror:true,mirrorAxis:'z'})
  break
 case 'Momiji barrel': ring('Cord',.272,1.005,.032,'#bb8037',{repeat:2,step:[0,.315,0]}); break
 case 'Momiji lantern':box('Paper rail',[0,1.605,.317],[.65,.039,.045],'#70342a',{radial:true,repeat:4});break
 case 'Momiji light':ring('Tassel knot',.108,.443,.045,'#ffb335');break
 case 'Momiji spire':ring('Crown ferrule',2.591,.29,.085,'#db8733');break
 case 'Momiji maple':
  for(const p of a.parts)if(p.name==='Ruby underside')p.color='#9e202e'
  break
 case 'Frostwerk marker':ring('Reflective tape',.54,.259,.07,2);break
 case 'Sole Piazza Lamp':ring('Cast plinth fillet',.24,.49,.068,1);break
 case 'Sole Tricolore Pennants':
  a.parts.at(-1).color='#ffdb83';break
 case 'Ivory Tip Coral':
  for(const p of a.parts)if(p.name==='Bud')p.color='#ffe1a3'
  break
 }
 if(n.includes('Polar Cargo')){
  const count=n.endsWith('red')?2:n.endsWith('yellow')?3:1
  box('Freight code',[.48-(count-1)*.105,2.54,1.499],[.124,.143,.024],0,{repeat:count,step:[.21,0,0],mirror:true,mirrorAxis:'z',roll:-.24})
 }
 return a
}
for(const [id,rev] of ids){
 const entries=entriesForId(id),original=entries.find(x=>x.revision===rev).asset
 if(/sky|aurora dome/.test(original.name))continue
 const head=Math.max(...entries.map(e=>e.revision))
 const source=rev+Number(['0568c','a6912','5176c','02241'].includes(id.slice(0,5)))
 const base=structuredClone(entries.find(x=>x.revision===source).asset)
 const reuse=id.startsWith('5176c')
 const asset=schema.parse(reuse?base:design(base))
 const b=build(original),before=stats(b)
 dispose(b)
 if(!reuse)for(const e of [/cylinders|Trolley/.test(asset.name)?.03:.012,.011,.009,.008,.006,.004,.003,.002,.001,.0005,0]){
   ;(asset.distanceModel??asset).lodError=e
   const mesh=build(asset)
   const clean=[1,2].every(i=>{const m=level(mesh,i),ok=!audit(m).warnings.length;dispose(m);return ok})
   dispose(mesh)
   if(clean)break
 }
 const levels=await inspect(asset)
 const delta=levels[0].size.map((v,k)=>+(v-before.size[k]).toFixed(3))
 console.log(original.name,before.triangles,levels.map(x=>x.triangles).join('/'),delta,levels.flatMap(x=>x.warnings))
 items.push({id,rev,source,next:reuse?source:head+1,original,asset,before,levels,delta})
}
const file=out+'static.json',data=JSON.stringify({refs:refs(),items})
if(process.argv.includes('--save')){
 assert.equal(data===fs.readFileSync(file,'utf8'),true)
 for(const x of items){
  assert.ok(!x.levels.some(l=>l.warnings.length))
  assert.ok(x.delta.every(d=>Math.abs(d)<.055))
 }
 for(const x of items)pins[x.id]=x.source===x.next?x.next:save(x.asset,x.id,x.next-1).revision
 fs.writeFileSync(import.meta.dirname+'/pins.json',JSON.stringify(pins,null,2))
}
fs.writeFileSync(file,data)
fs.writeFileSync(import.meta.dirname+'/report.json',JSON.stringify(items.map(({asset,original,...x})=>({...x,name:asset.name})),null,2))
