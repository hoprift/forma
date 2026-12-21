const percentage = {default:100,min:0,max:100}
export const commonSettings = {
    graphics:{default:'medium',options:['low','medium','high','ultra']},
    cap:{default:0,options:[0,30,45,60,90,120,144,165,240]},
    targetFps:{default:0,options:[0,30,60,90,120,144,240]},
    showFps:{default:false}, muted:{default:false},
    hud:{default:100,min:65,max:150,integer:true},
    language:{default:'de',options:['de','en']},
    master:percentage, effects:percentage, music:percentage, world:percentage
}

function valid(rule,value){
    if(rule.validate)return rule.validate(value)
    if(rule.options)return rule.options.includes(value)
    if(typeof value!==typeof rule.default)return false
    if(typeof value==='number')return Number.isFinite(value) && (!rule.integer||Number.isInteger(value))
        && value>=(rule.min??-Infinity) && value<=(rule.max??Infinity)
    return typeof value==='string'||typeof value==='boolean'
}

const identity=value=>value
export function settingsFor(storage,game){
    return {create(categories,{key=(game==='apex'?'apex-':game+'.')+'settings.v2',migrate=identity}={}){
        let saved={}
        try { saved=JSON.parse(storage.getItem(key))||{} } catch { /* Session only. */ }
        if(typeof saved!=='object'||Array.isArray(saved))saved={}
        const source=migrate(saved)
        const rules=new Map(), listeners=new Set(), values={}, overrides=new Set()
        const shared=storage.shared
        for(const [category,fields] of Object.entries(categories)){
            for(const [name,field] of Object.entries(fields)){
                if(field===false)continue
                if(rules.has(name))throw Error('Duplicate setting '+name)
                const id=field===true?name:field.shared
                if(id&&!Object.hasOwn(commonSettings,id))throw Error('Unknown shared setting '+id)
                const rule={...commonSettings[id],...field,category,id}
                rules.set(name,rule)
                const local=Object.hasOwn(source,name)&&valid(rule,source[name])
                values[name]=local?structuredClone(source[name]):structuredClone(rule.default)
                if(!id||!shared)continue
                const remote=shared.get(id)
                const decoded=remote===undefined?undefined:(rule.decode??identity)(remote)
                if((Array.isArray(saved._settings?.overrides)&&saved._settings.overrides.includes(name)) ||
                    (!saved._settings && local && remote!==undefined && valid(rule,decoded) && decoded!==values[name])){
                    overrides.add(name)
                }else if(remote!==undefined && valid(commonSettings[id],remote) && valid(rule,decoded)){
                    values[name]=decoded
                }
            }
        }
        let previous=structuredClone(values)
        function save(){
            const changed=[]
            for(const [name,rule] of rules){
                if(!valid(rule,values[name]))throw TypeError('Invalid setting '+name)
                if(JSON.stringify(previous[name])!==JSON.stringify(values[name]))changed.push(name)
            }
            let persisted=true
            try {
                for(const name of changed){
                    const {id,encode=identity}=rules.get(name)
                    if(id&&shared&&!overrides.has(name)){
                        const value=encode(values[name])
                        if(valid(commonSettings[id],value))shared.set(id,value)
                    }
                }
                storage.setItem(key,JSON.stringify({...values,...(shared&&{_settings:{overrides:[...overrides]}})}))
            } catch { persisted=false }
            previous=structuredClone(values)
            if(changed.length)for(const listener of listeners)listener(values,changed)
            return persisted
        }
        // Seed an empty account from an existing profile only. Never publish defaults on launch.
        if(shared&&!saved._settings&&Object.keys(saved).length){
            for(const [name,{id}] of rules){
                if(id&&shared.get(id)===undefined&&valid(rules.get(name),source[name]))delete previous[name]
            }
            save()
        }
        return {
            values,save,rules,
            onChange(fn){listeners.add(fn);return ()=>listeners.delete(fn)},
            set(name,value){
                if(!rules.has(name)||!valid(rules.get(name),value))throw TypeError('Invalid setting '+name)
                values[name]=value
                return save()
            },
            override(name,enabled=true){
                const rule=rules.get(name)
                if(!rule?.id)throw Error('Not a shared setting')
                if(enabled)overrides.add(name)
                else {
                    overrides.delete(name)
                    const value=shared?.get(rule.id)
                    if(value!==undefined&&valid(rule,(rule.decode??identity)(value))){
                        values[name]=(rule.decode??identity)(value)
                    }
                }
                return save()
            },
            reset(category){
                for(const [name,rule] of rules)if(!category||category===rule.category)
                    values[name]=structuredClone(rule.default)
                return save()
            }
        }
    }}
}

export function standaloneSettings(game){
    let disk
    try {disk=globalThis.localStorage} catch { /* Disabled storage. */ }
    return settingsFor(disk??{},game)
}

export function inputCode(event){
    if(event.type==='wheel')return event.deltaY<0?'WheelUp':'WheelDown'
    return event.type==='mousedown'?'Mouse'+event.button:event.code
}

