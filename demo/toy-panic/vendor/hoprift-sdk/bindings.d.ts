import type {hotkeys} from './settings.js'
export function bindingsPanel<T extends Record<string,string|string[]>>(options:{
    root:HTMLElement
    dialog:HTMLElement
    keys:ReturnType<typeof hotkeys<T>>
    bindings():T
    label?(action:keyof T & string):string
    keyName?(code:string):string
    save():void
    onDraw?():void
    accept?(event:KeyboardEvent,code:string):boolean
}):{draw():void;cancel():void;dispose():void}
