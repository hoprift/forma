import {build} from 'vite'
import {chromium} from 'playwright'
import fs from 'node:fs'

import assert from 'node:assert/strict'
const dir='../racing/progress/props/studio/'
fs.mkdirSync(dir,{recursive:true})
const bundle=await build({configFile:false,plugins:[{name:'contact-sheet',transform(s,id){if(id.endsWith('/render.ts'))return s.replace('return small.domElement.toDataURL()', 'return small.domElement')}}],build:{write:false,lib:{entry:'progress/atelier/view.js',formats:['iife'],name:'Studio'}}})
const browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
const page=await browser.newPage()
await page.setContent('<canvas></canvas>')
await page.addScriptTag({content:(bundle[0]??bundle).output[0].code})
await page.evaluate(()=>window.studio.ready)
const saved=process.argv.includes('--saved')
for(const course of process.argv.slice(2).filter(t=>!t.startsWith('--'))){
 const {items,refs}=JSON.parse(fs.readFileSync('output/apex-props/v2/'+course+'.json'))
 if(saved)for(const x of items){
  const revision=JSON.parse(fs.readFileSync('library/'+x.id+'.'+x.next+'.json'))
  assert.deepEqual(revision.asset,x.asset)
  x.asset=revision.asset
 }
 if(!items.length)continue
 const result=await page.evaluate(({items,refs,course,saved})=>{
 const shots=[]
 function sheet(rows,w,cols,mode){
 const canvas=document.querySelector('canvas'),h=w+21
 canvas.width=w*cols;canvas.height=44+Math.ceil(rows.length/cols)*h
 const ctx=canvas.getContext('2d')
 ctx.fillStyle='#10202c';ctx.fillRect(0,0,canvas.width,canvas.height)
 ctx.fillStyle='#73f6cc';ctx.font='bold 18px Segoe UI';ctx.fillText('APEX  /  '+course.toUpperCase()+'     '+mode,12,28)
 return (async()=>{
 for(const [i,[asset,label,angle,lod]] of rows.entries()){
  const x=i%cols*w,y=44+Math.floor(i/cols)*h
  ctx.fillStyle=i%2?'#314858':'#293d4d'
  ctx.fillRect(x+1,y+1,w-2,h-2)
  const im=window.studio.preview(asset,angle,w,lod)
  ctx.drawImage(im,x,y,w,w)
  ctx.fillStyle='#fff';ctx.font='12px Segoe UI';ctx.textAlign='center';ctx.fillText(label,x+w/2,y+w+11,w-9)
 }
 shots.push(canvas.toDataURL('image/jpeg',.92).split(',')[1])
 })()
 }
 return (async()=>{
 if(saved){
  await sheet(items.map(x=>[x.asset,x.name]),136,9,'Bibliothek')
 }else{
  await sheet([...refs.map(a=>[a,a.name]),...items.map((x,i)=>[x.asset,(i+1)+' '+x.name])],134,9,'Referenzen und Modelle')
  for(let i=0;i<items.length;i+=18)await sheet(items.slice(i,i+18).flatMap(x=>[[x.original,'Vorher'],[x.asset,x.name]]),202,6,'Vorher links · nachher rechts')
  await sheet(items.flatMap(x=>[[x.asset,x.name,'angle',1],[x.asset,x.name,'angle',2]]),91,12,'LOD 1 und 2')
  const complex=items.filter(x=>x.rig||x.levels[0].triangles>2500||/Fuel Pump|Pier|Dolphin|Train/i.test(x.name))
  for(let i=0;i<complex.length;i+=6)await sheet(complex.slice(i,i+6).flatMap(x=>['angle','front','side'].map(v=>[x.asset,x.name,v])),340,3,'Konstruktion')
 }
 return shots
 })()
 },{items,refs,course,saved})
 for(const [i,jpg] of result.entries())fs.writeFileSync(dir+course+'-'+(saved?'saved':i)+'.jpg',Buffer.from(jpg,'base64'))
 console.log(course,items.length,result.length)
}
}finally{await browser.close()}

