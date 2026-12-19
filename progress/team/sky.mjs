import {Color} from 'three'
export function sky(w){
 let seed=381471
 const rand=(a,b)=>a+(b-a)*((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const tau=2*Math.PI
 function feature(id,x,z,make){
  const pts=[],rgb=[]
  function triangle(a,b,c,k){
   const col=new Color(k).toArray().map(n=>Math.round(n*255))
   pts.push(...a,...b,...c);rgb.push(...col,...col,...col)
  }
  function loft(n,steps,d=0){
   let prev
   const radii=Array.from({length:n},()=>rand(1-d,1+d))
   const phi=rand(0,tau)
   for(const [h,r,k,j=0,ox=0,oz=0] of steps){
    const row=radii.map((radius,i)=>{
     let a=phi+i*tau/n
     return [ox+radius*r*Math.cos(a),h+rand(-j,j),oz+radius*r*Math.sin(a)]
    })
    if(prev)for(let i=0;i<n;i++){
     let u=(i+1)%n
     const c=Array.isArray(k)?k[i%k.length]:k
     triangle(prev[i],row[i],prev[u],c)
     if(r)triangle(row[i],row[u],prev[u],c)
    }
    prev=row
   }
  }
  make(loft)
  w.meshes.push({id:'alps-'+id,kind:'alpine',position:[x,0,z],yaw:0,scale:1,material:'blockout',draft:false,collider:'none',shadow:{cast:false,receive:false},data:{positions:Buffer.from(Float32Array.from(pts).buffer).toString('base64'),colors:Buffer.from(rgb).toString('base64')}})
 }
 for(let layer=0;layer<2;layer++){
  let n=layer?17:24
  for(let i=0;i<n;i++){
   let a=tau*(i+rand(-.24,.24))/n,r=rand(56,67)+layer*24
   let x=Math.cos(a)*r,z=Math.sin(a)*(r+22)-21
   feature('ridge-'+layer+'-'+i,x,z,loft=>{
    const h=rand(9,34)+layer*12,dx=rand(-6,6),dz=rand(-6,6)
    const rock=layer?['#7d6ca7','#7f77af','#9375a4']:['#443e71','#414978','#55538a','#484571']
    const ice=['#fff2e4','#ece5fd','#fff1d2']
    loft(10,[[-25,27],[h*.18,17,rock,4],[h*.52,9,rock,3,dx*.6,dz*.6],[h*.72,6,rock,3,dx*.75,dz*.75],[h*.91,2.4,ice,1,dx,dz],[h,0,ice,0,dx+1,dz]],.35)
   })
  }
 }
 const crags=[[-35,-43,9],[-48,-3,13],[-31,8,4],[31,13,6],[33,-58,9],[56,-29,6],[-8,-81,14],[18,39,12],[-22,44,7]]
 for(const [i,[x,z,h]] of crags.entries())feature('crag-'+i,x,z,loft=>{
  const slab=['#303657','#414066','#394b65','#464570']
  loft(9,[[-23,13],[-4,8,slab,2],[h-2,5.3,slab,1],[h-.5,4.8,'#385468'],[h,4,'#49736c'],[h,0,'#548974']],.17)
  for(let k=0;k<5;k++){
   let ox=2.6*Math.cos(k*tau/5),oz=2.6*Math.sin(k*tau/5),s=rand(.45,1.3)
   const leaf=['#12394a','#184a52','#195354']
   for(let j=0;j<3;j++){
    const y=h-.1+s*j*1.35
    loft(6,[[y,s*(1.46-j*.27),null,0,ox,oz],[y+s*2.85,0,leaf,0,ox,oz]])
   }
  }
 })
 feature('clouds',0,-21,loft=>{
  loft(18,[[-20,180],[-17,0,'#ffd7cb']])
  for(let ring=0;ring<3;ring++){
   const n=[23,32,41][ring]
   for(let k=0;k<n;k++){
    const a=k*tau/n,r=rand(18,25)+ring*17
    let x=r*Math.cos(a),z=(r+23)*Math.sin(a),s=rand(8,15)
    const color=['#ffe2cb','#ffd7c7','#fae3e5'][ring]
    for(let i=0;i<2;i++){
     let bx=x+rand(-7,7),bz=z+rand(-7,7),y=rand(-14,-10)+ring*1.55,d=i?s*.6:s
     loft(7,[[-19,d*.75,null,0,bx,bz],[y,d,'#e1b5d3',.35,bx,bz],[y+d*.31,d*.67,color,.4,bx,bz],[y+d*.44,0,'#fff0d6',0,bx,bz]],.1)
    }
   }
  }
 })
}
