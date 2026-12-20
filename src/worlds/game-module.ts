// A self-contained ES module for exported packs. Inject the installed public
// runtime and a pack reader so browser, server and tests share the same path.
export const gameModule = `export async function defineGame(Kern, { manifest, read, id, entities = {}, recipes, abilities, save, periodic, consumables = {}, effects, animate, hud, player }) {
    if (!manifest.files.includes("interactions.json")) throw Error("Missing interactions")
    const { version, instances } = await read("interactions.json")
    if (version !== 1 || !Array.isArray(instances)) throw Error("Invalid interactions")
    const actors = new Map(Object.entries(entities))
    const food = Object.create(null)
    const byId = new Map()
    for (const instance of instances) {
        if (actors.has(instance.id)) throw Error("Duplicate entity " + instance.id)
        actors.set(instance.id, instance.entity)
        byId.set(instance.id, instance)
        const b = instance.binding
        if (b?.nutrition) {
            if (food[b.item] && food[b.item].amount !== b.nutrition) throw Error("Conflicting nutrition " + b.item)
            food[b.item] = {attribute:"hunger",amount:b.nutrition,max:100}
        }
    }
    const navigation = manifest.navmesh ? Kern.createNavigation(await read("navmesh.json")) : null
    const rules = { version: 1, id: id + ":" + manifest.source.worldHash, entities: Object.fromEntries(actors), recipes, abilities, periodic, consumables:{...food,...consumables} }
    const state = Kern.createComponents(rules, save)
    const listeners = new Set()
    function prompt(actor, snapshot = state.read()) {
        const origin = snapshot[actor]?.position
        if (!origin) return null
        let closest = Infinity, result = null
        for (const {id, binding, entity} of instances) {
            if (!binding || (binding.item && !snapshot[id].inventory[binding.item])) continue
            const at = snapshot[id].position
            const d = Math.hypot(...at.map((v,i)=>v-origin[i]))
            if (d <= entity.interaction.range && d < closest) {
                closest = d
                result = {target:id, label:binding.prompt, action:entity.interaction.action}
            }
        }
        return result
    }
    function refresh(event) {
        for (const notify of listeners) notify(event)
        if (player && hud) {
            const snapshot = state.read()
            hud({...snapshot[player],prompt:prompt(player,snapshot)?.label ?? ""})
        }
    }
    function dispatch(command) {
        const event = state.dispatch(command)
        refresh(event)
        const prop = event.type === "interact" && byId.get(event.target)
        if (prop?.binding) {
            animate?.({actor:event.actor, target:event.target, animation:prop.binding.animation, sockets:prop.sockets})
            effects?.event({type:"impact", material:prop.binding.material, position:prop.entity.position})
        }
        return event
    }
    refresh()
    return Object.freeze({
        ...state, navigation, instances, prompt, dispatch,
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
        interact(actor, target = prompt(actor)?.target) {
            const binding = byId.get(target)?.binding
            if (!binding) throw Error("No bound interaction")
            const take = binding.item ? {[binding.item]:1} : undefined
            return dispatch({type:"interact",actor,target,take})
        },
        advance(tick) {
            const events = state.advance(tick) ?? []
            for (const event of events) refresh(event)
            return events
        },
        planNpc(request) {
            if (!navigation) throw Error("Missing navigation")
            return Kern.planNpc(navigation, request)
        },
        publisher(stream, fields) {
            const host = Kern.createReplicaHost(stream, fields)
            return { snapshot: host.snapshot, publish: tick => host.publish(tick, state.read()) }
        }
    })
}
`
