import {Color} from 'three'
export function stationLife({w,b,disc,hub,beam,brass,ivory,red,jade,navy,ink,glow,wood,mint}){

 w.markers.find(m=>m.id==='wind').data.life=true
 let verts=[],rgb=[]
 function finish(id,position,kind,yaw=0,dynamic=true){
  if(dynamic && kind!=='swifts' && (verts.length!==(kind==='hand'?6:256)*9))throw Error('Unexpected mesh content '+id)
  w.meshes.push({id,kind,position,yaw,scale:1,material:'blockout',draft:false,dynamic,collider:'none',shadow:{cast:false,receive:false},data:{positions:Buffer.from(Float32Array.from(verts).buffer).toString('base64'),colors:Buffer.from(rgb).toString('base64')}})
  verts=[];rgb=[]
 }
 function tri(a,b,c,k,double=true){
  const shade=new Color(k).toArray().map(x=>Math.round(x*255))
  verts.push(...a,...b,...c);rgb.push(...shade,...shade,...shade)
  if(double)tri(c,b,a,k,false)
 }
 function quad(a,b,c,d,k){tri(a,b,c,k);tri(a,c,d,k)}
 // Swifts. Cambered leading edges, scythe-shaped primaries, forked tails.
 for(let g=0;g<3;g++){
  for(let j=0;j<7;j++){
   const k=j%2?1:-1,r=Math.ceil(j/2),h=1.1+.2*Math.cos(j+g)
   const P=(x,y,z)=>[x*h+k*r*1.52,y*h+.58*Math.sin(j+g),z*h+r*1.32+.36*Math.sin(2*j)]
   const breast=P(0,-.11,0),head=P(0,.015,-.36),tail=P(0,.03,.35)
   for(let t of [-1,1]){
    let bone=P(t*.114,.067,-.12),elbow=P(t*.36,.16,-.18),tip=P(t*.89,.12+.17*Math.sin(2*j),.28)
    tri(head,bone,breast,ivory);tri(breast,bone,tail,navy)
    tri(tail,breast,P(t*.16,.1,.57),ink)
    quad(bone,elbow,P(t*.42,.12,.064),tail,navy)
    tri(elbow,tip,P(t*.42,.12,.064),ink)
   }
  }
  finish('swifts-'+g,[[-25,13,-29],[15,17,-53],[1,13,23]][g],'swifts')
 }
 let flag=0
 for(const s of [1,-1]){
  const team=s>0?red:jade
  quad([-.047,-.51,0],[.047,-.51,0],[.037,2.24,0],[-.037,2.24,0],red)
  tri([-.14,1.94,0],[.14,1.94,0],[0,2.42,0],red)
  finish('second-'+(s>0?0:1),[0,9.35,s*1.21-21],'hand')
  for(const t of [-1,1]){
   const x=t*16.29,z=s*17
   disc(x,5.25,z,.122,2.58,brass,8)
   disc(x,7.8,z,.235,.18,glow,8)
   // Individually tessellated strips bend along the flag's length.
   for(let j=0;j<16;j++){
    const X=j*.2,X1=X+.2
    const Y=[0,-.115,-.525,-.935,-1.05]
    for(let i=0;i<4;i++){
     const U=(p,v)=>[p-Math.max(0,p-2.2)*.61*Math.max(0,1-Math.abs(v+.525)*2),v,0]
     quad(U(X,Y[i]),U(X1,Y[i]),U(X1,Y[i+1]),U(X,Y[i+1]),i===0||i===3?brass:j===1||j===3?ivory:team)
    }
   }
   finish('banner-'+flag++,[x,7.58,z-21],'banner',t===1?.36:Math.PI-.36)
   // Scalloped canopy over the two ticket windows
   const bx=s*t*3.65,bz=s*(t===1?27:30)
   for(let j=0;j<12;j++){
    const X=bx-2.88+j*.48,c=j%2?team:ivory
    const P=(u,y,v)=>[X+u,y,bz+s*v-21]
    quad(P(0,3.14,1.75),P(.48,3.14,1.75),P(.48,2.87,2.48),P(0,2.87,2.48),c)
    quad(P(0,2.87,2.48),P(.48,2.87,2.48),P(.48,2.71,2.48),P(0,2.71,2.48),c)
    quad(P(0,2.71,2.48),P(.48,2.71,2.48),P(.38,2.62,2.48),P(.1,2.62,2.48),c)
   }
   for(let u of [-1,1]){
    beam(bx+u*2.79,2.33,bz+s*1.7,bx+u*2.79,2.88,bz+s*2.41,.054,brass)
    const X=bx+u*.68
    b(X,1.41,bz+1.79*s,1.19,.084,.34,wood)
    b(X,1.52,bz+1.686*s,.73,.11,.055,ink)
    hub(X,2.01,bz+1.64*s,.49,.082,brass,s,12)
    hub(X,2.01,bz+1.715*s,.36,.044,ink,s,12)
    for(let j=-1;j<=1;j++)b(X,1.98+j*.078,bz+s*1.769,.245,.031,.026,brass)
    // Illustrated travel poster, mountains and low sun
    const px=bx+u*2.015
    b(px,1.58,bz+s*1.69,1.04,1.14,.058,ivory)
    b(px,1.64,bz+s*1.73,.92,1,.038,u>0?'#64b6c4':'#f18a5d')
    hub(px+.19,2.35,bz+s*1.75,.34,.026,glow,s,10)
    const F=(x,y,d)=>[px+x,y,bz+s*d-21]
    for(let i of [0,1]){
     const d=1.78+i*.011
     tri(F(-.46,1.65,d),F(i?.2:-.12,i?2.16:2.46,d),F(.46,1.65,d),i?navy:jade)
    }
    tri(F(-.246,2.16,1.787),F(-.12,2.46,1.787),F(.092,2.16,1.787),ivory)
   }
   // Shallow flower boxes on the blind ends of the kiosks
   for(let u of [-1,1]){
    const X=bx+u*3.075
    b(X,1.14,bz,.25,.23,2.48,wood)
    b(X,1.33,bz,.28,.065,2.54,brass)
    for(let j=-5;j<=5;j++){
     let z=bz+j*.216,h=1.51+.106*Math.cos(4*j)
     tri([X,1.38,z-.158-21],[X+.098*u,h+.072,z-21],[X,1.38,z+.158-21],j%2?'#4c9560':'#286149')
     if(j%2===0)b(X+u*.08,h-.02,z,.18,.16,.18,j%4?red:'#ffc455',{shape:'cone',segments:5,taper:.67})
    }
   }
   finish('canopy-'+flag,[0,0,0],'trim',0,false)
  }
  // Passenger car trim and soft window reflections
  const x=s*4.35,z=15.3*s
  for(let t of [-1,1]){
   const X=x+1.858*t
   b(X,2.8,z,.078,.073,7.42,ivory)
   for(let j of [-3,-1,1,3]){
    const Z=z+.92*j
    b(X,2.91,Z,.053,.077,1.37,glow)
    const P=(y,v)=>[X+t*.028,y,Z+v-21]
    quad(P(1.71,-.76),P(1.71,-.51),P(2.78,.22),P(2.78,-.03),'#32617c')
    if(Math.abs(j)===3){
     b(X+t*.027,.74,Z,.065,.51,1.14,navy)
     for(let q=0;q<3;q++)b(X+t*.077,.8+q*.14,Z,.057,.046,.99,brass)
    }
   }
   for(let u of [-1,1]){
    b(x+2*t,1.12,z+u*.225,.098,.39,.066,brass)
    beam(x+.17*u,1.69,z+3.99*t,x+.95*u,2.49,z+3.99*t,.045,ink)
   }
   b(x,3.62,z+2.64*t,2.48,.21,.97,navy)
   for(let j=-3;j<=3;j++)b(x+j*.31,3.82,z+2.64*t,.15,.065,.76,brass)
  }
  // Festoon of pennants over each approach, anchored to wind towers
  const Z=s*23
  const pt=(X,d=0)=>[X,7.72+1.28*(X/14.21)**2-d,Z-21]
  for(let j=0;j<28;j++){
   const X=-14.21+j*28.42/28,Y=X+28.42/28
   const a=pt(X),q=pt(Y)
   quad(a,q,pt(Y,.046),pt(X,.046),ink)
   tri(pt(X+.18),pt(Y-.18),pt((X+Y)/2,.89),[team,ivory,brass,navy][j%4])
  }
  finish('station-accents-'+s,[0,0,0],'trim',0,false)
 }
}
