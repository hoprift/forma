import {updatePrefix,formaRig,soleActor,formaActor,formaInstances} from '../sole-forma.js'
import * as T from 'three'
import {widening,course,point,extraWidth,length,wrap} from '../route.js'
import {group,place,roadSkin} from '../road-geometry.js'

const {sin,cos,PI}=Math, {smoothstep,clamp}=T.MathUtils
const white=0xfff3dc,black=0x171d31,glass=0x285473,red=0xe53e39,blue=0x1582bd,gold=0xffb226,teal=0x10cfbb,steel=0x8292ae
const sides=[-1,1]
const phase=x=>x-Math.floor(x)
function part(parent,type,color,x,y,z,w,h,l){
 const m=group(parent,x,y,z)
 m.scale.set(w,h,l)
 m.userData={type,color}
 return m
}
const block=(g,...args)=>part(g,'box',...args)
const oval=(g,...args)=>part(g,'ball',...args)
const cone=(g,...args)=>part(g,'cone',...args)
const drum=(g,c,x,y,z,r,h)=>part(g,'drum',c,x,y,z,2*r,h,2*r)
function strut(g,color,a,b,r){
 const v=new T.Vector3(...a),w=new T.Vector3(...b)
 const m=drum(g,color,...v.clone().lerp(w,.5).toArray(),r,v.distanceTo(w))
 m.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),w.sub(v).normalize())
 return m
}
// Animate articulated models in local space, then draw all nearby parts in four batches.
function batches(scene,roots){
 const types={
  box:new T.BoxGeometry(),ball:new T.SphereGeometry(.5,10,7),
  drum:new T.CylinderGeometry(.5,.5,1,10),cone:new T.ConeGeometry(.5,1,12)
 }
 const buckets={}
 for(const root of roots)root.traverse(o=>{
  const {type,color}=o.userData
  if(type)(buckets[type]??=[]).push([o,new T.Color(color)])
 })
 const lists=Object.entries(buckets).map(([type,list])=>{
  const mesh=new T.InstancedMesh(types[type],new T.MeshLambertMaterial({flatShading:true}),list.length)
  mesh.frustumCulled=false;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.setColorAt(0,list[0][1]);scene.add(mesh)
  return ()=>{
   let i=0
   for(const [o,c] of list)if(o.userData.root.visible&&o.visible){
    mesh.setMatrixAt(i,o.matrixWorld);mesh.setColorAt(i++,c)
   }
   mesh.count=i
   mesh.visible=i>0
   updatePrefix(mesh.instanceMatrix,i)
   updatePrefix(mesh.instanceColor,i)
  }
 })
 for(const root of roots)root.traverse(o=>{o.userData.root=root})
 return ()=>{for(const draw of lists)draw()}
}
function rider(g,c){
 block(g,c,0,1.27,0,.61,.8,.42).rotation.x=-.26
 oval(g,white,0,1.95,-.22,.55,.57,.53)
 block(g,black,0,1.97,-.39,.53,.2,.26)
 for(const s of sides){
  strut(g,c,[s*.25,1.56,0],[s*.38,1.27,-.67],.105)
  strut(g,black,[s*.16,.98,.12],[s*.24,.43,-.23],.13)
 }
}
function wheel(g,x,y,z,r){
 drum(g,black,x,y,z,r,r*.65).rotation.z=PI/2
 drum(g,steel,x,y,z,r*.56,r*.72).rotation.z=PI/2
}
function birds({at,scene},d,vulture=false){
 const flock=at(d)
 for(let i=0;i<7;i++){
  const b=group(flock.g),wings=[]
  const color=vulture?0x392736:i%2?white:0x8394ae
  if(vulture&&formaActor(course.id,b,'Mesa Soaring Vulture',0,-.35,0,PI))scene.add(flock.g)
  else{
   oval(b,color,0,0,0,.25,.24,.84)
   oval(b,vulture?0xc28967:gold,0,.09,-.45,.16,.13,.29)
   for(const s of sides){
    const wing=group(b)
    block(wing,color,s*.41,0,0,.85,.063,.34).rotation.z=s*.22
    block(wing,black,s*1.14,.11,.08,.72,.066,.24).rotation.y=-s*.27
    wings.push(wing)
   }
   b.scale.setScalar(vulture?2.45:1.04)
  }
  flock.run((t,u,lap)=>{
   const a=t*.44+i*2.7+lap
   if(vulture){
    b.position.set(17*cos(a),13+i*1.4,14*sin(a))
    b.rotation.y=PI-a;b.rotation.z=.29
   }else{
    const f=smoothstep(u,-61-i*2,-6)
    b.position.set((i%2?1:-1)*(2+i*.74+f*(12+lap)),.21+f*(8+i),i-3-18*f)
    b.rotation.y=i%2?-.72:.72
   }
   wings.forEach((wing,j)=>wing.rotation.z=sides[j]*(vulture?.17*sin(t*3+i):.76*sin(t*15+i)))
  })
 }
}
function flags({at},d){
 const {g,run}=at(d)
 for(const s of sides){
  const pole=group(g,s*(10.3+widening(d)+(s>0?extraWidth(d):0)))
  drum(pole,steel,0,3.8,0,.09,7.6)
  let prev=group(pole,0,6.45)
  for(let i=0;i<10;i++){
   const fold=group(prev,i?s*.43:0)
   for(let j=0;j<4;j++)block(fold,(j+i)%2?white:course.sector.color,s*.22,j*.49-.73,0,.45,.5,.04)
   run(t=>{fold.rotation.y=.27*sin(t*5-i*1.1);fold.rotation.z=.058*cos(t*4-i)})
   prev=fold
  }
 }
}
function flashes({at,scene}){
 for(const d of [52,79,106]){
  const {g,run}=at(d)
  for(let i=0;i<9;i++){
   const row=i%4,z=2.4*i-9
   const cam=group(g,-14.64-row*1.1,1.81+row*.68,z+.26)
   if(formaActor('specials',cam,'Trackside Camera',0,-.15,0,PI/2))scene.add(g)
   else block(cam,black,0,0,0,.25,.22,.35)
   const flash=group(cam,.16)
   for(let k=0;k<3;k++)block(flash,0xffffff,0,0,0,.12,.17,1.84).rotation.x=k*PI/3
   run((t,u,lap)=>flash.scale.setScalar(Math.abs(u)<52&&phase(t*.86+i*.394+lap*.22)<.076?1:.001))
  }
 }
}
function spray(node,x,y,z,n,size,reach=0){
 for(let i=0;i<n;i++){
  const drop=oval(node.g,i%3?0xe2fbff:0x66d4fd,0,0,0,size,size*1.4,size)
  node.run((t,u)=>{
   const f=phase(t*1.33+i*.618)
   drop.position.set(x+(reach||sin(i*4)*4)*f,y+4*f*(1-f)*(2+i%5*1.13),z+f*7+cos(i)*2)
   drop.scale.setScalar(size*(1.12-f))
  })
 }
}
function coast(ctx){
 for(const [i,d] of [90,370,3190].entries()){
  const node=ctx.at(d,0,true),{g,run}=node
  const yacht=i===2,ski=i===0
  const boat=group(g),width=yacht?8:ski?1.9:3.6,len=width*3.1
  const hull=formaActor(course.id,boat,['Coast Jet Ski','Coast Twin Motorboat','Coast Party Yacht'][i],
   0,yacht?-1.35:ski?-.47:-.8,0,PI,width/[1.01,1.86,3][i],yacht?2.85:ski?1.32:1.98,len/[2.97,6.11,8.88][i])
  if(hull){
   ctx.scene.add(g)
   if(ski)rider(group(boat,0,.72,.28),gold)
  }else{
   oval(boat,white,0,.15,0,width,width*.65,len)
   oval(boat,yacht?black:ski?red:blue,0,.53,0,width*1.01,width*.5,len*.98)
   block(boat,white,0,width*.27,0,width*.82,.42,len*.68)
   if(ski){
    rider(group(boat,0,.45),gold)
    block(boat,black,0,1,-1,.76,1,1).rotation.x=.44
   }else if(!yacht){
    oval(boat,glass,0,1.46,0,2.52,1.45,4.7)
    for(const s of sides)block(boat,red,s*.84,1,4.73,.79,1.32,.68)
   }else{
    for(let j=0;j<3;j++){
     const w=7-j*1.32
     block(boat,glass,0,3.2+j*2,j,w,1.77,14-2*j)
     block(boat,white,0,4.1+j*2,j,w+.74,.46,15-2*j)
     for(const s of sides)for(let k=-2;k<=2;k++)block(boat,white,s*w/2,3.2+j*2,j+k*1.9,.15,1.78,.23)
    }
    drum(boat,white,0,10,2,.15,4);oval(boat,white,0,12,2,1.7,1.7,1.7)
   }
  }
  if(yacht){
   for(let k=0;k<8;k++){
    const beam=group(boat,0,8.35,k-4)
    cone(beam,k%2?0xff33bb:0x19eeff,0,6,0,.59,12,.57).rotation.z=PI
    run(t=>beam.rotation.z=sin(t*2+k*.8))
   }
  }
  for(const s of sides)oval(boat,0xbcfaff,s*width*.61,.12,len*.64,width*.26,.27,len*1.38).rotation.y=s*.21
  if(!yacht)spray({g:boat,run},-width*.36,.31,len*.35,54,.48,-(ski?16:15))
  run((t,u,lap)=>{
   boat.position.set((yacht?30:20)+sin(t*1.4+lap)*1.2,.19*sin(t*3),-clamp(u+24,-145,145)*(yacht?.12:.42))
   boat.rotation.set(.053*sin(t*3),yacht?-.47:.18*cos(t),.09*cos(t*2))
  })
 }
}
function marine(ctx){
 for(const [i,d] of [78,875,791].entries()){
  const {g,run}=ctx.at(d,0,true)
  if(!i){
   for(let j=0;j<3;j++){
    const board=group(g)
    if(formaActor(course.id,board,'Coast Surfboard',0,-.18,0,PI/2))ctx.scene.add(g)
    else oval(board,[red,gold,teal][j],0,0,0,1.2,.29,4.9)
    const person=group(board,0,.02);rider(person,[blue,red,black][j])
    person.rotation.y=.98;person.scale.setScalar(1.43)
    oval(board,0x24b8c2,2,-.54,0,5,2.9,13)
    oval(board,white,2,.71,0,1.85,.58,11)
    run((t,u)=>{
     board.position.set(18+j*4+sin(t*2),1.2+.49*sin(t*3+j),j*7-7-clamp(u+24,-99,99)*.35)
     board.rotation.z=.24*sin(t*3+j)
    })
   }
   continue
  }
  const whale=i===2
  for(let j=0;j<(whale?1:4);j++){
   const fish=group(g),c=whale?0x203959:0x6988a2
   fish.scale.setScalar(whale?3.9:1.26)
   let tail
   const animal=whale?formaActor(course.id,fish,'Breakers Blue Whale',0,-.7,0,PI,.55,.53,.58):formaActor(course.id,fish,'Breakers Dolphin',0,-.61,0,PI,1,1.12,1.21)
   if(animal)ctx.scene.add(g)
   else{
    oval(fish,c,0,0,0,1.38,1.26,4.5)
    oval(fish,0xd3e8ec,0,-.29,-.16,1.2,.84,3.87)
    oval(fish,c,0,0,1.73,.65,.64,2)
    if(!whale)oval(fish,c,0,0,-2.14,.43,.32,1.01)
    cone(fish,c,0,.69,.38,.29,.88,.84).rotation.x=.51
    tail=group(fish,0,0,2.39)
    for(const s of sides){
     oval(fish,black,s*.55,.06,-1.23,.13,.12,.13)
     oval(fish,c,s*.91,-.21,0,1.34,.19,.53).rotation.y=-s*.55
     oval(tail,c,s*.51,0,.29,1.32,.22,.72).rotation.y=-s*.4
    }
   }
   run((t,u,lap)=>{
    const a=clamp((u+84+j*9)/120,0,1)
    fish.position.set((whale?28:20+j*3)+8*(.5-a),-9+4*a*(1-a)*(whale?19:14),12-25*a+j*5)
    fish.rotation.set(1.46-2.9*a,-.86,.36+.17*lap,'YXZ')
    if(tail)tail.rotation.x=.44*sin(t*5+j)
   })
  }
  if(whale)spray({g,run},28,0,7,48,.94)
 }
}
function horses(ctx,d){
 const {g,run}=ctx.at(d)
 g.position.setScalar(0);g.rotation.y=0
 const n=6
 for(let i=0;i<n;i++){
  const c=[0x994523,0xc96a39,0x542a20][i%3]
  const animal=group(g),body=group(animal),legs=[]
  const size=1.28
  animal.scale.setScalar(size*(i===1?.79:1))
  const horse=formaRig(course.id,body,'Mesa Chestnut Horse',{
   rearLeft:[-.252,.99,-.545],rearRight:[.252,.99,-.545],
   frontLeft:[-.252,.99,.545],frontRight:[.252,.99,.545],tail:[0,1.231,-.727]
  })
  let tail
  if(horse){
   ctx.scene.add(g)
   horse.root.rotation.y=PI
   horse.root.scale.setScalar(1.38)
   tail=horse.joints.tail
   for(const key of ['rearLeft','rearRight','frontLeft','frontRight']){
    const hip=horse.joints[key]
    legs.push({hip,offset:hip.position.x*hip.position.z<0?PI:0})
   }
  }
  else{
   oval(body,c,0,1.55,0,1.13,1.27,2.52)
   oval(body,c,0,1.65,-1.34,.83,1.03,1)
   oval(body,c,0,2.14,-1.07,.75,1.77,.86).rotation.x=-.44
   oval(body,black,0,2.38,-.79,.47,1.48,.46).rotation.x=-.42
   oval(body,c,0,2.62,-1.72,.69,.78,1.21).rotation.x=-.39
   oval(body,black,0,2.44,-2.19,.55,.44,.47)
   for(const s of sides){
    cone(body,c,s*.18,3.06,-1.48,.22,.52,.33)
    oval(body,black,s*.32,2.74,-1.74,.092,.1,.13)
   }
   for(const s of sides)for(const z of [-.78,.78]){
    const hip=group(animal,.32*s,1.29,z)
    const knee=group(hip,0,-.64)
    const w=.138
    drum(hip,c,0,-.29,0,w,.82);drum(knee,c,0,-.29,0,w*.81,.64)
    drum(knee,black,0,-.58,0,w*1.12,.17)
    legs.push({hip,knee,offset:z*s<0?PI:0})
   }
   tail=oval(body,black,0,1.32,1.39,.17,1.28,.22);tail.rotation.x=-.57
  }
  run((t,u,lap)=>{
   const a=t*8+i*4.3+lap
   const walk=.26
   const offset=(i-n*.5)*5.8+clamp(u+24,-110,110)*walk
   const x=-13.6-(i%2)*3
   place(animal,d+offset,x,.04)
   body.position.y=.14*Math.abs(sin(a))
   body.rotation.x=.036*sin(a)
   tail.rotation.z=.38*sin(a)
   for(const {hip,knee,offset} of legs){
    hip.rotation.x=(horse?.44:.65)*sin(a+offset)
    if(knee)knee.rotation.x=-Math.max(0,cos(a+offset))*.61
   }
  })
 }
}
function motorcade(ctx,d,safari){
 const {run,g}=ctx.at(d)
 roadSkin(ctx.scene,d-75,d+75,-16.6,-11.4,.083,safari?0xb0703a:0x565665)
 for(const [i,type] of (safari?['safari','safari']:['hyper','roadster']).entries()){
  const paint=safari?(i?0x869451:0xe5b562):(i?0x1ecffa:0xff9d0d)
  const model=ctx.buildCar(paint,false)
  model.userData.customize({...model.userData.options,type,wing:'off'})
  ctx.scene.add(model)
  run((t,u)=>{
   const travel=clamp(u+15,-96,96)*(safari?.22:.41)+3*sin(t*.71)
   const pos=d+i*21-travel
   place(model,pos,-14,.105)
   model.rotateY(PI)
   model.userData.animate({landing:0,distance:-pos,time:t})
  })
 }
}
function vehicle(ctx,d,kind){
 const {run,g}=ctx.at(d),car=group(g)
 g.position.setScalar(0);g.rotation.y=0
 const scooter=kind==='scooter',plow=kind==='plow',lift=kind==='lift',rover=kind==='rover',tractor=kind==='tractor'
 const c=plow?red:lift?gold:tractor?0x389042:rover?white:0xd19b56
 const truck=lift&&formaRig(course.id,car,'Dock Cargo Forklift',{fork:[0,1.48,3.85]})
 if(truck){
  ctx.scene.add(g)
  truck.root.rotation.y=PI
  const fork=truck.joints.fork
  if(!formaActor(course.id,fork,'Dock Banded Freight',0,.12))block(fork,0xba733c,0,1.28,0,2.34,2.26,2.34)
  run(t=>fork.position.y=1.48+1.12*sin(t*1.6))
 }else if(tractor&&formaActor(course.id,car,'Orchard Tractor',0,0,0,PI,1.41,1.4,1.42)){
  ctx.scene.add(g)
 }else if(scooter){
  // Actor roots normally stay off-scene and only feed the primitive batches.
  if(course.id==='sole'&&soleActor(car,'Sole Scooter Courier',0,0,0,PI))ctx.scene.add(g)
  else{
   for(const z of [-.86,.8])wheel(car,0,.42,z,.42)
   oval(car,red,0,.78,.52,.86,.92,1.36)
   oval(car,red,0,1,-.71,.89,1.29,.34).rotation.x=.21
   oval(car,white,0,1.56,-.88,.45,.45,.22)
   rider(group(car,0,.31),teal);car.scale.setScalar(1.34)
  }
 }else if(rover&&formaActor(course.id,car,'Lunar Surface Rover',0,0,0,PI,1.25,1.36,1.47)){
  ctx.scene.add(g)
 }else if(plow&&formaActor(course.id,car,'Glacier Snowplow',0,0,-.32,PI,1.46,1.4,1.32)){
  ctx.scene.add(g)
 }else{
  const w=3
  block(car,c,0,1,0,w,.92,4.62)
  block(car,black,0,.8,-2.34,w*.83,.47,.12)
  for(const s of sides){
   for(const z of (rover?[-1.85,0,1.85]:[-1.55,1.55])){
    const r=tractor&&z>0?1.19:plow?.84:.74
    wheel(car,s*w*.49,r,z,r)
   }
   block(car,white,s*w*.35,1.28,-2.33,.5,.28,.1)
   block(car,red,s*w*.35,1.2,2.33,.51,.26,.1)
   if(plow)block(car,black,s*1.5,.51,0,.85,1.04,5.63)
  }
  if(rover){
   drum(car,steel,0,2.64,0,.14,3.21)
   oval(car,white,0,4,.4,2.25,2.21,.56).rotation.x=.73
   block(car,glass,0,2.02,-1,2,.75,1)
   for(const s of sides)block(car,0x163399,s*1.63,2.25,0,1.12,.12,3).rotation.z=s*.3
  }else{
   const h=1.67
   block(car,glass,0,1.36+h/2,.32,w*.82,h,2.37)
   block(car,c,0,1.4+h,.32,w*.91,.19,2.62)
   for(const s of sides)for(const z of [-.86,1.5])block(car,c,s*w*.41,2.22,z,.16,h,.16)
   drum(car,gold,0,3.41,0,.21,.38)
  }
  if(tractor)drum(car,black,.7,2.35,-1.65,.14,2.69)
  if(plow)block(car,red,0,.91,-3.04,5,1.72,.48).rotation.y=.19
  if(lift){
   for(const s of sides)block(car,black,s*.91,2.53,-2.54,.21,5,.24)
   const fork=group(car,0,0,-3.85)
   block(fork,steel,0,0,0,2.5,.24,2.55)
   if(formaActor(course.id,fork,'Dock Banded Freight',0,.12))ctx.scene.add(g)
   else{
    block(fork,0xba733c,0,1.18,0,2.34,2.26,2.34)
    for(const s of sides)block(fork,black,0,1.17,s*.74,2.38,2.31,.16)
   }
   run(t=>fork.position.y=1.48+1.12*sin(t*1.6))
  }
 }
 const x=kind==='tractor'?-14.6:scooter?11.8:-14
 if(!rover&&!plow)roadSkin(ctx.scene,d-75,d+75,x-2.6,x+2.6,.083,tractor?0xb0703a:0x565665)
 run((t,u,lap)=>{
  const along=lift||plow?1:-1
  const travel=clamp(u+15,-96,96)*(lift?.1:.22)
  place(car,d+along*(travel+3*sin(t*.71+lap)),x,.105)
  if(!lift&&!plow)car.rotateY(PI)
  car.rotateZ(.023*sin(7*t+lap))
 })
}
function rail(ctx,d,kind){
 const {g,run}=ctx.at(d)
 const tram=kind==='tram',steam=kind==='steam',bullet=kind==='bullet'
 const color=steam?0x21734f:tram?0xc7383a:bullet?0x165ca4:0x15ced1
 const line=group(g,0,tram?0:steam?13:10.5)
 if(tram){
  line.rotation.y=-PI/2;line.position.x=-14
 }else if(steam)line.rotation.z=.091
 const span=tram?37:142
 block(line,steel,0,-.58,0,span*2,1.1,5.4)
 for(const s of sides)block(line,black,0,0,s,span*2,.18,.18)
 for(let x=-span;x<=span;x+=12){
  if(!tram&&Math.abs(x)>14){
   block(line,steam?0xb47c58:steel,x,-17,0,2.7,34,4)
   if(steam&&formaActor(course.id,line,'Mesa Trestle Pier',x,-6.8,0,0,1.75,1.52,2.4))ctx.scene.add(g)
   else if(steam)for(const s of sides)block(line,0xc88f68,x+s*2.7,-3.3,0,2,8,4).rotation.z=-s*.83
  }
  if(tram&&formaActor(course.id,line,'Tram Wire Mast',x,0,.65,PI/2,1.3,1.25,1.25))ctx.scene.add(g)
  else if(tram){block(line,black,x,3,2,.14,6,.16);block(line,black,x,6,0,.12,.12,4)}
 }
 const train=group(line)
 for(let j=0;j<(tram?2:5);j++){
  const car=group(train,-j*11.3)
  if(bullet&&!j&&formaActor(course.id,car,'Sakura Bullet Cab',3.1,0,0,PI/2,1.37,1.72,1.97)){
   ctx.scene.add(g)
   continue
  }
  const coach=tram?'Old Town Tram':steam&&!j?'Mesa Steam Engine':j?'Express Rail Coach':null
  if(coach&&formaActor(course.id,car,coach,0,.06,0,PI/2,1.48,tram?1.64:1.52,1.56)){
   ctx.scene.add(g)
   continue
  }
  block(car,black,0,.62,0,11.3,.57,3.16)
  block(car,color,0,1.45,0,11,1.26,3.14)
  if(steam&&!j){
   drum(car,black,1.56,2.53,0,1.18,7.37).rotation.z=PI/2
   drum(car,black,3.84,4.03,0,.48,2)
   drum(car,gold,3.84,5.11,0,.76,.35)
   block(car,color,-3.54,2.82,0,4,3.48,3.3)
   block(car,glass,-3.54,3.12,0,2,1.6,3.39)
  }else{
   block(car,white,0,2.93,0,11,2.54,3.24)
   for(let k=-2;k<=2;k++)block(car,glass,k*2,2.87,0,1.72,1.47,3.31)
   block(car,color,0,4.17,0,11.1,.24,3.36)
   if(!j&&!tram){
    oval(car,white,5.38,1.83,0,bullet?13:6,2.51,3.25)
    oval(car,glass,5.51,3.05,0,6.45,1.83,3.13)
   }
   if(tram){
    block(car,glass,5.52,2.85,0,.11,1.46,2.8)
    strut(car,black,[-1,4,0],[1,6,0],.09)
   }
  }
  for(const x of [-3.6,-1.8,1.8,3.6])drum(car,steam?red:black,x,.79,0,.73,3.45).rotation.x=PI/2
 }
 if(steam)for(let i=0;i<10;i++){
  const cloud=oval(train,0xdedacc,0,0,0,1,1,1)
  run(t=>{
   const f=phase(t*.48+i/10)
   cloud.position.set(4-21*f,5+8*f,0)
   cloud.scale.setScalar(.91+f*3.1)
  })
 }
 run((t,u,lap)=>{
  train.position.x=(tram?5:21)+clamp(u+24,-118,110)*(tram?.16:bullet?1.03:.56)+3*sin(t+lap)
 })
}
function air(ctx,d,small){
 const {g,run}=ctx.at(d),plane=group(g)
 const c=small?gold:white
 plane.scale.setScalar(small?.46:1.24)
 const floatplane=small&&formaActor(course.id,plane,'Lagoon Floatplane',0,-4.36,0,PI,4,4,4)
 if(floatplane||!small&&formaActor(course.id,plane,'Dubai Passenger Jet',0,-4.43,0,PI,4.1,4.16,4.25))ctx.scene.add(g)
 else{
  oval(plane,c,0,0,0,4,4,31)
  oval(plane,glass,0,.52,-12.86,3.08,1.5,4.14)
  for(const s of sides){
   block(plane,c,s*8,small?1.75:-.34,1,16,.47,4.3).rotation.y=-s*.26
   block(plane,red,s*15.3,small?2.36:.2,3,.27,1.91,2.48).rotation.z=-s*.38
   block(plane,c,s*3.23,1.4,11.3,6,.42,2.66)
   for(let j=-9;j<11;j++)oval(plane,glass,s*1.95*Math.sqrt(1-(j/15.5)**2),.36,j,.2,.52,.45)
   if(small){
    oval(plane,white,s*2,-3.69,0,1.93,1.39,17)
    for(const z of [-3,3])strut(plane,black,[0,0,z],[s*2,-3.6,z],.17)
   }else{
    drum(plane,blue,s*6,-1.47,-1.51,1.35,4.4).rotation.x=PI/2
    drum(plane,black,s*6,-1.47,-3.76,1.07,.23).rotation.x=PI/2
    drum(plane,steel,s*2,-2.36,2,.17,3.5)
    wheel(plane,s*2,-3.74,2,.69)
   }
  }
  block(plane,red,0,3.01,11.61,.53,6.13,4.72).rotation.x=.47
 }
 const prop=small&&!floatplane?block(plane,black,0,0,-15.58,.44,8,.35):null
 if(!small){
  block(g,0x535363,80,-1.6,0,138,3,18)
  for(let i=0;i<14;i++)block(g,white,17+i*10,-.04,0,5,.11,.44)
 }
 run((t,u,lap)=>{
  const progress=clamp(u+24,-240,186)
  plane.rotation.y=small?1.25:-PI/2
  plane.position.set(progress*(small?-.6:.93),small?11+sin(t+lap):4.5+Math.max(0,7.5-progress*.105),0)
  plane.rotation.z=small?.3*sin(t):.04*sin(t)
  if(prop)prop.rotation.z=t*52
 })
}
function port(ctx){
 const {g,run}=ctx.at(417,0,true),ship=group(g)
 if(formaActor(course.id,ship,'Harbour Container Ship',0,-1.74,0,PI,4.62,4.69,4.9))ctx.scene.add(g)
 else{
  block(ship,0x1b2b48,0,.77,0,12,5,49)
  block(ship,red,0,.34,0,12.13,1.21,49.19)
  block(ship,white,0,7,17,11,8,8)
  block(ship,glass,0,10,17,11.55,1.45,8.35)
  drum(ship,red,0,13,16,1.31,5)
  for(let j=0;j<5;j++)for(let k=0;k<3;k++)for(let l=0;l<3;l++)
   block(ship,[red,blue,teal,gold][(j+k+l)%4],(k-1)*3.72,4.81+l*3.02,j*7-18,3.6,2.94,6.82)
 }
 run((t,u)=>{ship.position.set(47,.28*sin(t),-clamp(u+24,-115,115)*.25);ship.rotation.y=.56})
 const crane=ctx.at(1234)
 for(const s of sides)for(const a of [-1,1])block(crane.g,gold,s*14,9,a*3.6,1.25,18,1.34)
 for(const s of sides)block(crane.g,gold,0,18,3.6*s,40,1.21,1)
 const trolley=group(crane.g)
 if(formaActor(course.id,trolley,'Port Crane Trolley',0,15.2,0,0,3.3,1.9,3.8))ctx.scene.add(crane.g)
 else block(trolley,black,0,17,0,7,1.41,9)
 const cargo=group(trolley)
 block(cargo,red,0,0,0,10,4,4.6)
 for(let j=-7;j<=7;j++)block(cargo,0x9d302c,j*.63,0,2.33,.16,3.84,.12)
 for(const s of sides){
  block(cargo,white,0,s*1.82,2.36,10,.21,.18)
  for(const a of sides)drum(cargo,black,s*4,5.7,a*2,.09,9)
 }
 crane.run((t,u,lap)=>{
  trolley.position.x=(lap%2?-1:1)*14*Math.tanh((u+17)/38)
  cargo.position.y=8.77+.69*sin(t*2)
 })
}
function lanterns(ctx){
 const {g,run}=ctx.at(1710)
 const levels=formaInstances(course.id,g,'Sakura Sky Lantern',48)
 let active
 if(levels){
  ctx.scene.add(g)
  run((t,u)=>{
   const lod=Math.abs(u)<65?0:Math.abs(u)<170?1:2
   active=levels[lod]
   levels.forEach((mesh,i)=>{mesh.count=i===lod?48:0;mesh.visible=i===lod;mesh.instanceMatrix.needsUpdate=true})
  })
 }
 for(let i=0;i<48;i++){
  const lamp=group(g)
  if(!levels){
   oval(lamp,i%3?0xff932d:0xf1374c,0,0,0,1.43,1.97,1.43)
   drum(lamp,0xffef87,0,-.86,0,.53,.42)
  }
  run((t,u,lap)=>{
   const a=phase(t*.079+i*.618+lap*.14)
   lamp.position.set((i%2?1:-1)*(10.53+sin(i)*3)+sin(t+i)*2,2+a*24,cos(i*8)*31-a*14)
   lamp.rotation.z=.16*sin(t+i)
   if(levels){
    lamp.position.y-=1.07
    lamp.updateMatrix()
    active.setMatrixAt(i,lamp.matrix)
   }
  })
 }
}
function alpine(ctx){
 const {g,run}=ctx.at(198)
 block(g,0xe8f6ff,-26,3.8,0,29,2.4,64).rotation.z=-.42
 for(let j=0;j<4;j++){
  const skier=group(g)
  if(formaActor(course.id,skier,'Glacier Downhill Racer',0,.25,0,PI)){
   if(!g.parent)ctx.scene.add(g)
  }else{
   rider(skier,[red,blue,teal,gold][j])
   skier.scale.setScalar(1.59)
   for(const s of sides){
    block(skier,black,s*.24,.34,-.24,.19,.12,2.52)
    strut(skier,black,[s*.38,1.27,-.67],[s*.49,.32,.82],.04)
   }
  }
  run((t,u)=>{
   const f=smoothstep(u,-114,60),x=-33+f*14-3*sin(t*2+j)
   skier.position.set(x,4.52-(x+26)*.45,17-j*8-f*13)
   skier.rotation.set(-.42,-.92+.48*sin(t*2+j),.24*cos(t*2+j),'YXZ')
  })
 }
 const slide=ctx.at(1895)
 for(let i=0;i<94;i++){
  const snow=oval(slide.g,i%3?0xffffff:0xc2dcff,0,0,0,1,1,1)
  slide.run((t,u,lap)=>{
   const f=smoothstep(u,-155+i%19,-10+i%22)
   snow.position.set(-14-(1-f)*32-i%8,1+32*(1-f)+3*Math.abs(sin(t*3+i)),39-(i%21)*3.3-f*38+lap*3)
   snow.scale.setScalar((1+i%6)*(.71+f*.79))
  })
 }
}
function desert(ctx){
 const {g,run}=ctx.at(1944)
 for(let i=0;i<5;i++){
  const bush=group(g)
  if(formaActor(course.id,bush,'Mesa Tumbleweed',0,-.61,0,0,1.3,1.3,1.3)){
   if(!g.parent)ctx.scene.add(g)
  }else for(let k=0;k<16;k++){
   const twig=group(bush)
   twig.rotation.set(k*2,k*1.7,k*.37)
   block(twig,k%2?0xa05d27:0xd4974a,.19,0,0,.052,1.28,.071)
   block(twig,0x854721,.31,.29,0,.055,.59,.056).rotation.z=-.49
  }
  run((t,u,lap)=>{
   bush.position.set((lap%2?-1:1)*12*Math.tanh((u+25-i*4)/38),.79+.41*Math.abs(sin(t*6+i)),i*3)
   bush.rotation.z=t*4+i
  })
 }
}
function lava(ctx){
 const {g,run}=ctx.at(700,76)
 // Incandescent rock falls alongside a lava cascade outside the caldera.
 const falls=ctx.at(364)
 for(let j=0;j<20;j++){
  const z=j*2.35-23,h=10+3*cos(j*.4)
  block(falls.g,0x382334,-19,h/2-3,z,7,h+6,3.8)
  const flow=block(falls.g,j%3?0xff3d0c:0xff9f13,-15.3,h/2,z,1.2,h,2.4)
  flow.rotation.z=-.16
  const stone=group(falls.g)
  if(formaActor(course.id,stone,'Caldera Ember Rock',0,-.61))ctx.scene.add(falls.g)
  else{
   oval(stone,0x512031,0,0,0,1.53,1.39,1.65)
   oval(stone,0xffcb32,0,0,0,1.56,1.07,1.7)
  }
  falls.run((t,u,lap)=>{
   const f=phase(t*.52+j*.62+lap*.14)
   stone.position.set(-15+3*f,15*(1-f*f),z)
   stone.rotation.z=t*4+j
   flow.scale.y=h+.84*cos(t*4+j)
  })
 }
 for(let j=0;j<56;j++){
  const rock=oval(g,j%3?0xff6515:0xffcb26,0,0,0,1,1,1)
  run((t,u,lap,last)=>{
   const f=phase(t*.34+j*.618),level=last?smoothstep(u,-389,-191):0
   const r=(12+level*63)*f
   rock.position.set(cos(j*2.4)*r,54+4*f*(1-f)*(8+level*59)-f*f*19,sin(j*2.4)*r)
   rock.scale.setScalar(1+level*(2+j%5))
  })
 }
 for(let i=0;i<28;i++){
  const cloud=oval(g,i%3?0x52394b:0x372b3a,0,0,0,1,1,1)
  run((t,u,lap,last)=>{
   const f=phase(t*.22+i*.618)
   cloud.visible=last&&u> -390
   cloud.position.set(f*27*cos(i),53+f*91,f*31*sin(i)+f*28)
   cloud.scale.setScalar((12+34*f)*smoothstep(u,-390,-218))
  })
 }
 const vent=ctx.at(2300)
 for(let j=0;j<6;j++){
  const x=(j%2?1:-1)*14,z=j*8-20
  if(formaActor(course.id,vent.g,'Caldera Lava Vent',x,-1.2,z,0,2.8,1.32,2.8))ctx.scene.add(vent.g)
  else drum(vent.g,0x413141,x,0,z,3.4,2.4)
  const jet=cone(vent.g,0xff7217,x,0,z,3,1,3)
  const core=cone(vent.g,0xffda28,x,0,z,3.35,1,3.35)
  for(let k=0;k<22;k++){
   const blob=oval(vent.g,k%2?0xffbe15:0xff4810,0,0,0,.6,.87,.61)
   vent.run((t,u,lap)=>{
    const a=phase(t*1.1+k*.618)
    const height=4+16*Math.max(0,sin(t*2+j+lap))**2
    blob.position.set(x+sin(k*3)*a*4,1+height*4*a*(1-a),z+cos(k*3)*a*4)
    blob.scale.y=.5+Math.abs(.5-a)*2
   })
  }
  vent.run((t,u,lap)=>{
   const h=4+16*Math.max(0,sin(t*2+j+lap))**2
   jet.scale.y=h;jet.position.y=h/2
   core.scale.y=h*.66;core.position.y=h*.33
  })
 }
}
function space(ctx){
 const {g,run}=ctx.at(3520)
 const rocket=group(g,24)
 if(formaActor(course.id,g,'Orbit Launch Dais',24,-2.5))ctx.scene.add(g)
 else{
  drum(g,steel,24,-1,0,11,3)
 }
 if(formaActor(course.id,g,'Orbit Service Mast',31.5,-.5))ctx.scene.add(g)
 else{
  for(const x of [30,33])block(g,red,x,12,0,1,25,1)
  for(let i=0;i<6;i++)block(g,white,31.5,2+i*4,0,5,.34,.43).rotation.z=i%2?.91:-.91
 }
 if(formaActor(course.id,rocket,'Orbit Launch Vehicle',0,0))ctx.scene.add(g)
 else{
  drum(rocket,white,0,13,0,2.79,22)
  cone(rocket,white,0,27,0,5.6,7,5.6)
  for(const y of [4,20,23])drum(rocket,black,0,y,0,2.83,1.71)
  for(const s of sides){
   drum(rocket,steel,s*3.35,8,0,1.39,14)
   cone(rocket,red,s*3.35,17,0,2.81,4,2.81)
  }
 }
 const flame=cone(rocket,0xff9f27,0,-4,0,5,12,5);flame.rotation.z=PI
 run((t,u)=>{
  const f=smoothstep(u,-184,20)
  rocket.position.y=1+f*f*102
  flame.scale.y=10+2*sin(31*t)
 })
 for(let i=0;i<42;i++){
  const dust=oval(g,i%2?0xbbb9c4:0xdedff5,0,0,0,1,1,1)
  run((t,u)=>{
   const a=phase(t*.51+i*.61),f=smoothstep(u,-164,-98)
   dust.position.set(24+11*a*sin(i*3),2+7*a,15*a*cos(i*3))
   dust.scale.setScalar((1+7*a)*f)
  })
 }
 const sat=ctx.at(750)
 for(let i=0;i<3;i++){
  const a=group(sat.g)
  if(formaActor(course.id,a,'Orbit Research Satellite',0,-1.7,0,0,2.6,2.6,2.6))ctx.scene.add(sat.g)
  else{
   drum(a,gold,0,0,0,1.24,4).rotation.x=PI/2
   oval(a,white,0,0,2,4,4,.83)
   for(const s of sides)for(let k=0;k<5;k++)block(a,0x2958bc,s*(2.3+k*1.35),0,0,1.29,.22,4)
  }
  sat.run((t,u)=>{
   a.position.set(32*sin(t*.4+i*2),19+i*4,12-i*17)
   a.rotation.set(.74,.37*t,.41*i)
  })
 }
 const land=ctx.at(1820)
 const pod=group(land.g,-19)
 if(formaActor(course.id,pod,'Moon Landing Pod',0,-.23,0,0,3.3,3.25,3.3))ctx.scene.add(land.g)
 else{
  drum(pod,gold,0,3,0,3.85,3)
  oval(pod,white,0,5,0,7.44,6,7.44)
  drum(pod,glass,0,5.76,0,3.8,1.52)
  for(const s of sides)for(const a of sides){
   strut(pod,steel,[s*2,3,a*2],[s*4,0,a*4],.24)
   drum(pod,black,s*4,0,a*4,.98,.46)
  }
 }
 const thrust=cone(pod,0x67fcff,0,-1,0,2,6,2);thrust.rotation.x=PI
 land.run((t,u)=>{
  pod.position.y=.32+27*(1-smoothstep(u,-160,4))
  thrust.visible=pod.position.y>1.3
 })
}
export function sceneLife(scene,buildCar){
 const roots=[],actors=[]
 function at(d,x=0,sea=false){
  const g=new T.Group(),{p,angle}=point(d,x),updates=[]
  g.position.copy(p);g.rotation.y=angle
  if(sea)g.position.y=-2.05
  roots.push(g);actors.push({d,g,updates})
  return {g,run:f=>updates.push(f)}
 }
 const ctx={at,scene,buildCar}
 if(course.zone!==10&&course.zone!==3){
  flashes(ctx)
  if(![7,9,13,15,17].includes(course.zone))birds(ctx,course.zone===4?646:341)
 }
 if(course.zone!==10&&course.zone!==15)flags(ctx,course.zone===3?54:128)
 switch(course.zone){
  case 0:coast(ctx);break
  case 1:alpine(ctx);vehicle(ctx,277,'plow');break
  case 2:horses(ctx,193);birds(ctx,440,true);desert(ctx);break
  case 3:vehicle(ctx,430,'scooter');vehicle(ctx,820,'tractor');rail(ctx,1930,'steam');break
  case 4:port(ctx);vehicle(ctx,213,'lift');break
  case 5:rail(ctx,413,'metro');motorcade(ctx,212,false);air(ctx,1750,false);break
  case 6:rail(ctx,211,'tram');rail(ctx,570,'bullet');lanterns(ctx);break
  case 7:lava(ctx);break
  case 8:marine(ctx);air(ctx,3100,true);break
  case 9:motorcade(ctx,415,true);break
  case 10:space(ctx);vehicle(ctx,215,'rover');break
 }
 const draw=batches(scene,roots)
 return (t,d,laps)=>{
  const lap=Math.max(0,Math.floor(d/length))
  for(const {g,updates,d:marker} of actors){
   const u=wrap(d-marker+length/2)-length/2
   g.visible=u>=-410&&u<245
   if(!g.visible)continue
   for(const update of updates)update(t,u,lap,lap+1>=laps)
   g.updateMatrixWorld()
  }
  draw()
 }
}
