import {soundPath,roomResponse,surfaceEffect} from '@kern/runtime'
import {roadFinish} from '../road-fx.js'
import {engineBank} from './engines.js'
import {engineRev} from './motor-mix.js'
import {biome,course,length,tunnel,limits,dirt,wrap,layout} from '../route.js'
import {passStrength,tireTexture} from './race-sounds.js'
import {driftLevel} from '../driving.js'
import {foley} from './foley.js'

export function createAudio(ac,mix,cues){
 const {road,motor,rivals,fx,world,master}=mix
 const smooth=(param,value,time=.05)=>param.setTargetAtTime(value,ac.currentTime,time)
 const drive=ac.createGain()
 drive.gain.value=0;drive.connect(fx)
 const wet=ac.createGain()
 wet.gain.value=0;wet.connect(master)
 for(const [seconds,level,lr] of [[.046,.18,-.6],[.093,.15,.65],[.166,.1,-.28],[.235,.06,.36]]){
  const delay=ac.createDelay(.3),filter=ac.createBiquadFilter(),pan=ac.createStereoPanner(),gain=ac.createGain()
  delay.delayTime.value=seconds;filter.frequency.value=4600-seconds*13500
  gain.gain.value=level;pan.pan.value=lr
  road.connect(delay);drive.connect(delay)
  delay.connect(filter).connect(pan).connect(gain).connect(wet)
 }
 const engine=engineBank(ac,motor,rivals)
 const opponents=Array.from({length:5},()=>engine.rival())
 let previewType,previewStart=-Infinity
 const sound=foley(ac,drive,world)
 const {pulse,rush,sample}=sound
 let previous,priorMode,position,positionAt=0,nextPass=0,nextHit=0,nextBoost=0,fullReady=true
 const gaps=new WeakMap()
 let nextSmash=0
 function event(name,value){
  if(name==='bump'){
   sample('bump',.32+.08*value)
  }else if(name==='smash'){
   if(ac.currentTime<nextSmash)return
   nextSmash=ac.currentTime+.12
   if(value==='paper'){rush(4400,750,.38,.27);return}
   const brittle=['jar','ice','ore'].includes(value)
   const metal=['case','paint','cargo'].includes(value)
   sample(brittle?'Glass_medium':metal?'Tin_medium':'Soft_heavy',.44,1.12)
   sample('Generic_light',.28,1.35,0,.052)
  }else if(name==='swap'){
   previewType=value;previewStart=ac.currentTime
   sample('Metal_medium',.22,.84,-.35,0,world)
   sample('Soft_heavy',.28,1.08,.22,.11,world)
  }else if(name==='hand'){
   sample('Generic_light',.32,1.25)
   rush(2600,720,.16,.13)
  }else if(name==='pad'){
   if(value>0){pulse(240,980,.12,.32);rush(480,3800,.29,.43)}
   else{pulse(435,88,.19,.36);rush(3200,180,.34,.47)}
  }else cues.race(name==='ring'&&value===3?'triple':name,value)
 }
 function feedback(c,rank,inside,t){
  const p=previous
  if(!p)return
  if(c.stunt&&p.stunt!==c.stunt){
   const note=330*2**(c.stunt.flow/6)
   pulse(note,note*1.5,.15,.16)
  }
  if(c.near>p.near)rush(2600,320,.47,.29,Math.tanh(c.x/4))
  if(c.gear!==p.gear){
   rush(600,600,.06,.065)
   rush(285,285,.12,.065,0,.061)
  }
  if(c.landing>p.landing){
   pulse(142,42,.33,.15+.09*Math.min(1,Math.abs(c.v)/55))
   sample('Soft_heavy',.52,.83)
   sample('Tin_medium',.11,1.2,0,.076)
   rush(960,410,.18,.23)
  }
  if(c.hit>p.hit&&t>nextHit){
   const force=Math.min(1,c.hit/.56),lr=Math.tanh(c.x/6)*.7
   nextHit=t+.11
   sample(c.hit>.35?'crash':'bump',.42+.45*force,1,lr)
  }
  if(c.boost&&!p.boost&&t>nextBoost){
   nextBoost=t+.35
   pulse(126,39,.32,.27);rush(375,3400,.48,.54,0,0,.05)
  }
  if(!c.boost&&p.boost)rush(4200,580,.21,.39)
  if(!c.draft&&p.draft)rush(550,2100,.18,.26)
  if(inside!==p.inside)rush(430,1920,.2,.43,inside?-.45:.45)
  const stage=driftLevel(c.driftPoints)
  if(stage>p.stage){
   event('stage',stage)
   rush(670,1350+stage*730,.06+.025*stage,.16+stage*.045,Math.tanh(c.slip)*.45)
  }
  if(c.nitro<94)fullReady=true
  if(c.nitro>=100&&fullReady){event('full');fullReady=false}
  if(rank!==position&&c.time>1&&t>=positionAt){
   event(rank<position?'up':'down')
   positionAt=t+1.15
  }
  position=rank
 }
 function update(car,bots,gas,mode,on,rank,replay){
  const t=ac.currentTime,playing=['race','count'].includes(mode)
  const live=playing&&on,film=replay&&on
  if(mode!=='garage'||!on)previewStart=-Infinity
  const age=t-previewStart,preview=age<1.6
  const c=replay?.pose??car
  const inside=tunnel(c.distance)
  smooth(master.gain,on?1:0,.009)
  // Both engine banks feed road, including the tunnel echoes.
  smooth(road.gain,live||preview?.86:0,film?.005:.05)
  smooth(drive.gain,live?.9:film?.73:0)
  smooth(wet.gain,live?roomResponse(inside,c.v):0,film?.005:.11)
  mix.musicUpdate(on?mode:'',car.time<car.flowUntil?car.flow:0)
  const city=live&&course.id==='leipzig'&&mode!=='count'
  sound.ambience(on?mode:'',biome(c.distance),Math.min(1,c.v/85),t,inside,city?wrap(c.distance):null,c.time)
  const {v,slip,distance,gear}=car
  if(live){
   const throttle=gas&&mode!=='count'&&car.shift<.075
   const staging=mode==='count'&&gas
   engine(car.type,staging?.34:Math.max((car.wheelspin||0)*.94,engineRev(v,gear,slip)),throttle||car.boost||staging?1:0,
    car.shift>.075?.24:throttle?.62:.5)
   if(mode==='race'&&previous?.car===car){
    if(priorMode==='count')position=rank
    feedback(car,rank,inside,t)
   }
   else {position=rank;fullReady=car.nitro<100}
   previous={car,gear,stunt:car.stunt,near:car.near,hit:car.hit,landing:car.landing,boost:car.boost,draft:car.draft,stage:driftLevel(car.driftPoints),inside}
   opponents.forEach((voice,i)=>{
    const b=bots[i]
    if(!b||b.gone){voice();return}
    const dz=((b.d-distance)%length+length*1.5)%length-length*.5
    const dx=b.x-car.x
    const range=Math.hypot(dx,dz)
    const closing=((v-b.speed)*dz+((car.lateral||0)-(b.lateral||0))*dx)/Math.max(1,range)
    const path=soundPath(range,dx,closing,45)
    const vol=.125*path.gain
    const rev=mode==='count'?.19+.12*Math.sin(t*(3+i)+i):engineRev(b.speed,b.gear)
    voice(b.mesh.userData.type,rev,b.shift>.075?0:b.boost?1:.8,vol*.55,path.pan,path.pitch)
    const last=gaps.get(b)
    if(mode==='race'&&priorMode==='race'&&last*dz<=0&&last!==dz&&Math.abs(last)<6&&Math.abs(dz)<4&&Math.abs(dx)<6&&v>19&&t>nextPass){
     const side=Math.sign(dx)*.84
     const force=passStrength(dx,v-b.speed)
     rush(2000+force*1700,410,.49*force,.41,side,0,.043)
     rush(1050,275,.31*force,.38,side*.42,.068)
     nextPass=t+.32
    }
    gaps.set(b,dz)
   })
  }else{
   previous=null
   if(['race','count'].includes(priorMode))opponents.forEach(voice=>voice())
   if(preview){
    const rev=.07+.65*Math.min(1,age/.46)*Math.exp(-3.3*Math.max(0,age-.46))
    engine(previewType,rev,age<.48?1:0,.51*Math.min(1,(1.6-age)/.44))
   }else engine()
  }
  if(live||film){
   const [left,right]=limits(c.distance,c.x)
   const lr=c.x-left<right-c.x?-1:1
   const edge=Math.max(0,1-Math.min(c.x-left,right-c.x)/.72)
   const split=dirt(c.distance),finish=roadFinish(c)
   const tread=tireTexture(finish,split&&c.x>=-1.6?layout.surface:null)
   sound.update(c,split&&c.x< -1.6?.7:Math.min(edge,1),lr,replay?.pan,replay?.volume,surfaceEffect(finish).pitch,tread,inside)
   if(film&&mode!==priorMode)rush(380,1800,.21,.62,replay.pan,0,.15)
   if(film)for(const {car:b,local} of replay.field){
    const last=gaps.get(b)
    if(priorMode===mode&&replay.volume&&last*local.x<0&&local.length()<25&&t>nextPass){
     const side=Math.sign(local.x)*.8
     rush(1750,460,.19,.39,-side,0,.07)
     rush(950,320,.24,.46,side,.09,.08)
     nextPass=t+.18
    }
    gaps.set(b,local.x)
   }
  }
  priorMode=mode
 }
 return {update,event}
}
