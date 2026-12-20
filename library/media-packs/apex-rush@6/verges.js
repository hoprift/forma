import * as T from 'three'

const post='Shortcut Edge Beacon',grass='Cairo Desert Grass',rock='Rio Channel Boulder'
// Soil, blades, stone, reflector. Bare and paved stretches deliberately omit plants.
const meadow=[0x936642,0x83bb39,0x928071,0xf45332]
const coast=[0xc39764,0xaac849,0xb49571,0xf56639]
const desert=[0xc67c46,0xe6b441,0xbd693b,0xe74325]
const city=[0x82766c,null,null,0xf09525]
const palettes={
 rio:meadow,jungle:[0x814c32,0x69b936,0x827463,0xff6532],sakura:[0x996949,0x97be46,0x847b89,0xe64459],
 sole:meadow,medieval:meadow,hawaii:coast,pirate:coast,santorini:[0xcaa783,0xb7bd54,0xc0ad99,0x1689c2],
 savanna:[0xbd7539,0xf4ba39,0xa95f36,0xe64626],mesa:desert,dubai:desert,cairo:desert,
 alpine:[0xb0cddd,null,0xc2daeb,0xe6362a],moon:[0x787c92,null,0x82879d,0x36dafc],
 lava:[0x503335,null,0x55464d,0xff6327],atlantis:[0x296577,0x42c7a6,0x408592,0x3cffff],
 leipzig:city,port:city,vegas:[0x63435c,null,null,0xff438c],factory:city,coast2:meadow
}
function noise(i){
 const n=Math.sin(i*197.13+4.1)*4357.9
 return n-Math.floor(n)
}

export function verge(R){
 const {course,length,layout,halfWidth:w}=R
 const {id,zone}=course
 const [soil,blades,stone,cap]=palettes[id]
 const bridges=course.riverBridges??(course.riverBridge?[course.riverBridge]:[])
 const barrier=(d,s)=>bridges.some(([a,b])=>d>=a-2&&d<=b+2)||
  (s>0&&R.waterfront(d)&&!R.extraWidth(d))||R.tunnel(d)||R.crossingBank(d)
 const paved=(d,p)=>!stone||id==='sole'&&p.x<265||id==='rio'&&p.x<360||
  id==='cairo'&&p.x>520||id==='dubai'&&d<2200||
  id==='coast2'&&(d<310||d>1290&&d<1680||d>2650&&d<2800||d>3150)
 const base=new T.Color(soil)
 function shoulder(color,d,p,j,s){
  if(j>1||barrier(d,s)||paved(d,p))return
  color.lerp(base,j===0?.95:.14+.63*noise(Math.floor(d*.71)+s*43))
 }
 // Palette overrides are private to the verge instances, including their far LODs.
 function paint(name,g){
  const {color,position}=g.attributes
  const shade=new T.Color(),body=new T.Color(0xfff0ce),tip=new T.Color(cap),foot=new T.Color(0x584c45)
  for(let i=0;i<position.count;i++){
   const h=position.getY(i)
   const light=.78+.38*color.getY(i)
   if(name===post)shade.copy(h<.13?foot:h>.76?tip:body).multiplyScalar(light)
   else if(name===grass)shade.setHex(blades).multiplyScalar((.48+.92*h)*light)
   else shade.setHex(stone).multiplyScalar((.63+.11*h)*light)
   color.setXYZ(i,shade.r,shade.g,shade.b)
  }
 }
 function populate(place){
  for(const s of [-1,1]){
   function plant(d,name,out,depth,yaw,sx,sy,sz){
    if(d<9||d>length-9||R.inSector(d)||R.interior(d)||R.gap(d)||barrier(d,s)||
       s===layout.side&&R.forked(d)||s>0&&R.extraWidth(d)>0&&[8,9].includes(zone))return
    const edge=w-R.narrowing(d)+R.islandWidth(d)+(s>0?R.extraWidth(d):0)
    const {p,angle}=R.point(d,s*(edge+out))
    if(name!==post&&paved(d,p))return
    place(name,p.x,p.y-depth,p.z,angle+yaw,sx,sy,sz)
   }
   for(let i=0,d=12;d<length;d+=12,i++){
    const k=zone*101+i*13+s*3
    plant(d,post,.49,.11,0,.81,.94,.81)
    if(!stone)continue
    const at=d+3+noise(k)*5
    if(noise(k+2)<.73){
     const r=.165+.14*noise(k+4)
     plant(at,rock,.42+r*2,.14+r*.54,k,r,r*.65,r*.92)
     if(noise(k+8)<.55)plant(at+1.05,rock,.6,.16,k+1,r*.48,r*.31,r*.45)
    }
    if(!blades)continue
    const count=2+Math.floor(4*noise(k+9))
    for(let j=0;j<count;j++){
     const a=k+21*j
     const size=.49+.71*noise(a+7)
     plant(at-1.85+j*.88+noise(a+3)*.63,grass,.40+noise(a+6)*1.55,.105,a,size,size*.84,size)
    }
   }
  }
 }
 return {barrier,shoulder,paint,populate,soil}
}
