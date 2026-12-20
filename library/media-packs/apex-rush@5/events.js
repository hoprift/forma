import {soleActor,formaActor,formaInstances,updatePrefix} from '../sole-forma.js'
import {crowdBeat} from './trackside.js'
import {obstacles,laneAt,eruption} from '../obstacles.js'
import * as T from 'three'
import {box} from '../car.js'
import {halfWidth,widening,interior,layout,point,baseLength,gateLane,course,tunnel,wrap} from '../route.js'

export function raceEvents(scene,props,model){
 const group=(d,x=0,parent=props)=>{
  const g=new T.Group(),{p,q}=point(d,x)
  g.position.copy(p);g.quaternion.copy(q);parent.add(g)
  return g
 }
 const navy=0x101833,mint=0x42ffce
 const gate=group(221,0,scene)
 if(course.express&&!formaActor('specials',gate,'Express Lane Gate',0,0,0,0,.82,1,1)){
  for(let i=0;i<5;i++){
   const block=box(gate,i%2?navy:0xff6935,(i-2)*.41,.63,0,.423,1.22,.55)
   block.rotation.z=-.22
  }
  box(gate,0xff3021,0,1.37,0,1.96,.14,.58)
 }
 gate.visible=!!course.express
 const blocks=obstacles.map(o=>{
  const anchor=group(o.d,0,scene),body=new T.Group()
  anchor.add(body)
  if(o.vent){
   box(anchor,navy,0,.045,0,2*o.w,.08,2.4)
   const rim=box(anchor,0xff4816,0,.1,0,2*o.w,.06,2)
   const jets=[]
   for(let i=0;i<9;i++){
    const jet=new T.Mesh(new T.ConeGeometry(.54,1,6),new T.MeshBasicMaterial({color:i%2?0xff4711:0xffcc34}))
    jet.position.x=(i-4)*o.w*.22;body.add(jet);jets.push(jet)
   }
   return time=>{
    const strength=eruption(o,time)
    rim.material.color.setHex(strength>0?0xffff76:Math.sin(time*14)>0?0xff5014:0x9d2519)
    jets.forEach((jet,i)=>{
     jet.scale.y=.03+Math.max(0,strength)**.4*(3.3+Math.sin(time*17+i*3))
     jet.position.y=jet.scale.y/2+.1
    })
   }
  }
  const paint=o.travel?0xff3820:0xff9a15
  // Match the collision width and point the chevrons towards the open lane.
  const barrier=course.id!=='sole'&&formaActor('specials',body,'Race Barricade',0,0,0,0,(o.x>0?-1:1)*o.w/2.07,1,1)
  if(!barrier){
   box(body,navy,0,.68,0,2*o.w,1.36,.74)
   box(body,paint,0,.13,0,2*o.w,.2,.77)
  }
  if(course.id==='sole'){
   // Produce carts in town, stone falls and stacked harvest crates on the pass.
   if(o.d<400||o.d>2700){
    if(!soleActor(body,'Sole Produce Cart',0,0,-.62,0,o.w/2.08,1,1)){
     for(const s of [-1,1])box(body,0x714130,s*(o.w-.3),1.9,0,.12,2.6,.12)
     for(let i=0;i<9;i++)box(body,i%2?0xffefbc:0xde4935,(i-4)*o.w/4.5,3,0,o.w/4.45,.24,2.1).rotation.x=.18
    }
   }else if(!soleActor(body,'Sole Pass Rockfall',0,0,-.82,0,o.w/2.795,1,.69))for(let i=-1;i<=1;i++){
    const rock=new T.Mesh(new T.DodecahedronGeometry(o.w*.49),new T.MeshLambertMaterial({color:i?0x9a7261:0x805448}))
    rock.position.set(i*o.w*.54,1.32,-.82);body.add(rock)
   }
  }
  const lamps=[]
  for(const s of [-1,1]){
   const x=s*(o.w-.23)
   if(barrier)lamps.push(box(body,0xfffdac,s*1.804*o.w/2.07,1.68,.165,.25*o.w/2.07,.2,.052))
   else{
    box(body,paint,x,.76,0,.24,1.54,.8)
    lamps.push(box(body,0xfffdac,x,1.6,0,.38,.28,.45))
   }
   if(!o.travel)for(let j=0;j<3;j++){
    const g=group(o.d-6-j*4,o.x+s*(o.w-.25))
    box(g,paint,0,.045,0,.24,.05,2.1)
   }
  }
  const count=barrier?0:Math.floor(o.w*1.35)
  for(let i=0;i<count;i++){
   const x=(i-(count-1)/2)*1.3
   const dir=o.x?-Math.sign(o.x):Math.sign(x)||1
   for(const s of [-1,1])box(body,0xfff4cd,x,.77+s*.21,.41,.62,.18,.06).rotation.z=-dir*s*.8
  }
  if(o.travel)box(group(o.d),paint,0,.041,0,2*(o.travel+o.w),.055,.33)
  return time=>{
   body.position.x=laneAt(o,time)
   const age=time-o.hit
   body.rotation.x=age>=0&&age<.52?-1.48*Math.sin(Math.PI*age/.52):0
   for(const lamp of lamps)lamp.material.color.setHex(Math.sin(time*9+o.d)>0?0xffffad:paint)
  }
 })
 const ads=[]
 function sign(d,x,h,w,label,color){
  const g=group(d,x,scene)
  const canvas=document.createElement('canvas')
  canvas.width=768;canvas.height=112
  const ctx=canvas.getContext('2d')
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  const board=new T.Mesh(new T.PlaneGeometry(w,w*.146),new T.MeshBasicMaterial({map}))
  board.position.y=h;g.add(board)
  let last=-1,lastText
  ads.push((time,reaction)=>{
   const highlight=d===-.7&&reaction?.age<2.1&&reaction.label
   const text=highlight||label
   const tick=Math.floor(time*6)%5
   if(tick===last&&text===lastText)return
   last=tick;lastText=text
   ctx.fillStyle='#0a1028';ctx.fillRect(0,0,768,112)
   ctx.textAlign='center';ctx.font='italic 900 68px Arial'
   ctx.fillStyle=highlight?reaction.color:color;ctx.fillText(text,384,81,515)
   for(let j=0;j<5;j++){
    ctx.fillStyle=j===tick?'white':color
    ctx.fillRect(12+j*20,13,12,86);ctx.fillRect(744-j*20,13,12,86)
   }
   map.needsUpdate=true
  })
 }
 if(course.express){
 sign(151,12,5.6,15,'EXPRESS   ↗','#39ffd3')
 box(group(151,19.5),navy,0,2.7,0,.25,5.6,.24)
 for(let i=183;i<258;i+=3){
  const g=group(i,9.5)
  if(model?.(g,'Express Mint Divider',0,0,0,Math.PI/2))continue
  box(g,navy,0,.47,0,.42,.95,3.2)
  box(g,mint,0,.95,0,.45,.12,3.2)
 }
 }
 if(course.tube&&course.zone!==4&&course.id!=='savanna'){
 const [entry,exit]=course.tube
 for(let d=baseLength-entry;d<baseLength-exit;d+=4){
  const g=group(d)
  if(course.zone!==0&&model?.(g,'Circuit Tunnel Section',0,-.08,0,0,(halfWidth+1)/11,1,1))continue
  box(g,navy,0,8,0,2*halfWidth+2,.55,course.zone===0?.34:4.35)
  for(const s of [-1,1]){
   box(g,0x243457,s*(halfWidth+.5),3.8,0,.48,8,course.zone===0?.34:4.45)
   box(g,0x33caff,s*(halfWidth+.2),2.3,0,.18,.15,4.35)
   box(g,0xffedd7,s*4,7.68,0,.44,.12,2.75)
  }
 }
 sign(baseLength-entry-2,0,7.8,17,course.name.toUpperCase(),'#fff0bb')
 }
 const {start,name,color}=course.sector
 sign(start-1,0,6.65,18,name,'#'+color.toString(16).padStart(6,'0'))
 if(!model?.(group(start),'Circuit Sector Portal',0,0,0,0,(10.15+widening(start))/10,1,1)){
  for(const s of [-1,1])box(group(start,s*(10+widening(start))),navy,0,3.55,0,.4,7.1,.4)
  box(group(start),navy,0,6.65,0,20+2*widening(start),2.7,.45)
 }
 const fans=[],seated=[],pose=new T.Object3D()
 const stands=course.zone!==10&&course.id!=='sole'
 const crowd=stands&&formaInstances('specials',scene,'Grandstand Fan',156)
 // Bleachers, spectators and marshals near the line.
 if(stands)for(const d of [52,79,106]){
  const stand=course.id==='leipzig'?-31:-15
  const g=group(d,stand)
  g.updateMatrix()
  const seats=model?.(g,'Home Straight Bleachers',-1.08,-.06,0,Math.PI/2)
  for(let row=0;row<4;row++){
   if(!seats)box(g,0x283954,-row*1.1,row*.68,0,1.3,1.65,25)
   for(let j=0;j<20;j++){
    const z=j*1.2-11.4,y=row*.68+1.25
    if(j%3&&crowd){
     seated.push({frame:g.matrix,d,row,j,y:y-.42,z})
     continue
    }
    const shirt=[0x1badec,0xff285e,0xffcb53,0x5b4cd6,0xeaf0ff][(j*7+row+d)%5]
    box(g,shirt,-row*1.1,y,z,.42,.88,.52)
    box(g,j%3?0xffbe86:0xa55735,-row*1.1,y+.62,z,.34,.36,.33)
    if(j%3===0){
     const arm=box(group(d,stand,scene),shirt,-row*1.1,y+.47,z+.39,.17,.89,.16)
     fans.push({arm,d,j,row,rest:arm.position.y})
    }
   }
  }
  if(!seats){
   for(const z of [-11,11])box(g,navy,-3.6,3,z,.29,7,.25)
   box(g,0xd1e4fa,-1,6.35,0,6,.22,25)
  }
  const steward=group(d,-11.3-widening(d))
  if(model?.(steward,'Circuit Marshal',0,0,0,.55))continue
  box(steward,navy,0,.4,0,.45,.8,.39)
  box(steward,0xff721b,0,1.14,0,.68,.77,.48)
  box(steward,0xffffff,0,1.21,0,.69,.14,.49)
  box(steward,0xfab477,0,1.69,0,.4,.4,.4)
 }
 const gantry=group(0)
 if(!model?.(gantry,'Circuit Finish Gantry',0,0,0,0,(10.4+widening(0))/10.4,1,1)){
  for(const s of [-1,1])box(gantry,navy,s*(10.4+widening(0)),4.5,0,.45,9,.5)
  box(gantry,navy,0,8.5,0,21+2*widening(0),.85,.55)
 }
 sign(-.7,0,8.5,20,'APEX   RUSH','#ff437c')
 const dust=course.zone===2||course.zone===9,snow=course.zone===1,petals=course.zone===6,embers=course.zone===7
 const count=snow?630:390
 const positions=new Float32Array(count*3)
 const geo=new T.BufferGeometry(),attr=new T.BufferAttribute(positions,3)
 geo.setAttribute('position',attr)
 const particles=new T.Points(geo,new T.PointsMaterial({color:petals?0xff99c0:embers?0xff8a26:snow?0xffffff:dust?0xffc692:0xa1d8ff,size:petals?.145:embers?.103:snow?.095:.057,transparent:true,opacity:.65,depthWrite:false}))
 particles.frustumCulled=false;scene.add(particles)
 for(let i=0;i<positions.length;i++)positions[i]=Math.random()*40-20
 return (dt,time,d,camera,reaction)=>{
  const age=reaction?.age??-1,strength=reaction?.strength??0
  const along=wrap(d+250)-250
  if(crowd){
   for(const mesh of crowd)mesh.count=0
   for(const {frame,d:mark,row,j,y,z} of seated){
    const gap=mark-z-along
    if(gap< -90||gap>225)continue
    const beat=crowdBeat(gap,age,strength,row,j,time)
    pose.position.set(-row*1.1,y+beat*.38,z)
    pose.rotation.set(0,Math.PI/2,beat*.17*Math.sin(time*9+j),'YXZ')
    pose.scale.set(.72,.87,.82)
    pose.updateMatrix()
    const mesh=crowd[Math.min(crowd.length-1,Math.abs(gap)<40?0:gap<90?1:2)]
    mesh.setMatrixAt(mesh.count++,pose.matrix.premultiply(frame))
   }
   for(const mesh of crowd)updatePrefix(mesh.instanceMatrix,mesh.count)
  }
  for(const {arm,d:mark,j,row,rest} of fans){
   const cheer=crowdBeat(mark-arm.position.z-along,age,strength,row,j,time)
   arm.rotation.x=.45+cheer*(.6*Math.sin(time*10+j)-.3)
   arm.position.y=rest+cheer*.31
  }
  for(const move of blocks)move(time)
  const gatePose=point(221,gateLane(time))
  gate.position.copy(gatePose.p)
  for(const draw of ads)draw(time,reaction)
  particles.visible=!interior(d)&&!tunnel(d)&&(petals||embers||snow||course.zone===4||dust&&wrap(d)>1200)
  if(!particles.visible)return
  particles.position.copy(camera.position)
  const storm=dust&&Math.abs(wrap(d)-layout.cut-70)<130
  if(dust)particles.material.size=storm?.34:.07
  for(let i=0;i<positions.length;i+=3){
   positions[i]+=dt*(storm?25:dust?6:1.6)
   positions[i+1]-=dt*(embers?-4:petals?2:snow?3:dust?.75:16)
   if(positions[i]>20)positions[i]-=40
   if(positions[i+1]>20)positions[i+1]-=40
   if(positions[i+1]<-20)positions[i+1]+=40
  }
  attr.needsUpdate=true
 }
}
