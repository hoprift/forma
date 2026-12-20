import { chromium } from 'playwright'
import { build } from 'esbuild'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { audit } from './ui-audit.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const output=resolve(root,'output/readability')
await mkdir(output,{recursive:true})
const fixtures={
  racing:{
    selector:'#stats > div,#speed,#map,#emote',
    script:`
      for (const e of [...document.body.children])
        if (!['stats','speed','map'].includes(e.id)) e.remove()
      for (const id of ['stats','speed','map']) document.getElementById(id).hidden=false
      for (const [id,label] of Object.entries({pos:'12 / 16',lap:'2 / 3',time:'01:38.420',km:'227',mapName:'Monte Sole'}))
        document.getElementById(id).textContent=label
    `
  },
  shooter:{
    selector:'.rt-score,.rt-location,.rt-stock,.rt-metrics,.pause-menu button',
    script:`
      import {createHUD} from './hud.js'
      document.body.classList.remove('hide-hud')
      createHUD().configure({
        hudScale:1,variants:[0,0,0],fps:false,ping:false,
        crosshair:{color:'#ffffff',gap:4,length:5,thickness:2,dot:true,outline:true}
      },{modelAt:index=>index})
      document.querySelector('[data-count]').textContent='17'
      document.querySelector('[data-zone]').textContent='ALTSTADT'
    `
  },
  castaway:{
    selector:'.pulse,.windrose,.quest,.sundial,.pockets,.prompt,.bindings',
    script:`
      import {hud} from './src/hud.ts'
      import {items} from './src/items.ts'
      document.querySelector('#splash')?.remove()
      const bag=Object.keys(items).slice(0,17).map(id=>({id,count:items[id].durability?1:4,durability:items[id].durability}))
      while(bag.length<20)bag.push(null)
      document.querySelector('#ui').classList.add('cast')
      document.querySelector('#ui').innerHTML=hud(
        {player:{health:100,hunger:80,thirst:70,stamina:88},bag,selected:1,missions:[true,true],buildings:[],time:240,elapsed:110,weather:'sun'},
        {screen:'playing',settings:{volume:1,sensitivity:1,quality:'high'},hasSave:true,hint:'Gather Wood',message:'',objective:'Find drinking water',stations:[],heading:.5,target:{bearing:.85,distance:36}})
    `
  }
}
async function fixture(dir,script){
  // Avoid starting the game session and WASM just to read the HUD's labels.
  const result=await build({stdin:{contents:script,resolveDir:dir},bundle:true,write:false,format:'iife',
    loader:{'.css':'empty','.svg':'dataurl','.wasm':'empty'},define:{'import.meta.env':'{"PROD":true,"BASE_URL":"/"}'},
    plugins:[{name:'presentation-only',setup(api){
      if(!dir.endsWith('shooter'))return
      api.onResolve({filter:/^\.\/(gameplay|settings)\.js$/},args=>
        args.importer.endsWith('hud.js')?{namespace:'hud',path:args.path}:undefined)
      api.onLoad({filter:/.*/,namespace:'hud'},({path})=>({resolveDir:dir,contents:path.includes('gameplay')?
        'export {default as catalog} from "./balance.json"':'export {drawCrosshair} from "./vendor/hoprift-sdk/controls.js"'}))
    }}]})
  return result.outputFiles[0].text
}

const browser=await chromium.launch({channel:'msedge',headless:true})
const reports=[]
try{
  const probe=await browser.newPage({viewport:{width:320,height:240}})
  await probe.setContent('<style>button{position:absolute;background:white;color:#ddd;white-space:nowrap;overflow:hidden;width:60px;font-size:9px}</style><button>Very long label</button><button>Overlap</button><button style="left:310px">Edge</button>')
  const check=await audit(probe,'button',resolve(output,'probe.png'))
  for(const type of ['contrast','clipped','small','overlap','offscreen'])
    if(!check.findings.some(f=>f.type===type))throw Error('Missing audit check '+type)
  await probe.close()
  for(const [game,{selector,script}] of Object.entries(fixtures)){
    const dir=resolve(root,'..',game)
    const dist=resolve(dir,'dist')
    const html=(await readFile(resolve(dist,'index.html'),'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link[^>]*rel="preload"[^>]*>/gi,'')
    const bundle=await fixture(dir,script)
    for(const [width,height] of [[1440,900],[390,844],[844,390]]){
      const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'})
      await page.route('**/*',async route=>{
        const url=new URL(route.request().url())
        if(url.origin!=='http://127.0.0.1')return route.abort()
        if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html})
        const path=resolve(dist,'.'+url.pathname)
        if(!path.startsWith(dist+'/')&&!path.startsWith(dist+'\\'))return route.abort()
        if(!['.css','.woff2','.woff','.png','.webp','.svg','.jpg'].includes(extname(path)))return route.abort()
        await route.fulfill({path}).catch(()=>route.abort())
      })
      await page.goto('http://127.0.0.1/')
      await page.evaluate(bundle)
      await page.addStyleTag({content:'html,body{background:#527585!important} *{animation:none!important;transition:none!important}'})
      await page.evaluate(()=>document.fonts.ready)
      await page.waitForLoadState('networkidle')
      const name=game+'-'+width+'x'+height
      const result=await audit(page,selector,resolve(output,name+'.png'))
      if(result.widgets<2||!result.texts)throw Error('Missing HUD: '+name)
      reports.push({name,...result})
      console.log(name,result.widgets,result.texts,JSON.stringify(result.findings).slice(0,350))
      await page.close()
    }
  }
  await writeFile(resolve(output,'report.json'),JSON.stringify(reports,null,2))
  if(process.argv.includes('--strict')&&reports.some(r=>r.findings.length))process.exitCode=1
}finally{await browser.close()}
