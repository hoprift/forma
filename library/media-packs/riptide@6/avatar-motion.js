import { solveTwoBone } from '@kern/runtime'
import * as T from 'three'
import { dancePose } from './emote.js'

const V = T.Vector3
const down = new V(0, -1, 0)
// One cycle from touchdown through toe-off, heel recovery, knee lift and return.
// Phase, fore/aft distance, height above rest, shoe pitch and their phase tangents.
const walkKeys=[
  [0,    .39,.022,.21, -1.6,-.38,-3],
  [.08,  .262,0,0,     -1.6,0,0],
  [.44, -.314,0,0,     -1.6,0,0],
  [.55, -.46,.063,-.41, -.65,1,-4],
  [.63, -.48,.13,-.78,  0,.3,0],
  [.77, -.04,.115,-.34, 4,-.54,4],
  [.94,  .448,.046,.24, 0,-.3,0],
  [1,    .39,.022,.21, -1.6,-.38,-3]
]
const jogKeys=[
  [0,    .354,0,.06,   -2.94,0,-1.5],
  [.07,  .148,0,0,     -2.94,0,0],
  [.25, -.381,0,0,     -2.94,0,0],
  [.32, -.535,.136,-.83,-1.3,2.4,-8],
  [.4,  -.58,.31,-1.19,0,1.68, -3],
  [.53, -.41,.418,-1.14, 3,0,2],
  [.72,  .116,.235,-.32, 2.4,-.68,5],
  [.9,   .515,.113,.18, 0,-1.45,0],
  [1,    .354,0,.06,   -2.94,0,-1.5]
]
const sprintKeys=[
  [0,    .31,0,0,         -3.76,0,0],
  [.19, -.404,0,0,        -3.76,0,0],
  [.25, -.59,.116,-.87,   -2,2.1,-9],
  [.33, -.665,.30,-1.24,  0,2.45,-2],
  [.5,  -.435,.50,-1.23,   2.8,0,1.3],
  [.68,  .018,.407,-.75,   2.35,-.68,5],
  [.81,  .36,.29,-.13,     2.6,-1.6,3],
  [.9,   .515,.166,.14,    0,-2.3,0],
  [1,    .31,0,0,         -3.76,0,0]
]
function footPath(footKeys,t,out){
  let i=1
  while(footKeys[i][0]<t)i++
  const a=footKeys[i-1],b=footKeys[i],h=b[0]-a[0],u=(t-a[0])/h
  const mix=u*u*(3-2*u),m0=h*u*(1-u)**2,m1=h*u*u*(u-1)
  for(let j=1;j<=3;j++)out[j]=a[j]+(b[j]-a[j])*mix+a[j+3]*m0+b[j+3]*m1
}

