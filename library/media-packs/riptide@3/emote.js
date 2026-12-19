import { MathUtils } from 'three'

// One leg over eight tenths of a second, starting at full extension.
// Outward reach, ankle height, depth, toe pitch, outward rotation.
const kicks=[
  [.782,.92,-.38,1.36,1.12],
  [.62,.59,-.34,.66,.94],
  [.29,.31,-.06,-.32,.56],
  [.115,.098,.035,0,.15],
  [.115,.098,.035,0,.15],
  [.115,.168,.035,-.38,.15],
  [.25,.33,-.04,-.43,.5],
  [.53,.57,-.29,.21,.94]
]

function sample(frame,channel){
  const i=Math.floor(frame), t=frame-i
  const a=kicks[(i+7)%8][channel], b=kicks[i%8][channel]
  const c=kicks[(i+1)%8][channel], d=kicks[(i+2)%8][channel]
  // Keep the planted ankle still, including the tangents at contact and launch.
  const start=(b===a||b===c)?0:(c-a)*.5
  const end=(c===d||c===b)?0:(d-b)*.5
  return b+(c-b)*t*t*(3-2*t)+t*(1-t)*((1-t)*start-t*end)
}

export function dancePose(time,waist,chest,head,sides,solve){
  const weight=MathUtils.smoothstep(Math.min(time,8-time),0,.19)
  const phase=time*Math.PI*2/.8
  const kick=-Math.sin(phase)
  const hop=1-kick*kick
  const sway=-.087*kick
  const mix=(a,b)=>MathUtils.lerp(a,b,weight)
  const restHeight=waist.position.y
  waist.position.x=sway*weight
  waist.position.y=mix(waist.position.y,.882+.184*hop-.034*Math.sin(2*phase))
  chest.position.set(mix(chest.position.x,-.063*kick),mix(chest.position.y,.385),mix(chest.position.z,-.047))
  chest.rotation.set(mix(chest.rotation.x,-.12+.05*hop),mix(chest.rotation.y,-.24+.29*kick),mix(chest.rotation.z,.17*kick))
  head.rotation.set(mix(head.rotation.x,.11-.075*Math.sin(2*phase)),mix(head.rotation.y,.12-.22*kick),mix(head.rotation.z,-.085*kick))
  for(const {s,shoe,thigh,shin,palm,arm,lower} of sides){
    const frame=time*10+(s>0?2:6)
    shoe.position.set(
      mix(shoe.position.x,s*sample(frame,0)-sway),
      mix(shoe.position.y+restHeight,sample(frame,1))-waist.position.y,
      mix(shoe.position.z,sample(frame,2)))
    shoe.rotation.set(mix(shoe.rotation.x,sample(frame,3)),mix(shoe.rotation.y,-s*sample(frame,4)),0,'YXZ')
    solve(thigh,shin,shoe.position,.43,s*.73,.52,-1)
    if(s>0){
      palm.position.set(mix(palm.position.x,.05+.043*kick),mix(palm.position.y,.432+.018*hop),mix(palm.position.z,-.233))
      palm.rotation.set(mix(palm.rotation.x,0),mix(palm.rotation.y,.18-.27*kick),mix(palm.rotation.z,-.09*kick))
      solve(arm,lower,palm.position,.298,1,.29,-.25)
    }else{
      palm.position.set(mix(palm.position.x,-.11+.024*kick),mix(palm.position.y,-.252),mix(palm.position.z,-.196))
      palm.rotation.z=weight*1.25
      solve(arm,lower,palm.position,.298,-1,-.28,.05)
    }
  }
  return weight
}
