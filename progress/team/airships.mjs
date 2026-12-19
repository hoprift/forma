import {Color,Vector3 as V} from 'three'
const ivory='#fff0cc',linen='#f1d8a4',teal='#096377',ink='#102f43',petrol='#0a4553',gold='#ec9d33',brass='#ffca62',light='#b1fbff',glass='#1a9db7',red='#f25332'
const tau=2*Math.PI
export function airships(w){
 let pts=[],rgb=[]
 function finish(id,position,yaw){
  w.meshes.push({id,name:id,kind:'aerostat',position,yaw,scale:1,material:'blockout',draft:false,dynamic:true,collider:'none',shadow:{cast:false,receive:false},data:{positions:Buffer.from(Float32Array.from(pts).buffer).toString('base64'),colors:Buffer.from(rgb).toString('base64')}})
  pts=[];rgb=[]
 }
 function tri(a,b,c,k){
  const shade=new Color(k).toArray().map(x=>Math.round(x*255))
  pts.push(...a,...b,...c);rgb.push(...shade,...shade,...shade)
 }
 function quad(a,b,c,d,k){tri(a,b,c,k);tri(a,c,d,k)}
 function join(a,b,k){
  a.forEach((v,i)=>{const j=(i+1)%a.length;quad(v,a[j],b[j],b[i],typeof k==='function'?k(i):k)})
 }
 function cap(r,k,flip){
  for(let i=1;i<r.length-1;i++)flip?tri(r[0],r[i+1],r[i],k):tri(r[0],r[i],r[i+1],k)
 }
 function rod(a,b,s,k,n=6,t=s){
  const d=new V(...b).sub(new V(...a)).normalize()
  const u=new V().crossVectors(d,Math.abs(d.y)>.9?new V(0,0,1):new V(0,1,0)).normalize()
  const v=new V().crossVectors(d,u)
  const ring=(p,r)=>Array.from({length:n},(_,i)=>new V(...p).addScaledVector(u,r*Math.cos(i*tau/n)).addScaledVector(v,r*Math.sin(i*tau/n)).toArray())
  let A=ring(a,s),B=ring(b,t)
  join(A,B,k);cap(A,k,true);cap(B,k)
 }
 function slab(x,y,z,X,Y,Z,k){
  const face=h=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>[x+X*u/2,y+Y*v/2,h])
  const A=face(z-Z/2),B=face(z+Z/2)
  join(A,B,k);cap(A,k,true);cap(B,k)
 }
 // Longitudinal stations, nose at +Z
 const profile=[[-23,.5],[-22,1.35],[-19,2.7],[-16,4.35],[-12,5.64],[-9,6.18],[-5,6.55],[0,6.74],[5,6.66],[9,6.35],[13,5.88],[16,5.25],[19,4.24],[21,3.04],[22.4,1.73],[23,.52]]
 const ring=(z,r)=>Array.from({length:24},(_,i)=>[r*Math.cos(tau*i/24),r*.94*Math.sin(tau*i/24),z])
 const body=profile.map(p=>ring(...p))
 for(let i=1;i<body.length;i++)join(body[i-1],body[i],j=>{
  let stripe=Math.sin((j+.5)*tau/24)
  if(i<3||i>13)return petrol
  if(i===3||i===13)return teal
  if(stripe<-.5)return j%2?teal:petrol
  if(stripe<0)return ink
  return j%2?ivory:linen
 })
 cap(body[0],gold,true);cap(body.at(-1),gold)
 for(const i of [3,5,8,11,13]){
  const [z,r]=profile[i],a=ring(z-.15,r+.11),b=ring(z+.15,r+.11)
  join(ring(z-.15,r-.16),a,gold);join(a,b,brass);join(b,ring(z+.15,r-.16),gold)
 }
 for(let j of [0,12,14,22]){
  for(let i=2;i<14;i++)rod(body[i][j],body[i+1][j],.092,brass,4)
 }
 rod([0,0,22.94],[0,0,24.5],.53,gold,10,.08)
 rod([0,0,-24.25],[0,0,-22.82],.1,gold,8,.55)
 // Four stabilizers with stepped paint bands
 for(let i=0;i<4;i++){
  const a=i*tau/4
  const p=(u,v,z)=>[u*Math.cos(a)-v*Math.sin(a),u*Math.sin(a)+v*Math.cos(a),z]
  const line=(u,f,b,r)=>[p(u,-r,b),p(u,r,b),p(u,r,f),p(u,-r,f)]
  const ribs=[line(1,-10,-21,.45),line(5,-14,-22,.32),line(7.5,-17,-23,.22),line(8,-17.5,-23.2,.19),line(9.4,-19,-23.7,.1)]
  for(let j=1;j<5;j++)join(ribs[j-1],ribs[j],[null,petrol,teal,brass,red][j])
  cap(ribs.at(-1),gold)
 }
 // Passenger gondola with observation gallery and brass keel
 for(let [y,X,Y,Z,k] of [[-5.8,3.84,1.46,15,petrol],[-6.58,4.21,.29,15.6,gold],[-7.24,3.8,1.09,14.7,ink],[-7.92,4,.34,15,ivory],[-8.23,3.64,.32,14.4,teal],[-8.55,2.86,.34,12.46,petrol],[-8.85,1.93,.26,10,gold]])slab(0,y,2.4,X,Y,Z,k)
 for(let s of [-1,1]){
  for(let j=-5;j<=5;j++)slab(s*1.918,-7.22,2.4+j*1.29,.08,.76,1.03,j%3?light:brass)
  for(let u of [-1,1])slab(u*.85,-7.21,2.4+7.37*s,1.45,.76,.09,glass)
  for(let j of [-3,1,6,9])rod([s*3,-4.95,j],[s*1.8,-6.57,j],.13,brass)
  // Side insignia, winged diamond
  const x=s*6.86
  for(let u of [-1,1])for(let t of [-1,1])rod([x,-1.47+u*.95,1],[x,-1.47,1+t*1.76],.117,gold,5)
  for(let j=0;j<3;j++)slab(x,-1.07-j*.42,-1.75-j*.46,.17,.17,3.3-j*.17,ivory)
  rod([x-s*.18,-1.47,1],[x+s*.095,-1.47,1],.46,brass,8)
  // Outrigger motors
  const X=7.65*s,Y=-3.95
  for(let z of [-8,-5])rod([3.62*s,-3.18,z],[X,Y,z],.24,petrol,6)
  for(let [z,d,r,t,k] of [[-9,.38,.82,1,brass],[-8.62,3.42,1,1.02,teal],[-5.2,.36,1.07,1.07,brass],[-4.84,.84,1,.48,ivory],[-4,.27,.5,.34,glass],[-9.56,.56,.27,.43,ink],[-10,.59,.12,.41,red]])rod([X,Y,z],[X,Y,z+d],r,k,10,t)
  for(let j=0;j<3;j++){
   let a=j*tau/3+.27
   const pp=r=>[X+Math.cos(a)*r,Y+Math.sin(a)*r,-9.54]
   rod(pp(.24),pp(2),.12,ink,5,.25);rod(pp(2),pp(2.33),.25,brass,5,.16)
  }
 }
 finish('airship',[38,16,-21],.05)
 for(const [i,[position,r,c,d]] of [[[-39,12,-16],5.4,red,ivory],[[8,15,-85],4.6,teal,brass],[[-12,18,42],5.2,'#9b2861',ivory]].entries()){
  const loop=(h,rad)=>Array.from({length:16},(_,j)=>[Math.cos(tau*j/16)*r*rad,h*r,-Math.sin(tau*j/16)*r*rad])
  const bands=[[-1.28,.2],[-1.14,.28],[-.65,.71],[-.26,.94],[.17,1],[.57,.91],[.91,.63],[1.08,.29],[1.1,.12]].map(p=>loop(...p))
  for(let j=1;j<bands.length;j++)join(bands[j-1],bands[j],k=>j===1||j===8?gold:k%2?c:d)
  cap(bands[0],ink,true);cap(bands.at(-1),gold)
  for(let j=0;j<4;j++)rod(bands[1][4*j+2],bands[0][4*j+2].map((x,k)=>k===1?-1.67*r:x*.84),.053,ink,4)
  rod([0,-1.94*r,0],[0,-1.65*r,0],.17*r,'#8e4725',8,.2*r)
  rod([0,-1.67*r,0],[0,-1.61*r,0],.22*r,gold,8)
  rod([0,-1.43*r,0],[0,-1.27*r,0],.05*r,brass,6,.1*r)
  finish('balloon-'+i,position,0)
 }
}
