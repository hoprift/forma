import fs from 'node:fs'
const root='../racing/',read=p=>JSON.parse(fs.readFileSync(p))
const inventory={}
for(const course of [...Object.keys(read(root+'tracks.json')),'specials','fleet','lobby','workshop']){
 const data=read(root+'forma-sync/'+course+'.json')
 for(const [name,{id,revision,joints}] of Object.entries(data)){
  const key=id+'@'+revision
  const x=inventory[key]??={id,revision,name,course,courses:[],rig:!!joints}
  x.courses.push(course)
 }
}
const all=Object.values(inventory)
fs.writeFileSync('progress/apex-props/source.json',JSON.stringify(all,null,1),{flag:'wx'})
const stats={}
for(const x of all){
 const a=read('library/'+x.id+'.'+x.revision+'.json').asset
 for(const key of [a.kind,a.parts?.length===48?'full':'space',a.distanceModel?'dist':'auto',a.edits?.length?'edits':'plain',a.sunlight??0])stats[key]=(stats[key]||0)+1
}
console.log(all.length,stats)
