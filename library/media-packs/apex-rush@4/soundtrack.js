// Short look-ahead keeps the beat steady even when a frame is late.
export function soundtrack(ac,output){
 const bus=ac.createGain()
 bus.gain.value=0
 bus.connect(output)
 let next=0,step=0,scene=''
 function voice(time,midi,duration,volume,type='sine',detune=0){
  const osc=ac.createOscillator(),gain=ac.createGain()
  osc.type=type
  osc.frequency.value=440*2**((midi-69)/12)
  osc.detune.value=detune
  gain.gain.setValueAtTime(0,time)
  gain.gain.linearRampToValueAtTime(volume,time+Math.min(.13,duration*.18))
  gain.gain.exponentialRampToValueAtTime(.0001,time+duration)
  osc.connect(gain).connect(bus)
  osc.start(time);osc.stop(time+duration)
 }
 const chords=[[38,53,57,60,64],[34,53,57,62,65],[41,53,57,60,67],[36,55,60,62,64]]
 return (mode,flow=0)=>{
  const now=ac.currentTime
  const target=mode==='race'&&flow>1?'flow':['menu','solo','garage'].includes(mode)?'lobby':mode==='end'?'podium':''
  if(scene!==target){
   scene=target
   bus.gain.setTargetAtTime(scene?1:0,now,scene?.22:.06)
   next=now;step=0
  }
  if(!scene)return
  if(next<now)next=now
  const win=scene==='podium',beat=scene==='flow'?.12:win?.13:.18
  while(next<now+.12){
   const chord=chords[Math.floor(step/16)%4],i=step%16
   if(scene==='flow'&&i%2===1)voice(next,chord[1+i%4]+12,beat,.012*flow,'triangle')
   if(i===0)for(const n of chord.slice(1)){
    voice(next,n,beat*19,.026,'triangle',-4)
    voice(next,n,beat*18,.024,'sine',5)
   }
   if([0,6,10].includes(i))voice(next,chord[0]+(i===10?12:0),beat*6,.085)
   if(i%4===0)voice(next,35,.18,.07)
   if(i%2===0&&i!==8)voice(next,chord[[1,3,2,4,1,2,4,3][i/2]]+12,beat*4,.035)
   step++;next+=beat
  }
 }
}
