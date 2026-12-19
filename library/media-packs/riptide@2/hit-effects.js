import {uploadInstances} from './feedback.js'
import {BoxGeometry, Color, InstancedMesh, MeshBasicMaterial, Object3D, OctahedronGeometry, Vector3} from 'three'

const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')

// Each line describes one slice of the standing figure. Release the helmet
// first, then the shoulders and boots, like a scan moving down.
const rows=[
  '  ###  ',' ##### ',' ##### ','  ###  ',
  '#######','#######','#######','# ### #','# ### #',
  ' ##### ','  ###  ',' ## ## ',' ## ## ',' ## ## ',
  ' ## ## ',' ## ## ',' ## ## ',' ## ## '
]
function createDissolve(){
  const cells=[]
  rows.forEach((line,i)=>{
    for(let col=0;col<line.length;col++)if(line[col]==='#'){
      const depth=i<7||Math.abs(col-3)<2?.088:.052
      for(const z of [-depth,depth]){
        const angle=cells.length*2.39996,speed=.15+Math.random()*.61
        cells.push({x:(col-3)*.095,y:(rows.length-i-.5)/rows.length,z,delay:i*.013,
          dx:Math.sin(angle)*speed,dz:Math.cos(angle)*speed,dy:.55+Math.random()*1.04,
          spin:Math.random()*6-3,life:.36+Math.random()*.32})
      }
    }
  })
  const slots=Array.from({length:3},()=>({origin:new Vector3(),age:1}))
  let next=0
  const cubes=new InstancedMesh(new BoxGeometry(),new MeshBasicMaterial({toneMapped:false}),cells.length*slots.length)
  cubes.name='Dissolving holograms'
  cubes.frustumCulled=false
  const node=new Object3D(),color=new Color(),white=new Color(0xfffdf4)
  const tones=[0x007e89,0x24f2de,0x87fff2,0xf75d17,0xffac20,0xffea6a].map(c=>new Color(c))
  function reset(){
    cubes.count=0
    cubes.visible=false
    for(const slot of slots)slot.age=1
  }
  function start(origin,head,height){
    const slot=slots[next]
    next=(next+1)%slots.length
    slot.age=0
    slot.origin.copy(origin)
    slot.head=head
    slot.height=height
  }
  function update(dt){
    let count=0
    for(const slot of slots){
      if(slot.age>=1)continue
      slot.age+=dt
      for(let i=0;i<cells.length;i++){
        const f=cells[i]
        const t=Math.max(0,(slot.age-f.delay)/f.life)
        if(t>=1)continue
        const size=.094*(1-t*t)
        const push=t*(1.55-.55*t)
        node.position.set(f.x+f.dx*push,f.y*slot.height+f.dy*t*t,f.z+f.dz*push).add(slot.origin)
        node.rotation.set(t*f.spin,t*4,f.spin*t*2)
        node.scale.set(size,size*slot.height/1.81,size*(1.62-t))
        node.updateMatrix()
        color.copy(tones[(slot.head?3:0)+i%3]).lerp(white,Math.max(0,1-Math.abs(t-.13)*7))
        cubes.setMatrixAt(count,node.matrix)
        cubes.setColorAt(count++,color)
      }
    }
    cubes.count=count
    cubes.visible=count>0
    uploadInstances(cubes,count)
  }
  return {cubes,start,update,reset}
}

function createNumbers(){
  const hud=typeof document==='undefined'?null:document.getElementById('rt-hud')
  const projected=new Vector3()
  const labels=[]
  function add(position,feet,damage,head,killed){
    if(!hud||!Number.isFinite(damage)||damage<=0)return
    const key=feet||position
    let label=labels.find(n=>n.target===key&&n.age<.26)
    if(!label){
      label=labels.find(n=>n.age>=.9)
      if(!label&&labels.length<10){
        const el=document.createElement('span')
        el.className='rt-damage-number'
        el.style.cssText='position:absolute;left:0;top:0;font:var(--ui-display);font-size:clamp(20px,3.2vh,30px);letter-spacing:-.04em;text-shadow:0 2px 0 #07192c,0 0 5px #07192c;-webkit-text-stroke:2px #07192c;paint-order:stroke fill;white-space:nowrap;pointer-events:none'
        hud.append(el)
        label={el,point:new Vector3()}
        labels.push(label)
      }
      label??=labels.reduce((old,n)=>old.age>n.age?old:n)
      Object.assign(label,{target:key,amount:0,critical:false})
    }
    label.amount+=damage
    label.critical||=head
    label.point.copy(position)
    label.age=0
    label.el.textContent=String(label.amount)
    label.el.style.color=label.critical?'#ffd05c':killed?'#68ffdb':'#86eaff'
  }
  function update(dt,camera){
    if(!camera||!labels.some(n=>n.age<.9))return
    camera.updateMatrixWorld()
    const w=innerWidth,h=innerHeight
    for(const n of labels){
      if(n.age>=.9)continue
      const age=n.age+=dt
      projected.copy(n.point).project(camera)
      n.el.hidden=age>=.9||projected.z< -1||projected.z>1||Math.abs(projected.x)>1.05||Math.abs(projected.y)>1.05
      if(n.el.hidden)continue
      const pop=reduced?.matches?1:age<.09?.76+age*5:1+.21*Math.max(0,1-(age-.09)/.14)
      const offset=Math.min(w*.14,Math.max(54,h*.42/camera.position.distanceTo(n.point)))
      const cx=(projected.x+1)*w*.5
      const x=Math.min(w-46,Math.max(46,cx+(cx+offset>w-46?-offset:offset)))
      const lift=reduced?.matches?0:45*(1-(1-age)**2)
      const y=Math.min(h-32,Math.max(32,(1-projected.y)*h*.5-18-lift))
      n.el.style.opacity=String(Math.min(1,(.9-age)/.28))
      n.el.style.transform='translate3d('+x+'px,'+y+'px,0) translate(-50%,-50%) scale(calc('+pop+' * var(--ui,1)))'
    }
  }
  function reset(){
    for(const n of labels){n.age=1;n.el.hidden=true;n.target=null}
  }
  return {add,update,reset}
}