export function bindAvatar(root) {
  const walkPath=[],runPath=[],fastPath=[]
  const bone=name=>root.getObjectByName(name)
  const waist=bone('waist'), chest=bone('chest'), head=bone('head'), socket=bone('socket')
  const gesture=bone('gesture')
  // Capture only the body before any equipment is attached to the socket.
  const hitMeshes=[]
  root.traverse(node=>{if(node.isMesh)hitMeshes.push(node)})
  const sides=[-1,1].map(s=>({
    s, arm:bone('arm'+s), lower:bone('lower'+s), palm:bone('palm'+s),
    thigh:bone('thigh'+s), shin:bone('shin'+s), shoe:bone('shoe'+s)
  }))
  const direction=new V(), tucked=new V()
  // Solve the joint in the plane specified by the elbow/knee hint.
  function solve(a,b,end,length,x,y,z){
    // Preserve the authored stretch and minimum bend at full extension.
    const span=end.distanceTo(a.position)
    const reach=Math.max(length,Math.sqrt(span*span*.25+.0009))
    const root=a.position.toArray()
    const pole=[root[0]+x,root[1]+y,root[2]+z]
    const joint=solveTwoBone(root,reach,reach,end.toArray(),pole)
    b.position.fromArray(joint.mid)
    a.quaternion.setFromUnitVectors(down,direction.subVectors(b.position,a.position).normalize())
    b.quaternion.setFromUnitVectors(down,direction.subVectors(end,b.position).normalize())
    a.scale.y=b.scale.y=reach/length
  }
  let phase=0, clock=0, skid=0, low=0, air=0, run=0, jog=0, sprint=0
  let lateral=0,longitudinal=0,quiet=0,compression=0
  let ready=0,driveLag=0
  let groundedLast=true, descent=0, impact=0, landingAge=1, lead=1
  const smooth=T.MathUtils.smoothstep
  function update({dt=0,speed=0,grounded=true,slide=false,sneak=false,pitch=0,fire=0,
    strafe=0,forward=speed,vertical=0,reload=0,draw=1,aim=0,land=0,silent=false,mantle=0,index,emoteTime}={}){
    clock+=dt
    if(!grounded && groundedLast) lead=Math.sin(phase)<0?-1:1
    if(grounded && !groundedLast){
      impact=smooth(-descent,1,8)
      landingAge=0
    }
    groundedLast=grounded
    descent=vertical
    landingAge+=dt
    const damp=(value,target,rate=16)=>T.MathUtils.damp(value,target,rate,dt)
    compression=damp(compression,land,land>compression?28:12)
    const settle=Math.max(compression,impact*Math.sin(Math.PI*Math.min(1,landingAge/.24))**2)
    // Lift, plant the leading leg, then drive the hips forward over the ledge.
    const climb=smooth(mantle,0,.24)*(1-smooth(mantle,.64,1))
    const pull=smooth(mantle,.12,.58)
    const plant=smooth(mantle,0,.18)*(1-smooth(mantle,.51,.86))
    quiet=damp(quiet,+silent)
    skid=damp(skid,+!!slide,22)
    low=damp(low,+(!!sneak&&!slide),22)
    air=damp(air,+(!grounded&&!mantle),grounded?36:20)
    const strideWeight=(1-air)*(1-skid)*(1-climb)
    run=damp(run,Math.min(1,speed/1.6))
    jog=damp(jog,smooth(speed,2.85,4.9)*(1-low)*(1-quiet))
    sprint=damp(sprint,smooth(speed,5.4,8.4)*(1-low)*(1-quiet)*(1-aim)*strideWeight,aim>0?24:16)
    const stride=run*strideWeight
    const cadence=5+Math.min(speed,9)*1.12+1.85*(1-jog)
    const cycleDistance=2*Math.PI*Math.min(speed,9)/cadence
    phase+=dt*cadence*stride
    phase%=2*Math.PI
    const wave=Math.sin(phase), bounce=Math.cos(phase*2)
    // Filter the direction before it reaches the feet. A reversal passes through
    // a short neutral stance instead of swapping the feet in a single frame.
    const norm=Math.max(1.6,Math.hypot(strafe,forward))
    lateral=damp(lateral,strafe/norm,19)
    longitudinal=damp(longitudinal,forward/norm,19)
    const dx=lateral,dz=-longitudinal
    const bank=(strafe/norm-lateral)*stride
    const drive=stride*sprint
    const dip=smooth(reload,0,.24)*(1-smooth(reload,.7,1))
    // Keep the shoulders raised between impulses. The wrists settle first.
    ready=damp(ready,Math.min(1,fire*4),fire>0?21:8)
    const relaxed=(1-aim)*(1-dip)*(1-ready)
    driveLag=damp(driveLag,drive*Math.max(0,longitudinal),21)
    const pump=(driveLag+.38*(jog-sprint)*stride*Math.max(0,longitudinal))*relaxed*(1-air)*(1-skid)*(1-climb)
    const rest=(1-run)*(1-skid)*(1-air)*(1-climb)*relaxed
    const breath=Math.sin(clock*2.35)*rest
    const shift=Math.sin(clock*1.14)*rest
    const support=-Math.cos(phase-.16)*stride*(1-.65*low)*(1-.35*quiet)
    const armBeat=Math.sin(phase-.24)
    const reachBack=smooth(draw,0,.24)*(1-smooth(draw,.32,.82))*(1-climb)
    const twist=-.11*armBeat*pump-.05*wave*stride*relaxed+.16*aim+.1*climb-.08*bank-.29*reachBack
    const lean=(.08*stride+.21*drive*(1-.65*aim))*longitudinal+.25*low+.14*air+.19*settle-.16*skid+.39*climb+.065*quiet
    waist.position.x=.019*shift+support*(.026-.017*jog)
    waist.position.y=.944-.47*skid-.53*low-.16*settle-.26*climb*pull+
      stride*(1-low)*(-.073-.017*jog+.026*bounce*(1-jog)*(1-.7*quiet)-(.036*jog+.013*sprint)*bounce)+
      .018*stride*low*bounce+.003*breath
    chest.position.set(dx*.05*stride+.035*bank,.394-.045*lean+.006*breath,-.28*lean+.035*skid+.026*fire)
    const roll=-.12*stride*dx-.09*bank+.045*wave*stride*(1-.85*aim)+.027*support+.024*shift
    chest.rotation.set(pitch*.8*(1-climb)-lean+fire*.043+.014*breath,twist+.028*shift,roll)
    head.rotation.set(pitch*.17+lean*.73-.17*dip-.08*aim-.012*breath,-twist*.84-.024*shift,-.16*aim-.58*roll)
    // The handheld model follows the right wrist while the other arm can swing freely.
    const lowerWeight=relaxed*(1-skid)*(1-air)*(1-.55*low)
    // Keep the forward reach, but shorten the backswing as the torso twists at sprint speed.
    const wristSwing=-.08+(.245-.15*sprint)*(1+armBeat)
    socket.position.set(.106+.085*lowerWeight+.075*pump-.028*dip+.022*aim,
      .054-.247*lowerWeight+.078*aim+.052*dip-.045*air+.085*armBeat*pump+.009*breath-.013*settle,
      -.326+.084*lowerWeight+wristSwing*pump+.035*dip)
    socket.rotation.set(-.58*lowerWeight+.39*pump+.26*dip+aim*lean,
      .61*lowerWeight-.66*pump+.51*dip-twist*aim,-.47*dip-.19*lowerWeight+.058*armBeat*pump)
    socket.position.lerp(tucked.set(.32,-.28,-.11),climb)
    socket.rotation.x-=.33*climb
    socket.rotation.y-=.53*climb
    // Reach behind the shoulder, clear the head, then catch with the free hand.
    const release=smooth(draw,0,.16)*(1-smooth(draw,.57,.94))*(1-climb)
    if(draw<1){
      const grab=smooth(draw,0,.26)*(1-smooth(draw,.53,.94))*(1-climb)
      const arc=smooth(draw,.22,.71)
      const high=Math.sin(Math.PI*arc)
      socket.position.lerp(tucked.set(.296+.11*high,.18+.18*high-.12*arc,.218-.62*arc),grab)
      socket.position.x+=.145*Math.sin(Math.PI*Math.min(1,draw/.26))**2*(1-climb)
      socket.rotation.x+=(2.72-2.65*arc-socket.rotation.x)*grab
      socket.rotation.y+=(-.22-socket.rotation.y)*grab
      socket.rotation.z+=(.24-.49*arc-socket.rotation.z)*grab
    }
    for(const {s,arm,lower,palm,thigh,shin,shoe} of sides) {
      // Match the stance velocity to ground speed even as cadence changes.
      const cycle=phase/(2*Math.PI)+(s>0?.5:0)
      footPath(walkKeys,(cycle+.25)%1,walkPath)
      footPath(jogKeys,(cycle+.14)%1,runPath)
      footPath(sprintKeys,(cycle+.11)%1,fastPath)
      const walk=stride*(1-jog),trot=stride*(jog-sprint)
      const travel=cycleDistance*(walk*walkPath[1]/1.6+trot*runPath[1]/2.94+drive*fastPath[1]/3.76)
      const lift=(walk*walkPath[2]+trot*runPath[2]+drive*fastPath[2])*(1-.38*low)*(1-.28*quiet)
      const toe=(walk*walkPath[3]+trot*runPath[3]+drive*fastPath[3])*(1-.48*low)*(1-.36*quiet)
      // Narrow the track on forward runs without losing the full side step when strafing.
      const track=jog*stride*Math.abs(longitudinal)
      const sideStep=travel*dx*(1-.65*track)
      // Let the hips lead the advancing knee while the shoulders counter-rotate.
      thigh.position.z=-s*.036*wave*stride*longitudinal
      thigh.position.y=-s*.014*support
      shoe.position.set(s*(.154+.037*low-.063*track)+sideStep*(sideStep*s<0?.16:.68)-waist.position.x,.098-waist.position.y+lift,
        s*(.052*(1-stride)+.09*low)+travel*dz)
      const leadFoot=s===lead
      const tuck=smooth(vertical,-8,-1)
      const rise=smooth(vertical,0,8)
      shoe.position.lerp(tucked.set(s*.16,-.76+(leadFoot?.4:.25)*tuck-.085*rise,
        leadFoot?-.18-.14*tuck:.1+.22*tuck+.1*rise),air)
      shoe.position.lerp(tucked.set(s*.18,(s>0?.121:.098)-waist.position.y,s>0?-.695:-.204),skid)
      shoe.position.lerp(tucked.set(s*.19,leadFoot?-.35-.18*pull:-.76,leadFoot?-.18-.27*pull:.32),climb)
      shoe.rotation.set(toe*longitudinal-(leadFoot?.22:.78)*air+.36*skid*Number(s>0)-(leadFoot?.1:.71)*climb,-s*(.115-.1*track),0,'XYZ')
      solve(thigh,shin,shoe.position,.43,s*(.17-.15*track+skid*.52+low*.37),.14,-1)
      if(s>0||index===8){
        palm.position.copy(socket.position)
        if(s<0)palm.position.add(tucked.set(-.25,0,0).applyEuler(socket.rotation))
        palm.rotation.copy(socket.rotation)
      } else {
        // Keep the free hand clear of the bayonet during the swing.
        if(index===5)palm.position.set(-.215,.024,-.319)
        else palm.position.set(-.055,.01,-.16).applyEuler(socket.rotation).add(socket.position)
        palm.position.lerp(tucked.set(-.241,-.102+.211*armBeat,-.156-.315*armBeat),pump)
        palm.position.lerp(tucked.set(-.37,-.13,-.28),air*(1-aim))
        const reach=smooth(reload,.04,.32)*(1-smooth(reload,.67,.95))
        const sweep=smooth(reload,.32,.49)*(1-smooth(reload,.49,.67))
        palm.position.lerp(tucked.set(-.095-.1*sweep,.055-.26*sweep,-.398+.1*sweep),reach)
        palm.position.lerp(tucked.set(-.275,-.07-.38*pull,-.51+.24*pull),plant)
        palm.position.lerp(tucked.set(-.31,-.16+.2*draw,-.32),release)
        const hold=(1-pump)*(1-plant)*(1-air)*(1-reach)*(1-release)
        palm.rotation.set(-.8*plant+.32*armBeat*pump+.48*reach+.45*socket.rotation.x*hold,
          .42*socket.rotation.y*hold-.32*sweep,.54*socket.rotation.z*hold-.26*pump-.37*reach)
      }
      const shoulder=s>0?aim:0
      const elbow=s>0?reachBack*smooth(draw,.18,.36):0
      const swing=index===8?0:Math.min(1,pump*(s>0?1.8:1))*(1-release)
      solve(arm,lower,palm.position,.298,s*(.54-.45*swing)+.74*shoulder+.85*elbow,-1+.52*shoulder+.83*elbow,.44+.52*swing)
    }
    const dance=emoteTime>0&&emoteTime<8?dancePose(emoteTime,waist,chest,head,sides,solve):0
    socket.visible=dance<.05&&draw>=.21
    gesture.visible=dance>.6
  }
  update({})
  return {root,socket,update,hitMeshes}
}
