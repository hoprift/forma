import * as T from 'three'
import {effectPool, surfaceEffect, soundPath} from '@kern/runtime'

// Each frame repacks the visible prefix from zero. Never upload dormant slots.
export function uploadInstances(mesh,count){
  if(!count)return
  const matrix=mesh.instanceMatrix,color=mesh.instanceColor
  matrix.clearUpdateRanges()
  matrix.addUpdateRange(0,count*matrix.itemSize)
  matrix.needsUpdate=true
  if(color){
    color.clearUpdateRanges()
    color.addUpdateRange(0,count*color.itemSize)
    color.needsUpdate=true
  }
}

// Use the existing collision query only on sound events, never on every frame.
export function acousticPath(visibility){
  const ray=new T.Ray()
  const end=new T.Vector3()
  return (source,listener)=>{
    ray.origin.set(listener.x,listener.y+1.35,listener.z)
    end.set(source.x,source.y+1.35,source.z)
    ray.direction.subVectors(end,ray.origin)
    const length=ray.direction.length()
    ray.direction.normalize()
    const blocked=length>.1&&visibility.obstacle(ray,length)<length-.05
    const mix=soundPath(length,0,0,80,blocked)
    return {gain:mix.gain,cutoff:mix.cutoff,blocked}
  }
}

// Only classify visible authored props close to the already confirmed impact.
// Unknown geometry keeps the neutral concrete response. This cannot affect hits.
export function impactMaterial(){
  const probe=new T.Raycaster(),hits=[]
  let root
  const candidates=[]
  return (world,ray,point)=>{
    if(!world)return 'concrete'
    if(root!==world.root){
      root=world.root
      candidates.length=0
      root.traverse(node=>{
        if(!node.isMesh)return
        const name=node.name.toLowerCase()
        const kind=/cargo|generator|cylinders|relay|beacon|lift|dish/.test(name)?'metal':
          /gate|barrel|shrine|hall/.test(name)?'wood':null
        if(kind)candidates.push({node,kind})
      })
    }
    probe.ray.copy(ray)
    const distance=point.distanceTo(ray.origin)
    probe.near=Math.max(0,distance-.4)
    probe.far=distance+.4
    let material='concrete'
    for(const {node,kind} of candidates){
      if(!node.visible)continue
      hits.length=0
      node.raycast(probe,hits)
      for(const hit of hits)if(hit.distance<probe.far){
        probe.far=hit.distance
        material=kind
      }
    }
    return material
  }
}

export function impactCloud(){
  const pool=effectPool(64,48)
  const mesh=new T.InstancedMesh(new T.BoxGeometry(.06,.06,.06),new T.MeshBasicMaterial(),pool.slots.length)
  mesh.frustumCulled=false
  mesh.count=0
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const node=new T.Object3D(),tint=new T.Color()
  function reset(){pool.reset();mesh.count=0;mesh.visible=false}
  function emit(point,count,color,distance,finish='concrete'){
    const style=surfaceEffect(finish)
    const n=pool.count(count,distance)
    for(let i=0;i<n;i++){
      const p=pool.take(style.life*(.7+Math.random()*.6),style.gravity)
      p.color=i%3?color:0xfffbca
      p.x=point.x;p.y=point.y;p.z=point.z
      const speed=count>12?6:finish==='metal'?5:3
      p.vx=(Math.random()-.5)*speed
      p.vy=(Math.random()-.25)*speed
      p.vz=(Math.random()-.5)*speed
      p.size=finish==='metal'?2.8:finish==='wood'?1.7:1
    }
  }
  function update(dt,scale,camera){
    pool.quality(scale)
    pool.advance(dt)
    let active=0
    for(let i=0;i<pool.end;i++){
      const p=pool.slots[i]
      if(!p.life)continue
      node.position.set(p.x,p.y,p.z)
      if(node.position.distanceToSquared(camera)>48*48){p.life=0;continue}
      const size=p.life/p.duration
      node.rotation.set(p.id+size*3,p.id-size*2,0)
      node.scale.set(size*.65,size*p.size,size*.65)
      node.updateMatrix()
      mesh.setMatrixAt(active,node.matrix)
      mesh.setColorAt(active++,tint.setHex(p.color))
    }
    mesh.count=active
    mesh.visible=active>0
    uploadInstances(mesh,active)
  }
  return {mesh,emit,update,reset}
}
