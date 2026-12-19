import * as T from 'three'
const smooth=T.MathUtils.smoothstep
export function magazine(mag){
  return t=>{
    const f=smooth(t,1.94,2.38)-smooth(t,2.43,2.76)
    mag.position.y=1-19*f
    mag.rotation.z=f*.25
  }
}
export function cylinder(drum){
  return (t,rotation)=>{
    const f=smooth(t,1.89,2.1)-smooth(t,3.18,3.36)
    drum.position.z=12*f
    drum.position.y=8-5*f
    drum.rotation.x=(rotation??(smooth(t,.4,.46)+smooth(t,1.14,1.2))*Math.PI/3)+Math.PI*2*smooth(t,2.96,3.22)
  }
}
export function barrels(hinge,shells){
  return t=>{
    hinge.rotation.z=.58*(smooth(t,1.64,1.94)-smooth(t,2.94,3.18))
    shells.forEach((s,i)=>{
      const u=t-1.95-i*.078
      const insert=smooth(t,2.22+i*.27,2.36+i*.27)
      s.visible=t>1.8&&t<3.12&&(u<.22||insert>0)
      s.position.x=insert?12*(1-insert):Math.max(0,u)*72
      s.position.y=4.7+(insert?0:Math.max(0,u)**2*-110)
      s.rotation.z=insert?0:Math.max(0,u)*6
    })
  }
}
