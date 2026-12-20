import {chromium} from 'playwright'
import {createServer} from 'node:http'
import {readFile, writeFile, rename} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {resolve} from 'node:path'
const test=process.argv.includes('--test'), photos=process.argv.includes('--photos')
const base=resolve('progress/duel'), feed=test?base:base+'/feed'
const pack=resolve(test?'../shooter/public/worlds/nordkai':'output/pelagos')
const {world}=JSON.parse(await readFile(pack+'/manifest.json','utf8'))
const dive=world.id==='sh-pelagos' && world.revision>=3
const pw=process.env.USERPROFILE+'/AppData/Local/ms-playwright/'
const status=async message=>{console.log(message);if(!test)await writeFile(feed+'/film.txt',message)}
const server=createServer(async(req,res)=>{
 try{
 const name=new URL(req.url,'http://localhost').pathname
 if(dive && /^\/(pelagos|forma-map|game-cache|forma-game)\.js$/.test(name)){
  res.setHeader('content-type','text/javascript')
  return res.end(await readFile('../shooter'+name))
 }
 if(dive && name==='/public/worlds/pelagos/forma-world.js')return res.writeHead(302,{Location:'/pack/forma-world.js'}).end()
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
 await page.evaluate(async(dive)=>{
  const T=await import('three'),{loadWorld}=await import('/pack/forma-world.js')
  const s=new T.Scene(), c=new T.PerspectiveCamera(68,16/9,.05,350), r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
  r.shadowMap.enabled=true;r.shadowMap.type=T.PCFShadowMap;r.shadowMap.autoUpdate=false;r.shadowMap.needsUpdate=true
  const w=await loadWorld(s,'/pack/')
  const tide=dive?(await import('/pelagos.js')).animateTide(w):null
  window.draw=([p,t,f,width,time])=>{
   if(r.domElement.width!==width)r.setSize(width,width*9/16)
   c.position.set(...p);c.lookAt(...t);c.fov=f;c.updateProjectionMatrix();c.updateMatrixWorld()
   tide?.update(time);w.update(c,time);r.render(s,c)
   return r.domElement.toDataURL('image/jpeg',.955).split(',')[1]
  }
 },dive)
 const frame=async(p,t,f=64,width=1920,time=0)=>Buffer.from(await page.evaluate(a=>window.draw(a),[p,t,f,width,time]),'base64')
 const views=[
  ['Start',[0,1.61,17],[7,2,10]],
  ['Bruecke',[-7,4.61,.3],[5,4,0]],
  ['Panorama',[-5,4.61,0],[0,11,0],84],
  ['Flanke',[12,1.61,11],[0,3,-4]],
  ['Unterdeck',[-2,1.61,4],[1,1.4,-5]],
  ['Riff',[-14,1.61,11],[-22,4,6]],
  ...(dive&&world.revision>=4?[['Boot',[-12.6,1.9,-9.6],[-20,3,-10],47]]:[]),
  ['Totale',[-11,7,15],[0,2,-2],63]
 ]
 for(const [name,...args] of test?views.slice(0,1):dive&&!photos?[]:views){
  await writeFile(feed+'/film-'+name+'.jpg',await frame(...args))
  await status('Forma-Export geladen · '+name+' aufgenommen')
 }
 if(!photos){
 const out=base+(dive?'/tauchgang.webm':'/fahrt.webm')
 const ff=spawn(pw+'ffmpeg-1013/ffmpeg-win64.exe',['-loglevel','error','-y','-f','image2pipe','-framerate','24','-vcodec','mjpeg','-i','pipe:0','-c:v','libvpx-vp9','-pix_fmt','yuv420p','-deadline','realtime','-cpu-used','5','-threads','4','-b:v','5M',out],{stdio:['pipe','ignore','inherit']})
 const end=once(ff,'close')
 const shots=dive?[
 [[4.7,1.1,13.3],[-1.8,1.85,14.4],[2.5,1.3,10],[.25,1.6,10],48],
 [[-4.1,1.35,12.7],[-4.8,3.8,8.2],[-7.6,1.95,9.5],[-10,2.1,8.8],59],
 [[13.4,1.45,5.6],[14.5,3.35,1.8],[20,3.65,2],[22,4.7,-6],65],
 [[-11.2,1.35,-7.2],[-14,3,-11.2],[-20,3,-10.65],[-20,3,-9.6],48],
 [[-3.7,1,5.8],[1.6,1.35,-4.2],[1,1.1,-3],[6.5,1.7,-8.8],71],
 [[8,1.5,10.5],[8,4.68,0],[8,3.45,0],[1,4.9,-1.5],67],
 [[7,4.6,-.6],[1.4,4.2,.7],[1,8,1],[-.2,12,0],81]
 ]:[
 [[-12,7,15],[-3,5,12],[0,2,-1],[3,2,-4]],
 [[-8,4.61,0],[-2,4.61,0],[4,4,0],[6,5,-2]],
 [[-2,1.61,4],[1,1.61,-4],[1,1.5,-8],[-1,2,-12]],
 [[-11,1.8,11],[-14,1.8,7],[-22,4,6],[-22,4,6]],
 [[-7,4.8,0],[-2,4.8,0],[0,8,-.4],[2,11,-.5]]]
 const n=test?2:72
 const lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t)
 for(const [index,[a,b,c,d,fov]] of (test?shots.slice(0,1):shots).entries()){
  await status((dive?'Tauchgang':'Kamerafahrt')+' · Szene '+(index+1)+' von '+shots.length+' wird gerendert')
  for(let i=0;i<n;i++){
   const u=i/(n-1),t=dive?u*.45+.55*u*u*(3-2*u):u
   if(!ff.stdin.write(await frame(lerp(a,b,t),lerp(c,d,t),fov??(index===4?86:63),1280,(index*n+i)/24)))await once(ff.stdin,'drain')
  }
 }
 ff.stdin.end()
 if((await end)[0]!==0)throw Error('FFmpeg')
 if(!test)await rename(out,feed+(dive?'/film-Tauchgang.webm':'/film-Pelagos.webm'))
 await status(dive?'Tauchgang fertig · 21 Sekunden durch die animierte Unterwasserstation':'Kamerafahrt fertig · 15 Sekunden durch Pelagos in 720p')
 }
}finally{await b?.close();server.close()}

