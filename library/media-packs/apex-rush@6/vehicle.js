import * as T from 'three'
export function bindVehicle({lampColor,neonColor,led,glowMat,flames,m,neon,surf,hood,box,paint,trim,suspension,wheels,radius}){
 let bonnet
 flames.visible=false
 return (c,lift,instances)=>{
  neon.visible=!!glowMat.userData.enabled&&!c.air
  if(c.showroom){
   if(c.disco!=null){
    neon.visible=true
    glowMat.color.setHSL(c.disco,1,.5)
   }else glowMat.color.copy(neonColor)
   led.color.copy(c.lampColor??lampColor).multiplyScalar(c.brightness??1)
   if(c.bonnet&&!bonnet){
    bonnet=new T.Group()
    const length=surf?.36:1.04
    bonnet.position.set(0,hood,-2.16+length)
    box(bonnet,paint,0,0,-length/2,1.36,.055,length)
    box(bonnet,trim,0,-.033,-length/2,1.24,.015,length*.89)
    m.add(bonnet)
   }
   if(bonnet){
    bonnet.visible=!!c.bonnet
    bonnet.rotation.x=c.bonnet||0
   }
  }
  const pitch=c.pitch||0,roll=c.bodyRoll||0
  m.rotation.set(pitch,0,roll)
  const compress=c.showroom?-c.travel*m.scale.y:c.spec?-c.travel:.085*Math.sin(c.landing/.23*Math.PI)
  m.position.y=lift*m.scale.y-compress
  suspension.position.y=(c.showroom?-c.travel:compress)-lift
  suspension.quaternion.copy(m.quaternion).invert()
  const turn=(c.steer||0)*.14-(c.showroom?0:T.MathUtils.clamp(c.slip||0,-.6,.6)*.055)
  const sin=Math.sin(turn),cos=Math.cos(turn)
  for(const {wheel,carrier,s,z,pivot} of wheels){
   const steering=z<0?Math.atan2(sin,cos-s*.38*sin):0
   if(pivot)pivot.rotation.y=-steering
   else carrier.rotation.y=s*Math.PI/2-steering
   const distance=z>0&&c.rearDistance!=null?c.rearDistance:(c.distance??c.d)
   wheel.rotation.z=-s*distance/(radius*m.scale.y)
  }
  instances?.sync()
  flames.visible=!!c.boost
  if(c.boost)flames.children.forEach((f,i)=>f.scale.z=.87+.23*Math.sin(c.time*69+i))
 }
}
