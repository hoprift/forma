import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {build,stats} from '../../model.ts'
import {racingLevel} from '../../src/game/racing-lod.ts'
import {ready,level,dispose} from '../../quality.ts'
const $=id=>document.getElementById(id)
async function start(){
 await ready
 const bin=Uint8Array.from(atob($('data').textContent),s=>s.charCodeAt(0))
 const {items,tracks}=await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
 const renderer=new T.WebGLRenderer({antialias:true,alpha:true})
 renderer.setPixelRatio(Math.min(2,devicePixelRatio))
 const stage=$('stage')
 stage.prepend(renderer.domElement)
 const camera=new T.PerspectiveCamera(32,1,.005,200)
 const controls=new OrbitControls(camera,renderer.domElement)
 controls.minDistance=.5;controls.maxDistance=40
 const scenes=[0,1].map(()=>{
  const scene=new T.Scene()
  const sun=new T.DirectionalLight(0xfff2d9,2.24),fill=new T.DirectionalLight(0xd0eaff,1.22)
  sun.position.set(5,9,5);fill.position.set(-4,5,-4)
  scene.add(new T.HemisphereLight(0xfffaff,0xffe6de,1.64),sun,fill)
  return scene
 })
 let meshes=[],item,mode=0
 function draw(){
  const w=Math.floor(stage.clientWidth/2),h=stage.clientHeight
  renderer.setScissorTest(true)
  scenes.forEach((s,i)=>{
   renderer.setScissor(i*w,0,w,h);renderer.setViewport(i*w,0,w,h)
   renderer.render(s,camera)
  })
 }
 function reset(){
  controls.target.set(0,0,0)
  camera.position.set(.66,.38,1).normalize().multiplyScalar(7.5*Math.max(1,1/camera.aspect))
  controls.update();draw()
 }
 function resize(){
  const w=stage.clientWidth,h=stage.clientHeight
  renderer.setSize(w,h)
  camera.aspect=w/(2*h);camera.updateProjectionMatrix();reset()
 }
 function show(fit=true){
  if(!$('model').value)return
  item=items[+$('model').value]
  const scale=3/Math.max(...item.before.size)
  meshes.forEach((m,i)=>{scenes[i].remove(m);dispose(m)})
  meshes=[item.original,item.asset].map((a,i)=>{
   const base=build(a),m=mode?(i?racingLevel:level)(base,mode):base
   if(m!==base)dispose(base)
   m.scale.setScalar(scale);m.position.y=-item.before.size[1]*scale*.5
   scenes[i].add(m)
   $('label'+i).textContent=(i?'Nachher':'Vorher')+' · r'+(i?item.next:item.revision)
   $('tri'+i).textContent=stats(m).triangles.toLocaleString('de-DE')+' Dreiecke'
   return m
  })
  $('title').textContent=item.name
  $('meta').textContent=item.levels[0].size.join(' × ')+' m  ·  '+item.id
  $('wire').onchange()
  if(fit)reset();else draw()
 }
 function filter(){
  const text=$('search').value.toLowerCase(),track=$('course').value
  $('model').replaceChildren()
  items.forEach((x,i)=>{
   if(x.courses.includes(track)&&(x.name+' '+x.id).toLowerCase().includes(text))$('model').add(new Option(x.name,i))
  })
  $('count').textContent=$('model').length+' Modelle'
  if(!$('model').length){$('title').textContent='Kein Treffer';stage.style.visibility='hidden';$('meta').textContent='';return}
  stage.style.visibility='visible'
  show()
 }
 $('wire').onchange=()=>{meshes.forEach(m=>m.material.wireframe=$('wire').checked);draw()}
 $('level').onchange=()=>{mode=+$('level').value;show(false)}
 $('model').onchange=()=>show()
 $('search').oninput=filter
 $('reset').onclick=reset
 for(const [id,delta] of [['prev',-1],['next',1]])$(id).onclick=()=>{
  const s=$('model');if(!s.length)return
  s.selectedIndex=(s.selectedIndex+delta+s.length)%s.length;show()
 }
 function change(){
  $('search').value=''
  const id=$('course').value,t=tracks[id]
  $('game').hidden=!t.before
  $('studio').href='studio/'+id+'-0.jpg'
  $('sheets').replaceChildren()
  for(const [i,label] of t.sheets.entries()){
   const a=document.createElement('a');a.textContent=label;a.href='studio/'+id+'-'+(i+1)+'.jpg';a.target='_blank';$('sheets').append(a)
  }
  if(t.before){
   $('old').src='before/'+id+'.jpg';$('updated').src='after/'+id+'.jpg'
   $('measure').textContent=t.before.toLocaleString('de-DE')+' → '+t.after.toLocaleString('de-DE')+' Dreiecke im Bild · '+((t.after/t.before-1)*100).toFixed(1).replace('.',',')+' % Änderung'
  }
  filter()
 }
 $('compare').oninput=()=>$('old').style.clipPath='inset(0 '+(100-$('compare').value)+'% 0 0)'
 Object.entries(tracks).forEach(([id,v])=>$('course').add(new Option(v.name,id)))
 $('course').onchange=change
 controls.addEventListener('change',draw)
 new ResizeObserver(resize).observe(stage)
 resize();change()
 $('model').value=String(items.findIndex(x=>x.name==='Coast Lowrider Cherry'));show()
}
start().catch(e=>{$('title').textContent=e.message;console.error(e)})
