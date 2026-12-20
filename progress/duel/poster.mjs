import {chromium} from 'playwright'
import {createServer} from 'node:http'
import {readFile, writeFile, rename} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {resolve} from 'node:path'
const test=process.argv.includes('--test'), photos=process.argv.includes('--photos')
const base=resolve('progress/duel'), feed=test?base:base+'/feed'
const pack=resolve(test?'../shooter/public/worlds/nordkai':'output/pelagos')
const pw=process.env.USERPROFILE+'/AppData/Local/ms-playwright/'
const status=async message=>{console.log(message);if(!test)await writeFile(feed+'/film.txt',message)}
const server=createServer(async(req,res)=>{
 try{
 const name=new URL(req.url,'http://localhost').pathname
 if(name==='/'){res.setHeader('content-type','text/html');return res.end('<script type="importmap">{"imports":{"three":"/build/three.module.js","three/addons/":"/examples/jsm/"}}</script>')}
 if(!/^\/(build|examples\/jsm|pack)\/[\w./-]+$/.test(name)||name.includes('..'))throw Error()
 if(name.endsWith('.js'))res.setHeader('content-type','text/javascript')
 res.end(await readFile(name.startsWith('/pack/')?pack+name.slice(5):'node_modules/three'+name))
 }catch{res.writeHead(404).end()}
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
let b
try{
 b=await chromium.launch({executablePath:pw+'chromium_headless_shell-1243/chrome-headless-shell-win64/chrome-headless-shell.exe',args:['--enable-unsafe-swiftshader']})
 const page=await b.newPage()
 page.on('console',m=>{if(m.type()==='error')console.error(m.text())})
 await page.goto('http://127.0.0.1:'+server.address().port)
 await page.evaluate(async()=>{
  const T=await import('three'),{loadWorld}=await import('/pack/forma-world.js')
  const s=new T.Scene(), c=new T.PerspectiveCamera(68,1,.05,350), r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
  r.shadowMap.enabled=true;r.shadowMap.type=T.PCFShadowMap;r.shadowMap.autoUpdate=false;r.shadowMap.needsUpdate=true
  const w=await loadWorld(s,'/pack/')
  window.draw=([p,t,f,width])=>{
   if(r.domElement.width!==width)r.setSize(width,width)
   c.position.set(...p);c.lookAt(...t);c.fov=f;c.updateProjectionMatrix();c.updateMatrixWorld()
   w.update(c);r.render(s,c)
   return r.domElement.toDataURL('image/jpeg',.87).split(',')[1]
  }
 })
 const frame=async(p,t,f=64,width=1920)=>Buffer.from(await page.evaluate(a=>window.draw(a),[p,t,f,width]),'base64')
const views=[[[-4,1.61,10],[0,7,0],78],[[-12,2,12],[-22,4,6],52],[[-13,2,10],[-22,4,6],47],[[-5,1.61,9],[0,7,0],82],[[13,2,1],[22,4,-6],43]]
for(let [i,[p,t,f]] of views.entries())await writeFile(base+'/poster'+i+'.jpg',await frame(p,t,f,384))
}finally{await b?.close();server.close()}
