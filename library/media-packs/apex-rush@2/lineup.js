import * as T from 'three'
import {animateMove} from './emotes.js'
 // Three soft pulses. The rear suspension follows the same curve 120 ms later.
 function bounce(seconds){
  const u=T.MathUtils.clamp(seconds/2.88,0,1)
  const fade=T.MathUtils.smoothstep(u,0,.12)*(1-T.MathUtils.smoothstep(u,.88,1))
  return fade*(.025-.085*Math.cos(6*Math.PI*u))
 }
 export function animate(slot,yaw,now,time,moves,stopEmote,axles,footprint){
  const {model,shadow,id,fx}=slot
  fx.reset()
  const action=moves.get(id)
  const pose={yaw,x:0,z:0,lift:0,roll:0,travel:0,bodyPitch:0,distance:0,brightness:1}
  let pitch=0
  if(action){
   const t=animateMove(action,now,pose,fx)
   const beat=Math.sin(Math.PI*t)
   if(action.move==='spin'){
    const u=T.MathUtils.smoothstep(t,.06,.94)
    pose.yaw+=2*Math.PI*u
    pose.lift=.66*4*u*(1-u)
    pose.roll=.14*Math.sin(2*Math.PI*u)
   }else if(action.move==='wheelie'){
    pitch=.39*T.MathUtils.smoothstep(t,0,.24)*(1-T.MathUtils.smoothstep(t,.55,.84))
    pitch+=.04*beat**2*Math.sin(6*Math.PI*t)
    pitch=Math.max(0,pitch)
    pose.lift=1.65*Math.sin(pitch)
   }else if(action.move==='bounce'){
    const front=bounce(t*3),rear=bounce(t*3-.12)
    const slope=(front-rear)/(axles[1]-axles[0])
    pose.bodyPitch=Math.asin(slope)
    pose.travel=front+axles[0]*slope
   }else if(action.move==='lowrider'){
    pose.roll=.29*beat*Math.sin(4*Math.PI*t)
    pose.lift=1.08*Math.abs(Math.sin(pose.roll))
    pose.yaw+=.13*beat*Math.sin(4*Math.PI*t)
   }
   if(t===1)stopEmote(id)
  }
  const {lift,travel,bodyPitch,brightness}=pose
  const scale=pose.scale??1
  model.visible=scale>.001
  model.scale.setScalar(scale)
  model.rotation.set(pose.pitch??pitch,pose.yaw,pose.roll,'YXZ')
  model.position.set(pose.x,lift,pose.z)
  model.userData.animate({...pose,showroom:true,pitch:bodyPitch,air:lift>0,time})
  for(const light of model.children)if(light.isSprite){
   light.position.y=.65+travel-light.position.z*Math.sin(bodyPitch)
   light.material.color.set(pose.lampColor??model.userData.options.lamps??0xfff9cd)
   light.material.opacity=.59*brightness
   light.scale.set(1.03*Math.sqrt(brightness),.47*Math.sqrt(brightness),1)
  }
  model.userData.shade.visible=false
  shadow.rotation.y=pose.yaw
  shadow.position.set(pose.x,0,pose.z)
  shadow.scale.setScalar(scale)
  shadow.children[0].material.map=footprint(model)
  shadow.children[0].material.opacity=Math.max(0,1-lift*.85)
 }
