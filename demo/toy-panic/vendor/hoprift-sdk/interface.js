import {captureBinding} from './settings.js'
import {germanKeyLabel} from './controls.js'

export function keyHints(el,hints,binding,t){
 el.replaceChildren()
 for(const [text,...keys] of hints){
  const group=el.ownerDocument.createElement('span')
  for(const key of keys){
   const keycap=el.ownerDocument.createElement('kbd')
   keycap.textContent=binding(key)
   group.append(keycap)
  }
  group.append(t(text))
  el.append(group)
 }
}

export function settingsDialog({dialog,menu,tabs,panels,body,cancel,openers,onOpen,closeButton}){
 for(const [index,tab] of tabs.entries())tab.onclick=()=>{
  cancel()
  menu.select(menu.ids[index],tabs,panels)
  body.scrollTop=0
 }
 tabs[0].click()
 for(const button of openers)button.onclick=()=>{onOpen();dialog.showModal()}
 closeButton.onclick=()=>dialog.close()
 dialog.onclick=e=>{
  const r=dialog.getBoundingClientRect()
  if(e.target===dialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))dialog.close()
 }
}

// Keep input and simulation at the display cadence. Count only drawn frames.
export function limitFrames({framePacer,frameStats,prefs,metrics,display}){
 const due=framePacer()
 const stats=frameStats()
 let last=0,since=0,cap
 return (now,render,mode)=>{
  const limit=mode==='paused'?Math.min(15,prefs.cap||15):prefs.cap
  if(cap!==limit){cap=limit;since=0}
  if(!due(now,limit))return
  render(last?Math.min(.1,(now-last)/1000):0)
  metrics?.sample(now)
  last=now
  if(!since||now-since>1800){stats.reset(now);since=now;return}
  const fps=stats.sample(now)
  if(fps!==undefined){
   if(prefs.showFps)display.textContent=fps+' FPS'
   since=now
  }
 }
}

const escapeText=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export function settingRows(ranges){
function slider(key){
  const [min,max,step,label]=ranges[key]
  return `<label class="st-row"><span>${escapeText(label)}</span><input type="range" min="${escapeText(min)}" max="${escapeText(max)}" step="${escapeText(step)}" name="${escapeText(key)}"><output data-for="${escapeText(key)}"></output></label>`
}
function toggle(key,text){
  return `<label class="st-row"><span>${escapeText(text)}</span><input type="checkbox" name="${escapeText(key)}"></label>`
}

return {slider,toggle}
}

