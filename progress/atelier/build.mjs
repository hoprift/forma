import { draft, sources } from "./design.mjs"
import { preset } from "../../catalog.ts"
import { entriesForId } from "../../library.ts"
import { build, stats } from "../../model.ts"
import { audit, level, ready } from "../../quality.ts"
import { glb } from "../../glb.ts"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import fs from "node:fs"
process.chdir(import.meta.dirname)
process.env.FORMA_LIBRARY = "../../library"
await ready
const items = []
const read = (id, rev) => entriesForId(id).find((e) => e.revision === rev).asset
for (const { id, revision, design } of sources) {
    const original = read(id, revision),
        asset = draft(original, design),
        base = build(asset)
    const lods = []
    console.log(asset.name, asset.parts.length, stats(build(original)).triangles, base.userData.kernel)
    for (let i = 0; i < 3; i++) {
        const mesh = i ? level(base, i) : base,
            report = audit(mesh)
        const data = await glb(asset, i)
        const { scene } = await new GLTFLoader().parseAsync(data, "")
        const g = scene.children[0].geometry
        if ((g.index?.count ?? g.attributes.position.count) / 3 !== report.triangles || !g.attributes.color)
            throw Error("GLB mismatch")
        console.log(i, report.triangles, report.size, report.warnings)
        lods.push(report)
        if (!i) fs.writeFileSync(design.name + ".glb", new Uint8Array(data))
    }
    fs.writeFileSync(design.name + ".json", JSON.stringify({ id, baseRevision: revision, asset }, null, 2))
    items.push({ id, revision, original, asset, lods, originalStats: stats(build(original)) })
}
const refs = ["stall", "bench", "lamp"].map(preset)
for (const prefix of ["97b4ac", "e41b94", "86a048"])
    refs.push(
        read(
            fs
                .readdirSync("../../library")
                .find((x) => x.startsWith(prefix))
                .slice(0, 36),
            2
        )
    )
fs.writeFileSync(
    "report.json",
    JSON.stringify(
        items.map(({ asset, original, ...info }) => ({ name: asset.name, ...info })),
        null,
        2
    )
)
fs.writeFileSync("data.json", JSON.stringify({ items, refs }))
