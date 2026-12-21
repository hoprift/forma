export function partyConnection(policy?:{windowMs?:number;attempts?:number;delay?:(attempt:number)=>number}):{
    connect(url:string|URL,options:{
        protocol?:string; timeout?:number; interval?:number; idle?:number
        ping?():void; open(ws:WebSocket):void; message(e:MessageEvent,ws:WebSocket):void
        disconnect(code?:number):void
    }):WebSocket
    close():void; accepted():void; cancelRetry():void
    readonly reconnecting:boolean; reconnect(resume:()=>void,expired:()=>void):void; send(data:string):boolean
}
