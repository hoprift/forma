import {chromium} from 'playwright'
import {spawn} from 'node:child_process'
import {createServer} from '../../../shooter/node_modules/vite/dist/node/index.js'
import {mockSocial} from '../../../shooter/mock-social.mjs'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
const root=resolve('../shooter')

let server,browser,ws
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
await p.click('[data-arena=pelagos]')
await p.waitForSelector('[data-arena=pelagos][aria-pressed=true]')
const code=await p.evaluate(()=>window.roomKey)
let latest
ws=new WebSocket('ws://127.0.0.1:8790/party-ws')
ws.onmessage=({data})=>{const msg=JSON.parse(data);if(msg.type==='state')latest=msg}
ws.onopen=()=>{for(const msg of [{type:'join',name:'Mika',code},{type:'ready',ready:true}])ws.send(JSON.stringify(msg))}
await p.waitForSelector('#lobby[data-party-size="2"]')
assert.equal(latest.map,'pelagos')
const shot=name=>p.screenshot({path:'progress/duel/feed/game-'+name+'.jpg',quality:92})
await shot('Lobby')
await p.click('#party-ready')
await p.click('#party-start')
await p.waitForSelector('#duel-hud:visible')
await p.waitForSelector('#duel-result',{state:'hidden'})
assert.equal(latest.map,'pelagos')
assert.equal(latest.phase,'live')
await shot('Duel')
console.log('Pelagos live',latest.players.map(p=>p.start))
}finally{ws?.close();await browser?.close();await server?.close();}

