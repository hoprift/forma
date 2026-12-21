// Host-approved rules describe one room. No SDK registration or server grant.
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(id)&&!(id in Object.prototype)
function integer(n,min,max){
  if(!Number.isSafeInteger(n)||n<min||n>max)throw Error('Invalid room setting')
  return n
}
export function defineMultiplayer({id,maxPlayers,minPlayers=2,mode='coop',seconds=120,points=10,
  fields={},joinInProgress=true,reconnectSeconds=15,authority='server'}){
  if(!validId(id)||!['coop','versus'].includes(mode)||authority!=='server'||typeof joinInProgress!=='boolean')throw Error('Invalid room rules')
  integer(maxPlayers,2,16)
  integer(minPlayers,1,maxPlayers)
  integer(seconds,1,3600)
  integer(points,1,1000000)
  integer(reconnectSeconds,0,120)
  const selected={}
  for(const [group,keys] of Object.entries(fields)){
    if(!['attributes','inventory','cooldowns','effects'].includes(group)||!Array.isArray(keys)||keys.length>32||
       !keys.every(validId))throw Error('Invalid replica fields')
    selected[group]=Object.freeze([...new Set(keys)])
  }
  return Object.freeze({id,maxPlayers,minPlayers,mode,seconds,points,authority,fields:Object.freeze(selected),joinInProgress,reconnectSeconds})
}

const neutral=Object.freeze({x:0,y:0,actions:0})
function input({x,y,actions=0}){
  if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>1||Math.abs(y)>1)throw Error('Bad axes')
  return Object.freeze({x,y,actions:integer(actions,0,65535)})
}

// The host checks a verified socket against its current game, room and seat.
// The callback may only return a seat id derived from the authenticated identity.
export function createGameRoom(Kern,definition,{room,authorize,simulate}){
  const rules=defineMultiplayer(definition)
  if(!validId(room))throw Error('Invalid room')
  const host=Kern.createReplicaHost(rules.id+':'+room,rules.fields)
  const seats=new Map(),scores=new Map()
  let phase='waiting',tick=0,clock=0,winner=null,latest
  function state(){
    return {room,phase,tick,winner,scores:Object.fromEntries(scores),connected:[...seats].filter(([,s])=>s.socket).map(([id])=>id)}
  }
  function allowed(socket,id){
    try{return authorize(socket,room,rules.id)===id}catch{return false}
  }
  function attach(socket){
    if(socket.readyState!==1||phase==='closed')throw Error('Unavailable room')
    const id=authorize(socket,room,rules.id)
    if(!validId(id))throw Error('Unauthorized seat')
    if(!seats.has(id)){
      if(seats.size>=rules.maxPlayers||phase==='ended'||(phase==='playing'&&!rules.joinInProgress))throw Error('Room locked')
      scores.set(id,0)
    }
    const previous=seats.get(id)
    if(previous?.socket)previous.drop(4001)
    const seat={socket,input:neutral,until:Infinity,drop,resync:true,received:0}
    seats.set(id,seat)
    function close(){
      socket.removeEventListener('message',message)
      socket.removeEventListener('close',close)
      seat.socket=null
      seat.input=neutral
      seat.until=clock+60*rules.reconnectSeconds
    }
    function drop(code){close();socket.close(code)}
    function message(e){
      if(!allowed(socket,id))return drop(1008)
      if(typeof e.data!=='string'||e.data.length>256||++seat.received>32)return drop(1008)
      if(e.data==='snapshot'){seat.resync=true;return}
      try{seat.input=input(JSON.parse(e.data))}catch{drop(1008)}
    }
    socket.addEventListener('message',message)
    socket.addEventListener('close',close)
    if(latest)send(id,seat,latest)
    return id
  }
  function send(id,seat,packet){
    if(!allowed(seat.socket,id))return seat.drop(1008)
    if(seat.socket.bufferedAmount>1048576)return seat.drop(1013)
    const frame=seat.resync?host.snapshot():packet
    try{seat.socket.send(JSON.stringify({id,state:state(),packet:frame}));seat.resync=false}
    catch{seat.drop(1011)}
  }
  function step(){
    if(phase==='closed')throw Error('Closed room')
    clock++
    for(const [id,seat] of seats){
      if(seat.socket&&!allowed(seat.socket,id))seat.drop(1008)
      if(!seat.socket&&seat.until<=clock){seats.delete(id);scores.delete(id)}
      seat.received=0
    }
    if(phase==='waiting'&&state().connected.length>=rules.minPlayers)phase='playing'
    if(phase==='playing'){
      tick++
      const inputs=Object.fromEntries([...seats].map(([id,s])=>[id,s.input]))
      const {entities,awards={}}=simulate({tick,inputs,rules})
      for(const [id,count] of Object.entries(awards)){
        if(!scores.has(id))throw Error('Unknown seat')
        scores.set(id,scores.get(id)+integer(count,0,rules.points))
      }
      const best=Math.max(0,...scores.values())
      const total=rules.mode==='coop'?[...scores.values()].reduce((a,b)=>a+b,0):best
      if(total>=rules.points||tick>=rules.seconds*60){
        phase='ended'
        const leaders=[...scores.keys()].filter(id=>scores.get(id)===best)
        winner=rules.mode==='coop'?(total>=rules.points?'team':null):leaders.length===1?leaders[0]:null
      }
      latest=host.publish(tick,entities)
    }else if(!latest)latest=host.publish(0,{})
    for(const [id,s] of seats)if(s.socket)send(id,s,latest)
    return state()
  }
  return {attach,step,state,dispose(){
    phase='closed'
    for(const s of seats.values())if(s.socket)s.drop(1000)
    seats.clear()
  }}
}

