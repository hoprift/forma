// A self-contained ES module for exported packs. Inject the installed public
// runtime and a pack reader so browser, server and tests share the same path.
export const gameModule = `export async function defineGame(Kern, { manifest, read, id, entities = {}, recipes, abilities, save }) {
    if (!manifest.files.includes("interactions.json")) throw Error("Missing interactions")
    const { version, instances } = await read("interactions.json")
    if (version !== 1 || !Array.isArray(instances)) throw Error("Invalid interactions")
    const actors = new Map(Object.entries(entities))
    for (const instance of instances) {
        if (actors.has(instance.id)) throw Error("Duplicate entity " + instance.id)
        actors.set(instance.id, instance.entity)
    }
    const navigation = manifest.navmesh ? Kern.createNavigation(await read("navmesh.json")) : null
    const rules = { version: 1, id: id + ":" + manifest.source.worldHash, entities: Object.fromEntries(actors), recipes, abilities }
    const state = Kern.createComponents(rules, save)
    return Object.freeze({
        ...state, navigation, instances,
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
