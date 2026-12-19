import {call} from '../../src/agents/ops.ts'
import {Color,Vector3,Quaternion} from 'three'
import {stationLife} from './life.mjs'
import {sky} from './sky.mjs'
import {airships} from './airships.mjs'
import fs from 'node:fs'
const id='sh-zephyr',revision=Number(process.argv[2]||0)
const w={format:'forma.world',id,name:'Zephyr',revision,blocks:[],meshes:[],markers:[],colliders:[],props:[],
settings:{export:{instanceMin:2},budget:{triangles:400000,drawCalls:120,colliders:600}},
ground:{visible:false,size:[180,180]},environment:{preset:'day',shadows:'high',presetLights:false,background:'#ffcca1',fogColor:'#ffcca1',fogMode:'exp2',fog:{enabled:true,density:.012}},
materials:{brass:{color:'#ffffff',roughness:.36,metalness:.29},lamp:{color:'#ffffff',unlit:true}},
lights:[{id:'sky',kind:'hemisphere',position:[0,10,0],color:'#deeeff',groundColor:'#f6c19a',intensity:1.75},{id:'sun',kind:'directional',position:[-57,36,-70],target:[0,0,-21],color:'#ffdfae',intensity:2.55,castShadow:true,shadow:{mapSize:2048,bias:-.0002,normalBias:.024,camera:{left:-51,right:51,top:51,bottom:-51,near:.1,far:170}}}]}
const ink='#152743',navy='#184051',jade='#097d80',red='#dd502e',wood='#955135',brass='#efac40',ivory='#ffedc5',glass='#214966',glow='#fff4a8',mint='#76d4bd',floor='#cdb197'
const pi=Math.PI,up=new Vector3(0,1,0)
let n=0
// Centreline coordinates relative to the compass in the plaza.
function b(x,y,z,X,Y,Z,color,extra={}){
 w.blocks.push({id:'port-'+ ++n,position:[x,y,z-21],size:[X,Y,Z],color,material:color===glow?'lamp':color===brass?'brass':'blockout',collider:'none',decorative:true,...extra})
}
function wall(id,x,y,z,X,Y,Z){w.colliders.push({id,shape:'box',position:[x,y+Y/2,z-21],size:[X,Y,Z]})}
function beam(x,y,z,u,v,q,d,k,round=false){
 const dir=new Vector3(u-x,v-y,q-z)
 b(x,y,z,d,dir.length(),d,k,{quaternion:new Quaternion().setFromUnitVectors(up,dir.normalize()).toArray(),...(round?{shape:'cylinder',segments:6}:{})})
}
function disc(x,y,z,d,h,c,m=12){b(x,y,z,d,h,d,c,{shape:'cylinder',segments:m})}
function hub(x,y,z,d,h,c,s=1,m=16){b(x,y,z,d,h,d,c,{shape:'cylinder',segments:m,rotation:[s*pi/2,0,0]})}
function ring(x,y,z,r,d,c,N=20){
 for(let j=0;j<N;j++){
 const a=j*2*pi/N,q=(j+1)*2*pi/N
 beam(x+r*Math.sin(a),y+r*Math.cos(a),z,x+r*Math.sin(q),y+r*Math.cos(q),z,d,c)
 }
}
function rotor(i,x,y,z){
 const p=[],rgb=[]
 function tri(a,b,c,k){const v=new Color(k).toArray().map(t=>Math.round(t*255));p.push(...a,...b,...c);rgb.push(...v,...v,...v)}
 for(let j=0;j<5;j++){
 const a=2*pi*j/5
 const P=(u,v,t)=>[u*Math.cos(a)-v*Math.sin(a),u*Math.sin(a)+v*Math.cos(a),t]
 const rows=[[.14,-.12,.12],[.8,-.25,.28],[2.12,-.06,.53],[2.32,.08,.54],[2.47,.21,.45]]
 for(let k=1;k<rows.length;k++){
 const [r,l,h]=rows[k-1],[R,L,H]=rows[k]
 for(let t of [1,-1]){
 let A=P(r,l,t*.04-.09),B=P(R,L,t*.04-.09),C=P(R,H,t*.04+.09),D=P(r,h,t*.04+.09),c=k===3?red:k===4?brass:ivory
 tri(A,t>0?B:C,t>0?C:B,c);tri(A,t>0?C:D,t>0?D:C,c)
 }
 }
 }
 w.meshes.push({id:'rotor-'+i,kind:'rotor',position:[x,y,z-21],scale:1,yaw:0,material:'blockout',dynamic:true,draft:false,collider:'none',shadow:{cast:false,receive:true},data:{positions:Buffer.from(Float32Array.from(p).buffer).toString('base64'),colors:Buffer.from(rgb).toString('base64')}})
}
function wing(x,y,z,s,size){
 for(let t of [-1,1])for(let j=0;j<3;j++){
 const len=(1.74-j*.36)*size
 b(x+t*(size*.42+len/2),y-j*.23*size,z,len,.14*size,.13,brass)
 }
 hub(x,y-.15*size,z,.99*size,.16,brass,s,10)
 hub(x,y-.15*size,z+s*.14,.69*size,.09,navy,s,10)
 hub(x,y-.15*size,z+s*.22,.38*size,.08,glow,s,8)
}
function trunk(x,z,X,Z,H,k){
 wall('cargo-'+n,x,0,z,X,H,Z)
 b(x,0,z,X-.05,H-.08,Z-.05,k)
 for(let y of [.05,H-.13])b(x,y,z,X,.115,Z,wood)
 for(let s of [-1,1]){
 b(x+s*X*.32,0,z,.14,H,Z+.032,ink)
 b(x,H*.57,z+s*Z*.5,.41,.19,.075,brass)
 }
}
function tram(x,z,k){
 wall('tram-'+n,x,0,z,3.8,3.6,8)
 b(x,0,z,3.35,.49,7.88,ink)
 b(x,.46,z,3.76,1.21,7.94,k)
 b(x,1.66,z,3.69,1.47,7.83,glass)
 b(x,1.52,z,3.82,.14,8,brass)
 b(x,3.08,z,3.87,.22,8.06,navy)
 b(x,3.28,z,3.52,.32,7.85,ivory)
 for(let t of [-1,1]){
 for(let j=-2;j<=2;j++)b(x+t*1.86,1.63,z+j*1.84,.09,1.46,.125,ivory)
 b(x+t*1.89,.51,z,.09,.13,7.9,brass)
 b(x+t*1.91,.54,z,.06,2.52,1.43,ivory)
 b(x+t*1.95,1.64,z,.06,1.23,1.1,glass)
 b(x+t*1.99,.64,z,.045,2.36,.06,brass)
 b(x,1.63,z+t*3.93,.105,1.46,.09,ivory)
 b(x,.25,z+t*4,3.62,.24,.13,ink)
 for(let u of [-1,1]){
 hub(x+u*1.39,1,z+t*3.96,.6,.112,brass,t,10)
 hub(x+u*1.39,1,z+t*4.05,.42,.06,glow,t,10)
 }
 wing(x,1.14,z+t*4,t,.48)
 }
}
wall('deck',0,-2,0,32,2,84)
b(0,-2,0,32.4,1.96,84.2,navy)
for(let i=-4;i<4;i++)for(let j=-7;j<7;j++)b(i*4+2,-.08,j*6+3,3.968,.08,5.972,Math.abs(i+.5)===3.5?'#b1744d':Math.abs(i+.5)<1?'#e7cb9e':floor)
for(let t of [-1,1]){
 wall('rail-'+t,t*16.36,0,0,.72,14,84)
 for(const [y,h,d,k] of [[-1.6,1.98,.66,ink],[.35,.12,.58,brass],[.67,.08,.16,navy],[1.09,.12,.24,brass]])b(t*16.23,y,0,d,h,84,k)
 for(let i=-10;i<=10;i++)b(16.13*t,.36,i*4,.21,.84,.21,navy)
 for(let x of [1.8,6.6,14.4])b(t*x,.003,0,.1,.012,84,x===1.8?brass:navy)
 for(let x of [9.86,12.14])b(t*x,.004,0,.12,.012,84,wood)
 // Port and starboard upper galleries
 wall('gallery-'+t,t*11,2.58,0,4,.42,22)
 b(11*t,2.58,0,4,.37,22,navy)
 for(let j=-11;j<11;j++)b(t*11,2.95,j+.5,4,.05,.972,j%2?'#b77141':'#c8874e')
 for(let u of [-1,1]){
 b(t*11+u*1.87,2.65,0,.29,.36,22,brass)
 for(let j=-2;j<=2;j++)b(t*11+u*2,2.58,4.6*j,.09,.41,.2,ink)
 }
 for(let s of [-1,1]){
 const team=s>0?red:jade
 for(let j=0;j<12;j++){
 const z=s*(17.9-j*.6),h=(j+1)*.25
 wall('stair-'+n,11*t,0,z,4,h,.6)
 b(11*t,0,z,4,h-.055,.6,navy)
 b(11*t,h-.055,z,4,.055,.6,ivory)
 b(11*t,h-.054,z+s*.301,3.63,.045,.02,j%3?wood:brass)
 }
 for(let u of [-1,1]){
 beam(11*t+2*u,.14,17.74*s,11*t+2*u,2.84,11.02*s,.122,team)
 for(let j=0;j<3;j++)b(t*11+2*u,.05,(11.5+j*2)*s,.1,2.54-j*.81,.23,brass)
 }
 wall('pilaster-'+n,t*11,0,s*9.97,4,2.58,2.06)
 b(t*11,0,s*9.97,4,2.58,2.06,ink)
 for(let j=-2;j<=2;j++)b(t*11+.72*j,.19,8.93*s,.32,2.27,.1,brass)
 const v=t*s>0?5.8:3.6
 wall('parapet-'+n,t*9.25,3,s*v,.5,1.04,4.1)
 b(t*9.25,3,s*v,.5,1.04,4.1,team)
 b(t*9.25,3.88,s*v,.53,.16,4.18,brass)
 for(let j=-1;j<=1;j++)b(t*9.25,3,s*v+j*1.9,.54,.88,.13,navy)
 }
}
w.markers.push({id:'wind',kind:'emitter',position:[0,15,-21],data:{speed:1}})
let ri=0
for(let s of [1,-1]){
 const team=s>0?red:jade,side=s>0?'a':'b'
 wall('gate-'+side,0,0,s*42.5,32,14,1)
 for(let t of [1,-1]){
 w.markers.push({id:'spawn-'+side+(t===1?2:1),kind:'spawn',position:[-s*t*3,0,s*37-21],yaw:s===1?0:pi,tags:['side-'+side]})
 const x=t*10.6
 b(x,-1,s*42.8,11,7,1.52,ivory)
 b(x,2.4,s*42.02,10.6,2.87,.11,glass)
 for(let j=-3;j<=3;j++)b(x+j*1.48,2.33,s*41.96,.14,3,.12,brass)
 b(x,5.48,42*s,11.1,.62,3.8,team)
 b(x,5.47,s*40.06,11.1,.17,.13,brass)
 for(let u of [-1,1])b(x+u*5,0,s*42,.52,6.45,.75,navy)
 // Departure pylons with running airscrews
 const px=16.95*t,pz=s*23
 b(px,-8,pz,1.8,15.2,2,navy)
 b(px,-2,pz,.9,9.3,2.13,team)
 for(let y of [1.73,5.4,6.94])b(px,y,pz,1.94,.27,2.25,brass)
 ring(px,9,pz,2.74,.26,navy,16)
 hub(px,9,pz-.61,1.05,1.22,brass,1,10)
 for(let q of [-1,1])hub(px,9,pz+q*.6,.68,.26,team,q,10)
 rotor(ri++,px,9,pz)
 for(let u of [-1,1])beam(px,6.62,pz+.31,px+u*.44,9,pz+.31,.22,ink)
 }
 b(0,0,s*43,10.3,8.35,2,navy)
 for(let t of [-1,1]){
 b(t*1.97,0,s*42,3.86,5.44,.15,team)
 for(let j=-1;j<=1;j++)b(t*1.97+j*.97,2.21,s*41.9,.8,2.84,.12,glass)
 b(t*4.68,0,s*42,1.1,8.85,.54,ivory)
 b(t*4.68,.7,s*41.67,.24,7.83,.21,brass)
 }
 wing(0,7.23,s*41.9,-s,1.76)
 // Staggered dispatch booths and baggage lanes
 for(let t of [-1,1]){
 const x=t*s*3.65,z=s*(t===1?27:30)
 wall('booth-'+n,x,0,z,6,3.58,3.4)
 b(x,0,z,5.98,1.47,3.36,team)
 b(x,1.47,z,5.89,1.73,3.28,glass)
 for(let u of [-1,1]){
 b(x+u*2.9,0,z,.24,3.22,3.4,ivory)
 for(let j=-1;j<=1;j++)b(x+1.36*j,1.51,z+u*1.65,.115,1.7,.1,brass)
 b(x,1.3,z+u*1.69,5.86,.19,.16,brass)
 b(x,.18,z+u*1.69,5.62,.12,.08,navy)
 }
 b(x,3.12,z,6.52,.32,3.93,navy)
 b(x,3.28,z,6.2,.30,3.71,brass)
 wing(x,.88,z+s*1.71,s,.8)
 trunk(8.1*t*s,z,2.5,2.1,1.07,team)
 const tx=13.7*t*s,tz=33*s
 w.props.push({id:'bags-'+n,ref:{asset:'b59e4d12-9f18-4051-a159-4d94564d3aa7',mode:'pinned',revision:1},position:[tx,0,tz-21],scale:.85,yaw:s===1?0:pi,collider:'none'})
 wall('bags-box-'+n,tx,0,tz,1.8,2.53,1.01)
 trunk(t*s*13.4,s*(t>0?26:23.1),3.7,2.3,2.09,wood)
 }
 tram(s*4.35,s*15.3,team)
 trunk(-s*4.9,s*18.5,4.4,2.45,2.34,wood)
 trunk(-s*6.13,s*15.92,1.83,2.24,1.08,team)
 trunk(-s*2.38,s*8.15,4.32,1.63,1.08,team)
 // Offset tall wayfinding columns break the centre sightline.
 const x=s*5.82,z=4.2*s
 wall('column-'+side,x,0,z,2.6,7.85,2.6)
 for(let [y,d,h,c] of [[0,2.88,.5,ink],[.5,2.64,.36,brass],[.86,2.55,4.7,ivory],[5.56,2.7,.21,team],[5.77,2.85,.24,brass],[6.01,2.38,1.87,navy]])b(x,y,z,d,h,d,c)
 for(let t of [-1,1]){
 b(x,1.35,z+1.29*t,1.83,3.6,.09,team)
 b(x+t*1.29,1.35,z,.09,3.6,1.83,navy)
 for(let j of [-1,1])b(x+j*.99,1,z+1.3*t,.075,4.4,.15,brass)

 }
 // Painted compass rose and route stripes
 for(let t of [-1,1]){
 for(let j=0;j<7;j++)b(t*7.82,.006,(5+j*4.85)*s,.24,.012,2.82,team)
 for(let j=0;j<3;j++)beam(t*1.28,.025,s*(34+j*.75),0,.025,s*(33.49+j*.75),.083,team)
 }
}
for(let [d,y,c] of [[8,.003,navy],[7.54,.014,brass],[7.18,.025,ink],[4,.036,jade],[2.28,.047,brass]])disc(0,y,0,d,.012,c,32)
for(let j=0;j<16;j++){
 const a=j*pi/8
 b(3.05*Math.sin(a),.04,3.05*Math.cos(a),.16,.014,j%2?.46:1.04,ivory,{yaw:a})
}
// Suspended double-sided station clock
hub(0,9.35,-.67,6.07,1.34,navy,1,32)
for(let s of [-1,1]){
 hub(0,9.35,s*.65,5.76,.23,brass,s,32)
 hub(0,9.35,s*.87,5.25,.1,ivory,s,32)
 for(let j=0;j<12;j++){
 let a=j*pi/6
 beam(s*2.35*Math.sin(a),9.35+2.35*Math.cos(a),s, s*1.94*Math.sin(a),9.35+1.94*Math.cos(a),s,.128,ink)
 }
 beam(0,9.35,s*1.04,1.68*s,10.23,s*1.04,.156,navy)
 beam(0,9.35,s*1.04,-1.15*s,10.14,s*1.04,.208,navy)
 hub(0,9.35,s*1.13,.53,.17,red,s,10)
 for(let j=0;j<4;j++)b((5.4-j*.4)*s,10.58-j*.5,0,5.8-j*.8,.32,.54,brass)
}
function glyphs(label,x,y,z,s,h,k){
 const letters={A:'25755',B:'65656',Z:'71247',E:'74647',P:'75744',H:'55755',Y:'55222',R:'75655',1:'26227',2:'71747',0:'75557'}
 Array.from(label).forEach((letter,i)=>{
 const rows=letters[letter]
 for(let j=0;j<5;j++)for(let q=0;q<3;q++)if(+rows[j]&(4>>q)){
 const run=+rows[j]===7?3:1
 b(x+s*((i-(label.length-1)/2)*4.3+q-1+(run-1)/2)*h,y+(2-j)*h,z,h*run,h,.038,k)
 q+=run-1
 }
 })
}
for(let s of [-1,1]){
 const team=s>0?red:jade
 const x=5.82*s,z=4.2*s
 // Soaring supports follow the rim of the clock rather than the dial
 for(let [y,d,h,k] of [[7.8,2.7,.32,brass],[8.12,2.3,.44,ivory],[8.56,1.81,.33,team],[8.89,1.43,.32,navy],[9.21,.86,1.38,brass]])b(x,y,z,d,h,d,k)
 disc(x,10.58,z,.54,.91,glow,8)
 beam(x,8.1,z,3.8*s,11.9,1.78*s,.56,navy)
 beam(3.8*s,11.9,1.78*s,0,12.38,0,.54,navy)
 beam(x,8.22,z,3.8*s,12.14,1.78*s,.18,brass)
 beam(3.8*s,12.14,1.78*s,0,12.65,0,.18,brass)
 for(let t of [-1,1]){
 glyphs(s===1?'A':'B',x,3.3,z+t*1.36,t,.37,ivory)
 b(x,1.87,z+1.35*t,1.34,.08,.08,brass)
 for(let j=-1;j<2;j++)b(x+1.34*t,1.82,z+.43*j,.11,2.71-.72*Math.abs(j),.13,brass)
 }
 // Station canopy, rails, bogies and diamond pantograph
 const cx=4.35*s,cz=15.3*s
 for(let t of [-1,1]){
 b(cx+t*1.25,.019,17*s,.115,.013,18,ink)
 b(cx+t*1.25,.033,17*s,.053,.01,18,brass)
 for(let u of [-1,1]){
 const px=cx+t*1.74,pz=cz+u*2.68
 b(px,.06,pz,.37,.45,1.71,ink)
 for(let j of [-1,1]){
 b(px,.27,pz+j*.49,.48,.21,.48,navy,{shape:'cylinder',segments:8,rotation:[0,0,-t*pi/2]})
 b(px+t*.21,.27,pz+j*.49,.21,.06,.21,brass,{shape:'cylinder',segments:8,rotation:[0,0,-t*pi/2]})
 }
 }
 b(cx+t*.66,3.6,cz,.22,.21,3.95,navy)
 beam(cx,3.8,cz,cx,4.59,cz+t*1.63,.105,ink)
 beam(cx,4.59,cz+t*1.63,cx,5.51,cz,.105,ink)
 }
 b(cx-1.11,5.51,cz,2.22,.13,.14,brass)
 b(cx,5.64,cz,.054,.054,19.22,ink)
 for(let dz of [-9.6,9.6])b(cx,5.59,cz+dz,3.21,.18,.18,navy)
 for(let t of [-1,1]){
 // Departure gate signage
 const bx=t*s*3.65,bz=s*(t===1?27:30)
 for(let u of [-1,1]){
 b(bx+u*2.36,3.53,bz,.18,1.23,.18,brass)
 b(bx+u*3.031,1.44,bz,.05,1.47,2.38,navy)
 for(let j=-1;j<=1;j++)b(bx+u*3.06,1.76,bz+.62*j,.045,1.05,.44,glass)
 b(bx+u*3.04,.26,bz,.06,.19,3.24,team)
 b(bx+u*2.58,.31,bz+s*1.74,.22,2.65,.18,ivory)
 b(bx+u*2.58,2.12,bz+s*1.88,.18,.61,.16,glow)
 b(bx+u*2.58,2.73,bz+s*1.88,.36,.15,.29,navy)
 }
 b(bx,3.89,bz,5.81,1.53,.39,navy)
 b(bx,5.4,bz,5.94,.11,.44,brass)
 for(let u of [-1,1]){
 glyphs((s===1?'A':'B')+(t===1?'1':'2'),bx,4.66,bz+u*.21,u,.213,glow)
 for(let j=0;j<3;j++)for(let v of [-1,1])b(bx+v*1.85,4.27+j*.29,bz+u*.21,.97+j*.24,.074,.044,brass)
 }
 // Latticed undercroft
 const px=11*t,pz=s*4.2
 wall('brace-'+n,px+t*1.64,0,pz,.53,2.58,.72)
 b(px+t*1.64,0,pz,.53,2.58,.72,navy)
 b(px+t*1.64,.18,pz,.65,.31,.79,brass)
 for(let u of [-1,1])beam(px+t*1.64,1.65,pz,px+t*1.64,2.64,pz+1.4*u,.21,navy)
 b(px,2.5,pz,3.81,.08,.3,glow)
 for(let j=0;j<6;j++)b(px,2.51,s*(j*1.7+.3),3.88,.085,.14,wood)
 // Outside promenade lanterns and signal pennants
 for(let d of [6,17,31,40]){
 const lx=16.29*t,lz=d*s,h=d===6?5.8:3.72
 disc(lx,.33,lz,.43,h,navy,8)
 for(let [y,D,H,k] of [[h-.28,.65,.25,brass],[h,.83,.21,ink],[h+.2,.65,.87,glow],[h+1.06,.87,.18,brass]])disc(lx,y,lz,D,H,k,8)
 b(lx,h+1.24,lz,.82,.39,.82,navy,{shape:'cone',taper:.12,segments:8})
 }
 // Windward guard on the high walk with a gap at centre
 const gx=t*12.9
 b(gx,3.02,6.42*s,.16,.13,9.1,ink)
 b(gx,3.97,6.42*s,.16,.13,9.1,brass)
 for(let j=0;j<6;j++)b(gx,3,(1.98+j*1.78)*s,.15,1.03,.15,navy)
 wall('edge-'+n,gx,3,6.42*s,.15,1.1,9.1)
 for(let j=0;j<7;j++){
 const z=(1.61+j*1.24)*s
 b(11*t,3.003,z,.14,.012,.51,ivory)
 }
 }
 // Shelter at the arrival side
 b(0,8.91,s*42,11,2.45,.42,navy)
 b(0,11.34,s*42,11.28,.21,.52,brass)
 glyphs('ZEPHYR',0,10.13,s*41.76,-s,.349,ivory)
 // Raised fern beds at perimeter
 for(let t of [-1,1]){
 const px=t*15.25,pz=10*s
 wall('garden-'+n,px,0,pz,1.46,1.18,4.4)
 b(px,0,pz,1.44,1.14,4.4,ivory)
 b(px,.88,pz,1.49,.18,4.46,brass)
 b(px,1.12,pz,1.35,.065,4.32,wood)
 for(let j=-2;j<=2;j++){
 for(let u=-1;u<=1;u++){
 const a=.43*u+.12*Math.sin(j),h=.67+.31*Math.cos(4*j+2*u)
 b(px+u*.16,1.13,pz+j*.76,.49,h,.62,['#167563','#329967','#87b855'][u+1],{shape:'cone',segments:5,taper:.04,rotation:[j*.15,0,-a]})
 }
 }
 }
}
for(const block of [...w.blocks]){
 if(block.color===wood && block.size[1]===.115 && block.position[1]===.05){
 const [x,,Z]=block.position,z=Z+21,[X,,D]=block.size
 const H=w.colliders.find(o=>o.id.startsWith('cargo-')&&o.position[0]===x&&o.position[2]===Z).size[1]
 for(let t of [-1,1]){
 for(let u of [-1,1])b(x+t*(X/2-.083),.08,z+u*(D/2-.084),.16,H-.13,.16,brass)
 beam(x+t*X/2,.22,z-D*.4,x+t*X/2,H-.25,z+D*.4,.088,brass)
 }
 }
}

