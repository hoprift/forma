import {chromium} from 'playwright'
import {createServer} from 'node:http'
import {readFile, writeFile, rename} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {resolve} from 'node:path'
const photos=process.argv.includes('--photos'), video=process.argv.includes('--video')
const base=resolve('progress/team'), feed=base+'/feed'
const pack=resolve('output/zephyr')
const {world}=JSON.parse(await readFile(pack+'/manifest.json','utf8'))
if(world.id!=='sh-zephyr')throw Error('Zephyr export expected')
const details=world.revision>=5
const title=details?'Abflug':'Rundflug'
const pw=process.env.USERPROFILE+'/AppData/Local/ms-playwright/'
const status=async message=>{console.log(message);await writeFile(feed+'/film.txt',message)}
const server=createServer(async(req,res)=>{
 try{
 const name=new URL(req.url,'http://localhost').pathname
 if(name==='/zephyr-wind.js'){res.setHeader('content-type','text/javascript');return res.end(await readFile('../shooter'+name))}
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
  const s=new T.Scene(), c=new T.PerspectiveCamera(68,16/9,.05,350), r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
  r.shadowMap.enabled=true;r.shadowMap.type=T.PCFShadowMap;r.shadowMap.autoUpdate=false;r.shadowMap.needsUpdate=true
  const w=await loadWorld(s,'/pack/')
  const wind=(await import('/zephyr-wind.js')).attachWind(w)
  window.draw=([p,t,f,width,time])=>{
   if(r.domElement.width!==width)r.setSize(width,width*9/16)
   c.position.set(...p);c.lookAt(...t);c.fov=f;c.updateProjectionMatrix();c.updateMatrixWorld()
   wind.update(time);w.update(c,time);r.render(s,c)
   return r.domElement.toDataURL('image/jpeg',.955).split(',')[1]
  }
 })
 const frame=async(p,t,f=64,width=1920,time=0)=>Buffer.from(await page.evaluate(a=>window.draw(a),[p,t,f,width,time]),'base64')
 const views=[
  ...(details?[
   ['Schalter',[.75,1.71,12],[3.65,2.1,7.56],59],
   ['Zifferblatt',[-3.4,8,-14],[0,9.35,-21],54],
   ['Fahnen',[10,6,-8],[16,7,-4],59],
   ['Fahrplan',[.26,1.62,4.76],[-.55,1.44,1.3],64],
   ['Wagen',[.15,1.32,-3],[3.35,1.72,-6.8],67],
   ['Voegel',[-9,9,-24],[-19,13,-29],47]
  ]:[]),
  ['Start-Sued',[3,1.61,16],[0,2,-7]],
  ['Start-Nord',[-3,1.61,-58],[0,2,-35]],
  ['Bahnhof',[-1.85,1.61,.3],[5.1,2,-6.8],59],
  ['Uhr',[-3.4,1.61,-12],[0,5,-21],76],
  ['Kreuzung',[0,1.61,-21],[10,3,-27],73],
  ['Westdeck',[-11,4.61,-16],[-6,4,-32]],
  ['Ostdeck',[11,4.61,-26],[0,3,-13]],
  ['Wolkenmeer',[-11,4.61,-21],[-50,9,-30],50],
  ['Zeppelin',[11,4.61,-12],[38,16,-21],59],
  ['Panorama',[-14,14,2],[5,4,-23],61],
  ['Totale',[2,41,20],[0,1,-17],60]
 ]
 for(const [name,...args] of video?[]:views){
  await writeFile(feed+'/film-'+name+'.jpg',await frame(...args))
  await status('Zephyr R'+world.revision+' · '+name+' aufgenommen')
 }
 if(!photos){
 const out=base+(details?'/abflug.webm':'/zephyr.webm')
 const ff=spawn(pw+'ffmpeg-1013/ffmpeg-win64.exe',['-loglevel','error','-y','-f','image2pipe','-framerate','24','-vcodec','mjpeg','-i','pipe:0','-c:v','libvpx-vp9','-pix_fmt','yuv420p','-deadline','realtime','-cpu-used','5','-threads','4','-b:v','5M',out],{stdio:['pipe','ignore','inherit']})
 const end=once(ff,'close')
 const shots=details?[
 [[.85,1.53,12],[5.3,1.69,11.3],[2.5,2,7.55],[4.5,2.25,7.55],61],
 [[-.4,1.26,-.33],[.4,1.88,-7.5],[3.6,1.8,-3.3],[3.9,1.7,-9.6],64],
 [[-4.3,7,-13.1],[2,9.95,-14],[0,9.3,-21],[0,9.35,-21],57],
 [[9.7,5,-9.1],[10.6,7.4,-2.7],[16,7,-4],[16,7.5,-4],62],
 [[-11,7,-29],[-14,10,-21],[-25,13,-29],[-25,13,-29],46],
 [[-13,11,-7],[-7,18,-15],[0,6,-21],[14,7,-23],60]
 ]:[
 [[-14,14,2],[-8,10,-3],[3,4,-23],[5,3,-24],62],
 [[-2,1.61,.3],[.7,1.75,-5.7],[4.4,2,-4.7],[3.6,2,-9.6],65],
 [[-11,4.61,-13],[-11,4.61,-24],[-6,4,-32],[0,3,-30],63],
 [[-3,1.61,-12],[.2,2.4,-17.5],[1,4.1,-21],[1,6.1,-21],72],
 [[11,4.61,-12],[13,7.8,-23],[38,15,-18],[38,16,-25],67],
 [[17,15,-43],[7,33,-55],[0,2,-21],[0,2,-14],62]]
 const n=80
 const lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t)
 for(const [index,[a,b,c,d,fov]] of shots.entries()){
  await status('Zephyr · '+title+' · Szene '+(index+1)+' von '+shots.length+' wird gerendert')
  for(let i=0;i<n;i++){
   const u=i/(n-1),t=u*.45+.55*u*u*(3-2*u)
   const time=(index*n+i)/24, phase=.46*time, target=details&&index===4?[-25+6*Math.cos(phase),13+.55*Math.sin(2*phase),-29-6*Math.sin(phase)]:lerp(c,d,t)
   if(!ff.stdin.write(await frame(lerp(a,b,t),target,fov,1280,time)))await once(ff.stdin,'drain')
  }
 }
 ff.stdin.end()
 if((await end)[0]!==0)throw Error('FFmpeg')
 await rename(out,feed+(details?'/film-Abflug.webm':'/film-Zephyr.webm'))
 await status('Zephyr R'+world.revision+' · '+title+' · 20 Sekunden über dem Wolkenmeer · 720p bei 24 Bildern pro Sekunde')
 }
}finally{await b?.close();server.close()}





