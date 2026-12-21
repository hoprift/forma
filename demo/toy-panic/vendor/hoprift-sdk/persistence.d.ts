import type {Runtime,Saves,LifecycleEvent} from './runtime.js'
import type {SettingsFactory} from './settings.js'
export function modePlatform<T,M extends string,P,S extends Runtime & Partial<Saves> & {player?:unknown}>(sdk:S,options:{
  modes:readonly M[];settingRules:Parameters<SettingsFactory['create']>[0];defaults:P
  key(mode:M):string;defaultMode:M;modeOf(state:T):M;validState(value:unknown):boolean;restore?(state:T):void
  version?:number;migrate?(value:unknown,from:number):T
  report(sdk:S,event:LifecycleEvent|'menu'):void;sync(sdk:S):Promise<boolean>
}):{settings:P;player:S['player']|undefined;readonly status:string;readonly cloudSynced:boolean
  configure(next:P):boolean;screen(view:string):void;restart():void;load(mode?:M):T|null;save(state:T):boolean;close():void}
type Disk=Pick<Storage,'getItem'|'setItem'>
interface Lap {length:number;time:number;type:string;frames:number[][]}
export function lapHistory(runtime:()=>{raceStage(op:number,row:Float64Array):unknown},prefix:string,store?:()=>Disk):{
  loadGhost(course:string,action:boolean,length:number,best:number):Lap|undefined
  saveGhost(course:string,action:boolean,lap:Lap):void
  lapRecorder(driver:{lapTimes:number[];type:string;time:number;lastLap:number;distance:number},length:number):{update():void;finish(time:number):Lap|undefined}
  ghostPose(lap:Lap,time:number):Record<string,number>|undefined
  betterLap(time:number,previous?:number):boolean
}
export function componentStore<T extends object>(options:{
  storage:Disk&{flush?():Promise<boolean|void>};key:string;version:number
  migrate?(value:unknown,from:number):T;validate?(state:unknown):boolean;sync?():Promise<boolean>
  resolve?(local:T,current:T|null,previous:T|null):T;onError?(error:unknown):void
}):{read():T|null;write(state:T):boolean;flush():Promise<boolean>
  bind(source:{save():T;subscribe(listener:()=>void):()=>void},options?:{delay?:number}):()=>void}
