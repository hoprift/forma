import {keyLabel,inputCode} from './settings.js'

export function keyboardLabels(){
  const normalizeKey=(code)=>code==='ShiftRight'?'ShiftLeft':code==='ControlRight'?'ControlLeft':code
  const allowedKey=(code)=>/^(Key[A-Z]|Digit[0-9]|Space|ShiftLeft|ControlLeft|Tab|Enter|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Arrow(Left|Right|Up|Down)|Numpad([0-9]|Enter|Add|Subtract|Multiply|Divide|Decimal)|Mouse[0-4]|Comma|Period|Minus|Equal|Semicolon|Quote|Backquote|BracketLeft|BracketRight|Backslash|IntlBackslash|Slash)$/.test(code)

  const labels={
    ShiftLeft:'Shift',ControlLeft:'Ctrl',Enter:'Enter',Backspace:'Backspace',Delete:'Del',Insert:'Ins',
    Escape:'Esc',Home:'Home',End:'End',PageUp:'Page Up',PageDown:'Page Down',Mouse0:'Left click',Mouse1:'Mouse wheel',
    Mouse2:'Right click',Mouse3:'Mouse 4',Mouse4:'Mouse 5',Comma:',',Period:'.',Minus:'-',Equal:'=',
    Semicolon:';',Quote:"'",Backquote:'`',BracketLeft:'[',BracketRight:']',Slash:'/',Backslash:'\\',IntlBackslash:'<',
    NumpadAdd:'Num +',NumpadSubtract:'Num −',NumpadMultiply:'Num ×',NumpadDivide:'Num ÷',NumpadDecimal:'Num .',NumpadEnter:'Num ↵',
  }
  // Respect the active keyboard layout (e.g. German Y/Z) where the browser provides it.
  async function readLayout(){
    const keyboard=globalThis.navigator?.keyboard
    try {
      const map=await keyboard?.getLayoutMap?.()
      map?.forEach((value,code)=>{
        if(value.length===1&&value.trim()&&allowedKey(code)&&!code.startsWith('Numpad'))labels[code]=value==='ß'?value:value.toUpperCase()
      })
    } catch { /* Layout access is optional in embedded browsers. */ }
  }
  const short={ShiftLeft:'Shift',Space:'␣',Enter:'↵',Backspace:'⌫',Mouse0:'M1',Mouse1:'M3',Mouse2:'M2',Mouse3:'M4',Mouse4:'M5'}
  function keyName(settings,action,compact=false){
    const code=settings.bindings?.[action]??action
    return (compact&&short[code])||keyLabel(code,labels).replace(/^Numpad/,'Num ')
  }
  return {normalizeKey,allowedKey,keyName,readLayout}
}
/** Mouse deltas for one simulation frame. Movement consumes the values and sets
 * them back to zero. No smoothing tail is carried into later frames. */
export function lookInput(canvas, signal, inputFocus) {
  const doc = canvas.ownerDocument ?? globalThis.document
  const win = doc?.defaultView ?? window
  const look = {x: 0, y: 0, zoom: 0}
  let locked = doc?.pointerLockElement === canvas
  let resetAt = -Infinity
  let lastMotion = -Infinity
  let drag

  function clear() {
    look.x = look.y = look.zoom = 0
    drag = undefined
    locked = doc?.pointerLockElement === canvas
    resetAt = performance.now()
    lastMotion = -Infinity
  }

  const active=inputFocus(win,clear,signal,doc)

  // Drag fallback requires a press on this canvas. A button already held
  // over a menu must never start a turn when the menu disappears.
  canvas.addEventListener('mousedown', e => {
    if (!doc?.pointerLockElement && active(e)) drag = {x:e.clientX, y:e.clientY}
  }, {signal})
  win.addEventListener('mouseup', () => { drag = undefined }, {signal})
  win.addEventListener('mousemove', e => {
    if ((doc?.pointerLockElement === canvas) !== locked) clear()
    if (!active(e)) return
    let x = e.movementX, y = e.movementY
    if (!locked) {
      if (!drag || doc?.pointerLockElement || !e.buttons || e.target !== canvas) {
        drag = undefined
        return
      }
      x = e.clientX - drag.x
      y = e.clientY - drag.y
      drag.x = e.clientX
      drag.y = e.clientY
    }
    const distance = Math.hypot(x,y)
    if (!Number.isFinite(distance) || distance === 0) return
    const elapsed = e.timeStamp - lastMotion
    lastMotion = e.timeStamp
    // Warps to the centre can arrive just after the lock callback, or in
    // the middle of a stream of small events. Reject the entire outlier.
    const limit = locked && e.timeStamp - resetAt < 55 ? 24 :
      Math.min(224, 52 + 8 * Math.max(0,elapsed))
    if (distance > limit) return
    // Bound a backlog after a slow frame without changing ordinary deltas
    // or the direction of diagonal movement.
    const dx = look.x+x, dy = look.y+y
    const scale = Math.max(1,Math.hypot(dx,dy)/128)
    look.x = dx/scale
    look.y = dy/scale
  }, {signal})
  canvas.addEventListener('wheel', e => {
    if (!active(e) || e.ctrlKey || !Number.isFinite(e.deltaY)) return
    look.zoom = Math.max(-2,Math.min(2,look.zoom+Math.sign(e.deltaY)))
    e.preventDefault()
  }, {signal, passive:false})
  signal.addEventListener('abort', clear, {once:true})
  return {look, clear}
}
const labels = {
  ShiftLeft:'Shift',ShiftRight:'Shift R',ControlLeft:'Strg',ControlRight:'Strg R',Space:'Leertaste',
  AltLeft:'Alt',AltRight:'Alt Gr',CapsLock:'Feststell',Backspace:'Zurück',Enter:'Enter',
  ArrowUp:'↑',ArrowLeft:'←',ArrowRight:'→',ArrowDown:'↓',Mouse0:'M1',Mouse1:'M3',Mouse2:'M2',
  Mouse3:'M4',Mouse4:'M5',WheelUp:'Rad ↑',WheelDown:'Rad ↓',Delete:'Entf',Insert:'Einfg',
  PageUp:'Bild ↑', PageDown:'Bild ↓',Home:'Pos1',End:'Ende'
}
export function germanKeyLabel(code){
  return keyLabel(code,labels).replace(/^Numpad/,'Num ')
}

