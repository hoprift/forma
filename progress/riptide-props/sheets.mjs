import {build} from 'vite'
import {chromium} from 'playwright'
import fs from 'node:fs'
const type=process.argv[2]||'static', out='output/riptide-props/'
const {items,refs}=JSON.parse(fs.readFileSync(out+type+'.json'))
const bundle=await build({configFile:false,build:{write:false,lib:{entry:'progress/atelier/view.js',formats:['iife'],name:'Studio'}}})
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--enable-unsafe-swiftshader']})
try{
const page=await browser.newPage({viewport:{width:1280,height:480}})
await page.setContent(`<style>body{margin:0;color:#e9ffff;background:#0e2029;padding:26px;font:600 16px 'Segoe UI'}header{font-weight:700;font-size:26px;margin:0 0 16px;color:#67ebd4}main{display:grid;grid-template-columns:repeat(6,1fr);gap:8px}article{padding:10px 0;background:radial-gradient(ellipse at 50% 40%,#42586a,#243545 80%);border-radius:8px;text-align:center}img{display:block;width:100%;margin:auto;filter:drop-shadow(0 6px 6px #0004)}small{font-size:13px}</style><header></header><main></main>`)
await page.addScriptTag({content:(bundle[0]??bundle).output[0].code})
await page.evaluate(async()=>{await window.studio.ready})
async function show(name,title,entries,cols=6,width=1280){
 if(process.argv.includes('--compact')){width=720;name+='-compact'}
 await page.setViewportSize({width,height:320})
 await page.evaluate(async({title,entries,cols,width})=>{
 document.querySelector('header').textContent=title
 const main=document.querySelector('main')
 main.style.gridTemplateColumns='repeat('+cols+',1fr)'
 main.innerHTML=''
 for(const [a,label,v,l] of entries){
 const tile=document.createElement('article'),img=new Image()
 img.src=window.studio.preview(a,v,Math.round(width/cols*1.35),l)
 tile.append(img); const cap=document.createElement('small');cap.textContent=label;tile.append(cap);main.append(tile)
 }
 await Promise.all([...document.images].map(img=>img.decode()))
 },{title,entries,cols,width})
 await page.screenshot({path:out+name+'.png',fullPage:true})
}
if(type==='static'){
 await show('island','RIPTIDE    /    Spielmodelle     •     Forma',items.map(({asset:a})=>[a,a.name]))
 await show('reference','FORMA    /    Referenzen und Spielmodelle',[...refs,...items.map(x=>x.asset)].map(a=>[a,a.name]),6,1080)
 for(let i=0;i<items.length;i+=5) await show('study'+i,'RIPTIDE    /    Oben · Revision · Front · Profil · Mittel · Fern',items.slice(i,i+5).flatMap(({asset:a,original:o,levels})=>[[a,'Oben','top'],[a,'Neu'],[a,'Front','front'],[a,'Profil','side'],[a,levels[1].triangles,'angle',1],[a,levels[2].triangles,'angle',2]]),6,1620)
}}finally{await browser.close()}
