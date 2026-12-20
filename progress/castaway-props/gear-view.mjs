import {build} from 'vite'
import {chromium} from 'playwright'
import fs from 'node:fs'
const assets=JSON.parse(fs.readFileSync('output/gear-audit.json')).map(e=>e.asset)
const refs=JSON.parse(fs.readFileSync('progress/atelier/data.json')).refs
const bundle=await build({configFile:false,build:{write:false,lib:{entry:'progress/atelier/view.js',formats:['iife'],name:'Studio'}}})
const browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
try{
const page=await browser.newPage({viewport:{width:1120,height:1200}})
await page.setContent('<style>body{display:grid;grid-template-columns:repeat(7,1fr);background:#243345;color:white;font:14px system-ui;text-align:center;margin:0}img{width:152px;display:block;margin:auto}</style>')
await page.addScriptTag({content:(bundle[0]??bundle).output[0].code})
for(const view of ['angle','side','front','far']){
 await page.evaluate(async({assets,view})=>{
 await window.studio.ready
 document.body.innerHTML=''
 for(const asset of assets){
 const d=document.createElement('div')
 d.innerHTML='<img>'+asset.name
 d.firstChild.src=window.studio.preview(asset,view,300,view==='far'?2:0)
 document.body.append(d)
 }
 await Promise.all([...document.images].map(i=>i.decode()))
 },{assets:[...refs,...assets],view})
 await page.screenshot({path:'output/gear-'+view+'.png',fullPage:true})
}
}finally{await browser.close()}
