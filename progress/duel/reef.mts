import {ocean} from './ocean.mjs'
import {emptyWorld,parseWorld} from '../../src/worlds/schema.ts'
import {compile,solidTriangles} from '../../src/worlds/kit.ts'
import {buildSolids} from '../../src/worlds/mesh.ts'
import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'
const w=emptyWorld()
w.ground.visible=false
ocean(w)
const c=compile(parseWorld(w))
console.log(c.solids.reduce((t,s)=>t+solidTriangles(s),0))
const g=buildSolids(w,c)
const b=await chromium.launch({executablePath:'C:/Users/Marius/AppData/Local/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-win64/chrome-headless-shell.exe',args:['--enable-unsafe-swiftshader']})
try{
const p=await b.newPage({viewport:{width:1280,height:720}})
await p.route('http://preview/**',r=>r.request().url().endsWith('.js')?r.fulfill({contentType:'text/javascript',body:readFileSync('node_modules/three/build/'+r.request().url().split('/').pop())}):r.fulfill({contentType:'text/html',body:'<body style="margin:0">'}))
await p.goto('http://preview/')
await p.evaluate(async o=>{
const T=await import('/three.module.js')
const s=new T.Scene(),cam=new T.PerspectiveCamera(73,16/9,.05,110),r=new T.WebGLRenderer({antialias:true})
r.setSize(1280,720);document.body.appendChild(r.domElement);s.background=new T.Color('#128ba3');s.fog=new T.FogExp2('#128ba3',.032)
const l=new T.DirectionalLight('#ddffff',2.4);l.position.set(6,14,-4)
s.add(new T.ObjectLoader().parse(o),l,new T.HemisphereLight('#d4ffff','#97beff',2))
cam.position.set(12,2,2);cam.lookAt(22,2.4,6);r.render(s,cam)
},g.toJSON())
await p.screenshot({path:'progress/duel/feed/ocean.jpg',quality:90})
}finally{await b.close()}

