import {bindVoiceKeys} from './voice-keys.js'
import { cloudStorage } from './storage.js'
import { settingsFor } from './settings.js'
export * from './connection.js'
export { settingsMenu, captureBinding, standaloneSettings, hotkeys, inputCode, keyLabel, commonSettings } from './settings.js'
import { gameOrigins, localOrigins } from './hosts.js'

export const Hoprift = {init:initGame}

export {createCreatorGame,createPreviewGame} from './creator.js'
export {createRegistry,sdkVersion,roomCapacity,roomLimits} from './runtime.js'
import {createRegistry,runtime,roomCapacity,roomLimits} from './runtime.js'

const trusted=['storage','settings','player','progress','social','cloud']
const games=createRegistry()
for(const [id,maxPlayers] of Object.entries(roomLimits)){
    games.register({id,maxPlayers,playerMode:'multiplayer',version:'1',permissions:trusted})
}
export function standaloneGame(game){
    const entry=games.get(game)
    if(!entry)throw Error('Unknown game')
    const storage={
        getItem:key=>localStorage.getItem(key),
        setItem:(key,value)=>localStorage.setItem(key,value)
    }
    const manifest=Object.freeze({...entry,permissions:Object.freeze(['storage','settings'])})
    return {...runtime(manifest,storage),game,storage,settings:settingsFor(storage,game)}
}

// One instance per first-party game entry point. Keep previews free of browser hooks.
export async function openGame(id){
    const sdk=(globalThis.location && await initGame(id)) || standaloneGame(id)
    const {storage,lifecycle}=sdk
    let current=null
    const party={
        get match(){return current},
        mount({busy,leave,enter,...handlers}){
            if(!sdk.supports('multiplayer'))return
            sdk.mount({
                ...handlers,
                enter(match){
                    if(current||busy())leave()
                    current=match
                    return enter(match)
                },
                leave(){if(current)leave()}
            })
        },
        close(failure){
            const match=current
            current=null
            if(failure&&match?.failed)match.failed()
            else match?.end()
        }
    }
    return Object.assign(sdk,{
        party,
        cloud:{
            get status(){return storage.status??'local'},
            subscribe(fn){fn(this.status);return storage.subscribe?.(fn)??(()=>{})},
            flush:()=>syncCloud(sdk)
        },
        // Optional preferences and records must tolerate blocked browser storage.
        values:{
            get(key){
                try{return storage.getItem(key)??null}catch{return null}
            },
            set(key,value){
                try{
                    const text=String(value)
                    storage.setItem(key,text)
                    return storage.getItem(key)===text
                }catch{return false}
            }
        },
        screen(event){
            reportScreen({lifecycle},event)
        }
    })
}

