export function keyboardLabels(): {
  normalizeKey(code:string):string
  allowedKey(code:string):boolean
  keyName(settings:{bindings?:Record<string,string>},action:string,compact?:boolean):string
  readLayout():Promise<void>
}
export function lookInput(canvas:HTMLCanvasElement,signal:AbortSignal,
  inputFocus:(win:Window,clear:()=>void,signal:AbortSignal,doc:Document)=>(event:Event)=>boolean):
  {look:{x:number;y:number;zoom:number};clear():void}
export function germanKeyLabel(code:string):string
export function drawCrosshair(element:HTMLElement,crosshair:{color:string;gap:number;length:number;thickness:number;dot:boolean;outline:boolean}):void
export function lookDelta(event:MouseEvent):{x:number;y:number}
export function bindInput(target:Window|HTMLElement,input:(code:string,down:boolean,event:KeyboardEvent|MouseEvent|WheelEvent)=>void):()=>void
export function standardGamepad():Gamepad|undefined
export function touchButtons(elements:Iterable<HTMLElement>,press:(key:string)=>void,release:(key:string)=>void):()=>void
export function bindHud<S=Record<string,unknown>>(fields:Record<string,{
  element:HTMLElement
  read?:(state:S)=>unknown
  format?:(value:unknown)=>string
}>):(state:S)=>void
export function directionInput(target:Window|HTMLElement,options:{signal:AbortSignal;buttons?:HTMLElement;horizontal?:boolean}):{readonly x:number;readonly y:number;clear():void}
