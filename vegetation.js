import * as T from 'three'

// Keep variation local to the model so changing a branch never moves the next prop.
const up=new T.Vector3(0,1,0)
function limb(g,shape,color,start,end,base,tip){
 const axis=new T.Vector3(...end).sub(new T.Vector3(...start))
 const center=axis.clone().multiplyScalar(.5).add(new T.Vector3(...start))
 const part=shape(g,new T.CylinderGeometry(tip,base,axis.length(),5,1,true),color,...center)
 part.quaternion.setFromUnitVectors(up,axis.normalize())
}
function cluster(g,shape,color,x,y,z,w,h,d,angle){
 const crown=shape(g,new T.IcosahedronGeometry(1),color,x,y,z)
 crown.scale.set(w,h,d)
 crown.rotation.set(.13,angle,.12*Math.sin(angle))
}

export function broadleaf(g,shape,h,kind,variation=[]){
 const cherry=kind==='sakura',flat=kind==='acacia'
 const bark=cherry?0x572c34:flat?0x593226:0x714338
 const colors=cherry?[0xcd467c,0xf476a3,0xffa3bf,0xffc7d7,0xffe1e4]:
  flat?[0x384921,0x546721,0x718428,0x8e9b32,0xaab442]:
  h>3?[0x00634a,0x008954,0x22ae47,0x62d537,0xaceb39]:
  [0x005d44,0x128354,0x42ae39,0x84cd30,0xc0e944]
 const radius=flat?2.75:cherry?2.26:1.19
 const depth=flat?1:cherry?1.44:1.17
 const width=flat?3.48:cherry?2.55:1.41
 const trunk=flat||cherry?.52:.32
 const phase=h*5
 const fork=[trunk*.64*Math.sin(phase),h*(flat?.48:.43),trunk*.54*Math.cos(phase)]
 const joint=[fork[0],fork[1]-.14,fork[2]]
 limb(g,shape,bark,[0,0,0],fork,trunk*1.15,trunk*.84)
 shape(g,new T.IcosahedronGeometry(trunk*.93),bark,...fork)
 for(let j=0;j<4;j++){
  const a=phase+j*1.61,r=radius*(.92+.19*Math.cos(a*3))
  const x=r*Math.cos(a),z=r*Math.sin(a),y=h+depth*(.21*j+.34*Math.sin(a)+.38*((variation[j]??.5)-.5))
  limb(g,shape,bark,joint,[x,y,z],trunk*.68,trunk*.19)
  cluster(g,shape,colors[j%3+1],x,y,z,width*(.91+.14*Math.sin(a)),depth*(1+.18*Math.cos(a)),width*.9,a)
  if(j%2===0)cluster(g,shape,colors[0],x*.84,y-depth*.48,z*.84,width*.86,depth*.69,width*.8,a+.6)
 }
 cluster(g,shape,colors[3],radius*((variation[4]??.5)-.5),h+depth*.91,0,width*1.1,depth,width,phase)
 cluster(g,shape,colors[4],radius*(variation[5]??.52),h+depth*1.47,-radius*.22,width*.68,depth*.58,width*.63,phase+.8)
}

// Stagger the bough tips around each tier and tuck the underside back into the trunk.
export function fir(g,shape,snow){
 const colors=snow?[0x084b63,0x0c6880,0x188da0,0x85cdda]:[0x00483e,0x00744a,0x21964a,0x67c936]
 limb(g,shape,0x633f36,[0,0,0],[0,2.7,0],.37,.14)
 for(let j=0;j<4;j++){
  const r=2.14-j*.38,y=1.17+j*1.18
  const vertices=[0,2.52,0,0,-.08,0],indices=[]
  for(let i=0;i<12;i++){
   const a=i*Math.PI/6,reach=i%2?.81:1+.08*Math.sin(i*2+j)
   vertices.push(reach*Math.sin(a),i%2?.27:.12*Math.cos(3*a+j),reach*Math.cos(a))
   const k=i+2,next=(i+1)%12+2
   indices.push(0,k,next,1,next,k)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geo.setIndex(indices);geo.computeVertexNormals()
  const tier=shape(g,geo,colors[j],0,y,0)
  tier.rotation.y=j*.51
  tier.scale.set(r,1,r)
  if(snow){
   const top=geo.clone()
   top.setIndex(indices.filter((_,i)=>i%6<3))
   const cap=shape(g,top,j===3?0xf6ffff:0xc2e8ff,0,y+.46,0)
   cap.scale.set(r*.86,.87,r*.86);cap.rotation.y=tier.rotation.y
  }
 }
}

export function palm(g,shape,h,doubleSided=false){
 const bend=Math.sin(h*4)*.83
 const joint=[bend*.82,h*.51,0]
 limb(g,shape,0x895032,[0,0,0],joint,.48,.31)
 limb(g,shape,0xb57747,[joint[0],joint[1]-.12,0],[bend,h,0],.33,.19)
 shape(g,new T.CylinderGeometry(.33,.36,.19,6),0x804828,...joint)
 for(let j=0;j<3;j++){
  const a=j*2.094
  shape(g,new T.IcosahedronGeometry(.32),j?0x804828:0xaf712c,bend+.29*Math.sin(a),h-.29,.29*Math.cos(a))
 }
 // Two ranks of arching fronds. Each notched edge folds down from the midrib.
 for(let j=0;j<11;j++){
  const high=j>=7,angle=h+(high?(j-7)*Math.PI/2:j*2*Math.PI/7)
  const rise=(high?1.54:.73)+.21*Math.sin(angle*5)
  const tip=(high?.61:-1.55)+.39*Math.cos(angle*3)
  const vertices=[0,0,0, 0,rise,1.24, 0,rise*.84+tip*.24,2.43, 0,tip,3.8]
  const indices=[]
  for(const s of [-1,1]){
   const k=vertices.length/3
   vertices.push(s*.58,rise-.28,1.12, s*.78,rise-.52,1.95,
    s*.32,rise-.19,1.76, s*.62,rise*.73+tip*.29-.35,2.55,
    s*.23,rise*.73+tip*.29-.04,2.35, s*.36,tip*.67+.11,3.34)
   const faces=[0,1,k, k,1,k+1, 1,k+1,k+2, 1,k+2,2, k+2,k+3,2, 2,k+3,k+4, 2,k+4,k+5, k+5,2,3]
   indices.push(...faces); if(!doubleSided)indices.push(...faces.reverse())
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geo.setIndex(indices)
  const folded=geo.toNonIndexed()
  folded.computeVertexNormals()
  const leaf=shape(g,folded,high?0x7dc642:[0x10875a,0x37a548,0x177449][j%3],bend,h,0)
  leaf.userData.frond=true
  leaf.rotation.y=angle
  leaf.scale.z=(high?.73:1)+.09*Math.sin(j+h)
 }
}
