import type {Progress} from './hoprift.js'
import type {Runtime,Registration,Saves} from './runtime.js'
import type {SettingsFactory} from './settings.js'

export interface PreviewGame extends Runtime,Saves {
    readonly playerMode:import('./runtime.js').PlayerMode
    readonly settings:SettingsFactory
    readonly game:string
    readonly player:Readonly<{name:string;avatar:string}>
    readonly storage:Pick<Storage,'getItem'|'setItem'>
    progress():Promise<Progress>
    dispose():void
}
export type CreatorGame=Runtime & Pick<PreviewGame,'game'|'dispose'> & Partial<PreviewGame>
export function createCreatorGame(entry:Registration):CreatorGame
export function createPreviewGame(options:{projectId:string;playerMode?:PreviewGame['playerMode']}):PreviewGame
