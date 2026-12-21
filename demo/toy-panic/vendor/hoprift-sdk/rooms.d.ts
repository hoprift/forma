export interface RoomRules {
  id:string
  maxPlayers:number
  minPlayers?:number
  mode?:'coop'|'versus'
  seconds?:number
  points?:number
  joinInProgress?:boolean
  reconnectSeconds?:number
  authority?:'server'
  fields?:Partial<Record<'attributes'|'effects'|'cooldowns'|'inventory',readonly string[]>>
}
type Rules=Readonly<Required<RoomRules>>
type Frame=Record<string,{position:readonly [number,number,number]} & Partial<Record<'attributes'|'effects'|'cooldowns'|'inventory',Record<string,number>>>>
type Input={x:number;y:number;actions?:number}
type State={room:string;phase:'waiting'|'playing'|'ended'|'closed';tick:number;winner:string|null;scores:Record<string,number>;connected:string[]}
type Host={createReplicaHost(stream:string,fields:Rules['fields']):{publish(tick:number,state:Frame):unknown;snapshot():unknown}}
type Observer={createReplicaClient(stream:string,fields:Rules['fields']):{receive(packet:unknown):string;sample(at?:number):Frame}}
export function defineMultiplayer(rules:RoomRules):Rules
export function createGameRoom<S extends Pick<WebSocket,'readyState'|'bufferedAmount'|'send'|'close'|'addEventListener'|'removeEventListener'>>(kern:Host,rules:RoomRules,options:{
  room:string
  authorize(socket:S,room:string,game:string):string|undefined
  simulate(context:{tick:number;inputs:Record<string,Required<Input>>;rules:Rules}):{entities:Frame;awards?:Record<string,number>}
}):{attach(socket:S):string;step():State;state():State;dispose():void}
export function joinGameRoom(kern:Observer,rules:RoomRules,options:{
  room:string
  dial(room:string,game:string):Promise<WebSocket>
  invite(room:string,game:string):unknown
}):{
  join():Promise<void>;invite():unknown;leave():void;input(value:Input):void
  subscribe(listener:()=>void):()=>void
  readonly state?:State
  readonly player?:string
  readonly status:string
  sample(at?:number):Frame|undefined
}
export function mountRoomPanel(root:HTMLElement,client:ReturnType<typeof joinGameRoom>):()=>void
