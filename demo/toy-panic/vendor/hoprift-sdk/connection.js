// Protocol adapters decide when the server has actually accepted a seat.
export function partyConnection({windowMs=Infinity,attempts=Infinity,delay=()=>800}={}){
    let deadline,attempt=0
    function reset(){
        deadline=undefined
        attempt=0
        clearTimeout(retry)
    }
    function reconnect(resume,expired){
        deadline??=performance.now()+windowMs
        const remaining=deadline-performance.now()
        if(remaining<=0||attempt>=attempts)return expired()
        clearTimeout(retry)
        const pause=Math.min(delay(attempt++),remaining)
        retry=setTimeout(()=>{
            if(performance.now()>=deadline)expired()
            else resume()
        },pause)
    }
    let current, handshake, heartbeat, retry, last=0
    function clear(){
        clearTimeout(handshake)
        clearInterval(heartbeat)
        clearTimeout(retry)
    }
    function detach(){
        clear()
        const ws=current
        current=undefined
        ws?.close()
    }
    function connect(url,{protocol,timeout=9000,interval=3000,idle,ping,open,message,disconnect}){
        detach()
        const ws=current=protocol?new WebSocket(url,protocol):new WebSocket(url)
        function lost(event){
            if(current!==ws)return
            detach()
            disconnect(event?.code)
        }
        handshake=setTimeout(lost,Math.min(timeout,deadline===undefined?Infinity:deadline-performance.now()))
        ws.onopen=()=>{
            if(current!==ws)return
            last=performance.now()
            open(ws)
            if(current!==ws||!ping)return
            ping()
            if(current===ws)heartbeat=setInterval(()=>{
                if(current!==ws)return
                if(idle&&performance.now()-last>=idle)return lost()
                ping()
            },interval)
        }
        ws.onmessage=e=>{
            if(current!==ws)return
            last=performance.now()
            message(e,ws)
        }
        ws.onclose=lost
        return ws
    }
    return {connect,reconnect,
        get reconnecting(){return deadline!==undefined},
        close(){detach();reset()},
        accepted(){clearTimeout(handshake);reset()},
        cancelRetry:reset,
        send(data){if(current?.readyState!==WebSocket.OPEN)return false;current.send(data);return true}}
}