for(let s of [-1,1]){
 const team=s>0?red:jade
 // Paired departure boards mask the very long central angle.
 const x=-.55*s,z=22.3*s
 wall('timetable-'+n,x,0,z,2.7,2.8,.66)
 b(x,0,z,2.7,.3,.66,navy)
 b(x,.3,z,2.48,2.28,.45,wood)
 b(x,2.58,z,2.74,.22,.71,brass)
 for(let t of [-1,1]){
 b(x+1.23*t,.24,z,.19,2.47,.56,brass)
 b(x,.48,z+.23*t,2.16,1.93,.08,ink)
 b(x,2.02,z+.29*t,2.09,.36,.065,team)
 for(let j=0;j<5;j++){
 const y=1.75-j*.246
 b(x-.73*t,y,z+.285*t,.39,.083,.05,j===3?red:glow)
 b(x+.06*t,y,z+.285*t,.8-(j%3)*.14,.065,.05,ivory)
 b(x+.77*t,y,z+.285*t,.21,.076,.05,j===3?red:mint)
 }
 for(let j=0;j<3;j++)b(x-.07+j*.1,2.09,z+t*.33,.04,.2,.04,ivory)
 }
 // Power line anchor points at the station and clock
 const px=4.35*s
 beam(5.82*s,6.6,4.2*s,px,5.64,5.7*s,.135,brass)
 beam(3.65*s,5.37,27*s,px,5.64,24.9*s,.16,brass)
 for(let q of [24.9,5.7])disc(px,5.48,s*q,.29,.42,navy,8)
 for(let t of [-1,1]){
 const pz=15.3*s+4*t
 b(px,2.72,pz,2,.52,.11,navy)
 glyphs(s===1?'1':'2',px,2.99,pz+.077*t,t,.083,glow)
 for(let u of [-1,1]){
 b(px+.61*u,2.95,pz+.065*t,.45,.06,.034,brass)
 b(px+1.7*u,.69,pz+.035*t,.13,.71,.12,ivory)
 }
 // Rope stanchions and lighting for the cross-deck
 const a=t*11
 for(let j=0;j<4;j++)b(a+(j-1.5)*.8,2.609,s*10.99,.64,.15,.07,glow)
 // Clearance poles at the outside of the tram approach
 for(let j=0;j<4;j++){
 const u=9.18*t,v=(1.34+j*1.12)*s
 b(u,2.68,v,.18,.12,.23,brass)
 }
 }
}

sky(w);airships(w);stationLife({w,b,disc,hub,beam,brass,ivory,red,jade,navy,ink,glow,wood,mint})
const saved=await call('world_save',{world:w,expectedRevision:revision})
console.log(JSON.stringify(saved).slice(0,650))
const perf=await call('world_performance',{id,measure:true})
fs.writeFileSync('progress/team/perf.json',JSON.stringify(perf,null,2))
console.log(JSON.stringify(perf).slice(0,700))
console.log(JSON.stringify(await call('world_export',{id,out:'output/zephyr',runtime:true,reproducible:true,target:{project:'riptide-shooter',map:'zephyr'}})).slice(0,300))
