import {build,stats} from '../../model.ts'
import {level,ready,audit} from '../../quality.ts'
import fs from 'node:fs'
await ready
for(const [i,{asset}] of JSON.parse(fs.readFileSync('output/prop-qa/static.json')).items.entries()){
 const options=[]
 for(const e of [.1,.08,.065,.055,.05,.045,.04,.038,.036,.034,.032,.03,.028,.026,.024,.022,.02,.018,.016,.014,.012,.01,.008,.006,.004,.002]){
   asset.distanceModel.lodError=e
   const m=build(asset),s=[1,2].map(n=>audit(level(m,n)))
   if(s.every(x=>!x.warnings.length))options.push([e,...s.map(x=>x.triangles)])
 }
 console.log(i,options.slice(0,3))
}
