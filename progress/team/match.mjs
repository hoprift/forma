import {chromium} from 'playwright'
import {spawn} from 'node:child_process'
import {createServer} from '../../../shooter/node_modules/vite/dist/node/index.js'
import {mockSocial} from '../../../shooter/mock-social.mjs'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
const root=resolve('../shooter')

let server,browser;const clients=[]
try{


browser=await chromium.launch({executablePath:process.env.USERPROFILE+'/AppData/Local/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-win64/chrome-headless-shell.exe',args:['--enable-unsafe-swiftshader']})
const p=await browser.newPage({viewport:{width:1280,height:720}})
p.on('pageerror',console.error)
p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,200))})
p.setDefaultTimeout(45000)
await mockSocial(p)
await p.goto('http://127.0.0.1:5218/')
await p.waitForFunction(()=>window.enterMatch!==undefined)
await p.evaluate(()=>window.enterMatch('Luna'))
await p.waitForSelector('#party-room:visible')
await p.click('[data-match="2v2"]')
await p.click('[data-arena=zephyr]')
await p.waitForSelector('[data-arena=zephyr][aria-pressed=true]')
const code=await p.evaluate(()=>window.roomKey)
let latest
for (const name of ['Mika','Finn','Ari']){
 const ws=new WebSocket('ws://127.0.0.1:8790/party-ws')
ws.onmessage=({data})=>{const msg=JSON.parse(data);if(msg.type==='state')latest=msg}
ws.onopen=()=>{for(const msg of [{type:'join',name,code},{type:'ready',ready:true}])ws.send(JSON.stringify(msg))}
clients.push(ws)
 await p.waitForTimeout(300)
}
await p.waitForSelector('#lobby[data-party-size="4"]')
assert.equal(latest.map,'zephyr')
const shot=name=>p.screenshot({path:'progress/team/feed/game-'+name+'.jpg',quality:92})
await shot('Lobby')
await p.click('#party-ready')
await p.click('#party-start')
await p.waitForSelector('#duel-hud:visible')
await p.waitForSelector('#duel-result',{state:'hidden'})
assert.equal(latest.map,'zephyr')
assert.equal(latest.phase,'live')
assert.equal(latest.mode,'2v2');assert.equal(latest.players.length,4);assert.equal(new Set(latest.players.map(x=>JSON.stringify(x.start))).size,4);await shot('Zephyr')
console.log('Zephyr live',latest.players.map(p=>p.start))
}finally{for(const ws of clients)ws.close();await browser?.close();await server?.close();}

