const all=require('./source.json')
for(const x of all.filter(x=>process.argv.slice(2).some(p=>x.name===p))){
 const a=require('../../library/'+x.id+'.'+x.revision+'.json').asset
 console.log(x.name,a.colors,a.width,a.height,a.depth,a.distanceModel?.parts?.length)
 a.parts.forEach((p,i)=>console.log(i,p.name??'',p.finish||p.type,p.at.map(n=>+n.toFixed(2)).join(),p.size?.map(n=>+n.toFixed(2)).join(),p.color,p.repeat||'',p.group||'',p.roll??p.yaw??''))
}
