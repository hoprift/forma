const limit = 100_000

function invalid(){ throw new Error('Invalid co-op packet') }
function record(value){
  return value!==null && typeof value==='object' && !Array.isArray(value)
}

// Validate the wire tree before interpreting *any* of it as edits. No dynamic
// path evaluation, inherited keys, sparse input or unbounded array expansion.
function checkJson(root){
  let remaining=400_000, chars=8_000_000
  function visit(v,depth) {
    if(--remaining<0||depth>32)invalid()
    if(v===null||typeof v==='boolean'||Number.isFinite(v))return
    if(typeof v==='string'){
      if((chars-=v.length)<0)invalid()
      return
    }
    if(Array.isArray(v)){
      if(v.length>limit||Object.getPrototypeOf(v)!==Array.prototype)invalid()
      for(let i=0;i<v.length;i++){
        if(!Object.hasOwn(v,i))invalid()
        visit(v[i],depth+1)
      }
      return
    }
    if(!record(v))invalid()
    const proto=Object.getPrototypeOf(v)
    if(proto!==null&&proto!==Object.prototype)invalid()
    for(const k of Object.keys(v)){
      if(Object.hasOwn(Object.prototype,k)||k==='prototype'||(chars-=k.length)<0)invalid()
      visit(v[k],depth+1)
    }
  }
  visit(root,0)
}

// Scalars encode themselves (including null). [] deletes a dictionary entry,
// [-1, value] installs a new container. Array edits use [newLength, i, edit, ...].
// A nested object is a sparse map of edits; undefined never goes on the wire.
function diff(next,old){
  if(next===old)return undefined
  if(next===null||typeof next!=='object')return next
  if(Array.isArray(next)){
    if(!Array.isArray(old))return [-1,next]
    let changes
    for(let i=0;i<next.length;i++){
      const delta=diff(next[i],old[i])
      if(delta!==undefined)(changes??=[next.length]).push(i,delta)
    }
    return changes??(next.length===old.length?undefined:[next.length])
  }
  if(!record(old))return [-1,next]
  let edits
  for(const key of Object.keys(next)){
    const delta=diff(next[key],Object.hasOwn(old,key)?old[key]:undefined)
    if(delta!==undefined)(edits??={})[key]=delta
  }
  for(const key of Object.keys(old)){
    if(!Object.hasOwn(next,key))(edits??={})[key]=[]
  }
  return edits
}

// Only the new baseline copy is modified, never the received packet or a
// previously displayed frame. Appended array positions must all be supplied.
function apply(old,edit){
  if(edit===null||typeof edit!=='object')return edit
  if(Array.isArray(edit)){
    const size=edit[0]
    if(size===-1&&edit.length===2&&edit[1]!==null&&typeof edit[1]==='object')return edit[1]
    if(!Array.isArray(old)||typeof size!=='number'||!Number.isSafeInteger(size)||
      size<0||size>limit||edit.length%2!==1)invalid()
    let last=-1
    for(let i=1;i<edit.length;i+=2){
      const index=edit[i]
      if(typeof index!=='number'||!Number.isSafeInteger(index)||index<=last||index>=size||index>old.length)invalid()
      old[index]=apply(old[index],edit[i+1])
      last=index
    }
    if(size>old.length)invalid()
    old.length=size
    return old
  }
  if(!record(old))invalid()
  for(const key of Object.keys(edit)){
    const v=edit[key],exists=Object.hasOwn(old,key)
    if(Array.isArray(v)&&!v.length){
      if(!exists)invalid()
      delete old[key]
    }else old[key]=apply(exists?old[key]:undefined,v)
  }
  return old
}


/** A game-specific validator owns the schema, the SDK owns the wire format. */
export function snapshotCodec(snapshot, impulses=[]){
  const channels=[...impulses]
  if(channels.some(key=>typeof key!=='string'||key in Object.prototype||key==='prototype'))invalid()
  function persistent(previous) {
    const base={...previous}
    for(const key of channels)base[key]=[]
    return base
  }
  function encodeSnapshot(next,previous){
    // Match JSON transport semantics, including omitted optional undefined fields.
    const baseline=JSON.parse(JSON.stringify(next))
    checkJson(baseline)
    const copy=snapshot(baseline)
    const packet=previous===undefined?[0,baseline]:[1,diff(baseline,persistent(previous))??{}]
    return {packet,baseline:copy}
  }

  function decodeSnapshot(packet,previous){
    checkJson(packet)
    if(!Array.isArray(packet)||packet.length!==2||!record(packet[1]))invalid()
    const payload=JSON.parse(JSON.stringify(packet[1]))
    if(packet[0]===0)return snapshot(payload)
    if(packet[0]!==1||!previous)invalid()
    const base=JSON.parse(JSON.stringify(persistent(previous)))
    const frame=apply(base,payload)
    // Repeated individually small edits must not grow an oversized result.
    checkJson(frame)
    return snapshot(frame)
  }
  return {encodeSnapshot,decodeSnapshot}
}

