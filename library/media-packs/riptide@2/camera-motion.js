const clamp=(x,low,high)=>Math.min(high,Math.max(low,x))
// A bank around the optical axis leaves the centre ray alone. Never lag yaw or pitch.
export function createCameraFeel(){
  const result={height:0,roll:0,fov:0}
  let heading,pace,phase,bob,bank,impact,age,lastLand
  function reset(){
    heading=undefined
    pace=phase=bob=bank=impact=age=lastLand=0
    result.height=result.roll=result.fov=0
    return result
  }
  reset()

  function update(dt,{player,yaw,aim=0,third=false,enabled=true,intensity=1}){
    if(!enabled||intensity<=0||aim>=1||dt>.2)return reset()
    if(dt<=0)return result
    const {velocity:v,land,grounded,slide,crouch,silent,mantle}=player
    const speed=Math.hypot(v.x,v.z)
    if(heading===undefined){
      heading=yaw
      pace=speed
      lastLand=land
    }
    const delta=yaw-heading
    const turn=Math.atan2(Math.sin(delta),Math.cos(delta))/dt
    heading=yaw
    const lateral=v.x*Math.cos(yaw)-v.z*Math.sin(yaw)
    const running=clamp((pace-5.3)/3.3,0,1)
    const lean=-.007*clamp(lateral/6,-1,1)+.006*clamp(turn/3,-1,1)*clamp(speed/4,0,1)
    bank+=((slide?-.022:mantle?0:lean)-bank)*(-Math.expm1(-12*dt))

    // Let weight transfer settle independently of the input and collision response.
    pace+=(speed-pace)*(-Math.expm1(-9*dt))
    const push=clamp((speed-pace)/4,-1,1)
    const stepping=grounded&&!slide&&!mantle
    if(stepping)phase+=speed*dt*1.6
    const amplitude=stepping?clamp(speed/5.3,0,1)*(silent?.3:1-.55*crouch):0
    bob+=(amplitude-bob)*(-Math.expm1(-18*dt))

    // A single compress-and-release curve per contact, with its low point at 60 ms.
    if(land>lastLand&&grounded){
      impact=land
      age=0
    }
    lastLand=land
    age+=dt
    const t=age/(.06+.018*crouch)
    const dip=impact*t*Math.exp(1-t)
    const amount=clamp(intensity,0,1)*(1-clamp(aim,0,1))**2
    const weight=amount*(third?.55:1)
    result.height=weight*(bob*(.012+.006*running)*Math.sin(phase)-.056*dip-.009*push)
    result.roll=weight*bank
    result.fov=amount*(4.6*running+.85*push)
    return result
  }
  return {update,reset}
}
