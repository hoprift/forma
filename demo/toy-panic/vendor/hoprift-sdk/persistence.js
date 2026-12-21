export function modePlatform(sdk,{modes,settingRules,defaults,key,defaultMode,modeOf,validState,restore,report,sync,version=1,migrate}) {
  const prefs = sdk.supports('settings') && sdk.settings
    ? sdk.settings.create(settingRules) : undefined
  const settings= { ...defaults, ...prefs?.values }
  const slots = new Map(modes.map(mode=>[mode, sdk.supports('saves') && sdk.saveSlot?.({
    key: key(mode), version, migrate, defaults: null,
    validate: (value)=>validState(value)&&modeOf(value)===mode,
  })]))
  let status = ''
  let cloudSynced = false
  let revision = 0
  let closed = false
  const unsubscribe=sdk.cloud?.subscribe(state=>{
    if(closed||!revision||!sdk.supports('cloud'))return
    if(status==='Cloud confirmation pending'&&state==='synced'){
      cloudSynced=true
      status='Cloud synced'
    }
  })
  return {
    settings,
    player: sdk.supports('player') ? sdk.player : undefined,
    get status() { return status },
    get cloudSynced() { return cloudSynced },
    configure(next) {
      Object.assign(settings, next)
      if (!prefs) return false
      try {
        Object.assign(prefs.values, settings)
        return prefs.save()
      } catch { return false }
    },
    screen(view) {
      if (closed) return
      if (view === 'menu') report(sdk, 'menu')
      else if (view === 'loading') report(sdk, 'load')
      else if (view === 'playing') report(sdk, 'start')
      else if (view === 'dead' || view === 'won') report(sdk, 'end')
      else if (sdk.lifecycle.phase === 'playing') report(sdk, 'pause')
    },
    restart() { if (!closed) report(sdk, 'restart') },
    load(mode=defaultMode) {
      const slot=slots.get(mode)
      if (!slot) {
        status = 'Storage unavailable'
        return null
      }
      try {
        const saved = slot.read()
        if(saved)restore?.(saved)
        status = ''
        return saved
      } catch {
        status = 'Save is damaged or unreadable'
        return null
      }
    },
    save(state) {
      const slot=slots.get(modeOf(state))
      cloudSynced = false
      const current = ++revision
      if (!slot || closed) {
        status = 'Storage unavailable'
        return false
      }
      try {
        slot.write(state)
        status = sdk.supports('cloud') ? 'Cloud confirmation pending' : 'Saved locally'
        if (sdk.supports('cloud')) void sync(sdk).then(ok => {
          if (closed || current !== revision) return
          cloudSynced = ok
          if (ok) status = 'Cloud synced'
        })
        return true
      } catch {
        status = 'Save failed'
        return false
      }
    },
    close() {
      if (closed) return
      closed = true
      unsubscribe?.()
      report(sdk, 'end')
      void sync(sdk)
    },
  }
}

