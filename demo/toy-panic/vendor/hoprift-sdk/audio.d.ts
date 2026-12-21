type Point=[number,number,number]
type Contact='step'|'impact'|'slide'|'break'|'land'
interface Sound {cue:string;gain:number;pitch:number}
interface Effect {kind:string;count:number;colors:readonly number[];rim?:number}
export function createEffects(options:{
  materialReaction(material:string,type:Contact,strength:number):{audio:Sound;vfx:Effect}
  play?(sound:Sound & {position:Point;pan:number}):void
  emit?(effect:Effect & {position:Point}):void
  ambience?(value:{weather:string;rain:number;wind:number}):void
  range?:number;stride?:number
}):{
  listener(view:{position:Point;yaw?:number}):void
  event(input:{type:Contact;material:string;strength?:number;position?:Point}):void
  update(input:{dt:number;material:string;speed?:number;grounded?:boolean;weather?:string}):void
  reset():void
}
type Ambience='surfVolume'|'rainVolume'|'windVolume'|'fallsVolume'
type Note=[OscillatorType|'noise',number,number,number,number,number?]
type AudioMixer=(ctx:AudioContext,output:AudioNode,keys:readonly string[],parents?:Record<string,string>)=>{master:GainNode;buses:Record<string,GainNode>}
type Volume={volume:number}&Partial<Record<Ambience,number>>
export function ambientMixer(ctx:AudioContext,options:{
  audioMixer:AudioMixer
  soundPath(distance:number,lateral:number,closing:number,range:number):{gain:number;pan:number;pitch:number;cutoff:number}
  surfaceEffect(name:string):{pitch:number}
  keys:readonly string[];channel(name:string):string;patches:Record<string,Note[]>
  ambience:Record<Ambience,readonly [number,number]>;samples:Record<string,string>
}):{ctx:AudioContext;update(volume:number,settings?:Volume):void;preview(key:string,settings:Volume):void
  play(name:string,distance?:number,lateral?:number,preview?:GainNode,delaySeconds?:number):void
  surf:AudioParam;rain:AudioParam;wind:AudioParam;falls:AudioParam}
export function mixPanel<T>(panel:HTMLElement,options:{
  mix:{values:Record<string,number|boolean>;save():boolean};channels:Record<string,string>
  audioMixer:AudioMixer;soundtrack(ctx:AudioContext,music:GainNode):T;parent?:string;inputs?:string[]
}):(ctx:AudioContext,output:AudioNode)=>{master:GainNode;musicUpdate:T;[id:string]:GainNode|T}
interface DuelState {phase:string;players:{id:string;hp:number;name:string;team?:number;shield?:number}[];you:string;mode:string;round:number}
interface Damage {target:string;by:string;damage:number;killed:boolean}
export function createDuelCues(play:(name:string,stress?:number)=>void):(state:DuelState|null,audible:boolean,now:number)=>void
export function createDamageLog():{hit(data:Damage,you:string):void;report(state:DuelState):{dealt:number;received:number;killer?:string;round:number;survivors:{name:string;hp:number;shield?:number}[]}|null}
export function createRecap(hud:HTMLElement,showReplay?:(value:null)=>void):{update(state:DuelState):void;reset():void;hit(data:Damage,you:string):void}
