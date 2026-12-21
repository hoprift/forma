import type { hotkeys,settingsMenu } from './settings.js'
type Bindings=Record<string,string>
type Menu=ReturnType<typeof settingsMenu>
export function keyHints(el:HTMLElement,hints:string[][],binding:(key:string)=>string,t:(text:string)=>string):void
export function settingsDialog(options:{dialog:HTMLDialogElement;menu:Menu;tabs:HTMLElement[];panels:HTMLElement[];body:HTMLElement;cancel():void;openers:HTMLElement[];onOpen():void;closeButton:HTMLElement}):void
export function limitFrames(options:{
  framePacer:()=> (now:number,cap:number)=>boolean
  frameStats:()=> {reset(now:number):void;sample(now:number):number|undefined}
  prefs:{cap:number;showFps:boolean}
  metrics?:{sample(now:number):void}
  display:HTMLElement
}):(now:number,render:(dt:number)=>void,mode:string)=>void
export function settingRows(ranges:Record<string,[number,number,number,string]>):{slider(key:string):string;toggle(key:string,text:string):string}
export function preferenceBook<T,K extends string>(options:{
  body:HTMLElement;settings:T;configure(next:T):boolean;preview(key:string):void
  menu:ReturnType<typeof settingsMenu<K,{key:string;default?:unknown},Partial<T>>>
  pages:Record<K,readonly string[]>;content(tab:K):string
  defaults:Bindings;actionNames:Bindings;keys:ReturnType<typeof hotkeys<Bindings>>
  validBindings(value:unknown):boolean;allowedKey(key:string):boolean;normalizeKey(key:string):string;keyName(settings:T,code:string):string
}):()=>void
export function createPreferencePanel<T extends {bindings:Bindings}>(options:{
  panel:HTMLDialogElement;menu:Menu;preferences:{values:T;save():boolean}
  keys:ReturnType<typeof hotkeys<Bindings>>;tabs:string[]
  group(key:string):Record<string,unknown>;formatRange(key:string,value:number):string
  renderExtra?():void;buttonAction?(dataset:DOMStringMap,commit:(status?:string)=>void):void
  onClose():void;onChange(value:T):void
}):{action(code:string):string|undefined;open():void;close():void;readonly value:T;readonly isOpen:boolean}
interface Player { id:string|number;team?:number;name:string;score:number;ping?:number;kills?:number;deaths?:number }
interface MatchView {players:Player[];you:Player['id'];mode:string;phase:string}
interface Hit {killed:boolean;by:Player['id'];target:Player['id']}
interface Person {name:string;side:string}
export function elimination(hit:Hit,state?:MatchView):{killer:Person;victim:Person}|undefined
export function createKillFeed(hud:HTMLElement,options?:{id?:string;title?:string;limit?:number;lifetime?:number;verb?:string}):{hit(data:Hit,state?:MatchView):void;reset():void}
export function scoreboard(localPlayerName:()=>string|undefined):{show(visible:boolean):void;update(state:MatchView|null,kills:number):void}
export function hudHidden(node:HTMLElement,value:unknown):void
export function hudText(node:HTMLElement,text:string):void