// One draw call for every active hit, even during overlapping eliminations.
export function createHitEffects(){
  const dissolve=createDissolve(),numbers=createNumbers()
  const capacity=160
  const batch=new InstancedMesh(new OctahedronGeometry(1),new MeshBasicMaterial({toneMapped:false}),capacity)
  batch.name='Impact shards'
  batch.frustumCulled=false
  const scratch=new Object3D()
  const pool=Array.from({length:capacity},()=>({
    position:new Vector3(),velocity:new Vector3(),tint:new Color(),age:0,life:0
  }))
  const palette=[0xfffdf1,0x93dfff,0xffac20,0xff672d,0x46ffe0,0x00b8a7].map(c=>new Color(c))
  let cursor=0,end=0
  function reset(){
    dissolve.reset()
    numbers.reset()
    batch.visible=false
    batch.count=end=cursor=0
    for(const shard of pool)shard.life=0
  }
  reset()
  function attach(scene){
    if(batch.parent!==scene)scene.add(batch,dissolve.cubes)
    reset()
  }
  function impact(position,killed,head,damage,feet,height=1.81){
    numbers.add(position,feet,damage,head,killed)
    if(reduced?.matches)return
    if(killed&&feet)dissolve.start(feet,head,height)
    const n=killed?44:head?12:7
    const phase=Math.random()*Math.PI*2
    for(let i=0;i<n;i++){
      end=Math.max(end,cursor+1)
      const p=pool[cursor]
      cursor=(cursor+1)%capacity
      p.age=0
      const chip=killed&&i%3!==0
      p.life=(chip ? .58 : killed ? .28 : .15)*(.78+Math.random()*.48)
      p.position.copy(position)
      const angle=phase+i*2.39996
      const r=chip?1.1+Math.random()*1.7:1.9+Math.random()*2.2
      p.velocity.set(Math.cos(angle)*r,chip?1.6+Math.random()*3.4:Math.random()*6-2,Math.sin(angle)*r)
      p.spin=angle
      p.width=(chip ? .044 : .017)*(.65+.7*Math.random())
      p.length=chip ? p.width*1.65 : killed ? .16 : .092
      p.chip=chip
      const base=head?2:killed?4:0
      p.tint.copy(palette[i%5===0?0:base+(i%2)])
    }
  }
  function update(dt,camera){
    dissolve.update(dt)
    numbers.update(dt,camera)
    let count=0
    const stop=end
    end=0
    for(let i=0;i<stop;i++){
      const p=pool[i]
      if(p.age>=p.life)continue
      p.age+=dt
      if(p.age>=p.life)continue
      p.velocity.y-=dt*(p.chip?14:7)
      p.position.addScaledVector(p.velocity,dt)
      if(p.position.y<0){p.life=0;continue}
      end=i+1
      const t=p.age/p.life
      const size=1-t*t
      scratch.position.copy(p.position)
      if(p.chip)scratch.rotation.set(p.spin+t*7,p.spin-t*6,t*3)
      else scratch.quaternion.setFromUnitVectors(up,dir.copy(p.velocity).normalize())
      scratch.scale.set(p.width*size,p.length*size,p.width*size)
      scratch.updateMatrix()
      batch.setMatrixAt(count,scratch.matrix)
      batch.setColorAt(count++,p.tint)
    }
    batch.count=count
    batch.visible=count>0
    uploadInstances(batch,count)
  }
  const up=new Vector3(0,1,0),dir=new Vector3()
  return {attach,impact,update,reset}
}
