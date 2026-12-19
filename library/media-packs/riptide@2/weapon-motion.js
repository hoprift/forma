import {reloadOffsets} from './weapon-sounds.js'
import {famas,magnum,double} from '../weapon-models.js'
import * as T from 'three'
import { palettes } from '../variants.js'
import {createBayonet} from './bayonet.js'
import {catalog,knife} from '../gameplay.js'
function sparkBurst() {
  const batch=new T.InstancedMesh(new T.OctahedronGeometry(),new T.MeshBasicMaterial(),9)
  const spark=new T.Object3D(),color=new T.Color()
  for(let i=0;i<9;i++){
    const length=i===0?21:i%2?15:10
    const width=i===0?7:i%2?2:3
    spark.position.set(0,0,0)
    spark.scale.set(width,width,length)
    spark.rotation.set(i===0?0:1.04,0,i*Math.PI/4,'ZXY')
    spark.translateZ(-length*.7)
    spark.updateMatrix()
    batch.setMatrixAt(i,spark.matrix)
    batch.setColorAt(i,color.setHex(i%2?0xff9d19:0xfffbc3))
  }
  return batch
}

// A single instanced fan of short-lived embers. This is purely a view effect.
function scatterFlash(root,tip,count) {
  const streaks=new T.InstancedMesh(new T.OctahedronGeometry(),
    new T.MeshBasicMaterial({transparent:true,depthWrite:false}),count)
  streaks.name='scatterFlash'
  streaks.frustumCulled=false
  root.add(streaks)
  const streak=new T.Object3D()
  const rays=Array.from({length:streaks.count},(_,i)=>{
    const theta=i*2.4
    const radius=.08+.15*Math.sqrt(i/Math.max(1,count-1))
    streaks.setColorAt(i,new T.Color(i%3?0xffbe55:0xfff7ce))
    return new T.Vector3(Math.cos(theta)*radius,Math.sin(theta)*radius,-1).normalize()
  })
  const forward=new T.Vector3(0,0,-1)
  return (elapsed,kick)=>{
    streaks.visible=elapsed<.84
    if(!streaks.visible)return
    streaks.material.opacity=1-T.MathUtils.smoothstep(elapsed,.25,.84)
    streaks.position.set(0,9,tip)
    streaks.rotation.x=-.14*kick
    rays.forEach((dir,i)=>{
      streak.position.copy(dir).multiplyScalar(23+elapsed*(230+17*(i%5)))
      streak.quaternion.setFromUnitVectors(forward,dir)
      streak.scale.set(2.4,2.4,11+3*(i%4))
      streak.updateMatrix()
      streaks.setMatrixAt(i,streak.matrix)
    })
    streaks.instanceMatrix.needsUpdate=true
  }
}

const reduceFX=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
// Shared radial alpha texture. Each weapon reuses one short-lived muzzle wisp.
let haze
function muzzleSmoke(){
  if(!haze){
    const rgba=new Uint8Array(32*32*4)
    for(let i=0;i<1024;i++){
      const radius=Math.hypot(i%32-15.5,Math.floor(i/32)-15.5)/16
      rgba.set([210,216,224,Math.round(255*Math.max(0,1-radius)**2)],4*i)
    }
    haze=new T.DataTexture(rgba,32,32)
    haze.magFilter=T.LinearFilter
    haze.needsUpdate=true
  }
  const sprite=new T.Sprite(new T.SpriteMaterial({map:haze,depthWrite:false,transparent:true}))
  sprite.visible=false
  return sprite
}

