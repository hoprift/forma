import {roadPoint} from '../route.js'
import {ROCKET,STAR} from '../action.js'
export function animateItems(race,boxes,assets,meshes,active,held,moving,group){
  const time=race.time
  for(const {mesh,pose,b} of boxes){
   mesh.visible=time>=b.ready
   mesh.position.copy(pose.p).addScaledVector(pose.up,1.42+.17*Math.sin(time*3+b.x))
   mesh.quaternion.copy(pose.q)
   mesh.rotateY(time*1.6)
  }
  race.cars.forEach((entry,i)=>{
   const power=entry.car.power
   if(power&&!entry.car.gone&&!entry.car.finish){
    if(!active.has(entry)){
     const aura=assets.powers[power.kind-ROCKET].clone()
     meshes[i].add(aura)
     active.set(entry,aura)
    }
    const [glow,...sparks]=active.get(entry).children
    glow.scale.setScalar(5+.45*Math.sin(time*(power.left<1?22:8)))
    sparks.forEach((spark,n)=>{
     const a=time*4+n*Math.PI/3
     if(power.kind===STAR){
      spark.position.set(Math.sin(a)*1.7,1.22+.58*Math.sin(a*2),Math.cos(a)*2.5)
      spark.rotation.y=a
     }else spark.position.set(n%2?1:-1,.55,2+(time*7+n*.5)%1.5)
    })
   }else if(active.has(entry)){
    active.get(entry).removeFromParent()
    active.delete(entry)
   }
   const kind=entry.kind
   if(kind==null||entry.car.gone||entry.car.finish){
    held.get(entry)?.removeFromParent()
    held.delete(entry)
    return
   }
   if(!held.has(entry)){
    const mesh=assets.items[kind].clone()
    mesh.scale.setScalar(kind===0?.23:.3)
    meshes[i].add(mesh)
    held.set(entry,mesh)
   }
   const mesh=held.get(entry)
   mesh.position.set(.56,.58+.055*Math.sin(time*5),2.95)
   mesh.rotation.y=kind>=ROCKET?.48*Math.sin(time*3):time*3
  })
  for(const [s,mesh] of moving)if(!race.shots.includes(s)){
   group.remove(mesh)
   moving.delete(s)
  }
  for(const s of race.shots){
   if(!moving.has(s)){
    const mesh=assets.items[s.kind].clone()
    group.add(mesh)
    moving.set(s,mesh)
   }
   const mesh=moving.get(s),pose=roadPoint(s.d,s.x)
   mesh.position.copy(pose.p).addScaledVector(pose.up,s.height)
   mesh.quaternion.copy(pose.q)
   mesh.rotateY(time*4)
   mesh.scale.setScalar(s.age<.48?.72:s.radius)
   if(!s.kind&&s.age>=.48)mesh.scale.y=.12
  }
}
