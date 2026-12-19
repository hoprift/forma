import {MathUtils} from 'three'
export function fallCamera(camera,floor,start,reduced){
    const t=MathUtils.clamp((performance.now()-start)/760,0,1)
    if(reduced.matches)return
    const fall=MathUtils.smoothstep(t,0,1)
    camera.position.y=MathUtils.lerp(camera.position.y,floor+.29,fall)
    camera.rotation.z-=1.19*fall
    camera.rotation.x=MathUtils.lerp(camera.rotation.x,.065,fall)
  }
