import {Color,Vector3,SphereGeometry} from 'three'
const ink='#102842', blue='#114969',mid='#16718a',ice='#c9fff5', cyan='#50eada', pearl='#87c9d2'
export function manta(w){
 for(const [name,position,scale,yaw,bank,lift] of [
 ['zenith',[0,11.8,0],1.27,.68,.14,1.35],
 ['east',[22,5.25,-6],.84,.32,.50,-.64],
 ['west',[-22,5.4,6],.79,3.54,.59,1.1]]){
 const pts=[],rgb=[]
 function tri(a,b,c,col,reverse=false){
 const verts=reverse?[c,b,a]:[a,b,c]
 const shade=new Color(col).toArray().map(x=>Math.round(x*255))
 for(const v of verts){
 pts.push(...new Vector3(...v).applyAxisAngle(new Vector3(0,0,1),bank).toArray())
 rgb.push(...shade)
 }
 }
 function ball(center,r,col){
 const g=new SphereGeometry(1,6,r[1]<.03?2:4).toNonIndexed(),p=g.attributes.position
 const v=i=>center.map((x,j)=>x+r[j]*p.array[i*3+j])
 for(let i=0;i<p.count;i+=3)tri(v(i),v(i+1),v(i+2),col)
 }
 function tube(rings,top,bottom){
 let last
 for(const [x,y,z,rx,ry] of rings){
 const ring=Array.from({length:10},(_,i)=>[x+rx*Math.cos(i*.2*Math.PI),y+ry*Math.sin(i*.2*Math.PI),z])
 if(last)for(let i=0;i<10;i++){
 const j=(i+1)%10,col=i<5?top:bottom
 tri(last[i],last[j],ring[i],col);tri(last[j],ring[j],ring[i],col)
 }
 last=ring
 }
 }
 // Half-span, leading and trailing edges, camber and foil thickness.
 const sections=[[0,-2.16,2.38,0,.62],[.45,-2.21,2.23,0,.61],[.85,-2.34,1.94,.035,.56],[1.14,-2.32,1.56,.075,.46],[1.4,-1.96,1.3,.09,.35],[1.86,-1.68,1.1,.12,.255],[2.5,-1.38,.98,.14,.2],[3.3,-1.09,.94,.13,.15],[4.2,-.76,1.05,.10,.12],[5,-.4,1.26,.04,.095],[5.65,.14,1.5,0,.066],[6.08,.72,1.65,0,.045],[6.32,1.45,1.72,0,.018],[6.35,1.76,1.76,0,0]]
 const steps=[0,.055,.15,.25,.36,.48,.61,.74,.85,.94,1]
 for(const s of [-1,1]){
 function edge(i,j,t){
 const [x,a,b,h,r]=sections[i],u=steps[j]
 return [s*x,h+lift*(x/6.35)**3+r*t*Math.sqrt(4*u*(1-u))*(1.15-.4*u),a+(b-a)*u]
 }
 for(const t of [-1,1])for(let i=0;i<sections.length-1;i++)for(let j=0;j<10;j++){
 const a=edge(i,j,t),b=edge(i,j+1,t),c=edge(i+1,j+1,t),d=edge(i+1,j,t)
 let col=t>0?(j==0?mid:j>7?ink:i<4?blue:mid):(j==0||j==9||i>10?ink:j==8||i>8?mid:i>5?pearl:ice)
 if(t>0&&i>=2&&i<=6&&j===i-1)col=cyan
 tri(a,b,c,col,s*t<0)
 if(i<12)tri(a,c,d,col,s*t<0)
 }
 // Paired cephalic fins, eyes and ventral gill slits
 tube([[s*.64,.09,-3.45,.006,.006],[s*.76,.06,-3.33,.115,.06],[s*.94,-.055,-3.08,.18,.11],[s*1.03,-.11,-2.68,.22,.21],[s*.94,-.03,-2.28,.32,.25],[s*.92,0,-1.77,.25,.21]],blue,pearl)
 ball([s*1.16,.045,-2.06],[.24,.185,.23],ink)
 ball([s*1.31,.04,-2.165],[.107,.11,.105],'#ffbd50')
 ball([s*1.35,.04,-2.21],[.086,.084,.085],ink)
 for(let j=0;j<5;j++){
 const k=j+2
 for(let i=1;i<=2;i++){
 const a=edge(i,k,-1),b=edge(i+1,k,-1)
 a[1]-=.018;b[1]-=.018
 const c=[...a],d=[...b];c[2]+=.07;d[2]+=.04
 tri(a,b,c,blue,s<0);tri(c,b,d,blue,s<0)
 }
 }
 for(const t of [-1,1])for(let i=3;i<11;i++)for(let j=2;j<8;j++){
 if((i*3+j*5)%7>2)continue
 const [x,y,z]=edge(i,j,t),radius=.036+.062*(.5+.5*Math.sin(5*i+2*j))
 ball([x,y,z],[radius,.026,radius],t>0?ice:i<6?blue:cyan)
 }
 }
 ball([0,-.045,-2.145],[.75,.108,.094],ink)
 tube([[0,.3,1,.095,.1],[0,.91,1.76,.035,.05],[0,.46,1.94,.07,.22],[0,.12,2.28,.08,.08]],blue,blue)
 tube([[0,0,1.88,.21,.18],[0,0,2.5,.105,.1],[.08,.08,3.3,.075,.072],[.32,.19,4.2,.055,.055],[.71,.32,5,.04,.04],[1.13,.53,5.7,.022,.022],[1.3,.83,6.35,.002,.002]],ink,mid)
 w.meshes.push({id:'manta-'+name,name:'Manta '+name,kind:'manta',position,scale,yaw,material:'blockout',draft:false,collider:'none',shadow:{cast:false,receive:false},data:{positions:Buffer.from(Float32Array.from(pts).buffer).toString('base64'),colors:Buffer.from(rgb).toString('base64')}})
 }
}
