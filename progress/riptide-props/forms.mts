import {encodeF32,encodeU8,f32,meshDataBounds} from '../../src/worlds/meshdata.ts'
import assert from 'node:assert/strict'

// Bottom pole, successive horizontal sections (height, radius, drift, twist), top pole.
const profiles={
 flower:[10,[.49,1,0,.03]],
 fruit:[7,[-.7,.79],[.13,1],[.81,.68],[.79,.16]],
 leaf:[4,[-.26,1,-.14],[.46,.66,.05,.22]],
 fir:[7,[-.54,1,-.08],[.27,.79,.07],[.68,.37,.09,.19]],
 stone:[7,[-.73,.85],[.21,1,.04,.16],[.81,.66,-.16,.22]],
 cloud:[6,[-.44,.85],[.26,1,.08,.23],[.81,.61,.12]],
 hill:[8,[-.42,1],[.17,.87,-.08,.21],[.75,.46,-.22]]
}
function kind(c){
 if(['#ffad39','#ffbc41','#e64625','#97be48','#ff7926'].includes(c))return 'fruit'
 if(['#deba8e','#f3d6a5','#987a77'].includes(c))return 'stone'
 if(['#569342','#387448'].includes(c))return 'leaf'
 if(['#ff5085','#ff859a','#eb2474','#c31760','#d51b68','#ff5581','#ff89a8'].includes(c))return 'flower'
 if(c==='#fffefa')return 'cloud'
 if(c==='#7ca151')return 'hill'
 return 'fir'
}
const memo=new Map()
function reshape(m,k){
 const {min,max}=meshDataBounds(m.data)
 const key=[k,...min,...max].join('/')
 if(memo.has(key))return memo.get(key)
 const [n,...sections]=profiles[k],p=[]
 let prev
 for(const [h,r,x=0,t=0] of sections){
  const ring=Array.from({length:n},(_,i)=>{
   const a=i*2*Math.PI/n+t
   const radius=r*(k==='flower'&&i%2?.54:k==='fruit'?1:1+.095*Math.sin(13*a+h))
   const y=h+(k==='flower'&&r===1?i%2?-.22:.35:k==='stone'?.17*Math.cos(3*a):k==='fir'?.086*Math.sin(3*a):0)
   return [x+radius*Math.cos(a),y,radius*Math.sin(a)]
  })
  for(let i=0;i<n;i++){
   const j=(i+1)%n
   if(k==='flower'&&i%2===0){
    const inner=a=>[.22*Math.cos(a*2*Math.PI/n),.48,.22*Math.sin(a*2*Math.PI/n)]
    const l=inner(i),r=inner(i+2)
    p.push(ring[i],l,ring[j],ring[j],l,r,ring[j],r,ring[(j+1)%n],l,[0,.27,0],r)
   }
   if(prev)p.push(prev[i],ring[i],ring[j],prev[i],ring[j],prev[j])
   else p.push([0,-1,0],ring[i],ring[j])
  }
  prev=ring
 }
 if(k!=='flower')for(let i=0;i<n;i++)p.push(prev[i],[k==='leaf'?.67:.12,k==='flower'?.24:1,0],prev[(i+1)%n])
 const a=[0,1,2].map(i=>Math.min(...p.map(v=>v[i]))), b=a.map((_,i)=>Math.max(...p.map(v=>v[i])))
 const data={positions:encodeF32(p.flatMap(v=>v.map((q,i)=>min[i]+(q-a[i])/(b[i]-a[i])*(max[i]-min[i]))))}
 assert.deepEqual(meshDataBounds(data),{min,max})
 memo.set(key,data)
 return data
}
export function forms(w,map,count){
 for(const m of w.meshes){
  if(map==='hafen'&&m.kind==='rock'){
   assert.equal(m.collider,'none')
   const k=kind(m.color)
   m.data=reshape(m,k)
   m.draft=false
   count(k)
  }else if(['pelagos','zephyr','frostwerk'].includes(map)&&m.data?.colors){
   // Keep the vertex order for the game's wing, cloth and tail deformation.
   const p=f32(m.data.positions),c=Buffer.from(m.data.colors,'base64')
   const {min,max}=meshDataBounds(m.data)
   const sea=map==='pelagos',snow=/^alps/.test(m.id)||map==='frostwerk'
   for(let i=0;i<p.length;i+=3){
    const y=(p[i+1]-min[1])/Math.max(.00001,max[1]-min[1])
    const factor=.76+.33*y
    for(let j=0;j<3;j++){
     let value=c[i+j]*factor
     if(sea)value+=Math.max(0,.41-y)*[46,103,127][j]
     if(snow)value+=Math.max(0,y-.61)*[72,75,83][j]+(1-y)*[1,4,16][j]
     c[i+j]=Math.min(255,Math.round(value))
    }
   }
   m.data.colors=encodeU8(c)
   count('shading-'+m.id.split('-')[0])
  }
 }
}