export function joinGameRoom(Kern,definition,{room,dial,invite}){
  const rules=defineMultiplayer(definition)
  if(!validId(room))throw Error('Invalid room')
  const listeners=new Set()
  let socket,client,current,player,timer,generation=0,deadline=0,status='idle'
  function change(next){status=next;for(const listener of listeners)listener()}
  function retry(){
    deadline||=Date.now()+rules.reconnectSeconds*1000
    if(Date.now()>=deadline)return change('offline')
    timer=setTimeout(()=>{if(Date.now()<deadline)connect();else change('offline')},500)
    change('reconnecting')
  }
  async function connect(){
    const token=++generation
    clearTimeout(timer)
    socket?.close()
    change(deadline?'reconnecting':'connecting')
    let ws
    try{ws=await dial(room,rules.id)}
    catch{if(token===generation)retry();return}
    if(token!==generation){ws.close();return}
    if(ws.readyState!==1){ws.close();retry();return}
    socket=ws
    client=Kern.createReplicaClient(rules.id+':'+room,rules.fields)
    ws.addEventListener('close',e=>{
      if(token!==generation)return
      if([1000,1008,4001,4002].includes(e.code))change('offline')
      else retry()
    })
    ws.addEventListener('message',event=>{
      if(token!==generation)return
      try{
        const {id,state,packet}=JSON.parse(event.data)
        if(state.room!==room||!validId(id)||state.tick!==packet.tick)throw Error()
        const result=client.receive(packet)
        if(result==='gap'){ws.send('snapshot');return}
        if(result==='invalid')throw Error()
        player=id
        current=state
        deadline=0
      }catch{ws.close(4002);return}
      change(current.phase)
    })
    ws.send('snapshot')
  }
  return {join(){deadline=0;return connect()},invite(){return invite(room,rules.id)},
    leave(){generation++;clearTimeout(timer);socket?.close();current=player=client=undefined;change('idle')},
    input(value){if(status==='playing'&&socket?.readyState===1)socket.send(JSON.stringify(input(value)))},
    subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener)},
    get state(){return current},get player(){return player},get status(){return status},
    sample(at){return client?.sample(at)}}
}

export function mountRoomPanel(root,client){
  const panel=document.createElement('section')
  const label=document.createElement('output')
  const buttons=['Join','Invite','Leave'].map(text=>{
    const button=document.createElement('button')
    button.type='button'
    button.textContent=text
    button.onclick=()=>client[text.toLowerCase()]()
    return button
  })
  panel.append(label,...buttons)
  root.append(panel)
  function refresh(){
    const {state,status}=client
    const offline=status==='idle'||status==='offline'
    buttons[0].disabled=!offline
    buttons[1].disabled=offline||!state||status==='ended'
    buttons[2].disabled=offline
    const scores=Object.entries(state?.scores??{}).map(([id,n])=>id+' '+n)
    label.textContent=[status,...scores,state?.winner].filter(Boolean).join(' · ')
  }
  refresh()
  const stop=client.subscribe(refresh)
  return ()=>{stop();panel.remove()}
}
