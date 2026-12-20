// The wave rolls down the straight, with a slight delay for the back rows.
export function crowdBeat(distance,age,strength,row,column,time){
 const near=Math.max(0,1-Math.abs(distance)/70)
 const delay=.006*column+.037*row+Math.max(0,distance)/180
 const phase=age-delay
 const wave=phase>0&&phase<1.6?Math.sin(phase*Math.PI/1.6)*strength:0
 return near*(.11+.18*Math.max(0,Math.sin(time*5+column))+wave)
}

// Keep the full Forma model for objects that tumble instead of shattering.
export function tumble(temp,o,t,kind,T){
 const energy=Math.min(1,Math.abs(o.speed)/23)
 const roll=kind==='barrel'||kind==='paint'
 const tilt=Math.min(Math.PI/2,t*7)
 const bounce=Math.abs(Math.sin(t*8))*Math.exp(-2.2*t)
 const travel=(1-Math.exp(-1.9*t))*.53
 temp.position.set(o.side*travel*(2+energy*4),.55*Math.sin(tilt)+bounce*(.35+energy),-o.speed*travel)
 temp.position.applyQuaternion(o.q).add(o.p)
 temp.quaternion.copy(o.q)
 temp.rotateZ(-tilt*o.side)
 temp.rotateY((roll?1:.27)*o.speed*travel)
 temp.scale.setScalar(1-T.MathUtils.smoothstep(t,1.1,1.45))
 temp.updateMatrix()
}

export function scatter(temp,p,o,t,i,T,kind){
 const seed=i*7.7+o.d
 const light=kind==='chips'||p.shape==='ball'
 const brittle=kind==='ice'||kind==='jar'
 const energy=Math.min(1,Math.abs(o.speed)/23)
 const air=(.36+energy*.48)*(light?1.38:brittle?.74:1)*(.78+.36*Math.abs(Math.sin(seed)))
 const bounce=t<air?t:Math.min(t-air,.36)
 const y=10*bounce*((t<air?air:.36)-bounce)
 const travel=t/(1+.38*t)
 temp.position.set(p.x+travel*(o.side*2+Math.sin(seed)*(brittle?8:5)),
  p.y*Math.max(0,1-t/air)+y+.5*p.h*Math.min(1,t/air),
  p.depth-o.speed*travel*(.66+.31*Math.cos(seed)))
 temp.position.applyQuaternion(o.q).add(o.p)
 temp.quaternion.copy(o.q)
 temp.rotateX(-travel*(4+i))
 temp.rotateZ(travel*6*Math.sin(seed))
 temp.scale.set(p.w,p.h,p.z).multiplyScalar(1-T.MathUtils.smoothstep(t,1,1.45))
 temp.updateMatrix()
}
