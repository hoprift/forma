import * as T from 'three'
import {roadPoint as point,drivingTurn,ramp} from '../route.js'
const {damp,smoothstep}=T.MathUtils

export function raceAtmosphere(scene){
 const labels=['!','?!'].map(text=>{
  const canvas=document.createElement('canvas')
  canvas.width=128;canvas.height=96
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#ffcf39'
  ctx.beginPath();ctx.roundRect(10,4,108,76,24);ctx.fill()
  ctx.beginPath();ctx.moveTo(45,76);ctx.lineTo(54,95);ctx.lineTo(71,76);ctx.fill()
  ctx.fillStyle='#201731';ctx.textAlign='center';ctx.font='italic 900 68px sans-serif'
  ctx.fillText(text,64,67)
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  return new T.SpriteMaterial({map,depthWrite:false})
 })
 const bubbles=Array.from({length:5},()=>{
  const sprite=new T.Sprite(labels[0])
  sprite.scale.set(1.45,1.08,1);sprite.visible=false
  scene.add(sprite)
  return sprite
 })
 const geometry=new T.BufferGeometry()
 const points=new T.Float32BufferAttribute(new Float32Array(12*6),3)
 geometry.setAttribute('position',points)
 const wake=new T.LineSegments(geometry,new T.LineBasicMaterial({color:0x9cffff,transparent:true,depthWrite:false}))
 wake.visible=false;wake.frustumCulled=false;scene.add(wake)
 return (active,mesh,car,bots,time,online)=>{
  bubbles.forEach((sprite,i)=>{
   const b=bots[i]
   sprite.visible=active&&!online&&!!b&&time<b.reactionUntil&&Math.abs(b.d-car.distance)<42
   if(!sprite.visible)return
   sprite.material=labels[Number(b.reaction==='?!')]
   sprite.position.copy(b.mesh.position)
   sprite.position.y+=2.6+.3*Math.sin((b.reactionUntil-time)*Math.PI)
  })
  wake.visible=active&&car.draft
  if(!wake.visible)return
  wake.position.copy(mesh.position);wake.quaternion.copy(mesh.quaternion)
  wake.material.opacity=car.tow*.68
  for(let i=0;i<12;i++){
   const z=(time*36+i*3.71)%13-11
   const x=(i%2?1:-1)*(1.27+.26*Math.cos(i)+.026*z)
   points.setXYZ(i*2,x,.38+i%3*.33,z)
   points.setXYZ(i*2+1,x,.38+i%3*.33,z+1.6)
  }
  points.needsUpdate=true
 }
}

// Camera height and forward offset follow the different windshield positions.
const hoodMounts={
 surf:[1.65,2.02],safari:[1.4,1.42],pickup:[1.4,1.35],hyper:[1.24,.82],
 muscle:[1.51,1.05],rally:[1.23,.99],roadster:[1.06,.77],coupe:[1.3,.81]
}
export function mountedCamera(camera,player,driver,view,shake){
 const hood=view==='hood'
 const type=player.userData.type
 const [height,front]=hoodMounts[type]||hoodMounts.coupe
 camera.quaternion.copy(player.quaternion)
 camera.position.copy(player.position)
 camera.translateZ(hood?-front:-2.68)
 camera.translateY(hood?height:.48)
 camera.rotateX(hood?-.07:-.035)
 if(shake){
  const vibration=.006*(driver.v/80)**2+driver.hit*.06+(driver.scrape||0)*.05
  camera.translateY(vibration*Math.sin(driver.time*92))
  camera.rotateZ(vibration*.3*Math.cos(driver.time*75))
 }
}

