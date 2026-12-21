import type {Runtime,Saves,Registration} from './runtime.js'
import type {SettingsFactory} from './settings.js'
import type { GameId, Progress } from './hoprift.js'

export interface Match {
    name: string
    host: boolean
    size: number
    room: string | null
    ready(room: string): void
    resumeToken?: string
    joined(token?: string): void
    failed(): void
    end(): void
}
export interface Adapter {
    voicePosition?(): {x:number;y:number;z:number} | undefined
    enter(match: Match): void | Promise<void>
    leave(): void
    resize?(size: number): void
    socialReady?(open: () => void): void
}
type Events = Omit<Adapter, 'enter'|'voicePosition'> & {join: Adapter['enter']}
export interface Game extends Runtime, Saves {
    readonly settings: SettingsFactory
    game: string
    lobby: string
    player?: Readonly<{name: string; avatar: string}>
    storage: Pick<Storage,'getItem'|'setItem'> & {flush?(): Promise<void | false>}
    progress(): Promise<Progress>
    returnToLobby(): Promise<void>
    mount(adapter: Adapter): void
    on<K extends keyof Events>(event: K, handler: NonNullable<Events[K]>): this
}
export * from './creator.js'
export * from './settings.js'
export * from './runtime.js'
export function standaloneGame(game:GameId): Runtime & Saves & Pick<Game,'game'|'storage'|'settings'>
export function openGame(id:GameId): Promise<ReturnType<typeof standaloneGame> & Partial<Game> & {
    cloud:{readonly status:CloudStatus;subscribe(fn:(status:CloudStatus)=>void):()=>void;flush():Promise<boolean>}
    party:{
        readonly match:Match|null
        mount(adapter:Adapter & {busy():boolean}):void
        close(failure?:unknown):void
    }
    values:{
        get(key:string):string|null
        set(key:string,value:string|number):boolean
    }
    screen(event:'menu'|import('./runtime.js').LifecycleEvent):void
}>
export function initGame(options: GameId | 'racing' | 'shooter' | {
    game: string
    manifest?: Registration
    origin?: string
    localOrigin?: string
    lobby?: string
    localLobby?: string
}): Promise<Game | null>
export const Hoprift: {init: typeof initGame}

export * from './connection.js'
export type CloudStatus='local'|'saving'|'retrying'|'synced'
export function syncCloud(sdk:Runtime & Partial<Pick<Game,'storage'>>):Promise<boolean>
export function reportScreen(sdk:Runtime,event:Parameters<Awaited<ReturnType<typeof openGame>>['screen']>[0]):void
export function gameSession(id:GameId):()=>ReturnType<typeof openGame>
export function loadGame<T>(load:()=>Promise<T>,options?:{message?:string;background?:string;onStatus?:(status:'loading'|'ready'|'error',error?:unknown)=>void}):Promise<T>
export * from './controls.js'
export * from './bindings.js'
export * from './replica.js'

export * from './interface.js'
export * from './transport.js'
export * from './rooms.js'
export * from './audio.js'
export * from './persistence.js'