export function createPreferencePanel({panel,menu,preferences,keys,tabs,group,formatRange,renderExtra,buttonAction,onClose,onChange}){
  const cfg=preferences.values
  const labels=Object.create(null)
  const keyLabel=code=>labels[code]??germanKeyLabel(code)
  const find=s=>panel.querySelector(s)
  const all=s=>panel.querySelectorAll(s)
  const status=find('[role=status]')
  let tab=0, binding=null
  // Physical codes stay stable. Show the legends printed on the active keyboard.
  navigator.keyboard?.getLayoutMap?.().then(layout=>{
    layout.forEach((value,code)=>{
      if(value.length===1 && value.trim() && !code.startsWith('Numpad'))labels[code]=value.toUpperCase()
    })
    if(panel.open)render()
    onChange(cfg)
  }).catch(()=>{})
  function select(index){
    tab=index
    menu.select(menu.ids[index],all('[data-tab]'),all('section'))
    find('.st-body').scrollTop=0
    status.textContent=''
    find('[data-reset]').title=tabs[tab]+' zurücksetzen'
  }
  function render(){
    for(const el of all('input,select')){
      const k=el.name,v=group(k)[k]
      if(el.type==='checkbox') el.checked=v
      else el.value=v
      if(el.type==='range'){
        el.style.setProperty('--value',((v-el.min)/(el.max-el.min)*100)+'%')
        find('[data-for="'+k+'"]').textContent=formatRange(k,v)
      }
    }
    for(const el of all('[data-bind]')){
      const k=el.dataset.bind
      el.textContent=k===binding?'…':keyLabel(cfg.bindings[k])
      el.classList.toggle('st-active',k===binding)
    }
    renderExtra?.()
  }
  function commit(msg='Gespeichert'){
    status.textContent=msg
    if(!preferences.save())status.textContent='Nur für diese Sitzung'
    render()
    onChange(cfg)
  }
  function close(){
    binding=null
    panel.close()
    onClose()
  }
  panel.oncancel=e=>{e.preventDefault();close()}
  panel.oninput=e=>{
    const el=e.target
    group(el.name)[el.name]=menu.read(el)
    commit()
  }
  let suppressClick=false
  panel.oncontextmenu=e=>e.preventDefault()
  panel.onauxclick=e=>e.preventDefault()
  panel.onclick=e=>{
    if(suppressClick&&e.detail){e.preventDefault();suppressClick=false;return}
    const btn=e.target.closest('button')
    if(!btn)return
    const d=btn.dataset
    if(d.tab!==undefined)select(+d.tab)
    if(d.close!==undefined||d.done!==undefined)close()
    if(d.bind){
      binding=d.bind
      status.textContent='Eingabe erwartet …'
      render()
    }
    buttonAction?.(d,commit)
    if(d.reset!==undefined){
      const ok=menu.reset()
      status.textContent=ok?tabs[tab]+' zurückgesetzt':'Nur für diese Sitzung'
      render()
      onChange(cfg)
    }
  }
  function capture(e){
    if(e.type==='mousedown')suppressClick=!!binding
    if(!binding||!panel.open)return
    captureBinding(e,()=>{
      binding=null;render();status.textContent='Abgebrochen'
    },code=>{
      const result=keys.bind(cfg.bindings,binding,code)
      if(!result){status.textContent='Zum Halten eine Taste wählen';return}
      binding=null
      commit(result==='swapped'?'Belegung getauscht':'Gespeichert')
    },()=>{status.textContent='Andere Taste wählen'})
  }
  for(const name of ['keydown','mousedown','wheel'])panel.addEventListener(name,capture,{capture:true,passive:false})
  return {
    action:code=>keys.action(cfg.bindings,code),
    open(){select(tab);render();panel.showModal()},
    close,
    get value(){return cfg},
    get isOpen(){return panel.open}
  }
}

