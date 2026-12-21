export function snapshotCodec<T extends object>(validate:(value:unknown)=>T,impulses?:readonly (keyof T & string)[]):{
    encodeSnapshot(next:T,previous?:T):{packet:unknown;baseline:T}
    decodeSnapshot(packet:unknown,previous?:T):T
}
export function partyEndpoint():string
export function partyTicket(access?:string):Promise<{status:number;ticket:string|null}>
export function parsePartyMessage(link:{receive(data:string):void},event:MessageEvent<string>):unknown
export function sendPartyPacket<T>(socket:WebSocket|null|undefined,data:T,encode:(data:T)=>string,maxBuffered?:number):boolean
export function replicaRoom<S extends Pick<WebSocket,'readyState'|'bufferedAmount'|'send'|'close'|'addEventListener'|'removeEventListener'>>(
  publisher:{snapshot():unknown;publish(tick:number):unknown},
  authorized:(socket:S)=>boolean,maxBuffered?:number
):{join(socket:S):()=>void;publish(tick:number):void;dispose():void}
export function replicaView<T>(createClient:()=>{readonly tick:number;receive(packet:unknown):'invalid'|'stale'|'gap'|'applied';sample(at?:number):T}):{
  connect(socket:WebSocket):void;readonly tick:number;sample(at?:number):T|undefined;dispose():void
}
export function snapshotSender<T>(encode:(next:T,previous?:T)=>{packet:unknown;baseline:T}):{
  reset():void
  send(socket:{readyState:number;bufferedAmount:number;send(text:string):void;terminate():void}|undefined,capture:()=>T):void
}
export function snapshotReceiver<T>(decode:(packet:unknown,previous?:T)=>T,request:()=>void):{
  reset():void
  readonly latest:T|undefined
  read(frame:{type?:string;packet:unknown;seq?:number}):T|undefined
}
