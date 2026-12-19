import {AmbientLight,Group,MathUtils} from 'three'
import {createBayonet as sculpt} from '../bayonet-model.js'
import {createInspection} from './bayonet-animation.js'

let template
function swingWeight(progress){
  return MathUtils.smoothstep(progress,0,.32)*(1-MathUtils.smootherstep(progress,.38,.72))
}
export function createBayonet(firstPerson){
  template??=sculpt()
  const model=template.clone()
  const root=new Group()
  if(!firstPerson){
    root.add(model)
    model.traverse(node=>{if(node.isMesh)node.castShadow=true})
    root.scale.setScalar(.102)
    root.position.set(.01,.012,-.015)
    function update({fire=0,draw=1}={}){
      const swing=swingWeight(1-fire)
      root.rotation.set(.18*swing,1.43-.87*swing,.17-.68*(1-draw))
    }
    update()
    return {root,update}
  }
  const pose=createInspection(model)
  // The hand layer has no studio environment map.
  root.add(pose.root,new AmbientLight(0xd8efff,1.15))
  root.scale.setScalar(.075)
  let elapsed=0,blend=0
  function update({dt=0,time=0,speed=0,fire=0,draw=1,mantle=0,land=0,slide=false}={},inspect=0){
    if(draw<1||mantle)blend=0
    else if(inspect>0){
      elapsed=inspect
      blend=1
    }else blend=Math.max(0,blend-dt*(fire?10:4))
    const show=MathUtils.smoothstep(blend,0,1)
    // Skip the studio lead-in. Blend every idle offset with the same pose curve.
    const progress=1-fire
    const lift=pose.update(elapsed+.38,show,swingWeight(progress),.69,progress)
    const stride=Math.min(speed/8.6,1)*(1-lift)
    const bob=Math.sin(time*10)*stride
    const lower=1-MathUtils.smootherstep(draw,0,1)
    pose.root.position.set(.055*bob,-.72*(1-lift)-4.5*lower-.25*land-2*Math.sin(Math.PI*mantle)
      +.032*Math.sin(time*2.15)+.07*bob,-8)
    pose.root.rotation.z=-.16*lower-(slide?.07:0)
  }
  update()
  return {root,update}
}
