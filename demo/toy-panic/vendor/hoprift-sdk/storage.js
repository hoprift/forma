// Keep a synchronous game-facing cache. Only replay locally edited keys on revision conflicts.
export function cloudStorage(game, initial, request, report, disk) {
    let state={}, revision, owner, journal
    const pending = new Map()
    let saving, retry, delay=1000, status='synced'
    const listeners=new Set()
    function notify(next){
        if(status===next)return
        status=next
        for(const fn of listeners)try{fn(next)}catch(error){console.error(error)}
    }
    const prefix = game==='apex' ? 'apex-' : game+'.'
    const sharedPrefix = prefix+'@shared/'
    let shared
    function persist(key,value){
        if(!journal)return
        try {
            const path=journal+key
            if(pending.has(key))disk.setItem(path,value)
            else if(disk.getItem(path)===value)disk.removeItem(path)
        } catch { report('Local storage unavailable. Keep this tab open until synced.') }
    }
    function load(fresh){
        if(owner && owner!==fresh.owner)throw Error('Account changed. Reopen the game.')
        if(!journal && disk && fresh.owner){
            journal='hoprift.pending.'+game+'.'+fresh.owner+'.'
            try {
                for(let i=0;i<disk.length;i++){
                    const path=disk.key(i)
                    if(!path?.startsWith(journal+prefix))continue
                    const key=path.slice(journal.length)
                    const value=disk.getItem(path)
                    if(value!==null && !pending.has(key))
                        pending.set(key,value)
                }
            } catch { report('Could not restore local changes.') }
            for(const [key,value] of pending)persist(key,value)
        }
        owner=fresh.owner
        revision=fresh.revision
        state={...fresh.state}
        shared=fresh.settings && {...fresh.settings}
        for(const [key,value] of pending){
            if(!key.startsWith(sharedPrefix))state[key]=value
            else if(shared)shared[key.slice(sharedPrefix.length)]=JSON.parse(value)
        }
    }
    async function write() {
        if(revision===undefined)load(await request())
        while (pending.size) {
            const sent=new Map(pending)
            const settings={}
            for(const [key,value] of sent)if(key.startsWith(sharedPrefix))
                settings[key.slice(sharedPrefix.length)]=JSON.parse(value)
            const result=await request({state:{...state},revision,...(owner && {owner}),
                ...(Object.keys(settings).length && {settings})})
            if (result===null) {
                load(await request())
                throw Error('Save changed on another device. Retrying…')
            }
            revision=result.revision
            for(const [key,value] of sent) if(pending.get(key)===value){
                pending.delete(key)
                persist(key,value)
            }
        }
        delay=1000
        report('')
    }
    function flush(){
        if(saving) return saving
        clearTimeout(retry)
        retry=undefined
        saving=write().catch(error=>{
            notify('retrying')
            report(error.message)
            retry=setTimeout(flush,delay)
            delay=Math.min(30000,delay*2)
            return false
        }).finally(()=>{
            saving=undefined
            if(!retry && pending.size)void flush()
            else if(!retry)notify('synced')
        })
        notify('saving')
        return saving
    }
    if(initial)load(initial)
    if(!initial || pending.size)void flush()
    return {
        flush,
        get status(){return status},
        subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)},
        get shared(){
            return shared && {
                get(id){return shared[id]},
                set(id,value){
                    if(shared[id]===value)return
                    shared[id]=value
                    const key=sharedPrefix+id
                    pending.set(key,JSON.stringify(value))
                    persist(key,JSON.stringify(value))
                    // Batch shared edits with the profile written in the same turn.
                    queueMicrotask(()=>{if(pending.size&&!saving)void flush()})
                }
            }
        },
        getItem(key){return Object.hasOwn(state,key)&&typeof state[key]==='string'?state[key]:null},
        setItem(key,value){
            if(!key.startsWith(prefix)||key.startsWith(sharedPrefix)||state[key]===String(value))return
            state[key]=String(value)
            pending.set(key,state[key])
            persist(key,state[key])
            void flush()
        }
    }
}
