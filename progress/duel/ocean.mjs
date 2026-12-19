import {Vector3, Quaternion, Color} from 'three'
export function ocean(w){
 let seed=38155,i=0
 const r=(a=0,b=1)=>a+(b-a)*((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const pick=a=>a[Math.floor(r(0,a.length))], V=(...a)=>new Vector3(...a),up=V(0,1,0)
 const round=a=>a.toArray().map(n=>Number(n.toFixed(5)))
 function object(type,shape,p,size,color,segments,opts={}){
 w.blocks.push({id:'ocean-'+type+'-'+(++i),shape,position:round(p),size:size.map(n=>Number(n.toFixed(4))),color,segments,yaw:0,material:'blockout',collider:'none',decorative:true,shadow:{cast:false,receive:false},...opts})
 }
 function stem(name,p,d,width,c,taper=.64,depth=width,n=4){
 object(name,'cone',p,[width,d.length(),depth],c,n,{quaternion:round(new Quaternion().setFromUnitVectors(up,d.clone().normalize())),taper})
 return p.clone().add(d)
 }
 object('floor','box',V(0,-12,0),[130,1,130],'#19667d',4)
 for(let face=0;face<4;face++){
 const yaw=face*Math.PI/2, L=face%2?21:16,B=face%2?16:21
 const dir=(x,y,z)=>V(x,y,z).applyAxisAngle(up,yaw)
 const point=(x,y,z)=>dir(x,y,z+B)
 for(let j=0;j<10;j++){
 let x=r(-L-8,L+8),z=r(13,25),h=r(6,23)
 object('spire','cone',point(x,-11,z),[r(5,12),h,r(5,10)],pick(['#094662','#0f405d','#18355a']),5,{yaw:r(0,4),taper:r(.22,.8)})
 }
 const n=face%2?5:4
 for(let j=0;j<n;j++){
 let x=((j+.5)/n*2-1)*L+r(-.6,.6),z=r(5,7),y=j%3===0?r(.9,2):r(-1.6,.4)
 let p=point(x,y,z)
 object('reef','cone',point(x,-11,z),[8,11+y,7],'#143952',7,{taper:.68,yaw})
 for(let k=0;k<8;k++){
 const a=k*Math.PI/4,h=r(1,3)
 object('basalt','cone',point(x+2*Math.cos(a),y-3,z+2*Math.sin(a)),[r(1.7,3),h+1,r(1.6,2.4)],pick(['#166378','#1e4768','#223856','#355082']),5,{taper:r(.38,.82),yaw:r(0,4)})
 }
 // Staghorn fans with contrasting growth tips.
 const [c,t]=pick([['#ed3558','#ffab72'],['#ff6530','#ffd982'],['#ae39af','#ff7dbb']])
 for(let k=-2;k<=2;k++){
 const a=p.clone().add(dir(k*.22,-.24,r(-.65,.3)))
 const b=stem('antler',a,dir(.54*k,r(.6,1.3),r(-.35,.35)),.29,c)
 for(let s of [-1,1]){
 const e=stem('branch',b,dir(.31*s+.1*k,r(.38,1.1),r(-.3,.3)),.19,c)
 stem('bud',e,dir(.12*s,r(.19,.42),0),.115,t,.56,.115,3)
 }
 }
 // Sea fans / kelp, rooted on rear shoulder of rock.
 for(let k=0;k<3;k++){
 let a=point(x+r(-1.7,1.7),y-.4,z+1),h=r(.65,1.5)*(j%2?1.32:.78)
 for(let l=0;l<4;l++){
 a=stem('kelp',a,dir(Math.sin(l*2+j)*.5+r(-.23,.23),h,r(-.2,.2)),.36-l*.046,['#00645e','#009581','#32ce98','#abec69'][l],l===3?0:.91,.14)
 }
 }
 for(let k=0;k<2;k++){
 let a=point(x+r(-1.24,1.24),y-.32,z-1.42),h=r(.55,1.44)
 let top=stem('sponge',a,dir(r(-.24,.24),h,-.12),.37,'#e6961c',.84,.37,5)
 object('rim','cylinder',top.clone().add(V(0,-.055,0)),[.367,.09,.367],'#ffd865',5)
 object('pore','cylinder',top.clone().add(V(0,.034,0)),[.237,.012,.237],'#9c431c',5)
 }
 // Overlapping foliose corals growing on the face of the reef.
 for(let k=0;k<4;k++){
 let a=point(x+Math.sin(k*1.7)*1.1,y-2.2+k*.32,z-2.57),d=1.16+Math.sin(k+2)*.41
 object('shelf','cone',a,[d,.16,d*.84],k%2?'#e2456e':'#ff793e',5,{taper:.8})
 object('lip','cylinder',a.clone().add(V(0,-.045,0)),[d+.026,.056,d*.84+.026],'#ffce87',5)
 }
 for(let k=0;k<6;k++){
 let d=r(.048,.19)
 object('bubble','sphere',point(x+1.65+r(-.25,.25),y+.24+k*.88,z-.95+r(-.28,.28)),[d,d,d],'#acfafa',4)
 }
 }
 for(let school=0;school<3;school++){
 // Keep the random sequence for subsequent reef groups stable.
 const x=(school-1)*L*.59,Y=school===1?r(6.7,7):r(3.9,4.35),Z=r(1.72,2.1),s=school%2?-1:1
 const pts=[],rgb=[],ink='#07152c',pearl='#fffad9'
 const [body,accent]=[['#ff7925',pearl],['#ffde40','#142e60'],['#26e4de','#3262ee']][(face+school)%3]
 for(let k=0;k<10;k++){
 const u=(4.5-k)*.68+r(-.1,.1),h=r(-.32,.32)+(k%2?-.44:.44)+Math.sin(u)*.21,z=r(-.35,.35),a=r(.56,.94)
 // Each fish has a cambered side facing the observation deck, with the
 // swim axis along local +X. Wind triangles toward the interior.
 function tri(A,B,C,color){
 const cross=(B[0]-A[0])*(C[1]-A[1])-(B[1]-A[1])*(C[0]-A[0])
 const shade=new Color(color).toArray().map(c=>Math.round(c*255))
 for(const [dx,dy,dz=0] of cross*s>0?[A,C,B]:[A,B,C]){
 pts.push(u+dx*a,h+dy*a,s*(z-dz*a))
 rgb.push(...shade)
 }
 }
 const tail=[-.34,0],nose=[.5,-.02],back=[-.23,.16,.04],belly=[-.23,-.14,.04]
 const top=[-.12,.2,.06],bot=[-.12,-.18,.06],crown=[.10,.225,.07],base=[.10,-.2,.07]
 const brow=[.19,.20,.06],chin=[.19,-.17,.06],cheek=[.33,.12,.045]
 tri(tail,back,belly,body)
 tri(back,belly,top,accent);tri(belly,bot,top,accent)
 tri(top,bot,crown,body);tri(crown,base,bot,body)
 tri(crown,base,brow,accent);tri(brow,base,chin,accent)
 tri(brow,chin,cheek,body);tri(cheek,chin,nose,body)
 tri(tail,[-.62,.21],[-.54,0],accent)
 tri(tail,[-.54,0],[-.62,-.21],body)
 tri(top,[-.26,.32],crown,body)
 tri(bot,[-.29,-.29],base,accent)
 tri([.07,.03,.085],[-.17,-.08,.18],[.055,-.065,.085],ink)
 tri([.246,.041,.08],[.3,.092,.08],[.354,.041,.08],ink)
 tri([.246,.041,.08],[.3,-.011,.08],[.354,.041,.08],ink)
 tri([.30,.074,.09],[.32,.048,.09],[.28,.048,.09],pearl)
 }
 w.meshes.push({id:'school-'+(3*face+school),name:'Reef school '+(3*face+school),kind:'school',dynamic:true,position:round(point(x,Y,Z)),scale:1,yaw:yaw+(s<0?Math.PI:0),material:'blockout',draft:false,collider:'none',shadow:{cast:false,receive:false},data:{positions:Buffer.from(Float32Array.from(pts).buffer).toString('base64'),colors:Buffer.from(rgb).toString('base64')}})
 }
 }
}
