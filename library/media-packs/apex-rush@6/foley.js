import skid from './samples/skid-loop.wav?url'
import bump from './samples/bump.wav?url'
import crash from './samples/crash.wav?url'
import scrapeSound from './samples/scrape.wav?url'

const files=import.meta.glob('./samples/impacts/*.ogg',{query:'?url',import:'default',eager:true})
export function foley(ac,out,ambient){
 const clips={}
 const buf=ac.createBuffer(1,ac.sampleRate*4,ac.sampleRate)
 const data=buf.getChannelData(0)
 for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1
 const smooth=(param,value,time=.04)=>param.setTargetAtTime(value,ac.currentTime,time)
 function loop(q,output=out,sample=buf){
  const src=ac.createBufferSource(),gain=ac.createGain(),pan=ac.createStereoPanner()
  src.buffer=sample;src.loop=true
  let pitch=src.playbackRate
  if(q){
   const filter=ac.createBiquadFilter()
   filter.type='bandpass';filter.Q.value=q
   src.connect(filter).connect(gain)
   pitch=filter.frequency
  }else src.connect(gain)
  gain.gain.value=0
  gain.connect(pan).connect(output)
  src.start(0,Math.random()*sample.duration)
  return (level,hz,lr=0)=>{
   smooth(gain.gain,level,.026);smooth(pan.pan,lr);smooth(pitch,hz)
  }
 }
 let rubber,scrape
 async function load(name,url){
  try{
   const response=await fetch(url,{signal:AbortSignal.timeout(15000)})
   if(!response.ok)return
   const sample=await ac.decodeAudioData(await response.arrayBuffer())
   if(name==='skid')rubber=loop(0,out,sample)
   else if(name==='scrape')scrape=loop(0,out,sample)
   else clips[name]=sample
  }catch{
   // Unsupported clips stay silent without interrupting the rest of the mix.
  }
 }
 load('skid',skid)
 load('bump',bump)
 load('crash',crash)
 load('scrape',scrapeSound)
 for(const [path,url] of Object.entries(files))load(path.split('impact').at(-1).split('_0')[0],url)
 function one(source,level,duration,delay,lr,output,attack=.005){
  const gain=ac.createGain(),pan=ac.createStereoPanner(),t=ac.currentTime+delay
  pan.pan.value=lr
  gain.gain.setValueAtTime(0,t)
  gain.gain.linearRampToValueAtTime(level,t+attack)
  gain.gain.exponentialRampToValueAtTime(.00001,t+duration)
  source.connect(gain).connect(pan).connect(output)
  return t
 }
 function sample(name,level,pitch=1,lr=0,delay=0,output=out){
  if(!clips[name])return
  const src=ac.createBufferSource()
  src.buffer=clips[name];src.playbackRate.value=pitch*(.95+Math.random()*.1)
  const pan=ac.createStereoPanner(),gain=ac.createGain()
  gain.gain.value=level;pan.pan.value=lr
  src.connect(gain).connect(pan).connect(output)
  src.start(ac.currentTime+delay)
 }
 function rush(from,to,level,duration,lr=0,delay=0,attack=.012){
  const src=ac.createBufferSource(),filter=ac.createBiquadFilter()
  src.buffer=buf;filter.type='bandpass';filter.Q.value=1.2
  src.connect(filter)
  const t=one(filter,level,duration,delay,lr,out,attack)
  filter.frequency.setValueAtTime(from,t)
  filter.frequency.exponentialRampToValueAtTime(to,t+duration*.78)
  src.start(t,Math.random()*2,duration)
 }
 function pulse(from,to,level,duration,delay=0,lr=0,output=out){
  const osc=ac.createOscillator()
  osc.type='triangle'
  const t=one(osc,level,duration,delay,lr,output)
  osc.frequency.setValueAtTime(from,t)
  osc.frequency.exponentialRampToValueAtTime(to,t+duration*.85)
  osc.start(t);osc.stop(t+duration)
 }
 const road=loop(.65),grit=loop(1),tires=loop(4)
 const wind=[loop(.65,ambient),loop(.69,ambient)],air=loop(1),turbine=loop(29),whine=loop(48)
 const nature=loop(.7,ambient),shop=loop(2,ambient)
 let chirp=0,tool=0,lastD=null,bell,ringAt=-Infinity
 function leipzig(d,time,t,bed){
  // Reuse the two ambience filters. The train crosses at 733 m, and its
  // lateral position follows the same clock as the carriages on the viaduct.
  const offset=118*Math.sin(time*.25)-16
  const pass=Math.exp(-(((d-733)/54)**2+(.007*offset)**2))
  const pan=Math.tanh(offset/58)
  const crowd=.5+.5*Math.cos(Math.PI*Math.min(1,Math.abs(d-3860)/144))
  const chant=crowd*(.82+.13*Math.sin(time*4)+.05*Math.cos(time*7))
  nature(bed+.094*chant+.077*pass,650+chant*810+pass*340,.43*Math.sin(t*.43)*(1-pass)+pan*pass)
  const wheels=.8+.2*Math.cos(time*32)
  shop(.16*chant+.125*pass*wheels,425+52*chant+pass*(255-155*Math.tanh((d-733)/25)),pass*pan-crowd*.34)
  // Ring once going forwards past the platform, never on a seek or restart.
  if(lastD!==null&&lastD<4090&&d>=4090&&d-lastD<30&&t-ringAt>4){
   ringAt=t
   bell=ac.createGain()
   bell.connect(ambient)
   for(const delay of [0,.205]){
    pulse(870,862,.018,.83,delay,-.64,bell)
    pulse(2020,2012,.007,.41,delay,-.64,bell)
   }
  }
  lastD=d
 }
 function ambience(mode,zone,speed,t,inside,cityD=null,raceTime=t){
  if(!['race','count','replay'].includes(mode))wind.forEach(w=>w(0,800))
  const bed=(.09-speed*.047)*(.68+.32*Math.sin(t*.83+zone))
  if(bell&&t-ringAt>1.1){
   bell.disconnect()
   bell=null
  }
  if(cityD!==null)return leipzig(cityD,raceTime,t,bed)
  if(bell){
   smooth(bell.gain,0,.009)
   bell=null
  }
  lastD=null
  const garage=mode==='garage'
  shop(garage?.072:0,175+7*Math.sin(t),-.32)
  if(garage&&t>tool){
   tool=t+4+Math.random()*7
   const lr=Math.random()*1.6-.8
   sample('Metal_medium',.055,1.3,lr,0,ambient)
   sample('Generic_light',.07,1.1,lr,.15,ambient)
  }
  const outside=!inside&&['race','count','solo'].includes(mode)
  const hz=[530,1460,730,0,230,340,1220,112,690,950,78,0,585,250,1040,105,635,140,432,650][zone]
  nature(outside?bed:0,hz||500,.43*Math.sin(t*.43))
  if(outside&&t>chirp){
   chirp=t+3+Math.random()*9
   const lr=Math.random()*1.8-.9
   if([0,6,8,9,12,14,16,18].includes(zone)){
    const base=1650+Math.random()*1150
    pulse(base,base*1.35,.014,.14,0,lr,ambient)
    pulse(base*1.23,base*.86,.011,.24,.14,lr,ambient)
   }else if(zone===4||zone===5){
    pulse(147,144,.016,.92,0,lr,ambient)
    pulse(220,218,.009,.82,.04,lr,ambient)
   }else if(zone===7)pulse(95,32,.08,1.25,0,lr,ambient)
  }
 }
 function update(c,edge,lr,pan=0,volume=1,texture=1200,tread,inside){
  const {v,slip,angle,air:flying,draft,boost,distance}=c
  const t=ac.currentTime,speed=Math.min(Math.abs(v)/85,1)*volume
  const ground=flying?0:speed
  const slide=flying?0:Math.min(1,Math.max(c.wheelspin||0,Math.abs(slip)*(.78+angle/90)*Math.min(1,ground*3),.33*(c.scrub||0)*ground))
  const fast=Math.min(1,Math.max(0,(v-31)/47))**2
  const flow=(Math.max(0,v-16)*.00165+.107*fast)*(draft?.45:1)*(flying?1.45:1)*(inside?.55:1)*volume
  wind.forEach((w,i)=>w(flow,730+v*11+i*170+fast*1100,(i?1:-1)*(.49+.43*fast)))
  const [hz,rate,level]=tread
  road(ground*level*(1+.21*Math.sin(distance*rate)),hz+Math.abs(v)*3,pan)
  grit(ground*((texture===1200?.028:.069)+edge*(.09+.085*Math.sin(distance*3.1))),texture+v*6,lr*.7)
  const rubbing=c.time<c.rubUntil
  scrape?.(c.scrape||rubbing?ground*.75:0,.83+.32*speed,(rubbing?c.rubSide:lr)*.7)
  tires(slide*(rubber?.07:.23),1350+slide*480+Math.sin(t*39)*120,pan)
  rubber?.(slide*.39,.79+.21*slide+.15*speed+.017*Math.sin(t*29),pan)
  air(boost?.135*volume:0,960+v*14,pan)
  turbine(boost?.13*volume:0,1360+v*18,pan)
  whine(Math.max(0,speed-.52)*.11,525+v*11,pan)
 }
 return {sample,rush,pulse,ambience,update}
}
