import * as T from 'three'
export function posePodium(slots,t,count,reduced){
  slots.forEach(({group,model,height},i)=>{
   if(!group.visible)return
   const rise=reduced.matches?1:T.MathUtils.smoothstep(t-(count-1-i)*.26,0,.8)
   const x=count===3?[0,-1,1][i]:count===2?(i?-.5:.5):0
   group.position.set(x*5.6,-2.16+height*rise,0)
   group.scale.y=.001+.999*rise
   // Only the plinth extends. Keep the vehicle at its original proportions.
   model.scale.y=1/group.scale.y
   model.rotation.y=Math.PI+(x<0?1:-1)*(.54+(reduced.matches?0:.1*Math.sin(t*.8+i)))
   model.userData.animate({showroom:true,travel:0,distance:0,brightness:1+(.95-rise)*.4})
  })
}
