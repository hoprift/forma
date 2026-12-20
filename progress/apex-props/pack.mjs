import {build} from 'vite'
import {gzipSync} from 'node:zlib'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {courses} from '../../../racing/route.js'
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const dir='../racing/progress/props/'
const tracks=Object.fromEntries(courses.map(c=>[c.id,{name:c.name}]))
Object.assign(tracks,{specials:{name:'Rennelemente'},fleet:{name:'Fuhrpark'},lobby:{name:'Lobby'},workshop:{name:'Werkstatt'}})
const items=[],csv=['Paket;Name;ID;Vorher;Nachher;Studio LOD 0 vorher;Studio LOD 0 neu;Studio LOD 1 neu;Studio LOD 2 neu;Breite;Höhe;Tiefe;Spiel LOD 0;Spiel LOD 1;Spiel LOD 2']
const metrics=['Strecke;Dreiecke vorher;Dreiecke nachher;Prozent;Geladen;Kamerafahrt;Weitere Prüfung;Ersatzmodelle']
let visible=0,loaded=0
for(const [id,t] of Object.entries(tracks)){
 const report=read('progress/apex-props/'+id+'.json')
 const game=new Map(Object.values(read('../racing/forma-sync/'+id+'.json')).map(a=>[a.id,a]))
 for(const x of report){
  const revision=n=>read('library/'+x.id+'.'+n+'.json').asset
  items.push({...x,original:revision(x.revision),asset:revision(x.next)})
  const asset=game.get(x.id)
  assert.equal(asset.revision,x.next)
  const counts=[0,0,0]
  for(const part of [asset,...Object.values(asset.joints??{})]){
   assert.equal(part.lods.length,3)
   part.lods.forEach(({position,color,index},i)=>{
    assert.ok(position.length&&position.length===color.length&&position.every(Number.isFinite)&&color.every(Number.isFinite))
    if(index)assert.ok(index.every(n=>Number.isInteger(n)&&n>=0&&n<position.length/3))
    counts[i]+=index?index.length/3:position.length/9
   })
  }
  csv.push([x.courses.join(', '),x.name,x.id,x.revision,x.next,x.before.triangles,...x.levels.map(l=>l.triangles),...x.levels[0].size,...counts].join(';'))
 }
 const sheets=fs.readdirSync(dir+'studio').filter(f=>new RegExp('^'+id+'-[0-9]+[.]jpg$').test(f)).length-1
 const pairs=Math.ceil(report.length/18)
 t.sheets=Array.from({length:sheets},(_,i)=>i<pairs?'Vergleich '+(i+1):i===pairs?'Fernansicht':'Ansichten '+(i-pairs))
 const pack=read('../racing/forma-collections/'+id+'/world.json')
 if(!courses.find(c=>c.id===id))continue
 const route=read(dir+'after/'+id+'-route.json')
 assert.equal(route.error,0)
 for(const p of pack.props)assert.equal(route.loaded[p.name],p.ref.revision)
 loaded+=pack.props.length;visible+=route.seen.length
 t.before=read(dir+'before/'+id+'.json').triangles
 t.after=read(dir+'after/'+id+'.json').triangles
 const missing=Object.keys(route.loaded).filter(x=>!route.seen.includes(x))
 const actor=['port','rio'].includes(id)?read(dir+'actors/'+id+'.json'):null
 if(actor){assert.equal(actor.revision,route.loaded[actor.name]);assert.ok(actor.visible)}
 metrics.push([t.name,t.before,t.after,((t.after/t.before-1)*100).toFixed(1),pack.props.length,route.seen.length,actor?.name??'',missing.filter(n=>n!==actor?.name).join(', ')].join(';'))
}
assert.equal(items.length,856)
assert.equal(new Set(items.map(x=>x.id)).size,856)
console.log(visible,loaded)
fs.writeFileSync(dir+'modelle.csv','\ufeff'+csv.join('\n')+'\n')
fs.writeFileSync(dir+'strecken.csv','\ufeff'+metrics.join('\n')+'\n')
const data=gzipSync(JSON.stringify({items,tracks})).toString('base64')
const bundle=await build({configFile:false,build:{write:false,lib:{entry:'progress/apex-props/view.js',formats:['iife'],name:'Studio'}}})
const code=(bundle[0]??bundle).output[0].code
const html=fs.readFileSync('progress/apex-props/template.html','utf8').replace('DATA_HERE',()=>data).replace('SCRIPT_HERE',()=>code.replaceAll('</script','<\\/script'))
fs.writeFileSync(dir+'index.html',html)
