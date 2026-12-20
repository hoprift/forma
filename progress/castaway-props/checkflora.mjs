import { design } from "./flora.mjs"
import { audit, level, ready } from "../../quality.ts"
import { build, stats } from "../../model.ts"
import fs from "node:fs"
import {Vector3} from "three";await ready
const w = JSON.parse(fs.readFileSync("../castaway/forma/worlds/castaway.15.json"))
const files = fs.readdirSync("library")
for (const i of [0, 1, 3, 6, 9, 16]) {
    const id = [...new Set(w.props.map((x) => x.ref.asset))][i],
        p = w.props.find((x) => x.ref.asset === id)
    const read = (x) => JSON.parse(fs.readFileSync("library/" + x)).asset
    const asset = design(i, read(id + "." + p.ref.revision + ".json"), read(files.filter((f) => f.startsWith(id)).at(-1)))
    const size=a=>build(a).geometry.boundingBox.getSize(new Vector3())
    for(const a of [asset,asset.distanceModel]) {
       const s=size(read(id + "." + p.ref.revision + ".json")).divide(size(a))
       for(const p of a.parts) for(const v of p.mesh.v){v[0]*=s.x;v[1]*=s.y;v[2]*=s.z}
    }
    const m=build(asset)
    console.log(
        i,
        stats(m).size,
        [m, level(m, 1), level(m, 2)].map((x) => [audit(x).triangles, audit(x).warnings])
    )
}


