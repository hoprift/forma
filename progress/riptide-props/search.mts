import {call} from '../../src/agents/ops.ts'
import fs from 'node:fs'
const queries=['shipping container latch','harbour mooring','winch','cargo crate','potted cypress','market shutters','ticket booth','tram','pressure gauge','control panel','oxygen tank','luggage','clock','lantern','door','crane','ventilation grille','marine coral']
const results={}
for(const query of queries)results[query]=await call('assets_similar',{query,limit:3})
const ids=[...new Set(Object.values(results).flat().map(x=>x[0]))]
const outlines=[]
for(let i=0;i<ids.length;i+=40)outlines.push(await call('assets_outline',{ids:ids.slice(i,i+40)}))
fs.writeFileSync(import.meta.dirname+'/search.json',JSON.stringify({results,outlines}))
console.log(Object.entries(results).map(([q,a])=>[q,a.map(x=>x[1])]))
