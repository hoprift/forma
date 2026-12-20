import {mix} from './motor-mix.js'
import profiles from './motor-profiles.json' with {type:'json'}
const files=import.meta.glob('./samples/gt/*.wav',{query:'?inline',import:'default',eager:true})

// Match the mono downmix and crank phase used for the auditions.
function decode(ac,url,rpm){
 const raw=url.slice(url.indexOf(',')+1)
 const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(raw):Uint8Array.from(atob(raw),c=>c.charCodeAt(0))
 const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 const buffer=ac.createBuffer(1,data.getUint32(40,true)/4,data.getUint32(24,true))
 const pcm=buffer.getChannelData(0)
 for(let i=0;i<pcm.length;i++)pcm[i]=(data.getInt16(44+4*i,true)+data.getInt16(46+4*i,true))/65536
 const cycles=Math.round(buffer.duration*rpm/120)
 return {buffer,rpm,base:cycles*120/buffer.duration}
}

// One four-stroke cycle. The three sample-only profiles never use this layer.
function firingCycle(ac,order){
 const buffer=ac.createBuffer(1,2048,ac.sampleRate),pcm=buffer.getChannelData(0)
 for(let i=0;i<pcm.length;i++){
  const a=4*Math.PI*i/pcm.length
  pcm[i]=Math.sin(a*order+.24*Math.sin(a/2))+.42*Math.sin(a*order*2)+.35*Math.sin(a*(order-.5))
 }
 return {buffer,base:120/buffer.duration}
}

export function engineBank(ac,out,rivalOut=out){
 const recordings=Object.entries(files).map(([path,url])=>{
  const [,layer,n]=path.match(/(on|off)_(\d+)\.wav$/)
  return {...decode(ac,url,Number(n)),layer}
 }).sort((a,b)=>a.rpm-b.rpm)
 const cycles=new Map()
 function createVoice(profile,output,rival){
  const {ratio,drive,cutoff,band,order,body}=profile
  const input=ac.createGain(),shape=ac.createWaveShaper(),filter=ac.createBiquadFilter()
  const volume=ac.createGain(),pan=ac.createStereoPanner()
  shape.curve=Float32Array.from({length:2049},(_,i)=>Math.tanh((i/1024-1)*drive))
  filter.frequency.value=cutoff;filter.Q.value=-3.0103
  volume.gain.value=0
  input.connect(shape).connect(filter).connect(volume).connect(pan).connect(output)
  const sources=[],start=ac.currentTime+.012
  function loop({buffer,base,rpm}){
   const src=ac.createBufferSource(),gain=ac.createGain()
   src.buffer=buffer;src.loop=true
   gain.gain.value=0
   src.connect(gain).connect(input)
   src.start(start)
   const layer={src,gain,base,rpm,level:0}
   sources.push(layer)
   return layer
  }
  // Nearby rivals share the recordings but use fewer RPM anchors.
  const pack=[[],[]]
  for(const sample of recordings){
   if(rival&&![785,3300,5450,1450,4900].includes(sample.rpm))continue
   pack[sample.layer==='on'?0:1].push(loop(sample))
  }
  let pulse,exhaust
  if(order){
   if(!cycles.has(order))cycles.set(order,firingCycle(ac,order))
   pulse=loop(cycles.get(order))
  }else{
   const high=ac.createBiquadFilter(),low=ac.createBiquadFilter()
   high.type='highpass';high.frequency.value=band[0];low.frequency.value=band[1]
   high.Q.value=low.Q.value=-3.0103
   exhaust=ac.createGain()
   input.connect(high).connect(low).connect(exhaust).connect(shape)
  }
  let first=true
  function update(rev,load,level,lr,doppler){
   const now=ac.currentTime
   for(const l of sources)l.level=0
   const rpm=mix(pack,rev,load,1,(l,gain)=>l.level=gain)*ratio*doppler
   if(pulse)pulse.level=body*(.24+.36*load)
   if(exhaust)exhaust.gain.setTargetAtTime(band[2]*(.4+.6*load),now,.035)
   for(const l of sources){
    if(first)l.src.playbackRate.value=rpm/l.base
    else l.src.playbackRate.setTargetAtTime(rpm/l.base,now,.057)
    l.gain.gain.setTargetAtTime(l.level,now,.028)
   }
   first=false
   volume.gain.setTargetAtTime(level*profile.gain*.6,now,.032)
   pan.pan.setTargetAtTime(lr,now,.048)
  }
  function stop(){
   volume.gain.setTargetAtTime(0,ac.currentTime,.015)
   for(const {src} of sources)src.stop(ac.currentTime+.1)
   sources[0].src.onended=()=>pan.disconnect()
  }
  return {profile,update,stop}
 }
 function channel(output,rival=false){
  let voice
  return (type,rev,load,level,lr=0,doppler=1)=>{
   const profile=Object.hasOwn(profiles,type)?profiles[type]:profiles.coupe
   if(!level||voice?.profile!==profile){
    voice?.stop()
    voice=null
   }
   if(!level)return
   voice??=createVoice(profile,output,rival)
   voice.update(rev,load,level,lr,doppler)
  }
 }
 const player=channel(out)
 player.rival=()=>channel(rivalOut,true)
 return player
}
