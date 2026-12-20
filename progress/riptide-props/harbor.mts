import * as T from 'three'
import {encodeF32,encodeU8,encodeU32,meshGeometry,meshTriangles} from '../../src/worlds/meshdata.ts'
import assert from 'node:assert/strict'
const PI=Math.PI, sin=Math.sin,cos=Math.cos
const cream=0xffedc9, honey=0xe6b37b, ochre=0xc28350, teal=0x08777e, blue=0x123959, red=0xd94a31, gold=0xffb335
function assembly(){
 const positions=[],colors=[]
 function add(g,c,x,y,z){
  const rgb=new T.Color(c).toArray().map(n=>Math.round(n*255))
  const p=(g.index?g.toNonIndexed():g).translate(x,y,z).attributes.position.array
  for(let i=0;i<p.length;i+=3){positions.push(p[i],p[i+1],p[i+2]);colors.push(...rgb)}
 }
 const box=(c,x,y,z,w,h,d,r=0)=>add(new T.BoxGeometry(w,h,d).rotateZ(r),c,x,y,z)
 const drum=(c,x,y,z,t,b,h,n=12)=>add(new T.CylinderGeometry(t,b,h,n),c,x,y,z)
 function face(c,a,b,d,reverse=false){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute((reverse?[a,d,b]:[a,b,d]).flat(),3))
  add(g,c,0,0,0)
 }
 return {box,drum,face,add,finish:()=>({positions:encodeF32(positions),colors:encodeU8(colors)})}
}
function gate(plinthDepth){
 const {box,drum,face,add,finish}=assembly()
 // Inlaid compass, flush with the tiled plaza.
 const point=(a,r)=>[sin(a)*r,.027,cos(a)*r]
 for(let i=0;i<16;i++){
  const a=i*PI/8
  if(i%2===0){
   const tip=point(a,i%4?1.26:1.9)
   face(blue,point(a,0),tip,point(a+PI/8,.49))
   face(teal,point(a,0),point(a-PI/8,.49),tip)
  }
  const b=a+PI/8,c=i%2?gold:ochre
  face(c,point(a,1.93),point(a,1.985),point(b,1.985))
  face(c,point(a,1.93),point(b,1.985),point(b,1.93))
 }
 drum(gold,0,.031,0,.21,.23,.008,16)
 drum(blue,0,.036,0,.12,.12,.004,12)
 for(const x of [-3.2,3.2]){
  box(cream,x,2.75,0,1.6,5.5,2)
  for(const [y,h,w,c] of [[0,.36,1.8,ochre],[.36,.14,1.85,honey],[.5,.1,1.72,teal],[2.12,.13,1.71,honey],[2.25,.13,1.84,ochre],[5.01,.18,1.74,honey],[5.72,.54,1.25,cream],[6.21,.1,1.39,teal]])
   box(c,x,y+h/2,0,w,h,c===teal&&y===.5?plinthDepth:w+.28)
  for(const s of [-1,1]){
   for(const dx of [-.65,.65])box(honey,x+dx,1.36,s*1.01,.1,1.52,.07)
   for(const [r,z,c] of [[.72,1.025,teal],[.55,1.064,gold],[.38,1.103,blue],[.16,1.142,cream]])
    box(c,x,1.36,s*z,r,r,.045,PI/4)
   for(const dx of [-.38,0,.38])box(blue,x+dx,5.99,s*.767,.19,.33,.045)
   for(let j=0;j<4;j++)box(j%2?honey:ochre,x+(x<0?-.59:.59),2.72+j*.62,s*1.005,.34,.16,.061)
  }
  drum(red,x,6.49,0,.14,.86,.4,8)
  drum(gold,x,6.77,0,.07,.117,.23,8)
 }
 // Arch clearance follows the original 2.4 m radius and 2.3 m spring line.
 const arc=(a,r)=>[r*cos(a),2.3+r*sin(a)]
 function stone(points,depth,c){
  const path=new T.Shape(points.map(([x,y])=>new T.Vector2(x,y)))
  add(new T.ExtrudeGeometry(path,{depth,bevelEnabled:false}),c,0,0,-depth/2)
 }
 for(let i=0;i<25;i++){
  const a=i*PI/25,b=(i+1)*PI/25
  const p=arc(a,2.4),q=arc(b,2.4)
  stone([p,q,[q[0],5.5],[p[0],5.5]],2,cream)
  const k=i===12,r=k?2.96:2.74
  stone([arc(a+.003,2.395),arc(b-.003,2.395),arc(b-.003,r),arc(a+.003,r)],k?2.36:2.18,k?gold:i%2?honey:ochre)
 }
 box(teal,0,5.27,0,8.1,.14,2.1)
 box(honey,0,5.52,0,8.3,.24,2.3)
 box(red,0,5.68,0,8.4,.08,2.4)
 for(let i=-9;i<=9;i++)box(cream,i*.413,5.52,0,.116,.116,2.32,PI/4)
 return finish()
}