export function chase(camera,car,dt,prefs={}){
 const {distance:d,x,v,yaw,slip,lift}=car
 const cam=car.cam??={x,pan:0,fov:0,kick:0,tilt:0}
 const speed=smoothstep(v,14,81)
 cam.kick=damp(cam.kick,car.boost?1:0,car.boost?11:5,dt)
 cam.x=damp(cam.x,x,8,dt)
 cam.shift=damp(cam.shift||0,car.shift>.105?1:0,26,dt)
 cam.fov=damp(cam.fov,14*speed+cam.kick*8+3*(car.near||0)+Math.max(0,car.pitch)*29,5.5,dt)
 camera.fov=prefs.fov??((camera.aspect<1?72:60)+cam.fov)
 camera.updateProjectionMatrix()
 // Keep the road frame immediate on steep climbs; only the chase offsets lag.
 const {p,q,up}=point(d,x*.52+cam.x*.45)
 const back=Math.max(7.05,3.8/camera.aspect)+speed*.56+cam.kick*.41+car.pitch*4-.12*cam.shift
 const preview=Math.min(19,Math.max(0,v)*.31)
 const bend=drivingTurn(d+preview,x)*.7+drivingTurn(d+preview*.4,x)*.3
 const pan=T.MathUtils.clamp(bend*Math.min(6,v*.15)-yaw*.13+slip*.23,-.32,.32)
 cam.pan=damp(cam.pan,pan,6,dt)
 // Follow a jump promptly but ease the final return to the road.
 cam.flight=damp(cam.flight??lift,lift,lift>(cam.flight??0)?24:15,dt)
 cam.tilt=damp(cam.tilt,car.bodyRoll*.45,6,dt)
 const shake=prefs.shake===false?0:Math.max(0,car.hit-.22)*.16+speed**4*.021+(car.scrape||0)*.16
 const bounce=prefs.shake===false?0:Math.sin(car.landing/.23*Math.PI)
 camera.quaternion.copy(q);camera.rotateY(cam.pan)
 camera.position.copy(p).add(new T.Vector3(0,0,back).applyQuaternion(camera.quaternion))
 camera.position.addScaledVector(up,(lift*.5+cam.flight*.3)-.11*bounce+(prefs.shake===false?0:car.travel*.55)+.36*back+shake*Math.sin(car.time*92))
 camera.rotateX(-(camera.aspect<1?.19:.149)+speed*.032+car.pitch*.28)
 camera.rotateZ((prefs.shake===false?0:cam.tilt)+shake*.24*Math.cos(car.time*75))
}

export function tyreMarks(scene){
 const capacity=720,positions=new Float32Array(capacity*18)
 const geometry=new T.BufferGeometry()
 const attribute=new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage)
 geometry.setAttribute('position',attribute)
 const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({color:0x080916,transparent:true,opacity:.66,side:T.DoubleSide,depthWrite:false}))
 mesh.frustumCulled=false;scene.add(mesh)
 const left=Array.from({length:4},()=>new T.Vector3())
 const rightEdges=left.map(()=>new T.Vector3())
 let last=null,cursor=0
 return car=>{
  if(!car){last=null;cursor=0;geometry.setDrawRange(0,0);return}
  if(car.air||Math.abs(car.slip)<.2){last=null;return}
  const edges=last===left?rightEdges:left
  const cos=Math.cos(car.yaw),sin=Math.sin(car.yaw),width=.065+.11*Math.abs(car.slip)
  for(const s of [-1,1]){
   const d=car.distance-1.45*cos+s*sin
   const {p,up,right}=point(d,car.x+s*cos-1.45*sin)
   p.addScaledVector(up,.031+1.6*ramp(d)**2)
   edges[s+1].copy(p).addScaledVector(right,-width)
   edges[s+2].copy(p).addScaledVector(right,width)
  }
  if(last&&last[0].distanceTo(edges[0])<6){
   // Keep all writes until the next render, including multiple physics ticks.
   attribute.addUpdateRange((cursor%capacity)*18,36)
   for(const i of [0,2]){
    let at=(cursor++%capacity)*18
    for(const v of [last[i],last[i+1],edges[i],edges[i],last[i+1],edges[i+1]]){
     v.toArray(positions,at);at+=3
    }
   }
   attribute.needsUpdate=true
   geometry.setDrawRange(0,Math.min(cursor,capacity)*6)
  }
  last=edges
 }
}

