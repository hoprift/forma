import {Float32BufferAttribute,Vector3} from 'three'
import {build,recipes} from '../../model'
import {level,dispose,ready,type Model} from '../../quality'
import type {Asset} from '../../catalog'

// Apex Rush exports the same source recipe in separate animation frames.
// Keep near geometry exact. Remove collapsed and coincident triangles from
// the simplified mesh instead of forcing the entire model to stay detailed.
function clean(m:Model){
 const g=m.geometry
 const p=g.attributes.position,c=g.attributes.color
 const seen=new Set<string>(),pos:number[]=[],colors:number[]=[]
 const a=new Vector3(),b=new Vector3(),d=new Vector3()
 const key=(v:Vector3)=>v.toArray().map(n=>Math.round(n*1e5)).join(',')
 for(let i=0;i<p.count;i+=3){
  a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);d.fromBufferAttribute(p,i+2)
  const id=[key(a),key(b),key(d)].sort().join('/')
  if(seen.has(id)||a.sub(d).cross(b.sub(d)).lengthSq()<1e-16)continue
  seen.add(id)
  for(let j=i;j<i+3;j++){
   pos.push(p.getX(j),p.getY(j),p.getZ(j))
   colors.push(c.getX(j),c.getY(j),c.getZ(j))
  }
 }
 if(pos.length&&pos.length!==p.count*3){
  g.setAttribute('position',new Float32BufferAttribute(pos,3))
  g.setAttribute('color',new Float32BufferAttribute(colors,3))
  g.deleteAttribute('normal')
  g.computeVertexNormals()
  g.computeBoundingBox()
  g.translate(0,-g.boundingBox!.min.y,0)
 }
 return m
}

export function racingLevel(base:Model,lod:number){
 const recipe=recipes.get(base)
 const standard=clean(level(base,lod))
 const source=recipe?.distanceModel??recipe
 if(!source||source.lodError===undefined||source.lodError>=.1)return standard
 const error=source.lodError
 const size=standard.geometry.boundingBox!.getSize(new Vector3())
 try{
  for(const cap of [.1,.032,.016]){
   if(cap<=error)break
   source.lodError=cap
   const m=clean(level(base,lod))
   const delta=m.geometry.boundingBox!.getSize(new Vector3()).sub(size)
   if(m.geometry.attributes.position.count<standard.geometry.attributes.position.count&&
    delta.toArray().every((n,i)=>Math.abs(n)<Math.max(.035,size.getComponent(i)*(lod===1?.036:.085)))){
    dispose(standard)
    return m
   }
   dispose(m)
  }
  return standard
 }finally{source.lodError=error}
}
export async function optimized(a:Asset,lod=0){
 await ready
 const base=build(a)
 if(!lod)return base
 try{return racingLevel(base,lod)}finally{dispose(base)}
}
