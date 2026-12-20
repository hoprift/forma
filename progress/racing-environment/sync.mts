import {call} from '../../src/agents/ops'
import {writeFileSync,existsSync,readFileSync} from 'node:fs'
process.env.FORMA_PROJECTS='progress/racing-environment/projects.json'
const write=(file,value)=>writeFileSync(file,JSON.stringify(value,null,2)+'\n')
const styles={
 riviera:{preset:'golden',sunColor:'#ffdab2',shadowColor:'#b9d8ff',sunIntensity:1.19,fillIntensity:.91,haze:.87,exposure:1.09,saturation:1.04,contrast:1.08},
 lagoon:{preset:'tropical',sunIntensity:1.16,fillIntensity:.96,bloom:.72},
 sunset:{preset:'golden',sunColor:'#ffac70',shadowColor:'#bcbfff',sunIntensity:1.32,haze:.93,deepColor:'#394990',shallowColor:'#72cbcd'},
 glacier:{sunColor:'#fff7ed',shadowColor:'#adccff',sunIntensity:1.15,fillIntensity:.96,haze:.85,shallowColor:'#93def9',deepColor:'#285784',saturation:1.1,contrast:1.07,bloom:.49},
 neon:{sunColor:'#ffa1c7',shadowColor:'#9baaff',sunIntensity:.72,fillIntensity:1.03,shallowColor:'#38799c',deepColor:'#111836',wind:.56,exposure:1.14,contrast:1.035,bloom:1},
 desert:{preset:'golden',sunColor:'#ffd29e',shadowColor:'#d2d3ff',wind:.49,haze:1.02,saturation:1.03,contrast:1.08},
 daylight:{sunColor:'#fff0db',shadowColor:'#c1d9ff',sunIntensity:1.14,fillIntensity:.94,exposure:1.08,saturation:1.075,contrast:1.065,bloom:.6,haze:.92}
}
const project='apex-rush',file='../racing/forma.config.json'
const maps=Object.keys(styles).map(id=>({id,world:{id:'apex-'+id,revision:1},pack:'forma-environments/'+id}))
if(!existsSync(file))write(file,{format:'forma.project',projectId:project,name:'Apex Rush',runtime:{supportedPackVersions:[2]},maps})
const worlds=(await call('world_list',{}) as any).worlds
for(const {id:map,world:{id}} of maps){
 if(existsSync("progress/racing-environment/"+map+".json"))continue
 const current=worlds.find((w:any)=>w.id===id)
 if(!current)await call('world_create',{id,name:'Apex Rush / '+map})
 if(!current||current.revision===1)await call('world_edit',{id,expectedRevision:1,edits:[{op:'set_environment',environment:{style:styles[map]}}]})
 const perf=await call('world_performance',{id,revision:2,measure:true})
 const diff=await call('game_diff',{project,map,to:2})
 const expectedPinned=JSON.parse(readFileSync(file,'utf8')).maps.find((m:any)=>m.id===map).world.revision
 const sync=await call('game_sync',{project,map,revision:2,expectedPinned})
 console.log(map,JSON.stringify(sync).slice(0,120))
 write('progress/racing-environment/'+map+'.json',{perf,diff,sync})
}

