// Build an isolated development preview using only the modules imported by monte-sole.html.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { resolve, dirname, relative } from "node:path"
const root = resolve("../racing"),
    out = resolve(".racing"),
    seen = new Set()
function snapshot(file) {
    const id = relative(root, file)
    if (id.startsWith("..") || !/^([\w-]+[\\/])*[\w-]+\.(js|json|html)$/.test(id)) throw Error("Unexpected game dependency " + id)
    if (seen.has(id)) return
    seen.add(id)
    let text = readFileSync(file, "utf8")
    for (const [, dep] of text.matchAll(/(?:from\s*|import\s*\(?\s*)['"](\.[^'"]+\.(?:js|json))['"]/g)) snapshot(resolve(dirname(file), dep))
    if (id === "monte-sole.html") {
        text = text
            .replace("<title>", '<link rel="icon" href="data:,"><title>')
            .replace(/<a href=.*?<\/a>/, '<label>km/h <input id="speed" type="number" value="120" min="0" max="300" style="width:60px"></label>')
            .replace("dt*27", "dt*Math.max(0,Math.min(300,+el('speed').value))/3.6")
            .replace(
                "let d=0,time=0",
                `
 import {mount} from '../bridge.ts'
 const props = await mount(scene,point,length)
 el('meter').dataset.ready='1'
 let d=0,time=0`
            )
            .replace("renderer.render(scene,camera)", "props.update(camera);renderer.render(scene,camera)")
    }
    mkdirSync(dirname(resolve(out, id)), { recursive: true })
    writeFileSync(resolve(out, id), text)
}
snapshot(resolve(root, "monte-sole.html"))
console.log(seen.size + " game modules mirrored into .racing/")