// A short radial blur leaves the car and horizon sharp. HUD is drawn separately.
export function speedPass(renderer){
 const target=new T.WebGLRenderTarget(1,1,{samples:2,resolveDepthBuffer:false})
 const camera=new T.OrthographicCamera(-1,1,1,-1,0,1)
 const uniforms={frame:{value:target.texture},bloom:{value:0},power:{value:0},boost:{value:0},time:{value:0}}
 const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
  uniforms,
  vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}`,
  fragmentShader:`varying vec2 v;uniform sampler2D frame;uniform float power,boost,time,bloom;
  void main(){
   vec2 r=v-vec2(.5,.58);
   float edge=smoothstep(.26,.64,length(r));
   vec2 stepUV=r*(.001*power+.003*boost)*edge;
   vec3 col=texture2D(frame,v).rgb;
   if(power+boost>.001){
    for(int i=1;i<5;i++)col+=texture2D(frame,v-stepUV*float(i)).rgb;
    col*=.2;
   }
   if(bloom>0.){
    vec2 px=2.5/vec2(textureSize(frame,0));
    vec3 glow=texture2D(frame,v+px).rgb+texture2D(frame,v-px).rgb+
      texture2D(frame,v+vec2(px.x,-px.y)).rgb+texture2D(frame,v+vec2(-px.x,px.y)).rgb;
    col+=bloom*max(glow*.25-.58,vec3(0.));
   }
   if(power+boost>.001){
   float rays=pow(max(0.,sin(atan(r.y,r.x)*164.+sin(atan(r.y,r.x)*69.))),22.);
   float streak=pow(max(0.,sin(length(r)*21.-time*23.+rays*5.)),4.);
   col+=vec3(.25,.68,1.)*edge*edge*(rays*streak*(.16*power+.79*boost)+.04*boost);
   }
   gl_FragColor=vec4(col,1.);
   #include <colorspace_fragment>
  }`
 }))
 renderer.compileAsync(quad,camera).catch(error=>console.warn('Speed warmup',error))
 const size=new T.Vector2()
 return (scene,cam,car,bloom=0,enabled=true)=>{
  uniforms.bloom.value=bloom
  const power=car.cam.kick<.01?0:smoothstep(car.v,39,80)*car.cam.kick*(1-.28*smoothstep(Math.abs(car.slip||0),.12,.55))
  // Without bloom, keep native canvas antialiasing until an actual boost.
  if(!enabled||(!bloom&&car.cam.kick<.01)){renderer.render(scene,cam);return}
  renderer.getDrawingBufferSize(size)
  target.setSize(size.x,size.y)
  renderer.setRenderTarget(target);renderer.render(scene,cam);renderer.setRenderTarget(null)
  uniforms.power.value=power;uniforms.boost.value=car.cam.kick;uniforms.time.value=car.time
  renderer.render(quad,camera)
 }
}

// Short tapered sparks in rear axle space follow the banking of the car.
export function driftSparks(player){
 const vertices=new Float32Array(36*9)
 const attr=new T.BufferAttribute(vertices,3).setUsage(T.DynamicDrawUsage)
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',attr)
 const mat=new T.MeshBasicMaterial({side:T.DoubleSide,transparent:true,depthWrite:false,blending:T.AdditiveBlending})
 const mesh=new T.Mesh(geo,mat)
 mesh.frustumCulled=false
 player.add(mesh)
 return (level,color,time,active,wall=0,scale=1)=>{
  if(wall){level=2;color='#ffb04a'}
  mesh.visible=active&&level>0
  if(!mesh.visible)return
  mat.color.set(color)
  const count=(scale<.75?5:scale<.95?8:12)*level
  geo.setDrawRange(0,count*3)
  for(let i=0;i<count;i++){
   const side=wall||(i%2?1:-1)
   const age=(time*(4+i%4)+i*.618)%1
   const x=side*(1.15+age*(.2+.65*Math.sin(i*17)**2))
   const y=.09+age*(1-age)*(.3+(i%5)*.24)
   const z=1.48+age*(2+i%3*.55)
   const size=.034*(1-age)
   attr.setXYZ(i*3,x-size,y,z)
   attr.setXYZ(i*3+1,x+size,y+size,z)
   attr.setXYZ(i*3+2,x+side*size*3,y+.04,z+size*16)
  }
  attr.needsUpdate=true
 }
}
