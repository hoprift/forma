/**
 * Composited terrain per world for the Node side (ops, CLI, MCP): cached and updated incrementally between calls,
 * at most 3 worlds. settle() puts terrain-linked objects onto the surface after any change.
 */
import { TerrainState } from "../terrain/compose"
import { settle } from "../terrain/edits"
export { settle }
import { nodeStore } from "../terrain/tiles-node"
import type { World } from "../worlds/schema"

const sessions = new Map<string, TerrainState>()
export function terrainState(w: World): TerrainState {
    let st = sessions.get(w.id)
    if (!st) {
        st = new TerrainState(nodeStore())
        sessions.set(w.id, st)
        while (sessions.size > 3) sessions.delete(sessions.keys().next().value!)
    }
    st.update(w)
    return st
}
/** A fresh state registered for a world that gets its first terrain. */
export function newTerrainState(id: string) {
    const st = new TerrainState(nodeStore())
    sessions.set(id, st)
    while (sessions.size > 3) sessions.delete(sessions.keys().next().value!)
    return st
}
export function dropTerrainState(id?: string) {
    if (id) sessions.delete(id)
    else sessions.clear()
}
/** Settle a world before saving (world_* ops): no-op without terrain or linked objects. */
export function settleWorld(w: World): World {
    if (!w.terrain) return w
    if (![...w.buildings, ...w.blocks, ...w.props, ...w.markers].some((x) => x.ground)) return w
    return settle(w, terrainState(w)).world
}
