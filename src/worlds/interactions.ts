import { Vector3 } from "three"
import type { World } from "./schema"
import { TransformResolver } from "./transform"

/** Recompute from the final hierarchy so moving a linked prefab never leaves stale interaction points. */
export function interactions(world: World) {
    const transforms = new TransformResolver(world.groups)
    return world.props.flatMap(prop => {
        if (!prop.smart) return []
        if (prop.ref?.mode !== "pinned" || !prop.ref.revision) throw Error("Unpinned smart prop " + prop.id)
        const { sockets, anchor, binding, ...components } = prop.smart
        const matrix = transforms.world(prop)
        const points = Object.fromEntries(sockets.map(({ id, at }) =>
            [id, new Vector3(...at).applyMatrix4(matrix).toArray()] as const))
        return [{
            ...(binding && { binding }), id: prop.id, asset: prop.ref.asset, revision: prop.ref.revision, anchor, sockets: points,
            entity: { position: points[anchor], ...components },
        }]
    })
}
