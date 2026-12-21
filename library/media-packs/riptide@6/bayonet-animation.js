import {gear} from '../gear.js'
import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'

export function createInspection(model){
  const root=new T.Group()
  const cloth=color=>new T.MeshStandardMaterial({color,roughness:.78})
  const fabric=cloth(gear.fabric),ink=cloth(gear.rubber),slate=cloth(gear.padding)
  const sand=cloth(gear.shell),signal=cloth(gear.signal)
  function group(parent){
    const node=new T.Group()
    parent.add(node)
    return node
  }
  function mesh(parent,g,m,x=0,y=0,z=0){
    const node=new T.Mesh(g,m)
    node.position.set(x,y,z)
    parent.add(node)
    return node
  }
  function pad(parent,m,x,y,z,w,h,d,r,angle=0){
    const node=mesh(parent,new RoundedBoxGeometry(w,h,d,3,r),m,x,y,z)
    node.rotation.z=angle
    return node
  }
  // Loft glove panels through elliptical cross sections. Rings share normals.
  function loft(parent,m,rows){
    const vertices=[],indices=[],n=20
    rows.forEach(([x,y,z,w,d],i)=>{
      for(let j=0;j<n;j++){
        const a=j*2*Math.PI/n,k=i*n+j,l=i*n+(j+1)%n
        vertices.push(x+w*Math.cos(a),y,z+d*Math.sin(a))
        if(i)indices.push(k-n,k,l,l,l-n,k-n)
      }
    })
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    g.setIndex(indices)
    g.computeVertexNormals()
    return mesh(parent,g,m)
  }
  function tube(parent,m,points,r){
    const curve=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)))
    const node=mesh(parent,new T.TubeGeometry(curve,24,r,12),m)
    for(const p of [points[0],points.at(-1)])mesh(parent,new T.SphereGeometry(r,16,12),m,...p)
    return node
  }
  function sleeve(){
    const arm=group(root)
    for(const [m,y,r,b,h] of [[fabric,2.1,.39,.66,4.2],[ink,.16,.427,.45,.37],[slate,.06,.434,.437,.035],[sand,.245,.455,.46,.106],[signal,.276,.462,.464,.018],[ink,.39,.45,.46,.074]]){
      mesh(arm,new T.CylinderGeometry(r,b,h,32),m,0,-y)
    }
    for(let i=0;i<3;i++){
      const radius=.464+.026*i
      mesh(arm,new T.CylinderGeometry(radius,radius+.019,.14,16),i===1?fabric:slate,0,-.8-.22*i)
    }
    return arm
  }
  function insignia(parent){
    const patch=group(parent)
    pad(patch,ink,0,0,0,.72,.36,.09,.044)
    for(const side of [-1,1]){
      pad(patch,slate,side*.17,0,.047,.318,.293,.074,.036,-side*.1)
      for(let i=0;i<2;i++)pad(patch,ink,side*(.13+i*.08),0,.085,.035,.16,.017,.008,-.36)
    }
    pad(patch,signal,.015,-.112,.086,.16,.035,.019,.009)
    return patch
  }
  const right=group(root),left=group(root),arm=sleeve(),other=sleeve()
  right.add(model)
  model.rotation.y=Math.PI
  loft(right,fabric,[
    [.61,-1.06,.08,.04,.04],[.58,-.97,.09,.36,.28],[.49,-.8,.11,.44,.33],
    [.28,-.54,.15,.586,.369],[.115,-.32,.19,.696,.343],[.03,-.08,.244,.768,.272],
    [-.02,.16,.275,.759,.204],[-.045,.32,.25,.685,.156],[-.06,.398,.24,.46,.085],[-.06,.42,.24,.01,.01]
  ])
  const patch=insignia(right)
  patch.position.set(.13,-.25,.515)
  patch.rotation.set(.03,-.12,.39)
  for(const s of [-1,1])tube(right,sand,[[.41+s*.31,-.76,.324],[.24+s*.445,-.48,.414],[.08+s*.534,-.19,.448]],.018)
  for(let i=0;i<4;i++){
    const x=[-.585,-.215,.15,.48][i], r=[.177,.183,.171,.151][i]
    const y=[.008,.046,.023,-.026][i],bend=[-.08,-.234,-.201,-.123][i]
    tube(right,ink,[[x+.04,-.085,.211],[x,y+.22,.274],[x-.025,y+.35,.105],[x-.015,y+.34,-.16],[x+.026,.161,-.313],[x+.052,bend,-.316]],r)
    pad(right,fabric,x,y+.31,.14,r*1.94,.178,.38,.084).rotation.x=.23
    pad(right,sand,x,y+.192,.285+r,r*1.67,.242,.085,.042,-.055*i).rotation.x=-.24
    pad(right,fabric,x+.027,.117,-.291-r,r*1.71,.205,.117,.058,-.12)
    tube(right,slate,[[x-.054,bend+.047,-.285-r],[x+.046,bend+.055,-.312-r],[x+.142,bend+.061,-.283-r]],.014)
  }
  tube(right,fabric,[[.47,-.74,.01],[.199,-.599,-.145],[-.2,-.53,-.213],[-.49,-.48,-.256]],.241)
  tube(right,ink,[[-.39,-.516,-.211],[-.59,-.426,-.299],[-.716,-.241,-.315],[-.761,-.042,-.277]],.157)
  pad(right,slate,-.687,-.29,-.45,.245,.311,.068,.033,.46)
  pad(right,signal,-.562,-.448,-.475,.24,.045,.047,.021,.64)
  // Relaxed off-hand, with independent arcs and staggered fingertips.
  loft(left,fabric,[[0,-.8,0,.02,.02],[0,-.69,0,.36,.234],[0,-.45,0,.425,.24],
    [0,-.08,0,.55,.25],[0,.24,0,.578,.232],[0,.394,0,.505,.175],[0,.43,0,.03,.02]])
  const badge=insignia(left)
  badge.position.set(0,-.082,.226)
  for(let i=0;i<4;i++){
    const x=(i-1.5)*.274,l=[.81,1,1.08,1.025][i],r=[.123,.14,.145,.139][i]
    tube(left,ink,[[x,.24,0],[x*1.04,.47,.03],[x*1.14,l*.83,-.06],[x*1.2,l,-.312]],r)
    pad(left,sand,x,.38,.134,r*1.67,.294,.105,.05,-x*.15)
    pad(left,fabric,x*1.09,l*.715,.126,r*1.74,.188,.089,.043).rotation.x=-.25
  }
  tube(left,fabric,[[.29,-.255,-.018],[.52,-.093,-.061],[.711,.087,-.137]],.181)
  tube(left,ink,[[.675,.058,-.118],[.821,.305,-.15],[.849,.479,-.225]],.14)
  const down=new T.Vector3(0,-1,0),dir=new T.Vector3()
  function follow(arm,hand,x,y,z,elbow){
    arm.scale.setScalar(hand.scale.x)
    arm.position.set(x,y,z).multiplyScalar(hand.scale.x).applyQuaternion(hand.quaternion).add(hand.position)
    arm.quaternion.setFromUnitVectors(down,dir.copy(elbow).sub(arm.position).normalize())
  }
  const a=new T.Vector3(4.62,-4.18,2.95),b=new T.Vector3(-4.75,-2.61,2.42)
  right.scale.setScalar(1.14)
  left.scale.setScalar(1.15)
  const smooth=T.MathUtils.smootherstep
  function update(seconds,show=1,swing=0,restOffset=0,progress=1){
    const t=((seconds%6)+6)%6,phase=t*Math.PI/3
    const cycle=(a,b,c,d)=>show*(smooth(t,a,b)-smooth(t,c,d))
    const lift=cycle(.38,1.98,4.23,5.83)
    const turn=cycle(.38,1.87,4.3,5.68)
    const sweep=cycle(1.75,3.01,3.13,4.56)
    const breathe=.035*Math.sin(phase*2)*lift
    const depth=1.14/(1.14-.322*lift)
    right.position.set((2.49-1.88*lift+.072*sweep)*depth,
      (-.22-.935*lift-.112*Math.sin(Math.PI*lift)+.036*sweep+breathe)*depth,
      8-(6.68-.51*lift)*depth)
    // Let the return travel below the outgoing arc instead of retracing it.
    const dip=smooth(progress,.25,.54)*(1-smooth(progress,.55,.88))
    const recover=smooth(progress,.46,.71)*(1-smooth(progress,.71,1))
    const withdraw=smooth(progress,0,.26)*(1-smooth(progress,.59,.98))
    right.position.x+=1.46*swing-.94*recover
    right.position.y-=restOffset*(1-lift)*(1-swing)+1.85*dip+.18*recover
    right.position.z-=1.05*swing+.45*recover
    right.rotation.set(
      .14-3.08*turn-.54*sweep+.48*swing-.39*recover,
      -.18+.19*lift+.12*sweep-2.27*swing-.22*recover,
      -.424-1.286*lift-.07*sweep+.012*Math.cos(phase)*lift+.76*swing+.34*recover,
      'ZYX')
    b.y=-2.61-3.32*lift
    left.position.set(-2.16-.58*lift-.58*withdraw,-.9-3.32*lift-breathe-1.65*withdraw,.68+.045*Math.sin(phase)*lift)
    left.rotation.set(-.59,-.24,-.96+.03*Math.sin(phase)*lift,'ZYX')
    follow(arm,right,.55,-.846,.103,a)
    follow(other,left,0,-.568,0,b)
    return lift
  }
  update(0)
  return {root,update}
}
