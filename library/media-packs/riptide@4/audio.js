import {renderContact,contactRate} from './contact-sounds.js'
import {renderFeedback,feedbackRate} from './feedback-sounds.js'
import {renderHandling,reloadBeats} from './handling-sounds.js'
import {renderCue,rate} from './weapon-sounds.js'
const shotUrls = {
  0: new URL('./sounds/deagle.wav', import.meta.url),
  1: new URL('./sounds/ak-47.wav', import.meta.url),
  2: new URL('./sounds/scar.wav', import.meta.url),
  3: new URL('./sounds/sniper.wav', import.meta.url),
  4: new URL('./sounds/pump-v5.wav', import.meta.url),
  7: new URL('./sounds/mk14.wav', import.meta.url)
}
export function relativeSound(source,listener){
  const dx=source.x-listener.x,dz=source.z-listener.z
  const distance=Math.hypot(dx,source.y-listener.y,dz)
  const pan=(dx*Math.cos(listener.yaw)-dz*Math.sin(listener.yaw))/Math.max(.5,Math.hypot(dx,dz))
  return {distance,pan}
}

// Indexed by the shared weapon ID. Shot = body, color, tail, power, bass, decay, snap.
// Remote = crack frequency and return length.
const firearms = [
  {shot:[146,3050,.56,1,64,.175,1620], remote:[1450,.38]},
  {shot:[174,1720,.31,.82,86,.09,2350], remote:[2020,.23]},
  {shot:[220,2550,.36,.86,77,.118,3080], remote:[2480,.25]},
  {shot:[118,3800,.76,.94,51,.27,1120], remote:[1830,.55]},
  {shot:[104,1380,.53,1,56,.21,830], remote:[1130,.42]},
  null, // Bayonet
  {shot:[248,2240,.118,.72,106,.048,3650], remote:[2740,.11]},
  {shot:[132,3310,.49,.95,59,.165,1870], remote:[1680,.39]},
  {shot:[213,3690,.21,.79,97,.081,2780], remote:[3090,.17]},
  {shot:[186,2930,.175,.81,88,.067,3270], remote:[2320,.14]}
]

