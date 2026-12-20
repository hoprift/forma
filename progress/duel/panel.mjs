import {chromium} from 'playwright'
import {readFileSync as read} from 'node:fs'
const root='../shooter/'
const browser=await chromium.launch({channel:'msedge'})
try{
 const page=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:2})
 const css=['ui.css','party-ui.css'].map(p=>read(root+p,'utf8')).join('\n')
 const source=read(root+'party-ui.js','utf8')
 const buttons=source.match(/<div id="party-small-maps"[\s\S]*?<\/div>/)[0].replace(/\$\{icon\('([^']+)'\)\}/,'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="$1"/></svg>')
 await page.route('http://preview.local/**',async route=>{
 const name=new URL(route.request().url()).pathname
 if(name==='/') return route.fulfill({contentType:'text/html; charset=utf-8',body:'<style>'+css+' body{background:#07192a;--mint:var(--ui-mint)}#party-settings{padding:18px!important;display:grid;gap:12px}</style><div id="party-room"><div class="pt-panels"><section class="ui-panel" id="party-settings"><span class="ui-label">1v1 · Kartenauswahl</span>'+buttons+'</section></div></div>'})
 if(name==='/pelagos.jpg'&&!process.argv[2])return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="140"><defs><linearGradient id="a" x2=".2" y2="1"><stop stop-color="#6bfff5"/><stop offset="1" stop-color="#005c87"/></linearGradient></defs><rect width="100" height="140" fill="url(#a)"/><circle cx="50" cy="48" r="32" fill="#ff8261"/><path d="M3 27 Q20 41 41 42 L42 34 L50 40 L56 35 L58 42 Q82 42 98 18 Q79 54 55 60 L50 88 L48 61 Q20 54 3 27" fill="#073553"/></svg>'})
 return route.fulfill({path:root+'public'+name})
 })
 await page.goto('http://preview.local/')
 for(const width of [640,1024,1200,1440]){
 await page.setViewportSize({width,height:800})
 console.log(width,await page.evaluate(()=>[...document.querySelectorAll('button')].map(b=>{b.setAttribute('aria-pressed',String(b.dataset.arena==='pelagos'));return b.scrollWidth-b.clientWidth})))
 }
 await page.locator('#party-settings').screenshot({path:'progress/duel/feed/'+(process.argv[2]?'game-auswahl':'game-entwurf')+'.png'})
}finally{await browser.close()}