function fleet(w){
 const {face,box,drum,add,finish}=assembly()
 const timber=0x754028
 const boats=[[-31.357587,-9.564124,teal],[-25.18,10.26,red],[31.74,-11.84,red],[30.38,15.61,teal]]
 // Keep the first boat's separate original components as mast, central keel and deck.
 for(const [id,size,y] of [['box-9gvl6t',[.63,.69,3.54],-5.925],['box-rjgc4a',[.68,.18,3.41],-5.14]]){
  const block=w.blocks.find(b=>b.id===id)
  assert.equal(block.collider,'none')
  block.size=size
  block.position[1]=y
 }
 for(const [x,z,accent] of boats){
  const outline=[[-.54,-2.36],[.54,-2.36],[.78,-1.76],[.74,1.08],[.48,1.94],[0,2.55],[-.48,1.94],[-.74,1.08],[-.78,-1.76]]
  function ring(y,r){return outline.map(([u,v])=>[x+u*r,y,z+v*r])}
  let prev=ring(-5.925,.66)
  for(const [y,r,c] of [[-5.34,.94,blue],[-5.19,.98,cream],[-5.02,1,accent],[-4.96,1.01,honey]]){
   const next=ring(y,r)
   for(let i=0;i<prev.length;i++){
    const j=(i+1)%prev.length
    face(c,prev[i],next[i],next[j]);face(c,prev[i],next[j],prev[j])
    if(y===-4.96)face(honey,[x,y,z],next[j],next[i])
    if(y===-5.34)face(blue,[x,-5.925,z],prev[i],prev[j])
   }
   prev=next
  }
  if(x!==boats[0][0])drum(timber,x,-1.46,z,.047,.085,6.98,8)
  for(const s of [-1,1]){
   box(timber,x,-4.65,z+s*1.04,.073,.085,2.08)
   box(cream,x,-4.9,z+s*1.37,1.12,.1,.24)
   const top=s>0?1.69:1.04
   const cloth=(u,v)=>[x+.36*sin(u*PI)*(1-v),-4.6+(top+4.6)*v,z+s*(.06+u*1.98*(1-v))]
   const bands=[0,.088,.152,.26,.81,1]
   for(let j=1;j<bands.length;j++)for(let i=0;i<5;i++){
    const a=cloth(i/5,bands[j-1]),b=cloth((i+1)/5,bands[j-1]),c=cloth((i+1)/5,bands[j]),d=cloth(i/5,bands[j])
    const color=[0,accent,cream,gold,s>0?cream:0xffb837,accent][j]
    for(const flip of [true,false]){
     face(color,a,b,c,flip)
     if(j<5)face(color,a,c,d,flip)
    }
   }
  }
  drum(gold,x,2,z,.085,.085,.1,8)
  for(const flip of [true,false])face(red,[x,1.95,z],[x,1.74,z],[x+.07,1.83,z-.75],flip)
 }
 return finish()
}
function sky(){
 const g=new T.SphereGeometry(195,48,32),p=g.attributes.position
 const sun=new T.Vector3(-.62,.39,-.68).normalize(),colors=[]
 const stops=[[-1,0x68afa9],[-.08,0xffedc9],[0,0xfff0d7],[.13,0x96e3fa],[.34,0x41bfff],[.68,0x1689e2],[1,0x1558ae]]
 for(let i=0;i<p.count;i++){
  const n=new T.Vector3().fromBufferAttribute(p,i).normalize()
  const j=Math.max(1,stops.findIndex(([y])=>y>=n.y))
  const [lo,a]=stops[j-1],[hi,b]=stops[j]
  const c=new T.Color(a).lerp(new T.Color(b),(n.y-lo)/(hi-lo))
  const dot=Math.max(0,n.dot(sun))
  c.lerp(new T.Color(0xffefb9),.43*dot**28+.48*dot**280)
  colors.push(...c.toArray().map(x=>Math.round(x*255)))
 }
 return {positions:encodeF32(p.array),index:encodeU32(g.index.array),colors:encodeU8(colors)}
}
export function rebuild(w,plinthDepth=2){
 for(const [id,name,make] of [['merged-rest-hm46c1','Cala Sol · Puerta del Sol',gate],['merged-rest-zrdsgd','Cala Sol · Lateen fleet',fleet],['unknown-2d74d8','Cala Sol · Maritime sky',sky]]){
  const m=w.meshes.find(m=>m.id===id)
  assert.ok(m.draft&&m.collider==='none')
  m.data=make===gate?gate(plinthDepth):make(w)
  const g=meshGeometry(m.data),p=g.attributes.position
  const tri=new T.Triangle()
  for(let i=0;i<meshTriangles(m.data)*3;i+=3){
   const [a,b,c]=[0,1,2].map(j=>new T.Vector3().fromBufferAttribute(p,g.index?g.index.getX(i+j):i+j))
   assert.ok(tri.set(a,b,c).getArea()>1e-10,name+' '+i)
  }
  console.log(name,meshTriangles(m.data),g.boundingBox)
  m.name=name
  m.draft=false
 }
 assert.equal(w.meshes.filter(m=>m.draft).length,0)
}
