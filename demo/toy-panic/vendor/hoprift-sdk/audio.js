const clamp = (v=1) => Number.isFinite(v) ? Math.min(1,Math.max(0,v)) : 0
function whiteNoise(ctx) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let seed = 49
  for (let i = 0; i < data.length; i++) {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0
    data[i] = seed / 2147483648
  }
  return buffer
}

function layer(ctx, bus, buffer, frequency) {
  const source = ctx.createBufferSource(), tone = ctx.createBiquadFilter(), level = ctx.createGain()
  source.buffer = buffer
  source.loop = true
  tone.frequency.value = frequency
  level.gain.value = 0
  source.connect(tone).connect(level).connect(bus)
  source.start(0, frequency % 3)
  return level.gain
}

export function ambientMixer(ctx,{audioMixer,soundPath,surfaceEffect,keys,channel,patches,ambience,samples}) {
  const noise = whiteNoise(ctx)
  const output = ctx.createDynamicsCompressor()
  output.connect(ctx.destination)
  const {master,buses}=audioMixer(ctx,output,keys)
  master.gain.value=0
  const surf = layer(ctx, buses.surfVolume, noise, ambience.surfVolume[0])
  const rain = layer(ctx, buses.rainVolume, noise, ambience.rainVolume[0])
  const wind = layer(ctx, buses.windVolume, noise, ambience.windVolume[0])
  const falls = layer(ctx, buses.fallsVolume, noise, ambience.fallsVolume[0])
  let voices = 0
  let masterLevel = 0
  const levels= {}
  let audition
  const sampleLevel=(key,settings)=>
    clamp(settings.volume)*(key==='volume'?1:clamp(settings[key]))

  function update(volume,settings) {
    const now=ctx.currentTime
    if(audition){
      if(volume>0||now>=audition.until){
        audition.bus.disconnect()
        audition=undefined
      }else if(settings){
        const value=sampleLevel(audition.key,settings)
        if(value!==audition.bus.gain.value)audition.bus.gain.value=value
      }
    }
    if(!(volume>0)){
      if(masterLevel>0){
        master.gain.cancelScheduledValues(now)
        master.gain.setValueAtTime(0,now)
        masterLevel=0
      }
      return
    }
    if(masterLevel!==volume){
      masterLevel=clamp(volume)
      master.gain.setTargetAtTime(masterLevel,now,.04)
    }
    for(const key of keys){
      const gain=buses[key].gain, value=clamp(settings?.[key])
      if(levels[key]===value)continue
      if(value===0||levels[key]===undefined)gain.setValueAtTime(value,now)
      else gain.setTargetAtTime(value,now,.018)
      levels[key]=value
    }
  }

  function play(name, distance = 0, lateral = 0, preview, delaySeconds=0) {
    const { gain, pan, pitch, cutoff } = soundPath(distance, lateral, 0, 27)
    if (gain < .001 || (!preview && (!masterLevel || !levels[channel(name)] || voices > 22 || ctx.state !== 'running'))) return
    const notes= name === 'sand' || name === 'wet' || name === 'wood'
      ? [['noise', surfaceEffect(name).pitch, 155, .16, .21]]
      : patches[name] ?? patches.gather
    for (const [wave, start, end, duration, volume, delay = 0] of notes) {
      const t = ctx.currentTime + delay + delaySeconds
      const filter = ctx.createBiquadFilter(), level = ctx.createGain(), stereo = ctx.createStereoPanner()
      stereo.pan.value = pan
      filter.frequency.value = cutoff
      let source
      let param
      if (wave === 'noise') {
        source = ctx.createBufferSource()
        source.buffer = noise
        filter.type = 'bandpass'
        param = filter.frequency
      } else {
        source = ctx.createOscillator()
        source.type = wave
        param = source.frequency
      }
      param.setValueAtTime(start * pitch, t).exponentialRampToValueAtTime(end * pitch, t + duration)
      level.gain.setValueAtTime(0, t).linearRampToValueAtTime(volume * gain, t + .012)
        .exponentialRampToValueAtTime(.00001, t + duration)
      source.connect(filter).connect(level).connect(stereo).connect(preview ?? buses[channel(name)])
      if(!preview)voices++
      source.onended = () => {
        source.disconnect()
        filter.disconnect()
        level.disconnect()
        stereo.disconnect()
        if(!preview)voices--
      }
      source.start(t)
      source.stop(t + duration)
    }
  }

  // Auditions bypass the paused gameplay bus, never its individual user gains.
  // The graph is scheduled immediately even if the click is still resuming Web Audio.
  function preview(key,settings){
    update(0)
    audition?.bus.disconnect()
    audition=undefined
    if(key!=='volume'&&!keys.includes(key))return
    const control=key
    const gain=sampleLevel(control,settings)
    if(!gain)return
    const bus=ctx.createGain()
    audition={bus,key:control,until:ctx.currentTime+1.3}
    bus.gain.value=gain
    bus.connect(output)
    if(Object.hasOwn(ambience,key)){
      const [hz,level]=ambience[key]
      const source=ctx.createBufferSource(), tone=ctx.createBiquadFilter(), env=ctx.createGain()
      source.buffer=noise
      tone.frequency.value=hz
      const t=ctx.currentTime
      const swell=key==='surfVolume'||key==='windVolume'
      env.gain.setValueAtTime(0,t).linearRampToValueAtTime(level,t+(swell ? .54 : .09))
        .linearRampToValueAtTime(level*(swell ? .55 : 1),t+.83).linearRampToValueAtTime(0,t+1.24)
      source.connect(tone).connect(env).connect(bus)
      source.onended=()=>{source.disconnect();tone.disconnect();env.disconnect()}
      source.start(t,hz%3)
      source.stop(t+1.25)
    }else{
      const sample=samples[key]
      play(sample,0,0,bus)
      if(key==='stepsVolume') play(sample,0,0,bus,.38)
      if(key==='fireVolume')for(const delay of [.12,.42,.71,.76])play(sample,0,0,bus,delay)
    }
  }

  return { ctx, update, preview, surf, rain, wind, falls, play }
}

