import {createServer} from 'vite'
import {chromium} from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
const shots={hafen:[[0,2,10,0,3,0],[3,4,-7,0,2.1,0],[-18,1,6,-25,-2,10],[16,2,-14,31,-1,-12],[0,2,14,0,13,-16]]}
const root=path.resolve('../shooter'),out=path.resolve('../shooter/progress/riptide-props/harbor',process.argv[2])
fs.mkdirSync(out,{recursive:true})
const server=await createServer({root,server:{host:'127.0.0.1',port:5318,strictPort:true,hmr:false},plugins:[{
 name:'prop-camera',enforce:'pre',load(id){
 if(id.endsWith('/tools/look-entry.js'))return fs.readFileSync(id,'utf8').replace('camera.updateMatrixWorld()', 'camera.position.fromArray(window.pose); camera.lookAt(...window.pose.slice(3)); camera.updateMatrixWorld()')
 }}]})
await server.listen()
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH})
try{
 const page=await browser.newPage({viewport:{width:960,height:540}})
 const errors=[]
 page.on('pageerror',e=>errors.push(String(e)))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 await page.route('**/study.html',r=>r.fulfill({contentType:'text/html',body:'<body style="margin:0"><script type=module src="/tools/look-entry.js"></script>'}))
 await page.goto('http://127.0.0.1:5318/study.html')
 await page.waitForFunction(()=>window.study)
 const data={}
 for(const [name,views] of Object.entries(shots))for(const [i,pose] of views.entries()){
  const key=name+i
  const {times,calls,triangles,gpu}=await page.evaluate(([n,p])=>{window.pose=p;return window.study(n)},[name,pose])
  data[key]={pose,times,calls,triangles,gpu}
  await page.screenshot({path:out+'/'+key+'.jpg',quality:94})
  console.log(key,calls,triangles)
 }
 fs.writeFileSync(out+'/render.json',JSON.stringify(data,null,2))
 if(errors.length)throw Error(errors.join('\n'))
}finally{await browser.close();await server.close()}