export function preferenceBook({body,settings,configure,preview,menu,pages,content,defaults,actionNames,keys,validBindings,allowedKey,normalizeKey,keyName}){
  const events=new AbortController()
  const {signal}=events
  const capture={capture:true,signal}
  const scroll=Object.fromEntries(menu.ids.map(id=>[id,0]))
  let tab=menu.active
  let binding=''
  let pendingMouse=-1
  const held=new Set()
  const book=body.querySelector('.pref-book')
  const leaves=book.querySelector('.pref-leaves')
  const back=book.querySelector('[data-action="back"]')
  const feedback=book.querySelector('[data-feedback]')
  const resetButton=book.querySelector('[data-reset]')
  function say(text,error=false){
    feedback.textContent=text
    feedback.classList.toggle('missing',error)
  }
  function bindLabels(){
    for(const button of leaves.querySelectorAll('[data-bind]')){
      const code=button.dataset.bind
      button.textContent=binding===code?'Press a key …':keyName(settings,code)
      button.setAttribute('aria-label',actionNames[code]+' · '+button.textContent)
      button.classList.toggle('listening',binding===code)
    }
  }
  function sync(){
    for(const input of leaves.querySelectorAll('[data-setting]')){
      const id=input.dataset.setting
      const value=settings[id]??menu.fields.find(field=>field.key===id)?.default
      if(input.type==='radio') input.checked=input.value===value
      else if(input.type==='checkbox'){
        input.disabled=id==='shadows'&&settings.quality==='low'
        input.checked=!input.disabled&&!!value
      } else {
        input.value=String(value)
        const fill=(input.valueAsNumber-Number(input.min))/(Number(input.max)-Number(input.min))
        input.style.setProperty('--level',fill*100+'%')
        const percent=Math.round(input.valueAsNumber*100)+' %'
        input.setAttribute('aria-valuetext',percent)
        input.closest('label') .querySelector('output') .textContent=percent
      }
    }
    bindLabels()
  }
  function save(changes,message='Saved'){
    const ok=configure({...settings,...changes})
    sync()
    say(ok?message:message==='Saved'?'Active for this session only':message+' · This session only',!ok)
  }
  function open(next){
    scroll[tab]=leaves.scrollTop
    tab=menu.select(next,book.querySelectorAll('[data-tab]'))
    resetButton.title=pages[tab][0]+' reset'
    leaves.innerHTML=content(tab)
    sync()
    leaves.scrollTop=scroll[tab]
    say(tab==='sound'?'Click a speaker to preview a sound.':tab==='controls'?'Click a binding to change it.':'')
  }
  function cancel(){
    binding=''
    bindLabels()
    say('Input canceled')
  }
  function bind(code){
    const map={...(validBindings(settings.bindings)?settings.bindings:defaults)}
    const action=binding
    const other=keys.action(map,code)
    if(!allowedKey(code)||!keys.bind(map,action,code)||!validBindings(map)){
      say('Key unavailable. Choose another key or press Esc.',true)
      return
    }
    binding=''
    if(other===action){ bindLabels(); say('Binding unchanged'); return }
    save({bindings:map},other?actionNames[action]+' and '+actionNames[other]+' swapped.':actionNames[action]+' reassigned.')
  }

  book.addEventListener('input',e=>{
    e.stopPropagation()
    const field=e.target
    const id=field.dataset.setting
    if(!id)return
    const value=menu.read(field)
    save({[id]:value})
  },{signal})
  book.addEventListener('click',e=>{
    const button=(e.target).closest('button')
    if(!button||button===back)return
    const {tab:next,preview:key,bind:action}=button.dataset
    if(next)open(next)
    else if(key){
      preview(key)
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
        button.animate([{transform:'scale(1.16)'},{transform:'scale(1)'}],{duration:280})
    }else if(action){
      binding=action
      bindLabels()
      say(actionNames[action]+' · Press a key or mouse button. Esc cancels.')
    }else if(button===resetButton){
      const values=menu.reset()
      if(tab==='controls')values.bindings={...defaults}
      save(values,pages[tab][0]+' reset.')
    }
  },{signal})

  const swallow=(e)=>{e.preventDefault();e.stopImmediatePropagation()}
  window.addEventListener('keydown',e=>{
    if(held.has(e.code)){swallow(e);return}
    if(!binding&&e.code!=='Escape')return
    held.add(e.code)
    captureBinding(e,()=>binding?cancel():back.click(),code=>bind(normalizeKey(code)),()=>bind(''))
  },capture)
  window.addEventListener('keyup',e=>{
    if(held.delete(e.code)||binding)swallow(e)
  },capture)
  // Ignore the synthetic click following a captured pointer press, including on another tab.
  window.addEventListener('pointerdown',e=>{
    pendingMouse=-1
    if(!binding)return
    swallow(e)
    pendingMouse=e.button
    bind('Mouse'+e.button)
  },capture)
  for(const name of ['mousedown','mouseup','pointerup','click','auxclick','contextmenu']){
    window.addEventListener(name,e=>{
      if(binding||(pendingMouse>=0&&pendingMouse===e.button)){
        swallow(e)
        if(name==='click'||name==='auxclick')pendingMouse=-1
      }
    },capture)
  }
  window.addEventListener('blur',()=>{
    held.clear()
    pendingMouse=-1
    if(binding)cancel()
  },{signal})
  open(menu.active)
  book.querySelector('[data-tab][aria-pressed=true]')?.focus({preventScroll:true})
  return ()=>{events.abort()}
}

