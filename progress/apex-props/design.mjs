import {coast} from './coast.mjs'
const match=(p,re)=>re.test(p.name??'')
const round=x=>+x.toFixed(5)
// Closed polygon loft in part coordinates. The original size, mirrored
// placements, pivots, array steps and colour slots remain editable.
function loft(p,axis,rings,sides=8){
 const v=[],f=[],u=(axis+1)%3,w=(axis+2)%3
 for(const [z,r,b=r,corner=.14,shift=0] of rings){
  const ring=[]
  if(sides===4)ring.push([-1,-1],[1,-1],[1,1],[-1,1])
  else if(sides===8)ring.push([-1+corner,-1],[1-corner,-1],[1,-1+corner],[1,1-corner],[1-corner,1],[-1+corner,1],[-1,1-corner],[-1,-1+corner])
  else for(let j=0;j<sides;j++)ring.push([Math.cos(j*Math.PI*2/sides+(sides===10?Math.PI/2:0)),Math.sin(j*Math.PI*2/sides+(sides===10?Math.PI/2:0))])
  const first=v.length
  for(const [x,y] of ring){
   const q=[0,0,0];q[axis]=z;q[u]=x*r/2+shift;q[w]=y*b/2
   v.push(q.map(round))
  }
  const cap=ring.map((_,j)=>first+j)
  if(!first)f.push(cap.reverse())
  else for(let j=0;j<sides;j++){
   const k=first+j,l=first+(j+1)%sides
   f.push([k-sides,l-sides,l,k])
  }
  if(v.length===rings.length*sides)f.push(cap)
 }
 p.type='mesh';p.mesh={v,f};delete p.finish
}
const raised=[[-.5,.87],[-.41,1],[-.32,1],[-.28,.92],[.3,.92],[.34,1],[.43,1],[.5,.88]]
const pier=[[-.5,.94],[-.465,1],[-.39,1],[-.34,.83],[.33,.75],[.39,1],[.47,1],[.5,.93]]
const plate=[[-.5,.92],[-.33,1],[.24,1],[.49,.94],[.5,.8],[.23,.74]]
const sill=[[-.5,.78],[-.28,.82],[-.1,.97],[.12,.97],[.16,.89],[.27,1],[.5,1]]
const cushion=[[-.5,.84,.84,.3],[-.36,1,1,.29],[.19,1,.98,.3],[.42,.91,.89,.34],[.5,.74,.72,.4]]
function sculpt(p,kind){
 const [x,y,z]=p.size,thin=p.size.indexOf(Math.min(x,y,z)),long=p.size.indexOf(Math.max(x,y,z))
 if(kind==='glass'){
  const depth=thin
  loft(p,depth,[[-.27,.83,.83,.04],[-.5,.91,.91,.05],[-.5,.96,.96,.06],[-.32,1,1,.07],[.32,1,1,.07],[.5,.96,.96,.06],[.5,.91,.91,.05],[.27,.83,.83,.04]])
 }else if(kind==='moulding')loft(p,1,sill,4)
 else if(kind==='column')loft(p,long,pier,4)
 else if(kind==='post')loft(p,1,raised,10)
 else if(kind==='cushion')loft(p,thin,cushion)
 else if(kind==='panel')loft(p,thin,plate,4)
 else if(kind==='beam')loft(p,long,[[-.5,.87],[-.46,1],[-.4,1],[-.385,.87],[.385,.87],[.4,1],[.46,1],[.5,.87]],4)
 else if(kind==='round')loft(p,1,[[-.5,.78],[-.42,1],[-.24,1],[-.18,.88],[.22,.88],[.28,1],[.44,1],[.5,.77],[.36,.62]],10)
 else if(kind==='cap')loft(p,1,[[-.5,.97,.97,.24],[-.28,1,1,.23],[.21,.93,.95,.32],[.49,.64,.76,.45]])
 else if(kind==='body')loft(p,1,[[-.5,.89,.91,.11],[-.38,.95,.96,.1],[.24,1,1,.1],[.33,.98,.98,.1],[.37,1,1,.1],[.46,1,1,.1],[.5,.95,.95,.11]])
}
function role(p){
 if(!p.size||p.snapshot||p.modifiers||p.hidden)return
 const [x,y,z]=p.size, [s,m,l]=[x,y,z].sort((a,b)=>a-b)
 if(p.type==='cylinder'){
  if(match(p,/tyre|tire|wheel|rim|hub|disc|lens|drum|speaker|headphone|button|dial|headlight/i))return 'round'
  if(y>x*1.35&&y>z*1.35)return 'post'
  return 'round'
 }
 if(!['box','bevel'].includes(p.type))return
 if(match(p,/letter|stripe|text|digit|arrow|decal|line marking|glyph|crossing|painted line/i))return
 if(match(p,/window|glass|glazing|windscreen|windshield|screen|lens|shades|grille|visor|display|lightbox/i)||p.finish==='glass')return 'glass'
 if(match(p,/cornice|parapet|balcony|sill|plinth|capital|pedestal|ledge|base casting|coping|canopy|eave|roof slab|skirt/i)&&y<l*.72)return 'moulding'
 if(match(p,/sneaker|shoe|boot|leather|padded|seat|cushion|pillow|hood|jacket|sleeve|pack|bag|armrest/i))return 'cushion'
 if(match(p,/^cap$|helmet|hat|hair/i))return 'cap'
 if(match(p,/pillar|pier|post|column|bollard|pilaster|leg|upright|pylon|stanchion|strut|support|mast/i)&&l>1.3*m)return 'column'
 if(match(p,/panel|door|locker|shutter|shield|fascia|lid|hatch|grate|vent|badge|plate|counter|dashboard|mirror/i))return 'panel'
 if(match(p,/rail|beam|spar|brace|barrier|runner|girder|axle|bumper|fender|handle|pole|chassis/i)&&l>2*m)return 'beam'
 if(s>.03&&l>5*m)return 'beam'
 if(y===s&&m>2*s)return 'moulding'
 if(y===l&&y>1.7*m)return 'column'
 if(m>2*s)return 'panel'
 return 'body'
}
function organic(p,kind){
 const size=p.size||[1,1,1]
 if(p.type==='mesh'&&p.mesh){
  const vertices=p.mesh.v
  const spans=[0,1,2].map(i=>{const a=vertices.map(v=>v[i]);return [Math.min(...a),Math.max(...a)]})
  const lengths=spans.map(([a,b],i)=>(b-a)*size[i]),k=lengths.indexOf(Math.max(...lengths))
  const [a,b]=spans[k]
  if(b-a<.0001)return
  for(const v of vertices){
   const t=(v[k]-a)/(b-a)
   for(let j=0;j<3;j++)if(j!==k){
    const mid=(spans[j][0]+spans[j][1])/2
    v[j]=round(mid+(v[j]-mid)*(.78+.29*Math.sin(Math.PI*t)))
   }
  }
  return 'taper'
 }
 if(p.type!=='sphere')return
 // Form distinct faceted lobes with a pinched base instead of one ellipsoid.
 const leaf=kind==='leaf'
 loft(p,leaf?2:1,leaf?[[-.425,.12,.15],[-.26,.68,.58],[.01,.85,.85],[.2,.62,.56],[.425,.045,.08]]:[[-.425,.26],[-.26,.71],[-.04,.85],[.17,.82],[.32,.56],[.425,.21]],12)
 if(!leaf)for(const v of p.mesh.v){
  const t=Math.atan2(v[2],v[0])
  const factor=1+.088*Math.sin(5*t+v[1]*7)
  v[0]=round(v[0]*factor);v[2]=round(v[2]*factor)
 }
 return leaf?'blade':'lobes'
}
export function design(original,x,limit=7){
 const a=structuredClone(original),done=[]

 if(a.name==='Apex Launch Plinth'){
  a.parts[0].profile=[[0,0],[2.935,0],[2.96,.025],[2.96,.032],[2.925,.041],[2.925,.054],[2.96,.062],[2.96,.084],[0,.084]]
  return {a,done:[[0,'Footing','recessed course']]}
 }
 if(a.name==='Caldera Rift Edge'){
  a.parts[1].size[2]*=.84
  a.parts[2].size[0]*=.94
  a.parts[1].yaw=(a.parts[1].yaw||0)+.045
  return {a,done:[[1,'Lava shelf','taper'],[2,'Basalt','narrow fracture']]}
 }
 if(a.name==='Mesa Tumbleweed'){
  for(const [i,p] of a.parts.entries())if(p.path?.length>2){
   const [x,y,z]=p.path[1]
   p.path[1]=[x*.8,y,z+.046*Math.cos(i)]
   p.radius*=i%2?.81:1.24
   done.push([i,'Branch','offset fork'])
  }
  return {a,done}
 }
 if(/^(Mesa Painted Escarpment|Cairo Sandstone Stack|Cairo Desert Grass|Caldera Rift Edge|Sakura Blossom Tree)$/.test(a.name)){
  function contour(p){
   if(p.snapshot){p.snapshot.parts.forEach(contour);return}
   if(!p.mesh)return
   const v=p.mesh.v
   for(const k of [0,1,2]){
    const lo=Math.min(...v.map(q=>q[k])),hi=Math.max(...v.map(q=>q[k]))
    const span=hi-lo
    if(span<.001)continue
    for(const q of v){
     const t=(q[k]-lo)/span
     q[k]=round(q[k]+span*t*(1-t)*.23*Math.sin(q[(k+1)%3]*4+k))
    }
   }
   done.push([p.name,'Silhouette','facets'])
  }
  a.parts.forEach(contour)
  if(done.length)return {a,done}
 }
 const fixed=/^(Dubai Frame|Sole Outskirts Apartments|Sole Terracotta Villa|Mesa Ore Silo)$/.test(a.name)||/^(Mesa Chestnut Horse|Dock Cargo Forklift|Dock Overhead Crane Beam)$/.test(a.name)
 const fleet=x.course==='fleet'||x.course==='workshop'
 const candidates=a.parts.map((p,i)=>{
  let kind=role(p)
  if(!p.snapshot&&['sphere','mesh'].includes(p.type)&&match(p,/frond|leaf|blade|petal|flipper|fluke|feather|foliage|crown|branch|bloom|cluster|outcrop|boulder|rock|cloud|spray|foam|plume|agave/i))kind=match(p,/frond|leaf|blade|flipper|fluke|feather|agave/i)?'leaf':'lobes'
  const [s,m,l]=[...(p.size||[1,1,1])].sort((a,b)=>a-b)
  const score=Math.sqrt(l*m)*(p.name?1.4:1)*(/glass|column|leaf|lobes/.test(kind)?1.7:1)
  return {p,i,kind,score}
 }).filter(c=>c.kind).sort((a,b)=>b.score-a.score)
 let budget=Math.abs(limit)*2
 for(const {p,i,kind} of candidates.slice(limit<0?-limit:0)){
  const cost=(p.repeat??1)*(p.mirror?2:1)
  if(done.length>=Math.abs(limit)||cost>budget&&done.length)continue
  if(fleet&&p.type==='cylinder'&&p.repeat===2||fleet&&p.color==='#ffedc4')continue
  if(fixed||fleet){
   if(p.type==='box'){const f=p.finish==='panel'?'chamfer':'panel';p.finish=f}
   else if(p.type==='cylinder')p.finish=p.finish==='rim'?'collar':'rim'
   else continue
  }else if(['leaf','lobes'].includes(kind))organic(p,kind)
  else sculpt(p,kind)
  done.push([i,p.name??kind,kind]);budget-=cost
 }
 if(!done.length){
  for(const [i,p] of a.parts.entries()){
   if(p.type==='sphere'||p.type==='mesh'){
    organic(p,/leaf|frond|blade/i.test(p.name??'')?'leaf':'lobes');done.push([i,p.name??p.type,'organic'])
   }else if(p.type==='extrude'&&p.profile&&p.profile.length<28){
    const pts=p.profile,idx=pts.findIndex((v,i)=>Math.hypot(v[0]-pts[(i+1)%pts.length][0],v[1]-pts[(i+1)%pts.length][1])>.05)
    if(idx<0)continue
    const l=pts[(idx+pts.length-1)%pts.length],r=pts[(idx+1)%pts.length],v=pts[idx]
    pts.splice(idx,1,...[l,r].map(q=>v.map((n,k)=>round(n*.92+q[k]*.08))))
    done.push([i,p.name??p.type,'cut corner'])
   }
   if(done.length>=limit)break
  }
 }
 if(!x.rig&&!a.distanceModel&&!a.parts.some(p=>p.snapshot)){
  const dist=structuredClone(original)
  if(dist.bakedLight){delete dist.bakedLight;for(const p of dist.parts)delete p.finish}
  a.distanceModel=dist
 }
 if(x.course==='coast2')coast(a,done)
 return {a,done}
}

