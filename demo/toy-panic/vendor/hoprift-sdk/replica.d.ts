export function bindReplica(client:{readonly tick:number;receive(packet:unknown):'invalid'|'stale'|'gap'|'applied'},transport:{
    subscribe(listener:(packet:unknown)=>void):()=>void
    requestSnapshot():void
    onInvalid?():void
}):{dispose():void;resync():void}