export function mixPanel(panel,{mix,channels,audioMixer,soundtrack,parent="road",inputs=["motor","rivals"]}){
 const levels=mix.values
 let buses
 const toggle=document.getElementById('musicOn')
 toggle.checked=levels.musicOn
 const gain=id=>id==='music'&&!levels.musicOn?0:levels[id]/100
 function update(id){
  if(buses)buses[id].gain.setTargetAtTime(gain(id),buses[id].context.currentTime,.015)
  mix.save()
 }
 toggle.onchange=()=>{levels.musicOn=toggle.checked;update('music')}
 for(const [id,title] of Object.entries(channels)){
  const label=document.createElement('label')
  label.textContent=title
  label.insertAdjacentHTML('beforeend','<input type="range" min="0" max="100"><span></span>')
  const slider=label.querySelector('input')
  slider.value=levels[id]
  const show=()=>label.lastChild.textContent=slider.value+' %'
  show()
  slider.oninput=()=>{
   levels[id]=slider.valueAsNumber
   show()
   update(id)
  }
  panel.append(label)
 }
 return (ac,output)=>{
  const mix=audioMixer(ac,output,[parent,...Object.keys(channels)],Object.fromEntries(inputs.map(id=>[id,parent])))
  buses=mix.buses
  const {master}=mix,road=buses[parent]
  road.gain.value=0
  for(const id in channels)buses[id].gain.value=gain(id)
  const music=soundtrack(ac,buses.music)
  return {...buses,master,musicUpdate:music}
 }
}

export function createDuelCues(play) {
  let overtimeAt = null, nextBeat = 0
  return (state, audible, now) => {
    if (state?.phase !== 'live') {
      overtimeAt = null
      nextBeat = 0
      return
    }
    overtimeAt ??= now + 45000
    if (now >= overtimeAt) {
      overtimeAt = Infinity
      if (audible) play('overtime')
    }
    const hp = state.players.find(p => p.id === state.you)?.hp
    if (!audible || !(hp > 0 && hp <= 30)) {
      nextBeat = 0
      return
    }
    if (now >= nextBeat) {
      const stress = 1 - hp/30
      play('heartbeat', stress)
      nextBeat = now + 860 - 210*stress
    }
  }
}

