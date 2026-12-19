import {formaActor} from '../sole-forma.js'
import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {course,extraWidth,interior,moonLip,point,wrap} from '../route.js'
import {box} from '../car.js'
import {checkpoints,cityCars,traffic,cranes,crane,trainD,trainFront,trainClosed,tide} from '../specials.js'
import {group,place,roadSkin} from '../road-geometry.js'
import {sedan,venues} from '../venues.js'
import {nightfall} from '../sky.js'

const ink=0x14182b,amber=0xffac20,ice=0x64fcff,white=0xfff1de
// Each moving vehicle is a rigid body. Bake its trim and wheels together.
function vehicle(parent,i){
 const parts=new T.Group()
 sedan(parts,i)
 const list=parts.children.map(part=>{
  part.updateMatrix()
  const geo=part.geometry.toNonIndexed().applyMatrix4(part.matrix)
  const colors=new Float32Array(geo.attributes.position.count*3)
  for(let n=0;n<colors.length;n+=3)part.material.color.toArray(colors,n)
  geo.setAttribute('color',new T.BufferAttribute(colors,3))
  return geo
 })
 const car=new T.Mesh(mergeGeometries(list),new T.MeshLambertMaterial({vertexColors:true}))
 parent.add(car)
 return car
}
function townTraffic({scene,move}){
 // Two closed neighbourhood loops on either side of the race, with rounded corners.
 for(const [x,z,end] of [[84,-150,225],[-144,-225,0]]){
  const path=new T.CurvePath()
  const corners=[[x,z],[x+76,z],[x+76,end],[x,end]].map(([u,v])=>new T.Vector3(u,-.08,v))
  const toward=(a,b)=>a.clone().lerp(b,6/a.distanceTo(b))
  corners.forEach((p,i)=>{
   const next=corners[(i+1)%4]
   path.add(new T.QuadraticBezierCurve3(toward(p,corners[(i+3)%4]),p,toward(p,next)))
   path.add(new T.LineCurve3(toward(p,next),toward(next,p)))
  })
  const length=path.getLength()
  for(let i=0;i<8;i++){
   const car=vehicle(scene,i)
   move.push(t=>{
    const u=(t*12/length+i/8)%1
    car.position.copy(path.getPoint(u))
    const v=path.getTangent(u)
    car.rotation.y=Math.atan2(-v.x,-v.z)
   })
  }
 }
}
function railway({scene,props,move,model}){
 const crossing=place(group(props),trainD)
 if(model?.(crossing,'Mesa Track Panel',-84,-.29,0,Math.PI/2)){
  for(let x=-80;x<=84;x+=4)model(crossing,'Mesa Track Panel',x,-.29,0,Math.PI/2)
 }else for(const z of [-1,1])box(crossing,0x697483,0,.052,z,170,.094,.17)
 for(const s of [-1,1]){
  box(crossing,0x584032,s*47,-4,0,75,8,5)
  const signal=place(group(scene),trainD-7,9.3*s)
  const lamps=[]
  if(formaActor(course.id,signal,'Mesa Crossing Signal',0,0,0,0,1.53,1.58,1.5)){
   for(const a of [-1,1])lamps.push(box(signal,amber,a*.366,3.17,.43,.35,.32,.06))
  }else{
   box(signal,ink,0,2,0,.22,4,.22)
   for(const a of [-1,1])box(signal,white,0,4.6,0,2.4,.34,.15).rotation.z=a*.65
   lamps.push(box(signal,amber,0,3.2,0,1.3,.74,.24))
  }
  move.push(t=>{
   const color=trainClosed(t)?Math.sin(t*13)>0?0xff2500:0xa51716:0x42ff93
   for(const lamp of lamps)lamp.material.color.setHex(color)
  })
 }
 const train=place(group(scene),trainD)
 for(let i=0;i<6;i++){
  const car=group(train,-5-i*10.4)
  if(formaActor(course.id,car,i?'Mesa Boxcar':'Mesa Diesel Engine',0,.12,0,Math.PI/2,1.43,1.4,1.43))continue
  box(car,ink,0,.76,0,10.4,.47,3)
  box(car,i===0?amber:i%2?0xa43522:0x24639a,0,2.36,0,9.85,2.85,3.28)
  box(car,white,0,1.54,0,9.9,.26,3.35)
  if(!i){
   box(car,amber,1,4,0,4,1.5,3.44)
   box(car,ink,1,4,0,4.12,1.02,3.52)
  }
  for(const a of [-1,1])box(car,ink,a*3.1,.38,0,2.46,.65,3.19)
 }
 const origin=train.position.clone(),axis=point(trainD).right
 move.push(t=>train.position.copy(origin).addScaledVector(axis,trainFront(t)))
}
function dock({scene,props,move}){
 cranes.forEach((d,i)=>{
  const bridge=place(group(props),d)
  box(bridge,amber,0,12,0,26,1.4,3.4)
  for(const s of [-1,1])box(bridge,ink,11*s,6,0,1.21,12,3.4)
  const g=place(group(scene),d),load=group(g)
  if(!formaActor(course.id,load,'Dock Freight Container',0,-1.5,0,0,1.46,1.54,1.35)){
   box(load,[0xdd4623,0x107fac,0xed7621][i],0,0,0,6.5,3,3)
   for(let j=-5;j<=5;j++)box(load,0x782d2b,j*.57,0,1.52,.1,2.86,.09)
   for(const y of [-1.34,1.34])box(load,amber,0,y,1.6,6.6,.24,.14)
  }
  const cables=[-2.8,2.8].map(x=>box(load,ink,x,0,0,.14,1,.14))
  move.push(t=>{
   const {x,y}=crane(i,t)
   load.position.set(x,y,0)
   for(const cable of cables){
    cable.scale.y=10-y;cable.position.y=1.5+cable.scale.y/2
   }
  })
 })
}
function shore({scene}){
 const edge=d=>9.5+extraWidth(d)
 roadSkin(scene,2150,2410,9.5,edge,.045,0xffcb76)
 const wash=group(scene)
 const water=roadSkin(wash,2180,2380,9.55,d=>edge(d)+3,.21,0x12cbdf)
 water.material.transparent=true;water.material.opacity=.86
 const foam=roadSkin(wash,2180,2380,9.55,9.99,.23,0xc0feff)
 // Retract the water towards the local shoreline along the curved beach.
 for(const mesh of [water,foam]){
  const target=mesh.geometry.attributes.position.clone()
  for(let i=0;i<target.count;i++){
   if(mesh===water&&i%2)continue
   const d=2180+Math.floor(i/2),{right}=point(d)
   const shift=extraWidth(d)+.5
   target.setXYZ(i,target.getX(i)+right.x*shift,target.getY(i),target.getZ(i)+right.z*shift)
  }
  mesh.geometry.morphAttributes.position=[target];mesh.updateMorphTargets()
 }
 return t=>{
  water.morphTargetInfluences[0]=foam.morphTargetInfluences[0]=1-tide(t)
  wash.position.y=.025*Math.sin(t*4)
 }
}
function safari({scene,props,model}){
 roadSkin(scene,1420,1840,-9.5,d=>9.5+extraWidth(d),.046,0xd3984f)
 for(let i=0;i<210;i++){
  const d=1420+i*2,x=-8+((i*37)%109)/109*(16+extraWidth(d))
  box(place(group(props),d,x),i%2?0xc08643:0xe6b669,0,.053,0,1.2,.015,2.8)
 }
 for(const [d,x] of checkpoints){
  const gate=place(group(props),d,x)
  if(model?.(gate,'Safari Checkpoint Gate',0,0,0,0,1.35,1.32,1))continue
  for(const s of [-1,1]){
   box(gate,ink,s*4.86,3,0,.21,6,.22)
   box(gate,0xa7fb23,s*5.45,3.6,0,1.26,4.88,.18)
   for(let j=0;j<4;j++)box(gate,ink,s*5.45,2+j,.1,1.24,.42,.09).rotation.z=s*.32
  }
  box(gate,0xa7fb23,0,6,0,10,.4,.22)
 }
}
function orbit({scene,props,move}){
 roadSkin(scene,moonLip-41,moonLip,3,9,.05,0x8220d3)
 for(let i=0;i<7;i++){
  const g=place(group(props),moonLip-4-i*5,6)
  for(const s of [-1,1])box(g,ice,s*1,.095,0,2.42,.05,.6).rotation.y=-s*.48
 }
 for(let i=0;i<30;i++){
  const s=i%2?1:-1,g=place(group(scene),moonLip+i*6,s*(14+i%5))
  const slab=group(g)
  if(!formaActor(course.id,slab,'Orbit Drift Slab',0,-.47)){
   box(slab,0x5c527d,0,0,0,5,.9,6)
   box(slab,ice,s*2.44,0,0,.19,.95,6)
   box(slab,white,0,.47,0,.22,.07,3)
  }
  move.push(t=>{slab.position.y=6+3*Math.sin(i+t);slab.rotation.z=.51*Math.cos(t+i)})
 }
}
function nightlife({scene,move}){
 const signs=[0xff1d85,0x18eaff,0xaf42ff].map(color=>new T.MeshBasicMaterial({color}))
 const lights=group(scene)
 for(let d=20;d<3400;d+=38){
  if(interior(d))continue
  const g=place(group(lights),d,-10.65)
  if(formaActor(course.id,g,'Vegas Neon Corner Light',.62,0))continue
  box(g,signs[d%3],0,2.4,0,.23,4.8,.22)
  box(g,signs[(d+1)%3],.65,4.8,0,1.56,.23,.22)
 }
 move.push(t=>lights.visible=nightfall(t)>.31)
 for(let i=0;i<4;i++){
  const geo=new T.BufferGeometry(),pos=new T.BufferAttribute(new Float32Array(72*3),3)
  geo.setAttribute('position',pos)
  const burst=new T.Points(geo,new T.PointsMaterial({color:signs[i%3].color,size:1.55,transparent:true,depthWrite:false}))
  burst.frustumCulled=false;scene.add(burst)
  let cycle=-1
  move.push((t,d)=>{
   const f=t*.63+i*.25,a=f%1
   burst.visible=t>23
   if(Math.floor(f)!==cycle){
    cycle=Math.floor(f)
    place(burst,d+155,i%2?27:-29,43+i*5)
   }
   for(let j=0;j<72;j++){
    const r=26*(1-(1-a)**2),v=j/36-1,h=r*Math.sqrt(1-v*v)
    pos.setXYZ(j,h*Math.cos(j*2.4),v*r-a*a*19,h*Math.sin(j*2.4))
   }
   pos.needsUpdate=true;burst.material.opacity=1-a*a
  })
 }
}
export function attractions(scene,props,model){
 const move=[],ctx={scene,props,move,model}
 venues(ctx)
 switch(course.zone){
  case 0:nightlife(ctx);break
  case 2:railway(ctx);break
  case 3:townTraffic(ctx);break
  case 4:dock(ctx);break
  case 5:
   cityCars.forEach((v,i)=>{
    // Match the existing traffic envelope. Forma sedans face local +Z.
    const [name,width,height,length]=[
     ['Cairo Taxi',2.2,1.8,4.6],['Leipzig Boulevard Compact',2.7,2,5.3],
     ['Strip Taxi Sedan',2.5,2.3,5.4],['Rio Taxi',2.2,2.1,4.3]
    ][i%4]
    const frame=new T.Group()
    const car=formaActor('dubai',frame,name,0,.03,0,Math.PI,2/width,1.75/height,4.5/length)
    if(car)scene.add(frame)
    const g=car?frame:vehicle(scene,i)
    move.push(t=>{
     const {d,x,visible}=traffic(v,t)
     g.visible=visible;place(g,d,x)
    })
   })
   for(const x of [-3,3])for(let d=1900;d<2480;d+=10)box(place(group(props),d,x),white,0,.056,0,.18,.02,5)
   break
  case 8:move.push(shore(ctx));break
  case 9:safari(ctx);break
  case 10:orbit(ctx);break
 }
 return (t,d)=>{for(const update of move)update(t,wrap(d))}
}
