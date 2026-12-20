import {updatePrefix} from '../sole-forma.js'
import * as T from 'three'
import {effectPool,surfaceEffect} from '@kern/runtime'
import {roadFinish} from '../road-fx.js'
import {roadPoint as point} from '../route.js'

// Short-lived tyre smoke stays in world space while the car slides away.
export function smoke(scene){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=64
 const c=canvas.getContext('2d'),g=c.createRadialGradient(32,32,0,32,32,32)
 g.addColorStop(0,'#e7faff');g.addColorStop(1,'#e7faff00')
 c.fillStyle=g;c.fillRect(0,0,64,64)
 const map=new T.CanvasTexture(canvas)
 const fx=effectPool(76,35)
 const geometry=new T.PlaneGeometry()
 const alpha=new T.InstancedBufferAttribute(new Float32Array(76),1)
 geometry.setAttribute('fade',alpha)
 const material=new T.MeshBasicMaterial({map,transparent:true,depthWrite:false})
 material.onBeforeCompile=shader=>{
  shader.vertexShader='attribute float fade; varying float opacityScale;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nopacityScale=fade;')
  shader.fragmentShader='varying float opacityScale;\n'+shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.a*=opacityScale;')
 }
 const batch=new T.InstancedMesh(geometry,material,76)
 batch.count=0;batch.frustumCulled=false
 batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
 scene.add(batch)
 const card=new T.Object3D(),color=new T.Color(),live=[]
 let wait=0,landing=0,boost=false
 return (car,dt,reset,scale=1,camera)=>{
  fx.quality(scale)
  if(reset){fx.reset();wait=landing=0;boost=false}
  fx.advance(dt)
  wait-=dt
  const landed=car.landing>landing
  const ignition=car.boost&&!boost
  landing=car.landing||0;boost=!!car.boost
  if(!reset&&dt>0&&!car.air&&(wait<=0||landed||ignition)){
   const finish=roadFinish(car),material=surfaceEffect(finish)
   const loose=finish!=='asphalt'&&car.v>8
   const spin=Math.max(Math.abs(car.slip),car.wheelspin||0)
   if(landed||ignition||loose||spin>.2){
    wait=(loose?.038:.021)*fx.slots.length/fx.limit
    const pairs=landed?fx.count(5,0):ignition?fx.count(3,0):1
    for(const side of [-1,1]){
     const {p,up,right}=point(car.distance-1.6,car.x+side-1.5*Math.sin(car.yaw))
     for(let i=0;i<pairs;i++){
      const jet=ignition&&!landed
      const part=fx.take(jet?.22:material.life,jet?0:material.gravity)
      const spread=side*(finish==='wet'?6:landed?3.5:1.2)*(.6+Math.random()*.6)
      const rise=jet?.4:finish==='wet'?4+Math.random()*2:1.35+Math.random()
      for(const axis of ['x','y','z']){
       part[axis]=p[axis]+up[axis]*.23+right[axis]*side*i*.14
       part['v'+axis]=right[axis]*spread+up[axis]*rise
      }
      part.size=jet?.35:landed?.42:loose?.32:Math.min(.8,spin*.91)
      part.color=jet?0x42caff:material.color
     }
    }
   }
  }
  live.length=0
  for(let i=0;i<fx.end;i++)if(fx.slots[i].life>0)live.push(fx.slots[i])
  if(camera&&live.length){
   card.quaternion.copy(camera.quaternion)
   live.sort((a,b)=>camera.position.distanceToSquared(b)-camera.position.distanceToSquared(a))
  }
  batch.count=live.length
  batch.visible=!!live.length
  for(let i=0;i<live.length;i++){
   const part=live[i]
   card.position.set(part.x,part.y,part.z)
   card.scale.setScalar(.68+(part.duration-part.life)*4)
   card.updateMatrix()
   batch.setMatrixAt(i,card.matrix)
   batch.setColorAt(i,color.setHex(part.color))
   alpha.setX(i,part.size*part.life/part.duration)
  }
  updatePrefix(alpha,batch.count)
  updatePrefix(batch.instanceMatrix,batch.count)
  updatePrefix(batch.instanceColor,batch.count)
 }
}