export async function initGame(options) {
    if(typeof options==='string')options={game:options==='racing'?'apex':options==='shooter'?'riptide':options}
    let {game,origin=gameOrigins[game],localOrigin=localOrigins[game],lobby='https://hoprift.com',localLobby='http://127.0.0.1:5189'}=options
    const local=!!localOrigin && location.origin===localOrigin
    if(!local && (!origin || location.origin!==origin)) return null
    const manifest=options.manifest?createRegistry().register(options.manifest):
        games.get(game)
    if(!manifest||manifest.id!==game||trusted.some(p=>!manifest.permissions.includes(p)))
        throw Error('Trusted game registration required')
    const capacity=roomCapacity(game,manifest)
    if(manifest.playerMode==='multiplayer' && (!capacity || location.origin!==(local?localOrigins[game]:gameOrigins[game])))
        throw Error('Unsupported multiplayer runtime or capacity')
    if(local) lobby=localLobby
    const boot=globalThis.hopriftBoot
    function warning(message){
        const id='hoprift-save-status'
        if(!message) return document.getElementById(id)?.remove()
        const el=document.getElementById(id)??document.createElement('div')
        el.id=id
        el.setAttribute('role','status')
        el.style.cssText='position:fixed;bottom:12px;left:12px;z-index:2147483647;background:#171421;color:white;padding:10px;font:14px system-ui'
        el.textContent=message
        document.body.append(el)
    }
    async function progress(data){
        const res=await fetch('/hoprift/progress',{
            method:data?'PUT':'GET',cache:'no-store',redirect:'error',
            headers:{'X-Hoprift-SDK':'1','Content-Type':'application/json',...(boot && {'X-Hoprift-Tab':boot.nonce})},
            body:JSON.stringify(data),signal:AbortSignal.timeout(15000)
        })
        if(res.status===401||res.status===403)location.replace(lobby)
        if(res.status===409&&data)return null
        if(!res.ok)throw Error('Cloud save unavailable. Retrying…')
        return res.json()
    }
    if(!local || boot){
        let checking=false
        const check=async()=>{
            if(checking)return
            checking=true
            try{
                if(boot)return await progress()
                const r=await fetch('/hoprift/session',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)})
                if(r.status===401||r.status===403) location.replace(lobby)
            }catch{ /* Temporary outage. The next check validates the session again. */ }
            finally{checking=false}
        }
        setInterval(check,30000)
        addEventListener('pageshow',e=>{if(e.persisted)void check()})
        document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check()})
        let initial, disk
        try {disk=localStorage} catch { /* Storage may be disabled. */ }
        try {initial=boot?.progress ?? await progress()}
        catch {warning('Cloud unavailable. Keep this tab open until synced.')}
        const storage=cloudStorage(game,initial,progress,warning,disk)
        globalThis.hopriftStorage=storage
        addEventListener('online',storage.flush)
    }
    const adapter={}
    let mounted=false
    const storage=globalThis.hopriftStorage??localStorage
    const active=local&&!boot?Object.freeze({...manifest,permissions:Object.freeze(manifest.permissions.filter(p=>p!=='cloud'))}):manifest
    const base=runtime(active,storage)
    const validSize=size=>Number.isSafeInteger(size)&&size>0&&size<=capacity
    const sdk={
        ...base,game,lobby,storage,
        supports(feature){
            return feature==='multiplayer'?capacity>0:base.supports(feature)
        },
        get settings(){return settingsFor(this.storage,game)},
        progress:()=>progress(),
        async returnToLobby(){
            if(await this.storage.flush?.()===false)return
            location.assign(lobby+'/#games')
        },
        on(event,handler){
            const key=event==='join'?'enter':event
            if(!['enter','leave','resize','socialReady'].includes(key))throw Error('Unknown game event')
            adapter[key]=handler
            if((adapter.enter && adapter.leave)||(!capacity && adapter.socialReady))this.mount(adapter)
            return this
        },
        mount(handlers){
            Object.assign(adapter,handlers)
            if(mounted)return
            mounted=true
            const script=document.createElement('script')
            script.src=lobby+'/hoprift-social.js'
            script.onload=()=>{
                const handlers={
                    bindVoiceKeys,voicePosition:()=>adapter.voicePosition?.(),
                    socialReady:open=>adapter.socialReady?.(open),
                    leave:()=>{if(capacity)adapter.leave?.()},
                    enter(match){
                        if(!validSize(match?.size))return match?.failed?.()
                        return adapter.enter(match)
                    },
                    resize(size){if(validSize(size))adapter.resize?.(size)}
                }
                window.HopriftSocial.mount(game,handlers,{playerMode:active.playerMode,maxPlayers:active.maxPlayers})
            }
            script.onerror=()=>{script.remove();mounted=false;setTimeout(()=>this.mount(adapter),5000)}
            document.head.append(script)
        }
    }
    return globalThis.hopriftGame=sdk
}

export function reportScreen(sdk,event){
    if(sdk.screen)return sdk.screen(event)
    const {lifecycle}=sdk
    if(event==='menu'){
        if(lifecycle.phase==='loading')lifecycle.report('ready')
        else if(['playing','paused'].includes(lifecycle.phase))lifecycle.report('end')
    }else lifecycle.report(event)
    const {phase}=lifecycle
    if(globalThis.document?.body)document.body.dataset.gameState=phase==='playing'||phase==='paused'?phase:'menu'
}

export async function syncCloud(sdk){
    if(!sdk.supports('cloud')||!sdk.storage?.flush)return false
    try{return await sdk.storage.flush()!==false}catch{return false}
}

export async function loadGame(load,{message,background='#101d2a',onStatus}={}){
    onStatus?.('loading')
    try{
        const result=await load()
        onStatus?.('ready')
        return result
    }catch(error){
        onStatus?.('error',error)
        if(message&&globalThis.document?.body){
            const alert=document.createElement('div')
            alert.setAttribute('role','alert')
            alert.style.cssText='position:fixed;inset:0;display:grid;place-items:center;z-index:2147483647;color:white'
            alert.style.background=background
            alert.textContent=message
            document.body.append(alert)
        }
        throw error
    }
}

export function gameSession(id){
    let opening
    return ()=>opening??=loadGame(()=>openGame(id),{message:'Hoprift could not start. Please reload.'})
        .catch(error=>{opening=undefined;throw error})
}
export * from './controls.js'
export * from './bindings.js'
export * from './replica.js'

export * from './interface.js'
export * from './transport.js'
export * from './rooms.js'
export * from './audio.js'
export * from './persistence.js'
