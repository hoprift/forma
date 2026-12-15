import * as T from "three"
import { schema, preset } from "./catalog"
import { build } from "./model"
import { level, ready } from "./quality"
import { batchLevels } from "./runtime.js"
export async function mount(scene: T.Scene, point: (d: number, x: number) => { p: T.Vector3; angle: number }, length: number) {
    const a = schema.parse(JSON.parse(sessionStorage.getItem("forma.preview") ?? "null") ?? preset("stall"))
    document.querySelector("h1")!.textContent = "Monte Sole / " + a.name
    await ready
    const m = build(a),
        size = m.geometry.boundingBox!.getSize(new T.Vector3())
    const transforms: T.Matrix4[] = []
    for (let d = 19; d < length; d += Math.max(28, size.x + 4)) {
        const side = transforms.length % 2 ? -1 : 1
        const { p, angle } = point(d, side * (11.7 + size.z / 2))
        transforms.push(new T.Matrix4().makeRotationY(angle - (side * Math.PI) / 2).setPosition(p))
    }
    const props = batchLevels([m, level(m, 1), level(m, 2)], transforms)
    scene.add(props.root)
    return props
}