// Only confirmed server eliminations enter the feed. Keep the names as text,
// even when a player leaves or changes their display name after a round.
export function elimination(hit,state){
  if(!hit.killed||state?.phase!=='live')return
  const {players,you,mode}=state
  const me=players.find(p=>p.id===you)
  const killer=players.find(p=>p.id===hit.by)
  const victim=players.find(p=>p.id===hit.target)
  if(!me||!killer||!victim||killer===victim)return
  function person(p){
    const side=p===me?'self':mode==='2v2'&&p.team===me.team?'ally':'enemy'
    return {name:p.name,side}
  }
  return {killer:person(killer),victim:person(victim)}
}

export function createKillFeed(hud,{id="duel-feed",title="Eliminierungen",limit=3,lifetime=5000,verb=" killed "}={}){
  const feed=document.createElement('div')
  feed.id=id
  feed.setAttribute('role','log')
  feed.setAttribute('aria-label',title)
  hud.append(feed)
  const timers=new Map()
  function remove(row){
    clearTimeout(timers.get(row))
    timers.delete(row)
    row.remove()
  }
  function reset(){
    for(const row of timers.keys())remove(row)
  }
  function label({name,side}){
    const tag=document.createElement('bdi')
    tag.textContent=name
    tag.dataset.side=side
    return tag
  }
  function hit(data,state){
    const event=elimination(data,state)
    if(!event)return
    const {killer,victim}=event
    const row=document.createElement('div')
    row.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M12 2C6 2 2 6 2 12c0 3 1.5 5 5 6v3h3v-2h1v2h2v-2h1v2h3v-3c3.5-1 5-3 5-6 0-6-4-10-10-10ZM8 10a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Zm8 0a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Zm-4 4-1.5 3h3Z"/></svg>'
    row.append(label(killer),verb,label(victim))
    if(feed.childElementCount===limit)remove(feed.firstElementChild)
    feed.append(row)
    timers.set(row,setTimeout(()=>remove(row),lifetime))
  }
  return {hit,reset}
}

export function scoreboard(localPlayerName){
  const board=document.createElement('section')
  board.id='scoreboard'
  board.hidden=true
  board.setAttribute('aria-label','Spielerliste')
  board.innerHTML=`
    <table><thead><tr><th>Spieler</th><th>Ping</th><th>Kills</th><th>Tode</th></tr></thead>
    <tbody></tbody></table>`
  document.body.append(board)
  const rows=board.querySelector('tbody')
  let next=0,localName
  function show(visible){
    board.hidden=!visible
    next=0
    if(visible)localName=localPlayerName()
  }
  function update(state,kills){
    if(board.hidden||performance.now()<next)return
    next=performance.now()+200
    const players=state?[...state.players].sort((a,b)=>Number(b.id===state.you)-Number(a.id===state.you)):
      [{name:localName||'Du',score:kills}]
    const ranked=state?.mode==='ffa'
    board.querySelector('th').textContent=ranked?'Spieler · Siege':'Spieler'
    while(rows.rows.length>players.length)rows.deleteRow(-1)
    players.forEach((p,i)=>{
      const row=rows.rows[i]||rows.insertRow()
      const name=(state?.mode==='2v2'?(p.team?'B · ':'A · '):'')+p.name
      const cells=[ranked?p.score+' · '+name:name,p.ping==null?'—':p.ping+' ms',p.kills??p.score,p.deaths??0]
      cells.forEach((value,j)=>{
        const cell=row.cells[j]||row.insertCell()
        if(cell.textContent!==String(value))cell.textContent=value
      })
    })
  }
  return {show,update}
}
export function hudHidden(node,value){
  if(node.hidden!==!!value)node.hidden=!!value
}
export function hudText(node,text){
  if(node.textContent!==text)node.textContent=text
}
