export type Permission='player'|'storage'|'progress'|'settings'|'social'|'cloud'
export type PlayerMode='singleplayer'|'multiplayer'
export const roomLimits:Readonly<Record<'apex'|'riptide'|'castaway'|'toypanic',number>>
export function roomCapacity(id:string,entry?:{playerMode?:PlayerMode;maxPlayers?:number}):number
export interface Registration {
    playerMode?:PlayerMode
    id:string
    version:string
    maxPlayers:number
    minSdk?:string
    permissions?:readonly Permission[]
}
export type Manifest=Readonly<Required<Registration>>
export const sdkVersion:string
export function createRegistry():{
    register(entry:Registration):Manifest
    get(id:string):Manifest|undefined
    list():Manifest[]
}
export type Phase='loading'|'ready'|'playing'|'paused'|'ended'
export type LifecycleEvent='load'|'ready'|'start'|'pause'|'resume'|'restart'|'end'
export interface Runtime {
    readonly manifest:Manifest
    readonly sdkVersion:string
    supports(feature:string):boolean
    lifecycle:{
        readonly phase:Phase
        report(event:LifecycleEvent):void
        subscribe(listener:(change:{event:LifecycleEvent,previous:Phase,phase:Phase})=>void):()=>boolean
        clear():void
    }
}
export interface Saves {
    saveSlot<T>(options:{
        key:string
        version:number
        defaults:T
        migrate?(value:unknown,from:number):unknown
        validate?(value:unknown):boolean
    }):{read():T;write(value:T):void;reset():void}
}
