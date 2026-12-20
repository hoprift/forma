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
