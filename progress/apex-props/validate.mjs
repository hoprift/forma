import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const browser=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
const dir='../racing/progress/props/'
try{
 const page=await browser.newPage({viewport:{width:1180,height:820}})
 const errors=[]
 page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300))})
 await page.goto(pathToFileURL(dir+'index.html').href)
 await page.waitForFunction(()=>document.querySelector('#title').textContent==='Coast Lowrider Cherry')
 await page.screenshot({path:dir+'vergleich.jpg',quality:92})
 const ids=await page.locator('#course option').evaluateAll(options=>options.map(o=>o.value))
 assert.equal(ids.length,25)
 for(const id of ids){
  await page.selectOption('#course',id)
  await page.selectOption('#level','2')
  await page.click('#next')
  await page.selectOption('#level','1')
  await page.selectOption('#level','0')
  await page.click('#wire')
  assert.match(await page.locator('#tri1').innerText(),/Dreiecke/)
 }
 assert.deepEqual(errors,[])
 console.log('Verified',ids.length)
}finally{await browser.close()}