export function bindWeapons(sculpt){
  const cache=new Map()
  return createWeapon
function createWeapon(index, firstPerson, variant=0) {
  if(index===knife)return createBayonet(firstPerson)
  if(index===8)return createDual(firstPerson,variant)
  return createSingle(index,firstPerson,variant)
}

function createDual(firstPerson,variant){
  const root=new T.Group()
  const right=createSingle(8,firstPerson,variant)
  const left=createSingle(8,firstPerson,variant)
  root.add(right.root,left.root)
  left.root.scale.x*=-1
  if(!firstPerson)left.root.position.x=-.25
  const hands=[right,left]
  function update(state={},inspect=0){
    const rightShot=state.rightShot??true
    const pose={...state}
    // Keep the barrels apart while focusing and cycle only the firing slide.
    if(firstPerson)pose.aim=(state.aim||0)*.32
    for(const hand of hands){
      pose.fire=(hand===right)===rightShot?state.fire:0
      hand.update(pose,inspect)
      if(firstPerson){
        hand.root.position.x+=.048
        if(hand===left){
          hand.root.position.x*=-1
          hand.root.rotation.y*=-1
          hand.root.rotation.z*=-1
        }
      }
    }
  }
  update()
  return {root,update}
}

function createSingle(index,firstPerson,variant){
  const short=index===0||index===8||index===9||index===11
  const key = index + ':' + firstPerson + ':' + variant
  if(!cache.has(key)) cache.set(key,sculpt(index,firstPerson,variant))
  const {model,tip} = cache.get(key)
  const root = model.clone()
  const build=[famas,magnum,double][index-10]
  let animate
  if(build){
    const body=new T.Group()
    body.rotation.y=-Math.PI/2
    animate=build(body,palettes[index][variant?1:0])
    body.traverse(child=>{
      if(child.isMesh)child.castShadow=child.receiveShadow=!firstPerson
    })
    root.add(body)
  }
  const action=root.getObjectByName('action')
  const pump=firstPerson&&index===4
  const scatter=pump?scatterFlash(root,tip,catalog[index].pulses):null
  let shotAt=-Infinity
  const flash = sparkBurst()
  const wisp=muzzleSmoke()
  root.add(flash,wisp)
  flash.position.set(0,9,tip)
  root.scale.setScalar(firstPerson?.0063:.008)
  let phase=0, lean=0, sprint=0, low=0, float=0
  let drift=0, carry=0, quiet=0, compression=0, stride=0
  let ready=0, handSpeed=0, follow=0, swayLag=0, brakeLag=0
  const handAnchor=new T.Vector3(-4,-1,short?-7:index===10?-26:-35)
  const contact=new T.Vector3(), pivot=new T.Vector3(), inverse=new T.Quaternion()
  const glove=root.getObjectByName('glove')
  const sleeve=root.getObjectByName('sleeve')
  const forearm=new T.Vector3(22,-16,41).normalize()
  const elbow=new T.Vector3(.39,-.76,.52).normalize()
  const charge=root.getObjectByName('charge')
  const echo=charge?.clone()
  if(echo){
    echo.material=charge.material.clone()
    echo.material.transparent=true
    echo.material.depthWrite=false
    root.add(echo)
  }
  const [start,catchAt,chargeAt,end,dx,dy,ax,az]=[
    [.22,.43,.60,.75,17,17,.46,0],[.24,.49,.64,.78,22,26,-.36,.4],
    [.26,.50,.68,.82,32,12,0,-.78],[.22,.5,.72,.86,23,19,.6,.35],
    [.19,.4,.64,.79,30,16,-.25,-1.45],null,
    [.19,.41,.58,.74,19,28,-.16,.24],[.23,.48,.68,.81,26,22,-.31,.27],
    [.19,.42,.63,.79,6,26,-.18,.1],[.18,.4,.57,.72,12,23,-.2,.23],
    [.1,.35,.57,.87,10,19,0,0],[.1,.37,.64,.85,12,11,0,0],[.12,.4,.64,.83,9,15,0,0]
  ][index]
  const smooth=T.MathUtils.smoothstep
  const [weight,twist]=[[1.04,.018],[.78,-.026],[.9,.022],[1.24,-.016],[1.16,.031],null,[.6,-.019],[1.12,.021],[.77,-.03],[.68,.016],[.78,-.017],[1.16,.031],[1.4,-.038]][index]
  function update({dt=0,time=0,speed=0,fire=0,rightShot=true,aim=0,reload=0,slide=false,sneak=false,grounded=true,vertical=0,
    strafe=0,forward=0,silent=false,land=0,mantle=0,draw=1},inspect=0) {
    // A short impulse, delayed wrist rotation and a small return past rest.
    // Evaluate from animation progress so switching models cannot retain velocity.
    const elapsed=1-fire
    const settle=smooth(elapsed,.32,.66)*(1-smooth(elapsed,.66,1))
    const kick=(fire*fire-.15*settle)*weight
    const roll=smooth(elapsed,0,.2)*(1-smooth(elapsed,.2,.77))
    const dip=smooth(reload,0,.24)*(1-smooth(reload,.7,1))
    const pulse=smooth(reload,catchAt,chargeAt)*(1-smooth(reload,chargeAt,end))
    const returnPath=1-smooth(reload,catchAt-.045,chargeAt)
    if(animate){
      const offset=reloadOffsets[index-10]
      const angle=Math.PI/3*smooth(elapsed,0,.42)
      animate(offset+reload*catalog[index].reload,angle)
    }else{
      const release=smooth(reload,start,catchAt+.09)
      // Two separate animated energy cells. The old one tumbles into a fading echo.
      echo.visible=release>0&&release<1
      echo.rotation.set(-release*.68,release*.55,release*1.6)
      echo.position.set(-release*18,-release*39,release*8)
      echo.material.opacity=1-release**3
      const incoming=reload>start
      charge.visible=!incoming||reload>=catchAt-.045
      const arc=incoming?returnPath:0
      charge.position.set(-arc*dx,-arc*dy,arc*7)
      charge.rotation.set(arc*ax,0,arc*az)
    }
    // The short flash leaves room to see the next shot while aiming.
    flash.visible=fire>.62
    if(index===12)flash.position.x=rightShot?-3.6:3.6
    const smoke=smooth(elapsed,.12,.43)*(1-smooth(elapsed,.43,1))
    wisp.visible=!reduceFX?.matches&&smoke>.01&&!reload&&draw>.9
    if(wisp.visible){
      wisp.material.opacity=smoke*(firstPerson?.21:.28)*(1-.75*aim)
      wisp.position.set(flash.position.x+2*Math.sin(time*8),10+elapsed*18,tip-elapsed*16)
      wisp.scale.setScalar(12+elapsed*33)
    }
    if(flash.visible) {
      const size=firstPerson?(pump||index===12?1.55:short?1.28:index===3?1.35:1):1
      flash.scale.setScalar((fire-.62)*2.65*size*(1-.28*aim))
      flash.rotation.z=time*69
    }
    if(!firstPerson) {
      root.rotation.x=.19*kick+.1*pulse
      return
    }
    // Let the follow-through outlast the short network fire pulse.
    if(fire===1)shotAt=time
    if(draw<1||reload||mantle||time<shotAt)shotAt=-Infinity
    const age=time-shotAt
    const pull=pump?smooth(age,.14,.29)*(1-smooth(age,.33,.46)):0
    const lock=pump?smooth(age,.42,.46)*(1-smooth(age,.46,.56)):0
    if(pump){
      action.position.z=9*pull
      scatter(elapsed,kick)
    }else if(short&&action){
      action.position.z=5*(1-smooth(elapsed,.15,.68))
    }
    const damp=T.MathUtils.damp
    const climb=smooth(mantle,0,.22)*(1-smooth(mantle,.68,1))
    stride=damp(stride,grounded&&!slide?Math.min(speed/2.5,1):0,18,dt)
    phase=(phase+dt*(5+Math.min(speed,9)*1.12)*stride)%(Math.PI*2)
    quiet=damp(quiet,+silent,17,dt)
    lean=damp(lean,+slide,14,dt)
    low=damp(low,+(sneak&&!slide),sneak?16:12,dt)
    float=damp(float,grounded?0:T.MathUtils.clamp(vertical/9,-1,1),12,dt)
    const runWeight=grounded&&!slide&&!sneak&&!silent?smooth(speed,5.4,8.4):0
    sprint=damp(sprint,runWeight*(1-aim),aim>0?24:14,dt)
    compression=damp(compression,land,land>compression?28:12,dt)
    // Let the hands trail changes of direction, then settle without moving the reticle.
    const lateral=strafe/8.6, longitudinal=forward/8.6
    drift=damp(drift,lateral,10/weight,dt)
    carry=damp(carry,longitudinal,10/weight,dt)
    swayLag=damp(swayLag,.45*drift-lateral,28,dt)
    brakeLag=damp(brakeLag,carry-longitudinal,28,dt)
    const sway=swayLag*(1-aim)*(1-dip)
    const brake=brakeLag*(1-aim)*(1-dip)
    const reach=smooth(reload,.04,.32)*(1-smooth(reload,.67,.95))
    const sweep=smooth(reload,start,catchAt)*returnPath
    glove.position.set(-8*reach-dx*sweep,-9*reach-dy*sweep+3*pulse,(short?-10:18)*reach+5*sweep)
    glove.position.z+=9*pull
    if(index===10)glove.position.z+=26*reach
    if(index===12)glove.position.y-=12*reach
    glove.rotation.set(0,0,.12*reach-.27*sweep)
    glove.visible=index!==8
    sleeve.position.set(3,-6,5)
    sleeve.quaternion.identity()
    handSpeed=damp(handSpeed,Math.min(speed*.12,1),15,dt)
    const walk=stride*handSpeed*(1-.9*aim)*(1-lean)*(1-.64*low)*(1-dip)*(1-.72*quiet)
    const step=Math.sin(phase)
    const relax=1-aim
    ready=damp(ready,Math.min(1,fire*4),fire>0?21:8,dt)
    const drive=sprint*relax*(1-dip)*(1-ready)
    const rest=(1-stride)*relax*(1-dip)*(1-climb)*(1-lean)*(1-ready)
    const breath=Math.sin(time*2.35)*rest
    // Let the wrists absorb the step slightly after the shoulders move.
    const beat=walk*Math.cos(phase*2-.45)
    follow=damp(follow,beat*.048-compression*.15-float*.085,17,dt)
    const height=index===10?.152:index===3?.19:index===7?.16:index===6?.119:index===4?.13:index===2?.114:.111
    root.position.set(
      .178*relax+.016*step*walk-.058*dip+.022*lean+.028*step*drive+.026*sway+.045*climb+.003*Math.sin(time*1.14)*rest,
      -height-(.219-height)*relax+.011*Math.cos(2*phase)*walk+.003*breath+.044*dip+.014*kick
        +drive*(.014*Math.cos(2*phase)-.026)-.026*float+.011*pulse-.049*compression*(1-.82*aim)-.15*climb,
      -.374+.049*kick*(1-.28*aim)-.020*aim-.018*walk-.03*dip+.02*drive*step-.037*brake+.034*climb
    )
    root.rotation.set(
      .065*relax+.014*walk*step+kick*(short?.194:.088)+.16*dip+.1*pulse-.11*drive-.07*float-.09*compression*relax-.28*climb+.04*brake,
      .128*relax+.025*step*walk+.41*dip+.58*drive+.032*sway-.17*climb,
      -.055*relax-.036*walk*step-.54*dip-.33*lean+.035*kick-.32*drive-.09*low*relax+.075*sway-.19*climb
    )
    // Smooth draw arc with a small catch before the hand returns to rest.
    if(pump||short||index===3||index===7){
      const tail=smooth(age,0,.058)*(1-smooth(age,.058,short?.22:.29))
      const lift=(pump?.106:short?.075:.068)*(kick+tail)*(1-.48*aim)
      root.rotation.x+=lift-.065*pull+.026*lock
      root.rotation.z+=(pump?-.13*pull:.035*tail)*relax
      root.position.z+=.028*(kick+tail)+.022*pull-.012*lock
    }
    const raising=1-smooth(draw,0,.84)
    const catchWeight=smooth(draw,.5,.82)*(1-smooth(draw,.82,1))
    root.position.x+=.028*Math.sin(Math.PI*draw)**2
    root.position.y+=.009*catchWeight*weight
    root.rotation.z+=twist*(roll-.28*settle)*(1-.7*aim)
    root.rotation.x+=.015*catchWeight+.005*breath+.42*follow*relax
    root.rotation.z+=.015*Math.sin(phase-.45)*walk+.007*Math.sin(time*2.35-.74)*rest
    root.position.y-=.32*raising
    root.rotation.z-=.52*raising
    // Roll about the supporting palm. The cuff trails the motion without
    // sliding the fingers along the held model or changing reload placement.
    const flex=(1-reach)*(1-dip)*(1-climb)*(1-raising)
    pivot.copy(handAnchor).applyQuaternion(glove.quaternion)
    glove.rotation.x=flex*(follow+.018*breath+.065*step*drive)
    glove.rotation.y=flex*(.085*sway-.044*step*walk)
    glove.position.add(pivot).sub(contact.copy(handAnchor).applyQuaternion(glove.quaternion))
    if(inspect>0){
      // Local view only. Lift to profile, turn the top into the light, settle back.
      const release=smooth(inspect,0,.24)*(1-smooth(inspect,2.56,2.8))
      const lift=smooth(inspect,.15,.57)*(1-smooth(inspect,2.17,2.65))
      const turn=smooth(inspect,.73,1.56)*(1-smooth(inspect,1.84,2.45))
      const arc=Math.sin(inspect*Math.PI/2.8)
      const mix=T.MathUtils.lerp
      root.position.x=mix(root.position.x,(short?.047:.079)-.038*turn,lift)
      root.position.y=mix(root.position.y,-.093+.024*arc-.027*turn,lift)
      root.position.z=mix(root.position.z,(short?-.36:-.52)+.052*turn,lift)
      root.rotation.x=mix(root.rotation.x,.18+.12*turn,lift)
      root.rotation.y=mix(root.rotation.y,1.18-.53*turn+.055*arc,lift)
      root.rotation.z=mix(root.rotation.z,-.26+.89*turn,lift)
      // Lower the support hand in camera space before rotating the held model.
      inverse.copy(root.quaternion).invert()
      glove.visible=index!==8&&release<1
      glove.position.add(contact.set(-36,-110,18).applyQuaternion(inverse).multiplyScalar(release))
      // Pivot at the wrist so the right forearm continues off the lower edge.
      contact.copy(elbow).applyQuaternion(inverse)
      pivot.copy(forearm).lerp(contact,lift).normalize()
      sleeve.quaternion.setFromUnitVectors(forearm,pivot)
    }
    // The free hand stays planted as the body rises. Blend around the palm,
    // not the grip origin, so short and long models follow the same path.
    const plant=smooth(mantle,0,.2)*(1-smooth(mantle,.57,.97))
    if(plant>0){
      const pull=smooth(mantle,.2,.85)
      inverse.copy(root.quaternion).invert()
      contact.set(-.21,-.105-.19*pull,-.55+.21*pull)
        .sub(root.position).applyQuaternion(inverse).divideScalar(root.scale.x)
      pivot.copy(handAnchor).applyQuaternion(glove.quaternion).add(glove.position).lerp(contact,plant)
      glove.quaternion.slerp(inverse,plant)
      glove.position.copy(pivot).sub(contact.copy(handAnchor).applyQuaternion(glove.quaternion))
    }
  }
  update({})
  return {root,update}
}



}
