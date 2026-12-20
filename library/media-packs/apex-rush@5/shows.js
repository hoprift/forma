import * as T from 'three'

export const sceneLengths={sneeze:3.4,ko:4,
 festival:4.8,superstar:4,magic:4}
const {sin,cos,PI}=Math,tau=2*PI
const smooth=T.MathUtils.smoothstep
const sides=[-1,1]
const colors=[0xff388a,0xffd350,0x24eeff,0xa574ff,0x71ffbb]
const gold=0xffc42b,white=0xfff9df
const shapes={
 box:new T.BoxGeometry(),ball:new T.SphereGeometry(1,16,10),
 ring:new T.TorusGeometry(1,.045,8,56),
 cone:new T.ConeGeometry(1,1,16,1,true)
}

// Reuse geometry across players and recycle only the meshes used by this podium.
export function stageProps(group){
 const pool=[]
 let count=0
 function reset(){
  while(count)pool[--count].visible=false
 }
 function draw(shape,color,x,y,z,w,h,d,angle=0,opacity=1){
  if(!pool[count]){
   const mesh=new T.Mesh(shapes[shape],new T.MeshBasicMaterial({side:T.DoubleSide}))
   pool.push(mesh)
   group.add(mesh)
  }
  const mesh=pool[count++],mat=mesh.material
  mesh.visible=opacity>.001
  mesh.geometry=shapes[shape]
  mat.color.setHex(color)
  mat.opacity=opacity
  mat.transparent=opacity<1
  mat.depthWrite=!mat.transparent
  mesh.position.set(x,y,z)
  mesh.rotation.set(0,0,angle)
  mesh.scale.set(w,h,d)
  return mesh
 }
 return {reset,draw}
}

export function perform(move,t,p,fx,hold,full){
 const {prop,puff,light}=fx
 const turn=PI-p.yaw
 function smoke(x,y,z,r,alpha,color=white){
  puff('smoke',x,y,z,r,color,alpha)
 }
 function line(x,y,X,Y,z,width,color,alpha=1){
  prop('box',color,(x+X)/2,(y+Y)/2,z,Math.hypot(X-x,Y-y),width,width,Math.atan2(Y-y,X-x),alpha)
 }
 function shower(start,end){
  if(t<=start||t>=end)return
  for(let i=0;i<36;i++){
   const u=((t-start)/(end-start)-i%6*.04)/.8
   if(u<=0||u>=1)continue
   const x=2.7*sin(i*7.7)*(.32+.68*u)
   const z=2.2*cos(i*4.2),y=1.55*(1-u)+u*(1-u)*(3+i%5*.71)
   const a=1-smooth(u,.77,1)
   prop('box',colors[i%5],x,y,z,.085,.19,.015,i+u*12,a).rotation.x=u*13
  }
 }
 switch(move){
  case 'sneeze':{
   const inhale=hold(.03,.13,.14,.2)+hold(.2,.3,.31,.37)+hold(.37,.51,.55,.59)
   const blast=hold(.55,.601,.62,.9)
   p.pitch=.18*inhale-.12*blast
   p.lift=.29*inhale+.35*blast
   p.z=-.66*blast
   p.distance=-p.z
   p.brightness=1-.87*inhale
   for(let i=0;i<22;i++){
    const u=smooth(t,.56,.91),a=i*2.4
    smoke(2.4*u*sin(a)-sin(p.yaw)*1.3,.58+u*(1+cos(a)),2+u*(i%4)*.55,
     .24+u*1.6,hold(.55,.62,.66,.91)*.78)
   }
   break
  }
  case 'ko':{
   const fallen=hold(.07,.28,.7,.94)
   p.yaw+=turn*full
   p.roll=1.48*fallen+.085*hold(.25,.29,.32,.49)*sin(77*t)
   p.lift=1.19*sin(p.roll)
   p.brightness=1-fallen
   for(const s of sides){
    const x=s*.76,y=.62
    puff('×',-x*cos(p.roll)+y*sin(p.roll),p.lift+x*sin(p.roll)+y*cos(p.roll),2.31,.65,white,fallen)
   }
   for(let i=0;i<5;i++){
    const a=t*14+i*tau/5
    puff('★',.55+1.13*cos(a),2.65+.14*sin(2*a),sin(a),.48,gold,fallen,a)
   }
   break
  }
  case 'festival':{
   const kick=(.5+.5*cos(t*tau*12))**3
   p.disco=t*4%1
   p.lampColor=light.setHSL(p.disco,1,.62)
   p.lift=.23*kick*full
   p.roll=.085*sin(t*tau*6)*full
   for(const s of sides){
    const x=2.28*s,h=full*1.94
    prop('box',0x141329,x,h/2,-.55,.88,h,.62)
    for(let i=0;i<2;i++){
     const y=h*(.28+i*.45),r=(.31+.055*kick)*full
     prop('ring',colors[(Math.floor(t*12)+i)%5],x,y,-.21,r,r,r,0,full)
     prop('ball',0x585276,x,y,-.22,r*.76,r*.76,.13+.14*kick,0,full)
    }
    for(let i=0;i<4;i++)line(x,h*.85,s*(1.9*sin(t*17)+i*.55-.8),3.7,-1,.026,colors[i],full*.84)
   }
   shower(.42,.99)
   break
  }
  case 'superstar':{
   prop('ball',0x020320,0,.025,0,2.94,.014,2.94,0,.78*full)
   for(const s of sides){
    const angle=s*(.47+.16*sin(12*t))
    prop('cone',0xffefb8,s*.85,1.9,0,1.26,4.7,1.26,-angle,.17*full)
   }
   p.yaw+=tau*smooth(t,.12,.76)
   p.pitch=.18*hold(.64,.74,.83,.96)
   p.lift=1.65*sin(p.pitch)
   for(let i=0;i<8;i++){
    const u=t-.14-i*.092
    if(u>=0&&u<.1){
     const x=(i%2?1:-1)*(2.06+.42*sin(i)),y=1.35+.81*cos(i*7)
     smoke(x,y,1,1.84,1-u*10)
     puff('✦',x,y,1.1,1.15,white,1-u*10)
    }
   }
   break
  }
  case 'magic':{
   const grow=smooth(t,.61,.8)
   p.scale=1-.76*smooth(t,.21,.29)+.76*grow+.19*hold(.74,.82,.83,.97)
   p.yaw+=tau*smooth(t,.32,.76)
   p.lift=.32*hold(.32,.44,.47,.59)
   const cloud=hold(.07,.22,.28,.46)
   for(let i=0;i<20;i++){
    const a=i*2.4
    smoke(1.63*cos(a),1.2+.76*sin(a),2.6,.6+cloud*1.97,cloud,i%2?0xeedbff:0x9e79ed)
    const u=(t*2+i/20)%1
    puff('✦',2.4*cos(a)*u,.66+u*1.74,2.75,.42*(1-u),gold,full)
   }
   break
  }
 }
}
