// Supply an authenticated, reliable channel dedicated to one authoritative stream.
export function bindReplica(client,{subscribe,requestSnapshot,onInvalid}){
    let waiting=false,closed=false
    function sync(){
        if(waiting||closed)return
        waiting=true
        try { requestSnapshot() }
        catch(error){ waiting=false; throw error }
    }
    const stop=subscribe(packet=>{
        if(closed)return
        const status=client.receive(packet)
        if(status==='gap')sync()
        if(status==='applied'||status==='stale'&&packet?.base===null)waiting=false
        if(status==='invalid')onInvalid?.()
    })
    function dispose(){
        if(!closed){ closed=true; stop() }
    }
    try { if(client.tick<0)sync() }
    catch(error){ dispose(); throw error }
    return {dispose,resync(){ waiting=false;sync() }}
}
