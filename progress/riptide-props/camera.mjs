import {createServer} from 'vite'
import {chromium} from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
const shots={
 hafen:[[2,1.35,-9,5,1,-13.4],[2,1.6,0,5.35,1.45,-4.55],[-10,1.6,-33,-13,1.5,-38],[0,2.1,-33,0,1.7,-42]],
 nordkai:[[-3,1.65,16,0,1.5,9],[7,2,5,4,1,0],[12,2,-11,15,1,-16]],
 sirocco:[[-2,1.65,16,0,2,9],[10,1.65,-29,13,.85,-33],[10,2,5,7,1,0]],
 pelagos:[[0,1.65,17,1.8,1.5,9.7],[10,2.6,-15,7.9,1.8,-9.6],[-9,1.75,-17,-12,1.5,-12.8]],
 zephyr:[[-3,1.65,16,-3.65,1.75,9],[0,1.8,1,4,1.8,-5.7],[-5,1.7,4,-8,.9,9]],
 frostwerk:[[0,1.65,17,0,1.6,0]]
}
const root=path.resolve('../shooter'),out=path.resolve('output/riptide-props',process.argv[2])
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
