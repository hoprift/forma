import fs from 'node:fs'
import assert from 'node:assert/strict'
const dir=import.meta.dirname+'/',out='output/riptide-props/'
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const a=read(out+'before/render.json'),b=read(out+'after/render.json')
const fmt=n=>n.toLocaleString('de-DE',{maximumFractionDigits:2})
const median=values=>{
 const v=[...values].sort((a,b)=>a-b)
 return (v[Math.floor(v.length/2)]+v[Math.ceil(v.length/2)-1])/2
}
const models=read(dir+'models.json')
const world=id=>read('../shooter/public/worlds/'+id+'/world.json')
const maps=['hafen','sirocco','nordkai','pelagos','zephyr','frostwerk','momiji']
const titles=['Cala Sol','Sirocco','Nordkai','Pelagos','Zephyr','Frostwerk','Momiji']
const summary=[], poses=[],assets=new Set()
for(const [i,map] of maps.entries()){
 const w=world(map)
 const ids=Object.keys(a).filter(k=>k.startsWith(map))
 for(const p of w.props)if(p.ref)assets.add(p.ref.asset)
 if(!ids.length)continue
 const c=read(dir+map+'-coverage.json')
 const m=read(dir+map+(['zephyr','hafen'].includes(map)?'-polish':'')+'-performance.json')
 const row=[titles[i],m.revision,c.blocks,c.added,m.measured.drawCalls,m.measured.triangles,...[a,b].map(x=>median(ids.flatMap(k=>x[k].times)))]
 summary.push(row)
 for(const k of ids){
  assert.deepEqual(a[k].pose,b[k].pose)
  assert.equal(a[k].gpu,b[k].gpu)
  poses.push({id:k,title:titles[i]+' · '+(1+Number(k.at(-1))),metric:[a,b].map(x=>[fmt(median(x[k].times))+' ms',x[k].calls+' Draw Calls',fmt(x[k].triangles)+' Dreiecke'].join('  ·  '))})
 }
}
for(const m of models)assert.ok(assets.has(m.asset))
console.log(summary,assets.size)
console.log([a,b].map(x=>median(Object.values(x).flatMap(y=>y.times))))
const table=(heads,rows)=>'<table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+fmt(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
const html=`<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Riptide · Props</title>
<style>body{background:#0e2029;color:#eef8fc;max-width:1080px;margin:auto;padding:3vw;font:16px/1.5 system-ui}h1{font-size:clamp(28px,5vw,58px);margin:0}h2,a,strong{color:#75ecd4}p{max-width:85ch}button,select{background:#203c49;color:white;border:1px solid #49858c;font:inherit;padding:9px;border-radius:6px;cursor:pointer}figure{position:relative;margin:16px 0}img{width:100%;display:block}#old{position:absolute;inset:0;clip-path:inset(0 50% 0 0)}input{width:100%;accent-color:#75ecd4}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:right;padding:8px;border-bottom:1px solid #314854}td:first-child,th:first-child{text-align:left}section{overflow:auto}small{color:#bad2dc}footer{margin:24px 0}</style>
<strong>RIPTIDE &nbsp; / &nbsp; FORMA &nbsp; / &nbsp; 02</strong><h1>Details im Spiel</h1>
<p>Der Ausgangsstand enthält die erste Grafiküberarbeitung. Die zweite Runde ergänzt 27 Bauteile an 341 Objekten, ersetzt 98 einfache Bauteile innerhalb der 610 Platzierungen und modelliert 2.351 Hafenobjekte neu. Momiji bleibt auf r10. In Frostwerk ändert sich nur die Färbung des Gebirges.</p>
<button id="prev">←</button> <select id="pick">${poses.map((x,i)=>'<option value="'+i+'">'+x.title+'</option>').join('')}</select> <button id="next">→</button>
<figure><img id="fresh" alt="Nachher"><img id="old" alt="Vorher"></figure>
<label>Links vorher · rechts nachher<input id="slider" type="range" min="0" max="100" value="50"></label>
<div id="info"></div>
<h2>Leistung und Platzierungen</h2>
<section>${table(['Karte','Rev.','Objekte','Teile','Calls¹','Dreiecke¹','Vorher ms','Nachher ms'],summary)}</section>
<p>¹ Forma-Export mit world_performance und measure. Die Bildwerte oben stammen aus dem Spiel einschließlich Schatten. Die Zeiten sind der Median der Renderdauer mit synchronem Pixelabruf bei 960 × 540 auf Hoch. Je Perspektive 8 Aufwärmbilder und 24 Messungen bei fester Kamera. Separate Durchläufe bei wechselnder Systemlast, keine FPS-Prognose für Partien.</p>
<small>${a.hafen0.gpu}</small>
<h2>Studio und Bibliothek</h2><a href="reference.png"><img src="reference.png" alt="Referenzen und neue Bauteile"></a>
<p>${[0,5,10,15,20,25].map(i=>'<a href="study'+i+'.png">Ansichten '+(i+1)+'–'+Math.min(27,i+5)+'</a>').join(' · ')}</p>
<section>${table(['Modell','Forma-ID','Rev.','Nah','Mittel','Fern'],models.map(m=>[m.name,m.asset,m.revision,...m.levels.map(l=>l.triangles)]))}</section>
<footer>Stand dieser Messung ist Cala Sol r7. Die drei damals offenen Importe wurden in r8 und r9 überarbeitet. Materialgruppen für Vegetation, Stein und Sichtprüfung bleiben erhalten. <a href="before/render.json">Rohdaten vorher</a> · <a href="after/render.json">nachher</a></footer>
<script>const poses=${JSON.stringify(poses)};function show(i){pick.selectedIndex=(i+poses.length)%poses.length;const p=poses[pick.selectedIndex];old.src='before/'+p.id+'.jpg';fresh.src='after/'+p.id+'.jpg';info.innerHTML='<a href="'+old.src+'">Vorher</a> &nbsp; '+p.metric[0]+'<br><a href="'+fresh.src+'">Nachher</a> &nbsp; '+p.metric[1]}
slider.oninput=()=>old.style.clipPath='inset(0 '+(100-slider.value)+'% 0 0)';pick.onchange=()=>show(pick.selectedIndex);prev.onclick=()=>show(pick.selectedIndex-1);next.onclick=()=>show(pick.selectedIndex+1);show(4)</script></html>`
fs.writeFileSync(out+'index.html',html)
