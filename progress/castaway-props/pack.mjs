import { build } from "vite"
import fs from "node:fs"
import {exportsList} from "../../../castaway/tools/prop-recipes.mts"
import {preset} from "../../catalog.ts"
const read = name => JSON.parse(fs.readFileSync("output/prop-qa/"+name+".json")).items
const items = read("static").map(x=>({...x,group:"island",originalStats:x.before[0]}))
for(const x of read("dynamic")){
    const original = {...preset("assembly"), ...exportsList.get(x.id).asset}
    if(x.id==="campfire")original.parts=original.parts.slice(0,15)
    items.push({...x,original,originalStats:x.before})
}
fs.writeFileSync("output/prop-qa/all.json",JSON.stringify({items}))
const result = await build({
    configFile: false,
    build: { write: false, lib: { entry: "progress/castaway-props/inspect.js", formats: ["iife"], name: "FormaReview" } },
})
const script = (result[0] ?? result).output[0].code
fs.writeFileSync(
    "../castaway/progress/prop-review/Modelle.html",
    `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Forma · Castaway</title>
<style>
*{box-sizing:border-box}body{display:flex;flex-direction:column;background:#111922;color:#f1f5ff;font:15px 'Segoe UI',sans-serif;margin:auto;height:100dvh}
header,footer{padding:18px 4%;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
nav,aside{display:flex;gap:4px;flex-wrap:wrap}strong{font-size:13px;letter-spacing:3px;color:#84efd2}
button{color:#d0dbe7;padding:10px 15px;border-radius:10px;border:none;background:#223042;font:600 14px 'Segoe UI';cursor:pointer}
button:hover{background:#374a60}button[aria-pressed=true]{color:#10262d;background:#80e7cc}
main{flex:1;position:relative;background:radial-gradient(ellipse,#496079,#1a2331);min-height:290px;overflow:hidden}
canvas{position:absolute;inset:0;cursor:grab}canvas:active{cursor:grabbing}
h1{font-size:clamp(20px,3vw,34px);letter-spacing:-.04em;margin:0 0 6px}
section{position:absolute;top:5%;left:4%;z-index:1;pointer-events:none;text-shadow:0 2px 6px #101926}
output,span{color:#bdcbdd;font-size:13px}
@media(max-width:640px){button{padding:9px;font-size:13px}header,footer{padding:12px 3%}}
select{background:#223042;color:white;font:600 15px 'Segoe UI';border:none;border-radius:10px;padding:8px;max-width:60vw}
</style><header><strong>CASTAWAY / FORMA</strong><nav><button id="prev" aria-label="Zurück">←</button><select aria-label="Modell"></select><button id="next" aria-label="Weiter">→</button></nav><button id="reset">Ansicht zurücksetzen</button></header>
<main><section><h1>Modelle laden …</h1><output></output></section></main>
<footer><aside><button>Vorher</button><button>Nachher</button><button>Mittel</button><button>Fern</button></aside><span>Ziehen zum Drehen · Scrollen zum Zoomen · Rechts ziehen zum Verschieben</span></footer>
<script>${script.replaceAll("</script", "<\\/script")}</script></html>`
)