export function keyLabel(code,labels={}){
    return labels[code]||({ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓',Space:'Leertaste',
        Mouse0:'M1',Mouse1:'M3',Mouse2:'M2',WheelUp:'Rad ↑',WheelDown:'Rad ↓'})[code]||code.replace(/^(Key|Digit)/,'')
}

// Both single codes and fixed-length sets of alternate bindings are supported.
export function hotkeys(defaults,{held=[],fallback=[]}={}){
    const actions=Object.keys(defaults)
    const allowed=(action,code)=>typeof code==='string'&&/^[a-z0-9]{1,24}$/i.test(code)
        && !['Escape','Unidentified','F7','F8','F9'].includes(code)&&!code.startsWith('Meta')
        && !(held.includes(action)&&code.startsWith('Wheel'))
    const slots=value=>Array.isArray(value)?value:[value]
    function validate(map){
        if(!map||typeof map!=='object')return false
        const seen=new Set()
        return actions.every(a=>Array.isArray(map[a])===Array.isArray(defaults[a])
            && slots(map[a]).length===slots(defaults[a]).length
            && slots(map[a]).every(code=>allowed(a,code)&&!seen.has(code)&&seen.add(code)))
    }
    function restore(saved){
        const map={},used=new Set(actions.flatMap(a=>slots(saved?.[a])))
        for(const a of actions){
            const keys=slots(defaults[a]).map((code,i)=>{
                const old=slots(saved?.[a])[i]
                if(old!=null)return old
                const next=[code,...fallback,...Object.values(defaults).flat()].find(k=>!used.has(k)&&allowed(a,k))
                used.add(next)
                return next
            })
            map[a]=Array.isArray(defaults[a])?keys:keys[0]
        }
        return validate(map)?map:structuredClone(defaults)
    }
    const action=(map,code)=>actions.find(a=>slots(map[a]).includes(code))
    function bind(map,a,code,index=0){
        if(!actions.includes(a)||!allowed(a,code))return false
        const old=slots(map[a])[index], other=action(map,code)
        if(!old||(other!==undefined&&!allowed(other,old)))return false
        function put(key,i,value){
            if(Array.isArray(map[key]))map[key][i]=value
            else map[key]=value
        }
        if(other!==undefined)put(other,slots(map[other]).indexOf(code),old)
        put(a,index,code)
        return other===undefined?'assigned':'swapped'
    }
    return {action,bind,restore,validate,default:defaults}
}

// Headless menu. Section IDs and field definitions are independent of DOM and labels.
export function settingsMenu({sections=['graphics','controls','audio'],extra={},reset,preferences,aliases={}}={}){
    const pages=new Map()
    for(const entry of sections){
        const {id,fields=[]}=typeof entry==='string'?{id:entry}:entry
        if(!id||pages.has(id))throw Error('Invalid settings section')
        pages.set(id,[...fields])
    }
    // Derive a renderable form from the same rules used for persistence.
    for(const [key,rule] of preferences?.rules??[]){
        const id=aliases[rule.category]??rule.category
        if(!pages.has(id))pages.set(id,[])
        const type=rule.type??(rule.options?'select':typeof rule.default==='boolean'?'checkbox':
            typeof rule.default==='number'?'range':'custom')
        pages.get(id).push({...rule,key,type})
    }
    for(const [id,fields] of Object.entries(extra))pages.set(id,[...(pages.get(id)??[]),...fields])
    const ids=[...pages.keys()]
    if(!ids.length)throw Error('Empty settings menu')
    let active=ids[0]
    return {ids,get active(){return active},get fields(){return pages.get(active)},
        select(id,buttons,panels){
            if(!pages.has(id))throw Error('Unknown settings section '+id)
            active=id
            if(buttons)Array.from(buttons).forEach((el,i)=>el.setAttribute('aria-pressed',String(ids[i]===id)))
            if(panels)Array.from(panels).forEach((el,i)=>el.hidden=ids[i]!==id)
            return id
        },
        read(field){
            if(field.type==='checkbox')return field.checked
            const key=field.name||field.id
            if(field.type==='range'||typeof preferences?.values[key]==='number')return Number(field.value)
            return field.value
        },
        bind(field,changed){
            const name=field.name||field.id
            if(!preferences?.rules.has(name))throw Error('Unknown setting '+name)
            const refresh=()=>{
                if(field.type==='checkbox')field.checked=preferences.values[name]
                else field.value=preferences.values[name]
            }
            refresh()
            field.oninput=()=>{
                const saved=preferences.set(name,this.read(field))
                changed?.(name,saved)
            }
            return refresh
        },
        reset(id=active){
            if(!pages.has(id))throw Error('Unknown settings section')
            if(reset)return reset(id)
            if(!preferences)return
            for(const [key,rule] of preferences.rules){
                if((aliases[rule.category]??rule.category)===id)
                    preferences.values[key]=structuredClone(rule.default)
            }
            return preferences.save()
        }
    }
}

export function captureBinding(event,cancel,accept,invalid=()=>{}){
    event.preventDefault()
    event.stopImmediatePropagation()
    if(event.repeat)return
    const code=inputCode(event)
    if(code==='Escape')return cancel()
    if(!code||code==='Unidentified'||code.startsWith('Meta'))return invalid()
    return accept(code)
}
