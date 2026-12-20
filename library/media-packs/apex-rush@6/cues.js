import {scoreNotes} from './race-sounds.js'
const files=import.meta.glob('./samples/emotes/*.flac',{query:'?url',import:'default',eager:true})

// UI and scoring cues stay audible independently of the vehicle mix.
export function createCues(ac,output){
 const active=new Set()
 function play(source,start,duration,level,attack=.005,pan=0){
  const env=ac.createGain(),panner=ac.createStereoPanner()
  panner.pan.value=pan
  source.connect(env).connect(panner).connect(output)
  env.gain.setValueAtTime(0,start)
  env.gain.linearRampToValueAtTime(level,start+attack)
  env.gain.exponentialRampToValueAtTime(level*.002,start+duration)
  active.add(source)
  source.onended=()=>active.delete(source)
  source.start(start)
  source.stop(start+duration)
 }
 function note(t,hz,duration,level,end=hz,type='sine'){
  const o=ac.createOscillator()
  o.type=type
  o.frequency.setValueAtTime(hz,t)
  o.frequency.exponentialRampToValueAtTime(end,t+duration*.55)
  play(o,t,duration,level)
 }
 function chime(notes,step,level,duration){
  const now=ac.currentTime
  notes.forEach((hz,i)=>{
   const t=now+i*step
   note(t,hz,duration,level)
   note(t,hz*2.005,duration*.55,level*.24)
  })
 }
 const buffers=new Map(),voices=new Set()
 function emote(move,start){
  const url=files['./samples/emotes/'+move+'.flac']
  if(!url)return
  if(!buffers.has(move)){
   buffers.set(move,fetch(url).then(response=>{
    if(!response.ok)throw Error(response.statusText)
    return response.arrayBuffer()
   }).then(data=>ac.decodeAudioData(data)))
  }
  // The slot can change moves or leave the lobby while decoding.
  let source
  function stop(){
   if(voices.delete(stop))source?.stop()
  }
  voices.add(stop)
  buffers.get(move).then(buffer=>{
   if(!voices.has(stop))return
   const offset=Math.max(0,(performance.now()-start)/1000)
   if(offset>=buffer.duration)return stop()
   source=ac.createBufferSource()
   source.buffer=buffer
   source.connect(output)
   source.onended=()=>voices.delete(stop)
   source.start(0,offset)
  }).catch(error=>{
   voices.delete(stop)
   buffers.delete(move)
   console.warn('Emote audio:',move,error)
  })
  return stop
 }
 // A wash of distant applause with scattered foreground claps in stereo.
 let applause
 function crowd(t,level=1,pan=0){
  if(!applause){
   applause=ac.createBuffer(2,Math.ceil(ac.sampleRate*2.3),ac.sampleRate)
   for(let channel=0;channel<2;channel++){
    const data=applause.getChannelData(channel)
    let low=0,high=0,clap=0
    for(let i=0;i<data.length;i++){
     const s=i/ac.sampleRate
     if(Math.random()<42/ac.sampleRate)clap=.12+Math.random()*.32
     clap*=1-70/ac.sampleRate
     high+=(Math.random()*2-1-high)*18000/ac.sampleRate
     low+=(high-low)*3500/ac.sampleRate
     data[i]=(high-low)*(.21+clap)*Math.min(1,s*10,(2.3-s)/1.7)
    }
   }
  }
  const src=ac.createBufferSource()
  src.buffer=applause
  play(src,t,2.3,.52*level,.34,pan)
  // Overlapping rising and falling voices.
  for(let i=0;i<Math.ceil(24*level);i++){
   const o=ac.createOscillator(),start=t+Math.random()*.85
   const hz=280+Math.random()*470
   o.type='triangle'
   o.frequency.setValueAtTime(hz*.65,start)
   o.frequency.linearRampToValueAtTime(hz,start+.19)
   o.frequency.linearRampToValueAtTime(hz*.78,start+.78)
   play(o,start,1.35,.025*level,.25,pan+(Math.random()*2-1)*(1-Math.abs(pan)))
  }
 }
 return {
  mute(){
   for(const stop of voices)stop()
   for(const source of active)source.stop()
  },
  click(){note(ac.currentTime,960,.065,.046,620,'triangle')},
  emote,
  join(){chime([659,988,1319],.075,.085,.44)},
  leave(){chime([659,440],.085,.06,.32)},
  race(event,value){
   if(event==='crowd'){crowd(ac.currentTime,value,-.48);return}
   const notes=scoreNotes(event,value)
   if(Array.isArray(notes)){
    if(event==='medal'){
     note(ac.currentTime,196,.68,.09,98,'triangle')
     chime(notes,.088,.087,.94)
    }else if(event==='moment')chime(notes,.069,.056,.32)
    else chime(notes,.048,event==='stage'?.063:.043,.22)
    return
   }
   const tunes={
    ring:[[0,784,988,1175][value]],
    triple:[784,988,1175,1568],drift:value?[659,988,1319]:[523,784],
    perfectLanding:[587,880],shortcut:[494,740,988],full:[1046,1319],
    lastLap:[523,523,1046],record:[784,988,1175,1568,1976],
    up:[587,740],down:[440,370],launch:[392,784]
   }
   if(!Array.isArray(tunes[event]))return
   const quiet=['up','down'].includes(event)
   chime(tunes[event],quiet?.065:.09,quiet?.041:.076,quiet?.19:.39)
  },
  count(n){
   const hz=n?523:1046
   note(ac.currentTime,hz,n?.185:.52,.14,hz,'triangle')
  },
  finish(){
   const t=ac.currentTime
   note(t,175,.55,.26,48)
   chime([523,659,784,1046],.085,.15,.86)
   crowd(t)
  },
  celebrate(rank){
   chime(rank===1?[392,494,587,784]:rank<=3?[392,587]:[392],.105,.085,.67)
  }
 }
}