// The dry signal carries positional cues. Only world sounds feed the room reflections.
export function createAudio() {
  let ctx, master, mix, effects, noise, muted = false, foot = 1, distantFoot = 1
  const lastContact = [-1, -1]
  const cues=new Map()
  const contacts=new Map()
  function contact(event,surface,bus,gain,pan=0){
    if(!(gain>0))return
    const key=event+surface
    if(!contacts.has(key))contacts.set(key,monoBuffer(renderContact(event,surface),contactRate))
    const source=ctx.createBufferSource(),amp=ctx.createGain(),panner=ctx.createStereoPanner()
    source.buffer=contacts.get(key)
    if(source.playbackRate && event!=='shieldBreak')source.playbackRate.value=.945+.11*Math.random()
    amp.gain.value=gain
    panner.pan.value=Math.max(-1,Math.min(1,pan))
    source.connect(amp)
    amp.connect(panner)
    panner.connect(bus)
    source.start(ctx.currentTime)
  }
  let handling, hits, kill
  function monoBuffer(samples,sampleRate=rate){
    const buffer=ctx.createBuffer(1,samples.length,sampleRate)
    buffer.getChannelData(0).set(samples)
    return buffer
  }
  function playBuffer(buffer,bus,at){
    const source=ctx.createBufferSource()
    source.buffer=buffer
    source.connect(bus)
    source.start(at)
  }
  const shots = {}
  const kills = {}
  const announcements = Object.create(null)
  let nextPump = 0
  async function loadSample(bank, index, url) {
    try {
      const response = await fetch(url)
      if (response.ok) bank[index] = await ctx.decodeAudioData(await response.arrayBuffer())
    } catch {
      // Synthesized sounds remain available while loading or if decoding fails.
    }
  }
  function playCue(index,event,ammo,bus,now){
    const right=index===12&&event==='shot'&&ammo===0
    const key=index+':'+event+':'+right
    if(!cues.has(key)){
      const channels=renderCue(index-10,event,right)
      const buffer=ctx.createBuffer(2,channels[0].length,rate)
      channels.forEach((samples,i)=>buffer.getChannelData(i).set(samples))
      cues.set(key,buffer)
    }
    const source=ctx.createBufferSource()
    source.buffer=cues.get(key)
    source.connect(bus)
    source.start(now)
  }
  let lastShot = -10, reloadBus
  let room, bed, active, indoor
  let lastUI=-1,lastHit=-1,lastDamage=-1,hitRun=0
  const channels={}
  let levels={}, music, loop
  function volumes(config){
    levels=config
    for(const [key,node] of Object.entries(channels))
      node.gain.setTargetAtTime(config[key]??1,ctx.currentTime,.018)
  }
  function lobbyMusic(on){
    if(!ctx||on===Boolean(music))return
    if(!on){
      music.fade.gain.setTargetAtTime(0,ctx.currentTime,.055)
      music.source.stop(ctx.currentTime+.35)
      music=null
      return
    }
    if(!loop){
      // An original four-bar loop of soft plucks over a sustained low note.
      const rate=24000
      loop=ctx.createBuffer(1,12*rate,rate)
      const data=loop.getChannelData(0)
      const chords=[[38,57,60,65,69],[34,53,57,62,65],[41,57,60,64,67],[36,55,59,62,64]]
      chords.forEach((notes,bar)=>{
        ;[0,1,3,2,4,2].forEach((voice,i)=>{
          const start=(bar*3+[0,.375,.75,1.5,1.875,2.625][i])*rate
          const freq=440*2**((notes[voice]-69)/12)
          for(let j=0;j<rate*3;j++){
            const t=j/rate,phase=t*freq*2*Math.PI
            const gain=Math.min(1,t/.016,(3-t)*6)*(voice?.095:.15)*Math.exp(-t*(voice?2.8:.94))
            data[(start+j)%data.length]+=gain*(Math.sin(phase)+.23*Math.sin(phase*2.002))
          }
        })
      })
    }
    const source=ctx.createBufferSource(),fade=ctx.createGain()
    source.buffer=loop
    source.loop=true
    fade.gain.value=0
    fade.gain.setTargetAtTime(1,ctx.currentTime,.15)
    source.connect(fade).connect(channels.volMusic)
    source.start()
    music={source,fade}
  }

  function unlock() {
    if (!ctx) {
      const Audio = window.AudioContext || window.webkitAudioContext
      if (!Audio) return
      ctx = new Audio({ latencyHint: 'interactive' })
      if (ctx.decodeAudioData) {
        for (const [index,url] of Object.entries(shotUrls)) loadSample(shots,index,url)
        loadSample(announcements,'noScope',new URL('./sounds/noScope.wav',import.meta.url))
        loadSample(announcements,'lastBullet',new URL('./sounds/lastBullet.wav',import.meta.url))
        loadSample(announcements,'clutch',new URL('./sounds/clutch.wav',import.meta.url))
        loadSample(announcements,'doubleKill',new URL('./sounds/doubleKill.wav',import.meta.url))
        loadSample(kills,'normal',new URL('./sounds/kill.wav',import.meta.url))
        loadSample(kills,'head',new URL('./sounds/headshot.wav',import.meta.url))
      }
      const {draw,reload}=renderHandling()
      handling={draw:monoBuffer(draw),reload:reload.map(samples=>monoBuffer(samples))}
      const feedback=renderFeedback()
      hits=feedback.hits.map(samples=>monoBuffer(samples,feedbackRate))
      kill=monoBuffer(feedback.kill,feedbackRate)
      master = ctx.createGain()
      master.gain.value = muted ? 0 : 0.79
      master.connect(ctx.destination)
      mix = ctx.createDynamicsCompressor()
      mix.threshold.value = -13
      mix.knee.value = 8
      mix.ratio.value = 6
      mix.attack.value = 0.002
      mix.release.value = 0.12
      mix.connect(master)
      effects = ctx.createGain()
      effects.connect(mix)
      for(const key of ['volMusic','volFeedback','volWorld','volSelf','volOpponent','volShots']){
        const node=channels[key]=ctx.createGain()
        node.gain.value=levels[key]??1
        node.connect(['volMusic','volFeedback','volWorld'].includes(key)?mix:effects)
      }
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
      const samples = noise.getChannelData(0)
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  }

  function mute(value) {
    muted = Boolean(value)
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.79, ctx.currentTime, 0.012)
  }

  function createRoom() {
    // Two unequal, damped returns avoid repeating a single hard slap.
    const send = ctx.createGain()
    send.gain.value = 0
    effects.connect(send)
    for (const [seconds,pan] of [[.031,-.74],[.047,.79]]) {
      const delay = ctx.createDelay(.1)
      delay.delayTime.value = seconds
      const damp = ctx.createBiquadFilter()
      damp.frequency.value = 3100
      damp.Q.value = -4
      const feedback = ctx.createGain()
      feedback.gain.value = .46
      const stereo = ctx.createStereoPanner()
      stereo.pan.value = pan
      send.connect(delay).connect(damp).connect(stereo).connect(mix)
      damp.connect(feedback).connect(delay)
    }
    // Distant outdoor returns only carry shots, keeping footsteps localizable.
    const open = ctx.createGain()
    open.gain.value = 0
    channels.volShots.connect(open)
    for (const [seconds,pan] of [[.132,-.68],[.206,.62]]) {
      const delay = ctx.createDelay(.3)
      delay.delayTime.value = seconds
      const air = ctx.createBiquadFilter()
      air.type = 'bandpass'
      air.frequency.value = 720
      air.Q.value = .52
      const stereo = ctx.createStereoPanner()
      stereo.pan.value = pan
      open.connect(delay).connect(air).connect(stereo).connect(mix)
    }
    return {send,open}
  }

  function ambience(zone) {
    const polar = zone === 'arctic'
    const gain = ctx.createGain()
    gain.gain.value = 0
    gain.connect(channels.volWorld)
    const sources = []
    // Different loop speeds and swell periods keep the two sides from repeating together.
    for (const side of [-1,1]) {
      const source = ctx.createBufferSource()
      source.buffer = noise
      source.loop = true
      source.playbackRate.value = side < 0 ? .281 : .337
      const band = ctx.createBiquadFilter()
      band.type = 'bandpass'
      band.frequency.value = zone==='mountain'?1150+side*310:polar ? 330 + side*135 : 730 + side*490
      band.Q.value = polar ? 1.8 : .53
      const swell = ctx.createOscillator()
      swell.frequency.value = polar ? .095 + side*.026 : .17 + side*.032
      const depth = ctx.createGain()
      depth.gain.value = polar ? .015 : .018
      const wash = ctx.createGain()
      wash.gain.value = polar ? .028 : .022
      const stereo = ctx.createStereoPanner()
      stereo.pan.value = side*.73
      source.connect(band).connect(wash).connect(stereo).connect(gain)
      swell.connect(depth).connect(wash.gain)
      source.start(0,side < 0 ? .24 : .79)
      swell.start()
      sources.push(source,swell)
    }
    // Keep small environmental details anchored to the map when turning.
    const point = ctx.createStereoPanner()
    point.connect(gain)
    for (const hz of zone==='mountain'?[]:polar ? [73,147.2] : [52,53.35]) {
      const motor = ctx.createOscillator()
      motor.frequency.value = hz
      const level = ctx.createGain()
      level.gain.value = polar ? .0024 : .0016
      motor.connect(level).connect(point)
      motor.start()
      sources.push(motor)
    }
    return {gain,point,zone,sources,lastPan:NaN,next:ctx.currentTime+3+Math.random()*4}
  }

  function environment({zone,indoor:inside,active:playing,yaw=0,response=1}) {
    if (!ctx) return
    active = playing
    const now = ctx.currentTime
    if (bed && (!active || bed.zone !== zone)) {
      bed.gain.gain.setTargetAtTime(0,now,.034)
      for (const source of bed.sources) source.stop(now+.22)
      bed = null
      indoor = undefined
      for(const node of Object.values(room)) node.gain.setTargetAtTime(0,now,.012)
    }
    if (!active) return
    room ??= createRoom()
    bed ??= ambience(zone)
    if(!inside && now>=bed.next){
      bed.next=now+9+Math.random()*13
      play('landmark',zone)
    }
    if (indoor !== inside) {
      for(const [node,level] of [[room.send,inside?.2*response:.023],[room.open,inside?0:.092]]){
        if(indoor===undefined)node.gain.setValueAtTime(level,now)
        else node.gain.setTargetAtTime(level,now,.042)
      }
      indoor = inside
      // Keep surf and wind well below the quieter crouching footsteps.
      const outside = zone === 'arctic' ? .31 : .15
      bed.gain.gain.setTargetAtTime(indoor ? outside*.33 : outside,now,.22)
    }
    const pan = .69*Math.sin(yaw + (zone==='arctic' ? .85 : 2.8))
    if (!Number.isFinite(bed.lastPan) || Math.abs(pan-bed.lastPan)>.025) {
      bed.lastPan = pan
      bed.point.pan.setTargetAtTime(pan,now,.055)
    }
  }

  function remoteStep({distance, pan, speed, sneak = false, surface, silent,gain=1,cutoff=20000}) {
    if (silent || !Number.isFinite(distance) || !Number.isFinite(pan) || distance >= 32) return
    play('step', {distance: Math.max(0, distance), pan, speed, sneak, surface,gain,cutoff})
  }

  function round({phase,won}){
    if(phase==='countdown')lastHit=-1
    if((phase==='break'||phase==='finished')&&won)return
    play('round',{phase})
  }

  function play(name, index = 0, reloadSeconds=1, ammo=name==='reload'?0:1) {
    if (!ctx || muted || (active === false && !['purchase','ui','round','announcer'].includes(name))) return
    const now = ctx.currentTime
    if(name==='announcer'){
      const buffer=announcements[index]
      if(buffer)playBuffer(buffer,channels.volFeedback,now)
      return
    }
    // A switch can cancel an in-progress animation. Fade its queued cues as well.
    if (reloadBus && (name === 'reload' || name === 'switch')) {
      reloadBus.gain.setTargetAtTime(0, now, .006)
      reloadBus = null
    }
    if (name === 'reload') {
      reloadBus = ctx.createGain()
      reloadBus.connect(channels.volSelf)
    }
    let bus = name === 'reload' ? reloadBus : name === 'shot'||name==='remoteShot' ? channels.volShots :
      ['kill','hit','damage','purchase','ui','round','heartbeat','overtime'].includes(name) ? channels.volFeedback : channels.volSelf
    if(name==='switch')return playBuffer(handling.draw,bus,now)
    if(name==='reload'){
      reloadBeats[index]?.forEach((beat,i)=>{
        if(i===2&&ammo>0&&index!==11&&index!==12)return
        // The closing sample includes 22 ms of travel before the latch hits.
        const delay=beat*reloadSeconds-(i===2?.022:0)
        playBuffer(handling.reload[i],bus,now+Math.max(0,delay))
      })
      return
    }
    if(name==='shot'&&index>=10){
      playCue(index,name,ammo,bus,now)
      return
    }
    const human = 0.96 + Math.random() * 0.08

    function voice(source, end, delay, duration, level, pan, attack) {
      const at = now + delay
      const amp = ctx.createGain()
      amp.gain.setValueAtTime(0, at)
      amp.gain.linearRampToValueAtTime(level, at + attack)
      amp.gain.exponentialRampToValueAtTime(level * .18, at + attack + (duration - attack) * .32)
      amp.gain.exponentialRampToValueAtTime(0.0001, at + duration)
      end.connect(amp)
      if (pan) {
        const stereo = ctx.createStereoPanner()
        stereo.pan.value = pan
        amp.connect(stereo).connect(bus)
      } else amp.connect(bus)
      if(source.buffer) source.start(at, Math.random() * Math.min(.65,1-duration))
      else source.start(at)
      source.stop(at + duration)
    }

    function tone(delay, hz, to, duration, level, shape = 'sine', pan = 0, attack = 0.002) {
      const osc = ctx.createOscillator()
      osc.type = shape
      osc.frequency.setValueAtTime(hz, now + delay)
      osc.frequency.exponentialRampToValueAtTime(to, now + delay + duration * 0.35)
      voice(osc, osc, delay, duration, level, pan, attack)
    }

    function rush(delay, hz, to, duration, level, pan = 0, attack = 0.001) {
      const src = ctx.createBufferSource()
      src.buffer = noise
      const filter = ctx.createBiquadFilter()
      filter.type = 'bandpass'
      filter.Q.value = 0.85
      filter.frequency.setValueAtTime(hz, now + delay)
      filter.frequency.exponentialRampToValueAtTime(to, now + delay + duration * 0.65)
      src.connect(filter)
      voice(src, filter, delay, duration, level, pan, attack)
    }

    // Short, slightly detuned double strike, with a much softer high partial.
    function pluck(at,hz,length,gain,pan=0){
      tone(at,hz*1.012,hz,length,gain,'sine',pan,.003)
      tone(at+.004,hz*2.013,hz*2,length*.48,gain*.31,'sine',-pan)
      tone(at+.032,hz*.997,hz*.997,length,gain*.23,'sine',-pan,.009)
    }
    switch (name) {
      case 'landmark':
        bus=bed.point
        if(index==='mountain'){
          // Small suspended bells in the temple garden.
          pluck(0,1174.66,1.8,.013)
          pluck(.18+Math.random()*.32,880,2.1,.009)
        }else if(index==='arctic'){
          rush(0,165,440,.95,.026,0,.32)
          rush(.33,410,95,.95,.042,0,.23)
        }else{
          rush(0,390,2100,.92,.061,0,.36)
          rush(.48,1800,410,.98,.054,0,.29)
        }
        break
      case 'ui':
        if(now-lastUI<.065)return
        lastUI=now
        rush(0,3600*human,880,.036,.105)
        tone(.002,480*human,170,.061,.084,'triangle')
        tone(.012,1175*human,1175,.072,.022)
        break
      case 'heartbeat': {
        const level = .043 + .032*index
        tone(0, 94, 51, .20, level, 'sine', 0, .018)
        tone(.155, 112, 64, .15, level*.63, 'sine', 0, .013)
        rush(0, 310, 145, .44, level*.32, 0, .085)
        break
      }
      case 'overtime':
        pluck(0, 440, .38, .083)
        pluck(.18, 659.25, .6, .076)
        tone(.18, 165, 110, .55, .058, 'sine', 0, .04)
        break
      case 'round': {
        const {phase}=index
        if(phase==='countdown'){
          rush(0,380,1700,.36,.15,0,.072)
          pluck(.048,440,.31,.095,-.17)
          pluck(.141,587.33,.36,.085,.17)
        }else if(phase==='live'){
          tone(0,224,69,.19,.19,'triangle')
          rush(0,3900,620,.13,.22)
          pluck(.005,880,.24,.135)
        }else if(phase==='break'||phase==='finished'){
          const end=phase==='finished'
          const t=.12
          const notes=[329.63,293.66,220,196,146.83]
          rush(t,1380,175,.68,.18,0,.14)
          tone(t+.07,110,73.42,end?1.82:.86,.175,'sine',0,.05)
          for(let i=0;i<(end?5:2);i++)
            pluck(t+i*.123,notes[i],end?1.21:.57,.129-i*.012,i%2?.28:-.28)
        }
        break
      }
      case 'slash':
        tone(.082, 236, 82, .122, .16, 'sine', -.08, .016)
        tone(.113, 1720, 1190, .19, .041, 'sine', -.2)
        rush(.025,360,2600,.18,.39,.2,.04)
        rush(.095,2400,270,.21,.25,-.28,.018)
        rush(.315,560,245,.13,.115,.12,.021)
        break
      case 'purchase': {
        // A quick folded-paper shuffle, a padded snap and a short bright accent.
        rush(0, 1100, 5200, .084, .32, -.18, .012)
        rush(.026, 4900 * human, 1400, .065, .31, .12)
        rush(.051, 2900, 670, .076, .38, .06)
        tone(.061, 275 * human, 91, .095, .34, 'triangle')
        rush(.062, 6800, 2700, .033, .25)
        tone(.064, 1050 * human, 1070 * human, .07, .073)
        tone(.095, 1580 * human, 1590 * human, .13, .052)
        break
      }
      case 'shieldBreak':
        return contact(name,'',channels.volFeedback,.83)
      case 'impact':
        return contact(name,index.surface,channels.volShots,index.gain*.63,index.pan)
      case 'remoteShot': {
        // A single directional crack and a damped return, independent of local burst timing.
        const {weapon,distance,pan}=index
        if(!Number.isFinite(distance)||distance<0||!Number.isFinite(pan))return
        const side=Math.max(-.92,Math.min(.92,pan))
        const gain=.57*(index.gain??1)/Math.hypot(1,distance/14)
        const [hz,length]=firearms[weapon]?.remote??[[2660,.17],[1520,.55],[970,.65]][weapon-10]
        const air=1/(1+.023*distance)
        rush(0,Math.min(index.cutoff??20000,hz*human*air),410,.09,gain*.94,side)
        tone(.004,hz*.18,94,length*.35,gain*.33,'triangle',side)
        rush(.009,680,152,length,gain*.95,side)
        rush(.068,840,250,length,gain*.32,side*.56)
        break
      }
      case 'shot': {
        const burst = now - lastShot < .18
        lastShot = now
        if (shots[index]) {
          const source = ctx.createBufferSource()
          source.buffer = shots[index]
          source.connect(bus)
          if (index === 4) {
            // Three one-second takes, each including the slide action.
            source.start(now, nextPump, 1)
            nextPump = (nextPump + 1) % 3
          } else {
            source.start(now)
          }
          break
        }
        const [body,color,tail,power,bass,decay,snap] = firearms[index].shot
        const gain = power * (burst ? .79 : 1)
        // Ammo is sampled after the shot, so switching away preserves the firing hand.
        const hand = index===8 ? (ammo%2 ? .38 : -.38) : 0
        tone(.004,bass*1.65,bass,decay,.29*gain,'sine',0,.006)
        tone(.012,bass*2.15,bass*1.92,decay*.78,.14*gain,'triangle',0,.009)
        rush(.026,snap*human,snap*.52,.056,.38*gain,hand||.12)
        // A short pitch ramp gives the transient weight even on small speakers.
        tone(0, body * 3 * human, body * .68, .067, .41 * gain, 'triangle', hand)
        tone(.009, body * .64, body * .29, tail * .74, .53 * gain)
        rush(0, color * human, 610, .081, gain * (burst ? .52 : .82), hand)
        rush(.005, 830 * human, 115, tail * .81, gain * 1.3)
        if (index === 0) {
          // A broad low-mid punch followed by a short metallic clack.
          rush(.014,1220,220,.37,.82,-.18)
          tone(.024,204,76,.29,.39,'triangle')
          rush(.096,3200,830,.081,.55,.25)
          tone(.104,625,288,.096,.17,'triangle',.2)
        } else if (index === 1) {
          rush(.022, 1280 * human, 390, .104, .61, -.23)
          tone(.031, 365 * human, 130, .088, .16, 'triangle', .17)
        } else if (index === 3) {
          rush(.028,490,124,.62,.84)
          tone(.039,172,63,.37,.28,'triangle')
          tone(.012, 1750, 360, .33, .22, 'triangle')
          tone(.14, 890, 400, .45, .08, 'sine', -.4)
        } else if (index === 4) {
          // A tight fan of staggered transients, then a two-part mechanical response.
          for(let i=0;i<6;i++)
            rush(.006+i*.006,(1850+i*440)*human,420,.1+i*.014,.48,(i%2?1:-1)*(.22+i*.1))
          rush(.018,1240,210,.39,.87)
          tone(.04,156,56,.31,.36,'triangle')
          rush(.21,370,2140,.155,.48,.22,.025)
          tone(.311,510,127,.096,.23,'triangle',.22)
          rush(.381,2280,530,.126,.52,-.13)
          tone(.425,310,105,.085,.24,'triangle',-.13)
        } else if (index === 6) {
          // Short mechanical chatter leaves space for the next shot at 55 ms.
          rush(.011,1560*human,360,.037,.54*gain,-.12)
          tone(.028,740*human,285,.025,.18*gain,'triangle',.18)
          if(!burst)rush(.078,1120,320,.13,.19,-.28)
          break
        } else if (index === 7) {
          // Deep report, sharp receiver strike and a hollow outdoor tail.
          rush(.016,920,175,.31,.71)
          tone(.043,520*human,146,.115,.22,'triangle',.16)
          rush(.074,2840,940,.069,.48,.18)
          tone(.098,840,693,.21,.057,'sine',-.15)
        } else if (index === 8) {
          rush(.012,2100*human,620,.067,.5,hand)
          tone(.045,(812+hand*145)*human,350,.062,.16,'triangle',hand)
        } else if (index === 9) {
          // Dry pop followed by two distinct slide clicks.
          tone(.009,455*human,132,.081,.29,'triangle')
          rush(.038,4660,1210,.036,.51,.17)
          rush(.071,2510,640,.048,.42,.17)
        } else {
          tone(.006, 990 * human, 293, .134, .18, 'triangle')
          rush(.034, 3700, 990, .097, .29, .28)
        }
        rush(.064, color * .59, 285, tail, gain * .35, -.76)
        rush(.113, color * .4, 205, tail, gain * .31, .69)
        if (!burst) rush(.19, 630, 137, .53, .2, -.15)
        break
      }
      case 'damage': {
        // A scatter burst sends one confirmation per pellet. Keep the break cue distinct.
        if(now-lastDamage>=.055){
          lastDamage=now
          tone(0,248,62,.21,.45,'triangle')
          rush(0,1420,175,.25,.83)
          if(index.shielded||index.broken){
            tone(.008,1080,415,.15,.2)
            rush(.014,5200,1700,.12,.4)
          }
        }
        if(index.broken){
          for(let i=0;i<5;i++){
            const side=i%2?.54:-.54
            tone(.035+i*.024,2420-i*360,630-i*90,.21,.13,'sine',side)
            rush(.035+i*.024,5400,620,.18,.37,side)
          }
        }
        break
      }
      case 'hit': {
        if(now-lastHit<.055)break
        hitRun=now-lastHit<.42?Math.min(hitRun+1,3):0
        lastHit=now
        playBuffer(hits[hitRun],bus,now)
        break
      }
      case 'kill': {
        // Keep the existing brief dip in other effects on a kill.
        if(effects.gain.cancelAndHoldAtTime)effects.gain.cancelAndHoldAtTime(now)
        else effects.gain.cancelScheduledValues(now)
        effects.gain.setTargetAtTime(1-.59*(levels.volFeedback??1), now, 0.009)
        effects.gain.setTargetAtTime(1, now + 0.16, 0.081)
        playBuffer(kills[index?.head ? 'head' : 'normal'] ?? kill,bus,now)
        break
      }
      case 'step': {
        const {distance, pan, speed = 5, sneak = false} = index
        if (index.silent || !Number.isFinite(speed) || speed < .4) return
        const remote = distance !== undefined
        const side = remote ? (distantFoot *= -1) : (foot *= -1)
        const run = Math.min(1, Math.max(0, (speed - 4) / 4))
        // Alternate heel-first, flat, rolling and toe-first contacts independently.
        const lane = Number(remote)
        const kind = (lastContact[lane] + 1 + Math.floor(Math.random() * 3)) % 4
        lastContact[lane] = kind
        const vary = (min,max) => min + (max-min)*Math.random()
        const pitch = human * (1 + side * .028) * vary(.9,1.1)
        const heel = [1.16,1,.86,.75][kind]
        const scrape = [.66,.85,1.17,1.28][kind]
        const attack = vary(.0015,.0045) / heel
        const length = vary(.82,1.19) * (1 - run*.12)
        // All layers of one contact share a direction. The nearer ear still
        // hears some of the far channel at the extreme left/right.
        const stereo = ctx.createStereoPanner()
        stereo.pan.value = remote ? Math.max(-.91, Math.min(.91, pan)) : side * .13
        stereo.connect(remote ? channels.volOpponent : channels.volSelf)
        bus = ctx.createGain()
        const weight = (sneak ? .26 : .88 + run * .34) * (.93 + .14 * Math.random())
        if (remote) {
          const falloff = (1 - (distance / 32) ** 2) / Math.hypot(1, distance / 4)
          bus.gain.value = weight * 1.65 * falloff * (index.gain??1)
          const air = ctx.createBiquadFilter()
          air.type = 'lowpass'
          air.frequency.value = Math.min(index.cutoff??20000,ctx.sampleRate * .45, 11500 / (1 + .21 * distance))
          air.Q.value = -3
          bus.connect(air).connect(stereo)
        } else {
          bus.gain.value = weight
          bus.connect(stereo)
        }
        // Heel, sole compression, then a short granular scrape at toe-off.
        const toe = [.069,.031,.083,.045][kind] * vary(.81,1.18) * (1 - run*.29)
        if (index.surface === 'snow') {
          // A cushioned heel followed by the separate fractures of the crust.
          const crust = vary(.74,1.25)
          rush(0,240*pitch,86,.18*length,.52*heel,0,attack*3)
          rush(.004,1430*crust,370,.15*length,.23,0,vary(.01,.023))
          const grains = Math.floor(vary(3,7))
          for(let i=0;i<grains;i++) {
            const hz=vary(1700,4100)*crust
            rush(.008+(i+Math.random())*(toe+.03)/grains,hz,hz*vary(.26,.55),
              vary(.026,.06),(.095+run*.036)*vary(.64,1.2),0,vary(.001,.006))
          }
          rush(toe+.023,620*pitch,2400*crust,.14*length,.12*scrape,0,.022)
          break
        }
        if (index.surface === 'metal') {
          // Slightly inharmonic panel modes underneath a crisp heel tap.
          const ring = vary(.69,1.24)
          rush(0,3350*pitch,680,.064*length,(.23+run*.065)*heel,0,attack*.5)
          rush(.005,380*pitch,92,.146*length,.49,0,attack)
          tone(.003,194*pitch,169*pitch,.23*ring,.076*heel)
          const mode = pitch * vary(.92,1.08)
          tone(.005,536*mode,530*mode,.17*ring,.036*ring)
          if (kind !== 3) tone(.008,1268*pitch,1255*pitch,.135*ring,.018*heel)
          rush(toe,1420*pitch,355,.086*length,.2*scrape)
          if (kind === 2) rush(toe+.026,2740*mode,650,.054,.084)
          break
        }
        tone(0,148*pitch,52,.108*length,.081*heel,'sine',0,attack)
        rush(0,460*pitch,91,.158*length,.57*heel,0,attack)
        rush(.004,vary(1480,2200)*pitch,550,.068*length,.135+run*.065)
        rush(toe,720*pitch,210,.117*length,.27*scrape,0,vary(.006,.016))
        if (kind !== 0) rush(toe+.012,vary(2900,4400),990,.122*length,.089*scrape,0,.012)
        break
      }
      case 'mantle':
        rush(0,990,240,.12,.27,-.28)
        rush(.045,870,175,.115,.26,.26)
        rush(.084,290,1100,.29,.135,0,.07)
        break
      case 'jump':
        rush(0, 240, 1780*human, 0.34, 0.29, 0, 0.04)
        rush(.015,1250*human,510,.095,.17,foot*.19)
        tone(0, 91*human, 158, 0.23, 0.083)
        break
      case 'land': {
        const weight=.24+.66*Math.max(0,Math.min(1,index.strength??.75))
        return contact(name,index.surface,channels.volSelf,weight,foot*.09)
      }
      case 'slide':
        rush(0, 730, 155, 0.9, 0.48, -0.28, 0.047)
        rush(0.03, 3600, 520, 0.87, 0.17, 0.37, 0.12)
        break
    }
  }

  return { unlock, play, mute, remoteStep, environment, volumes, lobbyMusic, round }
}
