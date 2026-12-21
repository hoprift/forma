import {settingsFor} from './settings.js'
import {createRegistry,runtime} from './runtime.js'

const allowed=['player','progress','storage','settings']

export function createPreviewGame({projectId,playerMode='singleplayer'}){
    if(!['singleplayer','multiplayer'].includes(playerMode))throw TypeError('Invalid playerMode')
    return localGame({
        id:projectId,version:'preview',playerMode:'singleplayer',maxPlayers:1,permissions:allowed
    },playerMode)
}

// The trusted player grants a subset. Project data cannot opt into account APIs.
export function createCreatorGame(entry){
    return localGame(entry,'singleplayer')
}
function localGame(entry,playerMode){
    const manifest=createRegistry().register(entry)
    const {id:projectId,permissions}=manifest
    if(permissions.some(p=>!allowed.includes(p))||manifest.maxPlayers!==1)
        throw Error('Unsupported creator permissions or capacity')
    if(permissions.includes('settings')&&!permissions.includes('storage'))
        throw Error('Settings require storage')
    let items=new Map(), revision=0
    function active(){
        if(!items)throw Error('Preview disposed')
        return items
    }
    const storage={
        getItem(key){return active().get(String(key))??null},
        setItem(key,value){
            key=String(key)
            value=String(value)
            if(active().get(key)===value)return
            items.set(key,value)
            revision++
        }
    }
    const api=runtime(manifest,storage)
    if(api.supports('storage'))api.storage=storage
    if(api.supports('player'))api.player=Object.freeze({name:'Preview',avatar:''})
    if(api.supports('settings'))api.settings=settingsFor(storage,projectId)
    if(api.supports('progress'))api.progress=async()=>({
        state:Object.fromEntries(active()),revision,
        inventory:[],achievements:[],stats:{played:0,wins:0,best:null}
    })
    return Object.freeze({...api,playerMode,game:projectId,dispose(){
        items=null
        api.lifecycle.clear()
    }})
}
