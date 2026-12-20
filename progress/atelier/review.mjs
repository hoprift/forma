import { build } from "vite"
import { chromium } from "playwright"
import fs from "node:fs"
const bundle = await build({
    configFile: false,
    build: { write: false, lib: { entry: "progress/atelier/view.js", formats: ["iife"], name: "Studio" } },
})
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
    await page.setContent(`<style>
body{margin:0;color:#eaf1f8;font:16px 'Segoe UI';background:#121920;padding:36px 44px}header{font-weight:700;font-size:33px;letter-spacing:-.7px}b{color:#65dfbf;font:700 13px 'Segoe UI';letter-spacing:2px;display:block;margin-bottom:8px}main{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}h2{font-size:20px;margin:15px 0 0}article{padding:10px 12px 12px;background:radial-gradient(ellipse at 50% 45%,#425061,#24303d 80%);border-radius:16px}img{display:block;width:100%;filter:drop-shadow(0 10px 7px #0004)}small{font-weight:600;display:block;color:#bbc8d6;padding:4px 8px}article.new small{color:#7df3cf}article.new{box-shadow:inset 0 0 0 1px #5feeca66}footer{margin-top:22px;color:#a6b6c3}
</style><b>FORMA &nbsp; / &nbsp; DESIGNSTUDIE 01</b><header>Vier Props im Vergleich</header><main></main><footer>Studio-Licht · Identischer Maßstab je Spalte · Original oben, Entwurf unten</footer>`)
    await page.addScriptTag({ content: (bundle[0] ?? bundle).output[0].code })
    await page.evaluate(
        async (data) => {
            const { preview } = window.studio
            await window.studio.ready
            const { items, refs } = data
            const main = document.querySelector("main")
            window.sheet = async (mode) => {
                main.innerHTML = ""
                const add = (a, label, v = "angle", l = 0, highlight = false) => {
                    const el = document.createElement("article")
                    if (highlight) el.className = "new"
                    el.innerHTML = "<small>" + label + "</small><img>"
                    el.lastChild.src = preview(a, v, mode === 2 ? 360 : 700, l)
                    main.append(el)
                }
                if (mode === 0) {
                    for (const i of items) main.insertAdjacentHTML("beforeend", "<h2>" + i.asset.name + "</h2>")
                    for (const i of items) add(i.original, "Original · v" + i.revision)
                    for (const i of items)
                        add(
                            i.asset,
                            "Entwurf · " + i.lods[0].triangles.toLocaleString("de-DE") + " Dreiecke",
                            "angle",
                            0,
                            true
                        )
                } else {
                    document.querySelector("header").textContent =
                        mode === 1 ? "Ansichten und Detailstufen" : "Vergleich mit Bibliotheksreferenzen"
                    document.querySelector("footer").textContent = "Forma · Studiovorschau"
                    if (mode === 1)
                        for (const i of items) {
                            add(i.asset, "Frontal", "front")
                            add(i.asset, "Seite", "side")
                            add(i.asset, "Mittel", "angle", 1)
                            add(i.asset, "Fern", "angle", 2)
                        }
                    if (mode === 2) {
                        main.style.gridTemplateColumns = "repeat(5,1fr)"
                        for (const a of [...refs, ...items.map((i) => i.asset)]) add(a, a.name)
                    }
                }
                await Promise.all([...document.images].map((i) => i.decode()))
            }
        },
        JSON.parse(fs.readFileSync("progress/atelier/data.json"))
    )
    for (const [i, name] of ["vergleich", "ansichten", "referenzen"].entries()) {
        await page.evaluate((n) => window.sheet(n), i)
        await page.locator("body").screenshot({ path: "progress/atelier/" + name + ".png" })
    }
} finally {
    await browser.close()
}