export function lapHistory(runtime,prefix,store=()=>localStorage){
  // Times are relative to the lap, distances relative to its start line.
  // Store centimetres and milliradians to keep a full lap small.
  const fields=['x','yaw','lift','tilt','airRoll','pitch','bodyRoll','steer']
  const limit=12000

  const key=(course,action)=>prefix+(action?'action-':'classic-')+course

  function loadGhost(course,action,length,best){
   try{
    const lap=JSON.parse(store().getItem(key(course,action)))
    if(!lap||!Number.isFinite(lap.length)||Math.abs(lap.length-length)>.01||!Number.isFinite(lap.time)||lap.time<=0||
     (!action&&lap.time!==best)||typeof lap.type!=='string')return
    const {frames}=lap
    if(!Array.isArray(frames)||frames.length<2||frames.length>limit||
     frames[0][0]!==0||frames.at(-1)[0]!==Math.round(lap.time*1000))return
    if(frames.every((f,i)=>Array.isArray(f)&&f.length===fields.length+2&&
     f.every(Number.isSafeInteger)&&(!i||f[0]>frames[i-1][0])))return lap
   }catch{}
  }

  function saveGhost(course,action,lap){
   if(!lap)return
   try{store().setItem(key(course,action),JSON.stringify(lap))}catch{}
  }

  function ghostStep(row){
      if(!runtime().raceStage(8,row))throw Error('Ungültige Ghost-Daten')
  }
  function lapRecorder(driver,length){
      const frames=[],start=driver.lapTimes.length*length,row=new Float64Array(24)
      function sample(mode,time,d){
          if(frames.length>=limit)return
          row.set([mode,0,frames.at(-1)?.[0]??0,0,time,d])
          fields.forEach((key,i)=>row[6+i]=driver[key]??0)
          ghostStep(row)
          if(row[1]===2)frames.pop()
          if(row[1])frames.push(Array.from(row.subarray(4,14)))
      }
      sample(0,0,0)
      return {
          update(){sample(1,driver.time-driver.lastLap,driver.distance-start)},
          finish(time){
              if(frames.length>=limit)return
              sample(2,time,length)
              if(frames.length>=2)return {type:driver.type,length,time,frames}
          }
      }
  }
  const playback=new Float64Array(24)
  function ghostPose(lap,time){
      if(time<0||time>lap.time)return
      const frames=lap.frames,ms=time*1000
      let low=0,high=frames.length-1
      while(high-low>1){
          const mid=(low+high)>>1
          if(frames[mid][0]<=ms)low=mid
          else high=mid
      }
      playback.set([3,time])
      playback.set(frames[low],4);playback.set(frames[high],14)
      ghostStep(playback)
      const pose={distance:playback[5],landing:0,time}
      fields.forEach((key,i)=>pose[key]=playback[6+i])
      return pose
  }
  function betterLap(time,previous){
      const p=new Float64Array(24)
      p.set([4,0,time,previous??0]);ghostStep(p)
      return !!p[1]
  }
  return { loadGhost, saveGhost, lapRecorder, ghostPose, betterLap }
}

// Store one atomic envelope. The SDK's cloud adapter queues changed slots only.
// A room uses a separate key per authoritative stream and player.
export function componentStore({storage,key,version,migrate,validate=()=>true,sync,resolve,onError}){
  if(!key||!Number.isSafeInteger(version)||version<1)throw Error('Invalid save schema')
  let previous=storage.getItem(key),pending=false
  function check(value){
    if(!value||typeof value!=='object'||Array.isArray(value)||!validate(value))throw Error('Invalid component state')
    return value
  }
  function parse(raw){
    if(raw==null)return null
    const saved=JSON.parse(raw)
    if(!Number.isSafeInteger(saved.version)||saved.version<1||saved.version>version)throw Error('Unsupported save version')
    if(saved.version<version&&!migrate)throw Error('Missing migration')
    let value=saved.state
    for(let i=saved.version;i<version;i++)value=migrate(value,i)
    return check(value)
  }
  function read(){
    const next=storage.getItem(key)
    const result=parse(next)
    previous=next
    return result
  }
  function write(state){
    const current=storage.getItem(key)
    let next=check(state)
    if(current!==previous){
      if(!resolve)throw Error('Component save conflict')
      next=check(resolve(next,parse(current),parse(previous)))
    }
    const raw=JSON.stringify({version,state:next})
    if(raw===current){previous=current;return false}
    parse(raw)
    storage.setItem(key,raw)
    previous=raw
    pending=true
    return true
  }
  async function flush(){
    if(!pending)return true
    const sent=previous
    const ok=await (sync?sync():storage.flush?.())
    if(ok===false)return false
    if(sent===previous)pending=false
    return true
  }
  function bind(source,{delay=250}={}){
    let timer
    function commit(){
      if(timer===undefined)return
      clearTimeout(timer)
      timer=undefined
      try{
        write(source.save())
        void flush().catch(error=>onError?onError(error):console.error(error))
      }catch(error){if(onError)onError(error);else throw error}
    }
    const stop=source.subscribe(()=>{timer??=setTimeout(commit,delay)})
    return ()=>{stop();commit()}
  }
  return {read,write,flush,bind}
}
