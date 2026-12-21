export const sdkVersion='1.10.1'

// Only existing room clients belong here. Catalog entries cannot extend this list.
export const roomLimits=Object.freeze({apex:6,riptide:4,castaway:6,toypanic:9})
export function roomCapacity(id,{playerMode,maxPlayers}={}){
    if(!Object.hasOwn(roomLimits,id))return 0
    const limit=roomLimits[id]
    if(playerMode===undefined && maxPlayers===undefined)return limit
    return (playerMode===undefined || playerMode==='multiplayer') && maxPlayers===limit ? limit : 0
}

function checkVersion(minimum){
    if(typeof minimum!=='string'||!/^\d+\.\d+\.\d+$/.test(minimum))throw TypeError('Invalid SDK version')
    const [major,minor,patch]=minimum.split('.').map(Number)
    const [a,b,c]=sdkVersion.split('.').map(Number)
    if(major!==a||minor>b||(minor===b&&patch>c))throw Error('Incompatible SDK version: '+minimum)
}

// Host-owned metadata. Registration never grants a server session.
export function createRegistry(){
    const entries=new Map()
    return {
        register({id,version,maxPlayers,playerMode,permissions=[],minSdk='1.0.0'}){
            if(playerMode===undefined)
                playerMode=maxPlayers>1 && roomCapacity(id)===maxPlayers?'multiplayer':'singleplayer'
            checkVersion(minSdk)
            if(typeof id!=='string'||!id.trim()||typeof version!=='string'||!version.trim()||
                !Number.isSafeInteger(maxPlayers)||!Array.isArray(permissions)||
                !(playerMode==='singleplayer' && maxPlayers===1 || playerMode==='multiplayer' && maxPlayers>1)||
                permissions.some(p=>!['storage','settings','progress','player','social','cloud'].includes(p)))
                throw TypeError('Invalid game registration')
            if(entries.has(id))throw Error('Duplicate game: '+id)
            const entry=Object.freeze({id,version,playerMode,maxPlayers,minSdk,permissions:Object.freeze([...new Set(permissions)])})
            entries.set(id,entry)
            return entry
        },
        get:id=>entries.get(id),
        list:()=>[...entries.values()]
    }
}

// Observe the game. Simulation and network authority stay with Kern and the game server.
export function runtime(manifest,storage){
    const listeners=new Set()
    let phase='loading'
    const phases={load:'loading',ready:'ready',start:'playing',restart:'playing',pause:'paused',resume:'playing',end:'ended'}
    function report(event){
        const next=phases[event]
        if(!Object.hasOwn(phases,event))throw TypeError('Unknown lifecycle event')
        if(next===phase&&event!=='restart')return
        if(event==='start'&&phase==='paused')event='resume'
        if(event==='start'&&phase==='ended')event='restart'
        const previous=phase
        phase=next
        for(const listener of listeners){
            try{listener({event,previous,phase})}catch(error){console.error(error)}
        }
    }
    const supports=feature=>feature==='lifecycle'||(feature==='saves'&&manifest.permissions.includes('storage'))||
        manifest.permissions.includes(feature)
    return {
        manifest,sdkVersion,supports,
        lifecycle:Object.freeze({
            get phase(){return phase}, report,
            subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener)},
            clear(){listeners.clear()}
        }),
        ...(supports('saves')&&{saveSlot:options=>saveSlot(storage,options)})
    }
}

// Versioned keys keep older clients readable and prevent downgrades overwriting newer saves.
function saveSlot(storage,{key,version,defaults,migrate,validate=()=>true}){
    if(typeof key!=='string'||!key||!Number.isSafeInteger(version)||version<1||version>1000)
        throw TypeError('Invalid save slot')
    const path=v=>v?key+'.v'+v:key
    function write(value){
        const json=JSON.stringify(value)
        if(json===undefined||!validate(JSON.parse(json)))throw TypeError('Invalid save')
        storage.setItem(path(version),json)
        if(storage.getItem(path(version))!==json)throw Error('Save rejected')
    }
    function read(){
        for(let v=version;v>=0;v--){
            const raw=storage.getItem(path(v))
            if(raw==null)continue
            let value=JSON.parse(raw)
            if(v!==version){
                if(!migrate)throw Error('Migration required')
                for(;v<version;v++)value=migrate(value,v)
                write(value)
            }else if(!validate(value))throw TypeError('Invalid save')
            return value
        }
        return structuredClone(defaults)
    }
    return {read,write,reset:()=>write(defaults)}
}
