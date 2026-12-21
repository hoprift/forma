import {captureBinding,keyLabel} from './settings.js'

// Resolve the map on every edit because preference resets may replace it.
export function bindingsPanel({root,dialog,keys,bindings,label=String,keyName=keyLabel,save,onDraw,
    accept=(event,code)=>!event.ctrlKey&&!event.altKey&&!event.metaKey&&!['Enter','Tab'].includes(code)}){
    const create=tag=>root.ownerDocument.createElement(tag)
    let selected
    function cancel(){
        if(!selected)return
        const {button,text}=selected
        button.textContent=text
        button.classList.remove('listening')
        selected=null
    }
    function draw(){
        cancel()
        root.replaceChildren()
        for(const [action,value] of Object.entries(bindings())){
            const row=create('div'),name=create('span')
            name.textContent=label(action)
            row.append(name)
            for(const [index,code] of [value].flat().entries()){
                const button=create('button')
                button.type='button'
                button.textContent=keyName(code)
                button.ariaLabel=name.textContent+' · '+button.textContent
                button.onclick=()=>{
                    cancel()
                    selected={action,index,button,text:button.textContent}
                    button.textContent='…'
                    button.classList.add('listening')
                }
                row.append(button)
            }
            root.append(row)
        }
        onDraw?.()
    }
    function keydown(event){
        if(!selected)return
        captureBinding(event,cancel,code=>{
            if(!accept(event,code))return
            const {action,index}=selected
            if(keys.bind(bindings(),action,code,index)){save();draw()}
        })
    }
    dialog.addEventListener('keydown',keydown)
    dialog.addEventListener('close',cancel)
    return {draw,cancel,dispose(){
        cancel()
        dialog.removeEventListener('keydown',keydown)
        dialog.removeEventListener('close',cancel)
        root.replaceChildren()
    }}
}
