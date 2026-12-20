import * as T from 'three'
import {stageProps,perform,sceneLengths} from './shows.js'

const durations={bounce:3,impatient:2.4,sleep:4,shock:1.55,
 disco:3.6,donut:3.4,breakdown:3.5,ufo:3.8,...sceneLengths}
const tau=2*Math.PI
const smooth=T.MathUtils.smoothstep
const textures=new Map()
function icon(kind){
 if(textures.has(kind))return textures.get(kind)
 const canvas=document.createElement('canvas')
 canvas.width=canvas.height=128
 const ctx=canvas.getContext('2d')
 if(kind==='smoke'){
  const gradient=ctx.createRadialGradient(64,64,0,64,64,64)
  gradient.addColorStop(0,'white')
  gradient.addColorStop(.45,'#ffffffaa')
  gradient.addColorStop(1,'#ffffff00')
  ctx.fillStyle=gradient
  ctx.fillRect(0,0,128,128)
 }else{
  ctx.font='bold 104px Arial'
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  ctx.lineWidth=7
  ctx.strokeStyle='#1b143e'
  ctx.fillStyle='white'
  ctx.strokeText(kind,64,68)
  ctx.fillText(kind,64,68)
 }
 const map=new T.CanvasTexture(canvas)
 textures.set(kind,map)
 return map
}

// Effects live on the podium so smoke and tyre marks stay behind as the car turns.
export function podiumEffects(group){
 const props=stageProps(group)
 const sprites=[],rings=[]
 let used=0,beam
 function reset(){
  props.reset()
  used=0
  for(const s of sprites)s.visible=false
  for(const r of rings)r.visible=false
  if(beam)beam.visible=false
 }
 function puff(kind,x,y,z,size,color,opacity,angle=0){
  if(!sprites[used]){
   const sprite=new T.Sprite(new T.SpriteMaterial({transparent:true,depthWrite:false}))
   group.add(sprite)
   sprites.push(sprite)
  }
  const s=sprites[used++]
  s.visible=true
  s.material.map=icon(kind)
  s.material.color.setHex(color)
  s.material.opacity=opacity
  s.material.rotation=angle
  s.position.set(x,y,z)
  s.scale.setScalar(size)
 }
 function tracks(amount,opacity){
  if(!rings.length)for(const radius of [1.46,2.2]){
   const ring=new T.Mesh(new T.RingGeometry(radius-.1,radius+.1,96),
    new T.MeshBasicMaterial({color:0x070810,transparent:true,depthWrite:false}))
   ring.rotation.x=-Math.PI/2
   ring.position.y=.016
   rings.push(ring)
   group.add(ring)
  }
  for(const r of rings){
   r.visible=true
   r.geometry.setDrawRange(0,6*Math.floor(amount*96))
   r.material.opacity=.86*opacity
  }
 }
 function tractorBeam(power){
  if(!beam){
   beam=new T.Mesh(new T.CylinderGeometry(.42,2.66,6,40,1,true),
    new T.MeshBasicMaterial({color:0x4effdd,transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending}))
   beam.position.y=3
   group.add(beam)
  }
  beam.visible=true
  beam.material.opacity=.19*power
 }
 return {reset,puff,tracks,tractorBeam,light:new T.Color(),prop:props.draw}
}

export function animateMove(action,now,pose,fx){
 const {move,start}=action
 const seconds=durations[move]??1.8
 const t=Math.min(1,(now-start)/(seconds*1000))
 const hold=(a,b,c,d)=>smooth(t,a,b)*(1-smooth(t,c,d))
 const full=hold(0,.15,.8,1)
 const side=pose.yaw>Math.PI?1:-1
 const {puff,light}=fx
 switch(move){
  default:
   if(Object.hasOwn(sceneLengths,move))perform(move,t,pose,fx,hold,full)
   break
  case 'impatient':
   pose.steer=3.4*Math.sin(t*tau*5)*full
   pose.travel=.035*full*Math.sin(t*tau*7)
   pose.z=.16*full*Math.sin(t*tau*3)
   pose.distance=-pose.z
   break
  case 'sleep':
   pose.travel=-.125*full+.014*full*Math.sin(t*tau*3)
   pose.brightness=1-.98*full
   for(let i=0;i<3;i++){
    const u=(t*1.6+i/3)%1
    puff('Z',1.18+.45*u,1.43+u*1.15,1,.32+.44*u,0xbceaff,full*Math.sin(Math.PI*u),.22)
   }
   break
  case 'shock':
   pose.lift=.74*hold(.07,.18,.19,.41)
   pose.travel=-.1*(hold(0,.05,.07,.11)+hold(.38,.44,.47,.59))
   pose.roll=.045*full*Math.sin(t*46)
   pose.brightness=1+3*hold(.03,.09,.3,.78)
   puff('!',1.48,1.95+pose.lift,1,.95,0xffdb45,full,.23)
   break
  case 'donut':{
   const progress=smooth(t,.03,.95)
   const angle=progress*tau*2
   pose.yaw+=angle
   pose.steer=2.5*full
   pose.rearDistance=progress*38
   pose.travel=.023*Math.sin(t*121)*full
   pose.x=.54*full*Math.cos(pose.yaw)
   pose.z=-.54*full*Math.sin(pose.yaw)
   pose.distance=progress*13
   fx.tracks(Math.min(1,progress*2),1-smooth(t,.79,1))
   for(let i=0;i<24;i++){
    const u=(t*3+i/24)%1,s=i%2?1:-1
    const a=pose.yaw-u*2
    const x=s*(1+u*.85),z=1.44+u*.68
    puff('smoke',x*Math.cos(a)+z*Math.sin(a),.28+u*(1.15+.35*Math.sin(i)),z*Math.cos(a)-x*Math.sin(a),
     .5+u*1.68,0xe0e7f4,.57*full*(1-u))
   }
   break
  }
  case 'disco':
   pose.disco=t*3%1
   pose.lampColor=light.setHSL(pose.disco,1,.58)
   pose.brightness=1+full*(.6+.6*Math.cos(t*tau*10))
   pose.bodyRoll=.055*full*Math.sin(t*tau*5)
   pose.travel=.048*full*Math.cos(t*tau*10)
   break
  case 'breakdown':
   pose.bonnet=hold(.07,.16,.79,.96)*(1.08+.07*Math.sin(t*52))
   pose.bodyRoll=.029*Math.sin(t*93)*full
   pose.brightness=1-full*(.6+.4*Math.sin(t*49))
   for(let i=0;i<12;i++){
    const u=(t*2.7+i/12)%1
    puff('smoke',-side*1.15+.28*Math.sin(i+u*4),.84+u*1.92,1.91,.37+u*1.25,
     i%2?0x555165:0x9d98a9,full*(1-u))
   }
   break
  case 'ufo':
   fx.tractorBeam(full)
   pose.lift=hold(.12,.43,.64,.91)*(.96+.09*Math.sin(t*32))
   pose.roll=.09*pose.lift*Math.sin(t*17)
   pose.yaw+=.34*pose.lift*Math.sin(t*9)
   pose.lampColor=light.setHex(0x54ffdb)
   for(let i=0;i<12;i++){
    const u=(t*2+i/12)%1,a=i*2.4+t*8,r=2.56-u*.94
    puff('smoke',r*Math.cos(a),u*2.65,r*Math.sin(a),.18,0x82ffec,full*Math.sin(Math.PI*u))
   }
 }
 return t
}