// The server sends actual damage including shield loss, capped at remaining HP.
export function createDamageLog(){
  let dealt=0,received=0,killer=null
  function hit({by,target,damage,killed},you){
    if(by===you)dealt+=damage
    if(target===you){
      received+=damage
      if(killed)killer=by
    }
  }
  function report({players,you,phase,mode,round}){
    const me=players.find(p=>p.id===you)
    const ended=phase==='break'||phase==='finished'
    if(!ended&&!(phase==='live'&&me.hp===0))return null
    const rivals=players.filter(p=>p.id!==you&&(mode!=='2v2'||p.team!==me.team))
    // A resumed connection may have missed hit events while offline.
    return {dealt:me.dealt??dealt,received:me.received??received,round,
      killer:rivals.find(p=>p.id===(me.killer??killer))?.name,
      survivors:ended?rivals.filter(p=>p.hp>0).map(({name,hp,shield})=>({name,hp,shield})):[]}
  }
  return {hit,report}
}

export function createRecap(hud,showReplay=()=>{}){
  const card=document.createElement('section')
  card.id='death-recap'
  card.setAttribute('aria-label','Rundenstatistik')
  card.hidden=true
  card.innerHTML=`
    <div class="summary-label"></div>
    <div class="summary-damage">
      <div><b></b>Schaden verteilt</div>
      <div><b></b>Schaden erlitten</div>
    </div>
    <div class="summary-rivals"></div>`
  hud.append(card)
  const [outgoing,incoming]=card.querySelectorAll('b')
  const label=card.firstElementChild,rivals=card.lastElementChild
  let log=createDamageLog(),previous=null
  function reset(){
    log=createDamageLog()
    previous=null
    card.hidden=true
    showReplay(null)
  }
  function update(state){
    if(state.phase==='lobby')return reset()
    if(state.phase==='countdown'||state.phase==='live'){
      if(previous?.round!==state.round||previous?.phase==='finished'){
        log=createDamageLog()
        showReplay(null)
      }
    }
    const last=previous
    previous=state
    // Keep the previous round visible during the next countdown.
    if(state.phase==='countdown'){
      if(last?.phase==='finished'||last?.phase==='lobby')card.hidden=true
      return
    }
    const report=log.report(state)
    card.hidden=!report
    if(!report)return
    label.textContent=report.killer?'Eliminiert von '+report.killer:'Runde '+report.round
    outgoing.textContent=report.dealt
    incoming.textContent=report.received
    rivals.replaceChildren(...report.survivors.map(p=>{
      const row=document.createElement('div')
      const name=document.createElement('span'),health=document.createElement('b'),shield=document.createElement('b')
      name.textContent=p.name
      health.textContent=p.hp+' HP'
      shield.textContent=(p.shield??0)+' Schild'
      row.append(name,health,shield)
      return row
    }))
  }
  return {update,reset,hit:(data,you)=>log.hit(data,you)}
}

// Consume Kern contact events or derive footsteps from distance travelled.
export function createEffects({materialReaction,play,emit,ambience,range=27,stride=1.45}){
  if(!(Number.isFinite(range)&&range>0&&Number.isFinite(stride)&&stride>0))throw Error('Invalid acoustic distances')
  let origin=[0,0,0],heading=0,travel=0,climate
  function vector(v){
    if(!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite))throw Error('Invalid position')
    return [...v]
  }
  function listener({position,yaw=0}){
    if(!Number.isFinite(yaw))throw Error('Invalid heading')
    origin=vector(position)
    heading=yaw
  }
  function event({type,material,strength=1,position=origin}){
    if(!Number.isFinite(strength))throw Error('Invalid strength')
    const point=vector(position)
    const [x,y,z]=point.map((n,i)=>n-origin[i])
    const distance=Math.hypot(x,y,z)
    const {audio,vfx}=materialReaction(material,type,strength)
    if(distance<range&&audio.gain>0)play?.({...audio,position:point,
      gain:audio.gain*(1-distance/range)**2,
      pan:Math.min(1,Math.max(-1,(x*Math.cos(heading)-z*Math.sin(heading))/Math.max(1,distance)))})
    if(vfx.count>0)emit?.({...vfx,position:point})
  }
  function update({speed=0,dt,material,weather,grounded=true}){
    if(!Number.isFinite(dt)||dt<0||!Number.isFinite(speed))throw Error('Invalid movement')
    if(weather!==undefined&&weather!==climate){
      climate=weather
      ambience?.({weather,rain:weather==='rain'?1:0,wind:weather==='sun'?.45:1})
    }
    travel=grounded?travel+Math.abs(speed)*dt:0
    if(travel>=stride){
      travel%=stride
      event({type:'step',material})
    }
  }
  return {event,listener,update,reset(){travel=0;climate=undefined}}
}
