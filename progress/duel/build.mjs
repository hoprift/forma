import {ocean} from './ocean.mjs'
import {manta} from './manta.mjs'
import {call} from '../../src/agents/ops.ts'
import fs from 'node:fs'
const id='sh-pelagos', revision=Number(process.argv[2]||0)
const w={format:'forma.world',id,name:'Pelagos',revision,blocks:[],meshes:[],markers:[],colliders:[],props:[],
settings:{budget:{triangles:400000,drawCalls:120,colliders:600}},
ground:{visible:false,size:[150,150]},environment:{preset:'day',shadows:'high',presetLights:false,background:'#16799a',fogColor:'#137899',fogMode:'exp2',fog:{enabled:true,density:.032}},
lights:[{id:'sea',kind:'hemisphere',position:[0,10,0],color:'#d2faff',groundColor:'#8db7d0',intensity:2.05},{id:'surface',kind:'directional',position:[-16,40,-12],target:[0,0,0],color:'#fff4da',intensity:2.45,castShadow:true,shadow:{mapSize:2048,bias:-.0002,normalBias:.022,camera:{left:-28,right:28,top:28,bottom:-28,near:.1,far:90}}}]}
const ink='#10273e',steel='#33536a',light='#c5dedc',white='#eff9ed',aqua='#54ffed',gold='#ffb337',red='#ff603c',blue='#00b8b8'
w.materials={beacon:{color:'#ffffff',unlit:true},alloy:{color:'#ffffff',metalness:.28,roughness:.43}}
w.markers.push({id:'tide',kind:'emitter',position:[0,8,0],data:{speed:1}})
let n=0
function b(x,y,z,X,Y,Z,color,extra={}){
 w.blocks.push({id:'lab-'+ ++n,position:[x,y,z],size:[X,Y,Z],color,material:color===aqua?'beacon':color===steel?'alloy':'blockout',collider:'none',decorative:true,...extra})
}
// Local Z-facing discs and struts. Forma rotations pivot at the base.
function hub(x,y,z,d,h,k,t=1,m=12){
 b(x,y,z,d,h,d,k,{shape:'cylinder',rotation:[t*Math.PI/2,0,0],segments:m})
}
function beam(x,y,z,u,v,q,d,k){
 const dx=u-x,dy=v-y,dz=q-z,L=Math.hypot(dx,dy,dz),r=Math.sqrt(2*L*(L+dy))
 b(x,y,z,d,L,d,k,{quaternion:[dz/r,0,-dx/r,(L+dy)/r]})
}
function fan(x,y,z,t,d){
 hub(x,y,z,d,.06,steel,t)
 hub(x,y,z+.055*t,d*.84,.025,ink,t)
 for(let j=0;j<7;j++){
 let a=j*Math.PI*2/7
 beam(x,y,z+.09*t,x+Math.cos(a)*d*.34,y+Math.sin(a)*d*.34,z+.09*t,d*.084,light)
 }
 hub(x,y,z+.08*t,d*.27,.10,gold,t,8)
}
function solid(id,x,y,z,X,Y,Z){w.colliders.push({id,shape:'box',position:[x,y+Y/2,z],size:[X,Y,Z]})}
function disc(x,y,z,d,h,c,s=16){b(x,y,z,d,h,d,c,{shape:'cylinder',segments:s})}
solid('floor',0,-1,0,32,1,42)
b(0,-.55,0,33,.52,43,ink)
for(let i=-4;i<4;i++)for(let j=-7;j<7;j++)b(4*i+2,-.06,3*j+1.5,3.968,.06,2.966,Math.abs(i+.5)<1?'#83a8b4':i===-4||i===3?'#547589':'#7296a5')
for(const s of [-1,1]){
 const c=s===1?red:blue,side=s===1?'a':'b'
 w.markers.push({id:'spawn-'+side,kind:'spawn',position:[0,0,s*17],yaw:s===1?0:Math.PI,tags:['duel','side-'+side]})
 solid('side-'+side,s*16.5,0,0,1,12,44)
 solid('end-'+side,0,0,s*21.5,32,12,1)
 for(const end of [true,false]){
 const rim=(a,y,d,l,h,t,k)=>end?b(a,y,s*(21+d),l,h,t,k):b(s*(16+d),y,a,t,h,l,k)
 let len=end?32:42
 for(const [y,h,t,k] of [[-.7,1.26,.8,ink],[.14,.33,.84,light],[.52,.055,.86,aqua],[.59,.08,.92,steel],[7.5,.65,1,ink],[7.66,.08,1.05,aqua],[8.15,.22,1.2,light]])rim(0,y,.42,len,h,t,k)
 for(let j=0;j<=6;j++){
 const a=len*(j/6-.5)
 rim(a,0,.38,.38,8,.7,ink)
 rim(a,.65,.025,.13,6.85,.06,steel)
 for(let y of [.67,6.9])rim(a,y,.36,.56,.58,.77,light)
 }
 }
 for(let z of [-14,0,14]){
 b(14.9*s,7.44,z,3.6,.72,.72,steel)
 b(14.9*s,7.42,z,2.8,.05,.36,aqua)
 b(15.85*s,.6,z,.6,6.9,.65,steel)
 b(15.8*s,5.22,z,.45,3.47,.54,light,{rotation:[0,0,s*.8]})
 solid('rib-'+s+'-'+z,s*15.8,0,z,.5,7,.65)
 }
 for(let x of [4,12.4,15.2])b(s*x,.002,0,.09,.012,41.9,x===4?white:gold)
 for(let j=-10;j<=10;j++)b(s*12.7,.003,2*j,.32,.013,.11,white)
 w.props.push({id:'reef-'+side,ref:{asset:'0af22dd7-90d8-4901-b404-d482ec8a0715',mode:'pinned',revision:4},position:[s*17,-.55,s*3],scale:1.75,yaw:1.5,collider:'none'})
 // Circular airlock at the end of the observation corridor
 const end=s*21
 b(0,0,end+s*.55,8.2,6.45,1.08,steel)
 for(const [d,h,k] of [[6.2,.19,ink],[5.66,.25,light],[5.23,.29,c],[4.92,.34,ink],[4.38,.38,steel]])hub(0,3.14,end+s*.36,d,h,k,-s,24)
 for(let i=0;i<12;i++){
 let a=i*Math.PI/6,x=Math.sin(a),y=Math.cos(a)
 hub(x*2.71,3.14+y*2.71,end+s*.10,.16,.08,ink,-s,6)
 }
 b(0,.98,end-s*.04,.07,4.32,.04,ink)
 hub(0,3.14,end-s*.05,1.51,.06,ink,-s)
 hub(0,3.14,end-s*.11,1.25,.04,aqua,-s)
 hub(0,3.14,end-s*.15,1.1,.04,steel,-s)
 for(let t of [-1,1]){
 b(3.54*t,.12,end, .58,6.38,.18,ink)
 b(3.54*t,1.85,end-s*.12,.16,3.68,.08,aqua)
 b(3.54*t,.7,end-s*.12,.52,.71,.12,gold)
 for(let y of [5.87,6.32])b(10*t,y,end+s*.27,12,.32,.4,y>6?steel:c)
 for(let x of [5.8,9.9,14])b(x*t,5.75,end+s*.2,.2,1.05,.56,ink)
 }
 b(0,6.12,end,5.3,.46,.39,ink)
 b(0,6.2,end-s*.21,4.7,.21,.08,aqua)
 // Pressure cabinets and recessed instrumentation
 function unit(label,x,z,X,Z,H,col){
 x*=s; z*=s
 solid(label+side,x,0,z,X,H,Z)
 if(label==='flank'){
 b(x,0,z,X,.38,Z,ink)
 b(x,.38,z,X-.28,2.18,Z-.36,steel)
 for(let t of [-1,1]){
 b(x+t*1.12,.28,z,.19,2.38,3.19,light)
 for(let j of [-1,0,1])b(x+t*1.22,.55,z+j*.82,.06,1.67,.31,c)
 fan(x,1.47,z+t*1.48,t,2.04)
 }
 b(x,2.55,z,X,.25,Z,c)
 return
 }
 if(label==='locker'){
 b(x,0,z,X,.22,Z,ink)
 b(x,.21,z,X-.32,2,Z-.16,steel)
 b(x,2.18,z,X,.2,Z,light)
 for(let t of [-1,1]){
 b(x+t*1.64,.15,z,.2,2.11,Z-.07,c)
 b(x+t*1.75,.71,z,.04,.89,.92,ink)
 b(x+t*1.78,1.06,z,.03,.17,.69,aqua)
 for(let j of [-1,0,1]){
 let a=x+j*1.02,q=z+t*1.08
 b(a,.26,q,.96,1.86,.06,light)
 b(a,1.19,q+t*.04,.75,.73,.05,ink)
 for(let k=0;k<4;k++)b(a-.26+k*.17,1.31,q+t*.08,.084,.12+((k+4+j)%4)*.105,.03,k===3?gold:aqua)
 b(a,.84,q+t*.07,.51,.09,.11,steel)
 }
 }
 return
 }
 b(x,0,z,X-.05,H-.1,Z-.05,ink)
 b(x,.16,z,X,H-.31,Z-.19,light)
 b(x,.24,z,X-.22,H-.51,Z,col)
 b(x,H-.15,z,X,.15,Z,steel)
 for(let t of [-1,1]){
 b(x,.39,z+t*Z/2,X-.45,.33,.045,steel)
 for(let j=0;j<3;j++)b(x,.46+j*.082,z+t*(Z/2+.03),X-.68,.033,.025,ink)
 if(H<1.5){
 b(x+t*X/2,.22,z,.04,.63,Z*.63,ink)
 b(x+t*(X/2+.03),.45,z,.035,.15,Z*.42,gold)
 for(let a of [-1,1])b(x+a*X*.32,.01,z,.12,H+.004,Z+.03,steel)
 }else{
 b(x+t*X/2,.52,z,.05,1.56,1.12,steel)
 for(let j=0;j<3;j++)b(x+t*(X/2+.04),.85+j*.31,z,.04,.11,.76,j===2?aqua:ink)
 b(x,H-.72,z+t*(Z/2+.01),X-.6,.54,.04,ink)
 b(x,H-.53,z+t*(Z/2+.035),X-.88,.095,.025,aqua)
 }
 for(let u of [-1,1])b(x+t*(X/2-.14),.12,z+u*(Z/2-.08),.19,H-.24,.19,white)
 }
 }
 unit('spawn-shield',1.8,9.7,5.4,1.8,2.52,c)
 const letters=['75744','74747','44447','75755','74557','75557','74717']
 for(const t of [-1,1])letters.forEach((g,i)=>{
 for(let j=0;j<5;j++)for(let k=0;k<3;k++)if(+g[j]&(4>>k)){
 const run=+g[j]===7?3:1
 b(s*1.8+t*((i-3)*.57+(k-1+(run-1)/2)*.122),1.5-j*.13,s*9.7+t*.93,.122*run,.129,.055,white)
 k+=run-1
 }
 })
 unit('cache',-1.68,9.7,1.56,1.6,1.06,gold)
 unit('pump',-7.9,9.3,3.8,3.6,1.02,c)
 solid('oxygen-'+side,-7.9*s,1.02,9.3*s,3.68,2.37,3.48)
 for(let t of [-1,1])for(let u of [-1,1]){
 let x=-7.9*s+t*.92,z=9.3*s+u*.86
 for(let [y,d,h,k] of [[1.02,1.72,.24,ink],[1.26,1.58,1.84,light],[1.36,1.63,.35,c],[2.65,1.62,.12,ink],[2.86,1.62,.1,aqua],[3.1,1.72,.16,steel],[3.26,.84,.13,gold]])disc(x,y,z,d,h,k,10)
 }
 unit('locker',11.9,12.8,3.5,2.3,2.38,light)
 unit('flank',-13.35,4,2.45,3.3,2.8,c)
 unit('cover',3.3,5.8,3.2,1.35,1.05,c)
 unit('outer',13.5,1.2,2,2.5,1.05,gold)
 // Service manifold and pressure valves
 for(let t of [-1,1]){
 const z=9.3*s+t*1.67,x=-7.9*s
 b(x,1.82,z,2.4,.15,.16,steel)
 for(let j of [-1,1]){
 hub(x+j*.92,1.9,z,.61,.09,ink,t,10)
 hub(x+j*.92,1.9,z+t*.09,.47,.03,white,t,10)
 beam(x+j*.92,1.9,z+t*.14,x+j*1.04,2.04,z+t*.14,.055,red)
 }
 b(x,1.06,z,.17,2.27,.14,gold)
 }
 // 12 steps to the bridge
 for(let j=0;j<12;j++){
 let z=s*(8.9-j*.6),h=(j+1)*.25
 solid('step-'+side+j,8*s,0,z,4,h,.6)
 b(8*s,0,z,4,h-.06,.6,steel)
 b(8*s,h-.065,z,4,.065,.601,light)
 b(8*s,h-.065,z+s*.302,3.8,.064,.02,j%3===0?gold:ink)
 }
 for(let t of [-1,1]){
 b((8+t*1.94)*s,0,0,.12,2.62,3.95,white)
 b((8+t*1.94)*s,1.9,0,.14,.4,4,c)
 }
 solid('pier-'+side,s*8,0,0,4,2.6,4)
 b(s*8,0,0,3.94,2.6,4,steel)
 b(s*8,.22,-s*2,3.65,2.18,.05,c)
 for(let j=0;j<6;j++)b(s*8,.4+j*.26,-s*2.05,3,.12,.08,ink)
 for(let z of [-1,1]){
 b(s*4,2.72,z*2,7.95,.16,.05,white)
 b(s*4,2.77,z*2.035,7.5,.06,.025,aqua)
 }
 // Pipe channels recessed into the exposed sides of the stairs
 for(let t of [-1,1]){
 const x=s*8+t*2
 beam(x,.24,s*7.9,x,2.52,s*2,.115,c)
 b(x,.06,s*4.85,.13,.14,5.76,ink)
 for(let j=0;j<3;j++)b(x,.19,s*(2.45+j*1.7),.12,2.16-j*.65,.18,light)
 }
 for(let z of [-1,1]){
 for(let j=0;j<5;j++){
 const x=s*(.25+j*1.13)
 b(x,2.605,z*2.05,.16,.38,.15,steel)
 }
 }
 // offset waist shields
 solid('rail-'+side,s*3.1,3,s*1.78,4,.98,.44)
 b(s*3.1,3,s*1.78,4,.98,.44,ink)
 b(s*3.1,3.12,s*1.78,3.8,.68,.48,c)
 b(s*3.1,3.85,s*1.78,4,.13,.5,white)
 for(let j=0;j<3;j++)b(s*(4.4-j*.26),3.24,s*2.03,.12,.4,.02,white)
 for(let j=0;j<9;j++)b(s*5.45,.002,s*(2.5+j*1.65),.23,.016,1.2,c)
}
solid('skywalk',0,2.6,0,20,.4,4)
b(0,2.6,0,20,.38,4,ink)
for(let j=-10;j<10;j++)b(j+.5,2.98,0,.98,.02,3.98,light)
for(let s of [-1,1])b(0,3.001,s*1.4,20,.012,.08,gold)
for(let [d,y,h,k] of [[6,.003,.01,white],[5.8,.014,.01,blue],[5.3,.025,.01,steel],[2,.036,.01,light],[1.8,.047,.01,ink]])disc(0,y,0,d,h,k,40)
for(let j=0;j<32;j++){
 let a=j*Math.PI/16
 for(let [r,y,h,t,k] of [[8,7.4,.62,.56,ink],[7.7,7.57,.14,.08,aqua],[8,7.32,.08,.63,light]])b(Math.sin(a)*r,y,Math.cos(a)*r,2*r*Math.tan(Math.PI/32)+.01,h,t,k,{yaw:a})
}
for(let s of [-1,1]){
 b(s*12,7.55,0,8,.38,.48,steel)
 b(0,7.55,s*14.5,.48,.38,13,steel)
}
// Radial ceiling supports, twin utility lines and lanterns
for(let i=0;i<8;i++){
 const a=i*Math.PI/4,x=Math.sin(a),z=Math.cos(a)
 for(const [r,y,l,h,d,k] of [[7.96,7.23,1.2,.94,.89,steel],[7.45,7.35,.67,.53,.2,gold],[7.97,7.19,.8,.06,.65,aqua]])b(x*r,y,z*r,l,h,d,k,{yaw:a})
 if(i%2)beam(x*8.15,7.63,z*8.15,15.8*Math.sign(x),7.82,14*Math.sign(z),.38,steel)
}
for(let s of [-1,1]){
 for(let j=0;j<2;j++)b(s*(15.03-j*.38),7.48,0,.24,.22,42,j?gold:steel)
 for(let z=-18;z<=18;z+=6){
 b(s*14.92,7.27,z,1.32,.58,.35,ink)
 b(s*14.92,7.19,z,1.06,.08,.23,aqua)
 }
 for(let j=0;j<6;j++)b(s*(.55+j*.98),2.56,0,.16,.05,3.74,steel)
 b(0,2.54,s*1.61,11.8,.06,.12,aqua)
}
 // Yellow maintenance sub, nose points along +Z towards the side window
 {
 const x=-19.35,y=3.48,z=-10
 const hull='#ffaf18',glass='#054569'
 const section=(dz,d,l,k,taper=1)=>b(x,y,z+dz,d,l,d,k,{shape:'cone',segments:12,taper,rotation:[Math.PI/2,0,0],shadow:{cast:false,receive:false}})
 section(-2.4,.95,1.3,steel,1)
 section(-2.15,1.26,.45,hull)
 section(-1.72,1.5,.57,hull)
 section(-1.16,1.92,2.52,hull)
 section(-1.18,2,.19,ink)
 section(-.89,2,.15,white)
 section(.78,2,.18,white)
 section(1.05,2.05,.29,steel)
 section(1.31,1.86,.13,aqua)
 b(x,y-.88,z+1.4,1.77,1.76,1.63,glass,{shape:'sphere',segments:12})
 b(x+.51,y+.22,z+1.91,.37,.31,.22,'#95edfc',{shape:'sphere',segments:6})
 for(let i=0;i<5;i++){
 let a=i*2*Math.PI/5
 beam(x,y,z-2.44,x+Math.sin(a)*.83,y+Math.cos(a)*.83,z-2.44,.15,gold)
 }
 hub(x,y,z-2.55,.47,.3,ink)
 disc(x,y+.76,z,1.25,.32,steel,10)
 disc(x,y+1.08,z,1,.25,hull,10)
 disc(x,y+1.33,z,.77,.1,ink,10)
 disc(x,y+1.41,z,.13,.63,white,6)
 disc(x,y+2.03,z,.24,.21,aqua,8)
 for(let t of [-1,1]){
 let a=x+t*.86
 b(a,y-1.42,z,.17,.16,3.54,steel)
 for(let u of [-1,1]){
 beam(a,y-1.31,z+u*1.12,x+t*.54,y-.49,z+u*.71,.15,hull)
 b(a,y-1.43,z+u*1.62,.23,.18,.4,gold)
 }
 hub(x+t*1.02,y,z-.86,.69,1.72,ink)
 hub(x+t*1.02,y,z-.72,.75,1.11,hull)
 hub(x+t*1.02,y,z+.84,.53,.13,aqua)
 hub(x+t*1.02,y,z+.94,.37,.08,white)
 beam(a,y-1.25,z+1.31,a,y-.97,z+2.37,.13,steel)
 hub(a,y-.98,z+2.36,.3,.2,hull)
 for(let u of [-1,1])beam(a,y-.98,z+2.48,a+u*.22,y-.98,z+2.81,.074,ink)
 }
 }
 // The central hatch is flush with the walking surface
 for(let j=0;j<20;j++){
 let a=j*Math.PI/10
 for(let [r,d,h,k] of [[2.34,.66,.46,steel],[1.75,.41,.13,j%5===0?gold:aqua]])b(r*Math.sin(a),.038,r*Math.cos(a),d,.014,h,k,{yaw:a})
 }
 for(let j=-3;j<=3;j++)b(0,.061,j*.21,1.63-.07*j*j,.014,.078,steel)
 for(let t of [-1,1]){
 // Underpass pipework, maintenance latches and hazard trim
 let x=5.96*t
 for(let j=0;j<3;j++){
 b(x, .12, (j-1)*.84, .19,2.38,.26,j===1?gold:steel)
 for(let h of [.3,1.97])b(x,h,(j-1)*.84,.23,.15,.35,ink)
 }
 for(let u of [-1,1]){
 b(3.1*t,3.14,1.78*t+u*.25,1.45,.57,.03,ink)
 for(let i=0;i<3;i++)for(let v of [-1,1])beam(t*(2.5+i*.41),3.42+v*.19,1.78*t+u*.28,t*(2.78+i*.41),3.42,1.78*t+u*.28,.076,aqua)
 }
 for(let j=0;j<4;j++){
 let x=t*(.02+j*1.19)
 b(x,2.49,t*9.7,.16,.08,1.75,ink)
 for(let u of [-1,1])b(x,2.15,t*9.7+u*.931,.14,.37,.089,steel)
 }
 for(let u of [-1,1]){
 // Cyan threshold lamps in the floor on both approaches
 for(let j=0;j<5;j++){
 const z=t*(13+j*1.55)
 b(u*3.55,.005,z,.46,.014,.81,steel)
 b(u*3.55,.02,z,.18,.012,.48,aqua)
 }
 }
 }

ocean(w);manta(w)
for(const m of w.meshes)m.dynamic=true
const saved=await call('world_save',{world:w,expectedRevision:revision})
console.log(JSON.stringify(saved).slice(0,600))
const perf=await call('world_performance',{id,measure:true})
fs.writeFileSync('progress/duel/perf.json',JSON.stringify(perf,null,2))
console.log(JSON.stringify(perf).slice(0,650))
console.log(JSON.stringify(await call('world_export',{id,out:'output/pelagos',runtime:true,reproducible:true,target:{project:'riptide-shooter',map:'pelagos'}})).slice(0,300))
