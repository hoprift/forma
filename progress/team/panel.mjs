import {chromium} from 'playwright'
import {readFileSync as read} from 'node:fs'
const root='../shooter/'
const browser=await chromium.launch({channel:'msedge'})
try{
 const page=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:2})
 const css=['ui.css','party-ui.css'].map(p=>read(root+p,'utf8')).join('\n')
 const source=read(root+'party-ui.js','utf8')
 const buttons=source.match(/<div id="party-team-maps"[\s\S]*?<\/div>/)[0].replace(" hidden> ",">").replace(" hidden>",">").replace(/\$\{icon\('([^']+)'\)\}/,'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="$1"/></svg>')
 await page.route('http://preview.local/**',async route=>{
 const name=new URL(route.request().url()).pathname
 if(name==='/') return route.fulfill({contentType:'text/html; charset=utf-8',body:'<style>'+css+' body{background:#07192a;--mint:var(--ui-mint)}#party-settings{padding:18px!important;display:grid;gap:12px}</style><div id="party-room"><div class="pt-panels"><section class="ui-panel" id="party-settings"><span class="ui-label">2v2 · Kartenauswahl</span>'+buttons+'</section></div></div>'})
 if(name==='/zephyr.jpg'&&!process.argv[2])return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="140"><defs><linearGradient id="a" x2=".3" y2="1"><stop stop-color="#104c62"/><stop offset="1" stop-color="#ff9952"/></linearGradient></defs><rect width="100" height="140" fill="url(#a)"/><circle cx="68" cy="48" r="30" fill="#ffe59e"/><g transform="rotate(-11 50 50)"><ellipse cx="46" cy="52" rx="38" ry="15" fill="#143447"/><path d="M66 51 86 37 84 54 87 65Z M32 65H57L52 74H38Z" fill="#143447"/><path d="M15 50 Q32 33 67 46L66 48 Q37 40 15 50" fill="#ed9840"/></g></svg>'})
 return route.fulfill({path:root+'public'+name})
 })
 await page.goto('http://preview.local/')
 for(const width of [640,1024,1200,1440]){
 await page.setViewportSize({width,height:800})
 console.log(width,await page.evaluate(()=>[...document.querySelectorAll('button')].map(b=>{b.setAttribute('aria-pressed',String(b.dataset.arena==='zephyr'));return b.scrollWidth-b.clientWidth})))
 }
 await page.locator('#party-settings').screenshot({path:'progress/team/feed/'+(process.argv[2]?'game-auswahl':'game-entwurf')+'.png'})
}finally{await browser.close()}