export function partyEndpoint(){
  return (location.protocol==='https:'?'wss://':'ws://')+location.host+'/party-ws'
}

export async function partyTicket(access){
  const headers={'X-Kern':'45'}
  if(access)headers.Authorization='Bearer '+access
  const response=await fetch('/party-ticket',{method:'POST',headers,signal:AbortSignal.timeout(3000)})
  return {status:response.status,ticket:response.ok?await response.text():null}
}

export function parsePartyMessage(link,e){
  link.receive(e.data)
  return JSON.parse(e.data)
}

export function sendPartyPacket(socket,data,encode,maxBuffered=Infinity){
  if(socket?.readyState!==WebSocket.OPEN||socket.bufferedAmount>maxBuffered)return false
  socket.send(encode(data))
  return true
}

// Dedicated, ordered WebSocket channel. The server verifies the upgrade and
// owns the seat lookup. No room ids, player identities or writes from the wire.
export function replicaRoom(publisher, authorized, maxBuffered=1_048_576){
  const seats=new Map()
  let started=false
  function join(socket){
    if(socket.readyState!==1||authorized(socket)!==true)throw Error('Unauthorized seat')
    if(seats.has(socket))return seats.get(socket).leave
    function leave(){
      seats.delete(socket)
      socket.removeEventListener('close',leave)
      socket.removeEventListener('message',request)
    }
    function drop(code){
      leave()
      socket.close(code)
    }
    function send(data){
      try {
        if(socket.readyState!==1)return leave()
        if(authorized(socket)!==true)return drop(1008)
        if(socket.bufferedAmount>maxBuffered)return drop(1013)
        socket.send(data)
      }catch{leave();socket.close()}
    }
    let next=0
    function request(event){
      if(event.data!=='snapshot')return drop(1008)
      if(!started)return
      const now=performance.now()
      if(now<next)return
      next=now+200
      send(JSON.stringify(publisher.snapshot()))
    }
    seats.set(socket,{send,leave})
    socket.addEventListener('close',leave)
    socket.addEventListener('message',request)
    if(started)send(JSON.stringify(publisher.snapshot()))
    return leave
  }
  return {
    join,
    publish(tick){
      const packet=publisher.publish(tick)
      started=true
      const data=JSON.stringify(packet)
      for(const seat of seats.values())seat.send(data)
    },
    dispose(){for(const seat of seats.values())seat.leave()}
  }
}

// Reattach after the game's ticket/seat handshake on reconnect. A fresh
// receiver discards the old interpolation history even after a server restart.
export function replicaView(createClient){
  let client,detach
  function connect(socket){
    if(socket.readyState!==1)throw Error('Socket not open')
    detach?.()
    const next=createClient()
    client=next
    let retry
    function resync(){
      if(socket.readyState!==1)return close()
      socket.send('snapshot')
      retry=setTimeout(resync,1000)
    }
    function close(){
      clearTimeout(retry)
      socket.removeEventListener('message',message)
      socket.removeEventListener('close',close)
      if(detach===close)detach=undefined
    }
    function message(event){
      let status
      try{status=next.receive(JSON.parse(event.data))}
      catch{status='invalid'}
      if(status==='invalid'){close();socket.close(4002)}
      if(status==='gap'&&!retry)resync()
      if(status==='applied'){clearTimeout(retry);retry=undefined}
    }
    detach=close
    socket.addEventListener('message',message)
    socket.addEventListener('close',close)
    resync()
  }
  return {connect,get tick(){return client?.tick??-1},
    sample(at){return client?.sample(at)},
    dispose(){detach?.();client=undefined}}
}

// One sender per authenticated seat. Never consume ephemeral events while
// congested. A reset forces the next scheduled frame to carry a full baseline.
export function snapshotSender(encode){
  let baseline, stalled, connection, seq=0
  return {
    reset(){baseline=undefined},
    send(socket,capture){
      if(socket?.readyState!==1)return
      if(connection!==socket){connection=socket;baseline=stalled=undefined}
      if(socket.bufferedAmount>128*1024){
        stalled??=performance.now()
        if(performance.now()-stalled>5000)socket.terminate()
        return
      }
      stalled=undefined
      const next=encode(capture(),baseline)
      socket.send(JSON.stringify({type:'frame',packet:next.packet,seq:seq+1}))
      baseline=next.baseline
      seq++
    }
  }
}

export function snapshotReceiver(decode,request){
  let latest,seq,waiting=false
  return {
    reset(){latest=seq=undefined;waiting=false},
    get latest(){return latest},
    read({packet,seq:at}){
      if(at!==undefined){
        if(!Number.isSafeInteger(at)||at<1)invalid()
        if(seq!==undefined&&at<=seq)return
        if(packet?.[0]===1&&(waiting||at!==seq+1)){
          if(!waiting){waiting=true;request()}
          return
        }
      }else if(seq!==undefined)invalid()
      latest=decode(packet,latest)
      seq=at
      waiting=false
      return latest
    }
  }
}
