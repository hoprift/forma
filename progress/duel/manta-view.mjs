import {manta} from './manta.mjs'
import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'; import {buildEditableMeshes} from '../../src/worlds/mesh.ts'; import {emptyWorld,worldSchema} from '../../src/worlds/schema.ts'
let w={meshes:[]};manta(w)

const b=await chromium.launch({executablePath:'C:/Users/Marius/AppData/Local/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-win64/chrome-headless-shell.exe',args:['--enable-unsafe-swiftshader']})
try{
const p=await b.newPage({viewport:{width:1280,height:800}})
await p.route('http://localhost:5569/**',route=>route.fulfill({contentType:'text/javascript',body:readFileSync('node_modules/three/build/'+route.request().url().split('/').pop()),headers:{'Access-Control-Allow-Origin':'*'}}))
await p.setContent('<body style="margin:0">')
w.meshes.forEach((m,i)=>{m.position=[[0,0,-.8],[5.8,0,3.8],[-6.3,0,-3.6]][i];m.scale=[1,.47,.42][i];m.yaw=[.56,.37,.74][i]})
await p.evaluate(async ms=>{
const T=await import('http://localhost:5569/three.module.js')
const scene=new T.Scene(),camera=new T.OrthographicCamera(-9.6,9.6,6,-6,.1,80),r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
r.setSize(1280,800);document.body.appendChild(r.domElement);scene.background=new T.Color('#096b86')
scene.add(new T.HemisphereLight('#d3ffff','#9df4ff',2.4))
let l=new T.DirectionalLight('#ffffff',2.2);l.position.set(3,10,-7);scene.add(l)

const rays=new T.ObjectLoader().parse(ms);scene.add(rays)
window.render=t=>{camera.position.set(0,20*t,-16);camera.lookAt(0,0,0);r.render(scene,camera)}
},buildEditableMeshes(worldSchema.parse({...emptyWorld(),meshes:w.meshes})).toJSON())
for(const t of [1,-1]){await p.evaluate(t=>window.render(t),t);await p.screenshot({path:'progress/duel/feed/manta-'+(t===1?'oben':'unten')+'.jpg',quality:94})}
}finally{await b.close();}