export function drawCrosshair(element, crosshair){
  const {color,gap,length,thickness,dot,outline}=crosshair
  element.classList.add('rt-sight')
  element.style.setProperty('--sight-color',color)
  element.style.setProperty('--sight-gap',gap+'px')
  element.style.setProperty('--sight-size',length+'px')
  element.style.setProperty('--sight-width',thickness+'px')
  element.style.setProperty('--sight-shadow',outline?'0 0 0 1px #041422d9':'none')
  element.innerHTML='<span></span>'.repeat(4)+(dot?'<span></span>':'')
}
// Pointer lock can report a cursor warp as one large relative movement.
// Check individual samples so a whole frame of fast motion still gets through.
export function lookDelta(event){
  const samples=event.getCoalescedEvents?.()
  let x=0,y=0
  for(const {movementX:dx,movementY:dy} of samples?.length?samples:[event]){
    if(Math.hypot(dx,dy)<=512){
      x+=dx
      y+=dy
    }
  }
  return {x,y}
}

export function bindInput(target,input) {
  const controller=new AbortController()
  for(const name of ['keydown','keyup','mousedown','mouseup','wheel']){
    target.addEventListener(name,e=>{
      if(name==='wheel'&&!e.deltaY)return
      const code=name==='mouseup'?'Mouse'+e.button:inputCode(e)
      input(code,name.endsWith('down')||name==='wheel',e)
      if(name==='wheel')input(code,false,e)
    },{signal:controller.signal,passive:false})
  }
  return ()=>controller.abort()
}

export function standardGamepad(){
  if(!globalThis.document?.hasFocus())return
  try { return navigator.getGamepads?.().find(p=>p?.mapping==='standard') }
  catch { return undefined }
}

export function touchButtons(elements,press,release){
  const controller=new AbortController()
  const held=new Map()
  function up(e){
    const key=held.get(e.pointerId)
    if(!held.delete(e.pointerId))return
    if(![...held.values()].includes(key))release(key)
  }
  for(const button of elements){
    const options={signal:controller.signal}
    button.addEventListener('pointerdown',e=>{
      const key=button.dataset.key
      if(!key)return
      button.setPointerCapture(e.pointerId)
      held.set(e.pointerId,key)
      press(key)
    },options)
    for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,up,options)
  }
  return ()=>{
    controller.abort()
    for(const key of new Set(held.values()))release(key)
    held.clear()
  }
}

// Text, progress and conditional HUD elements are bound to a single frame snapshot.
export function bindHud(fields){
  const entries=Object.entries(fields)
  return state=>{
    for(const [name,{element,read,format}] of entries){
      const value=read?read(state):state[name]
      if(typeof value==='boolean')element.hidden=!value
      else if(element.tagName==='PROGRESS'||element.tagName==='METER'){
        if(!Number.isFinite(value))throw Error('Invalid HUD meter '+name)
        element.value=value
      }else{
        const text=format?format(value):String(value??'')
        if(element.textContent!==text)element.textContent=text
      }
    }
  }
}
export function directionInput(target,{signal,buttons,horizontal=false}){
  const codes=['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].slice(0,horizontal?2:4)
  const keys=new Set(), touch=new Set(), nodes=[]
  const clear=()=>{ keys.clear(); touch.clear() }
  const pressed=code=>Number(keys.has(code)||touch.has(code))
  const state={
    get x(){return pressed('ArrowRight')-pressed('ArrowLeft')},
    get y(){return pressed('ArrowUp')-pressed('ArrowDown')},
    clear
  }
  if(signal.aborted)return state
  function key(event){
    if(!codes.includes(event.code))return
    event.preventDefault()
    if(event.type==='keydown')keys.add(event.code)
    else keys.delete(event.code)
  }
  target.addEventListener('keydown',key,{signal})
  target.addEventListener('keyup',key,{signal})
  target.addEventListener('blur',clear,{signal})
  if(buttons)codes.forEach((code,i)=>{
    const node=buttons.ownerDocument.createElement('button')
    node.type='button'
    node.dataset.key=code
    node.setAttribute('aria-label',code)
    node.textContent='←→↓↑'[i]
    node.style.touchAction='none'
    nodes.push(node)
    buttons.append(node)
  })
  const stop=touchButtons(nodes,code=>touch.add(code),code=>touch.delete(code))
  signal.addEventListener('abort',()=>{
    stop()
    for(const node of nodes)node.remove()
    clear()
  },{once:true})
  return state
}
