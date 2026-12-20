import * as T from 'three'

// Road, loose surface, special section. Colours are sRGB, blended in linear light.
const finishes={
 coast2:[0x39435e,0xb19889,0x353156],alpine:[0x526d85,0x99dbeb,0x75c2da],
 mesa:[0x78483b,0xe89a4c,0x86553e],port:[0x30364e,0x887e8b,0x566177],
 dubai:[0x484755,0xe6ad65,0x343646],sakura:[0x50485e,0xa46845,0x887482],
 lava:[0x372b36,0x635563,0x382831],hawaii:[0x40596b,0xf5c777,0xc38953],
 savanna:[0xaf6034,0xdb8b44,0x398d98],moon:[0x353e56,0x969bae,0x536278],
 sole:[0x625861,0xc39974,0x9b7770],santorini:[0x847e83,0xdaba90,0xb5a697],
 vegas:[0x43304c,0x962952,0x892145],jungle:[0x895235,0x66371f,0x956747],
 atlantis:[0x305b74,0x239ca9,0x377c8d],pirate:[0x975e3c,0xe3aa63,0x774832],
 factory:[0x485261,0x8795a1,0x576370],medieval:[0x67554b,0xc28b46,0x8c7661],
 leipzig:[0x525a68,0xb99d80,0x776b69],rio:[0x514e58,0xb96b40,0x765868],
 cairo:[0x675c5c,0xe09b50,0xbe916e]
}

// UV.y is continuous race distance in metres, including across culling tiles.
// Piecewise linear noise keeps the deposits angular even at close range.
const common=`
varying vec2 roadUV;
uniform vec3 paving, loose, district;
uniform vec4 boundaries;
uniform float zone;
float grain(vec2 p){
 vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
 a+=dot(a,a.yzx+33.33);
 return fract((a.x+a.y)*a.z);
}
float ridge(float x,float seed){
 float i=floor(x);
 return mix(grain(vec2(i,seed)),grain(vec2(i+1.,seed)),fract(x));
}
float band(float x,float width){
 float aa=clamp(fwidth(x)*.55,.001,width);
 return 1.-smoothstep(width-aa,width+aa,abs(x));
}
float deposit(float d,float offset,float width){
 float aa=max(.03,fwidth(d));
 return smoothstep(-aa-width,aa+width,d+offset);
}
`
const paint=`
float u=roadUV.x, d=roadUV.y;
float x=(u-.5)*24., shoulder=abs(x);
float edge=smoothstep(9.4,12.,shoulder);
float cut=min(d-boundaries.x,boundaries.y-d);
float section=min(d-boundaries.z,boundaries.w-d);
float seed=zone*3.+step(d,boundaries.x+80.)*17.;
float scatter=ridge(x*1.35,seed)-.5;
float drift=ridge(x*.48,seed+7.)-.5;
float bleed=drift*5.6+scatter*3.1+edge*3.8;
vec2 cell=vec2(x*.55+d*.09,d*.27);
float facet=grain(floor(cell)+vec2(step(fract(cell).x,fract(cell).y)*.5,0.))-.5;
float wear=abs(shoulder-4.1-.18*sin(d*.13));
float tracks=band(wear-.94,.27)+.48*band(wear-.94,.54);
float fade=1.-smoothstep(.15,.95,fwidth(x)+fwidth(d));
vec3 base=paving*(1.+facet*.12*fade-.13*edge);
float dusty=float(zone==2.||zone==9.||zone==14.||zone==16.);
base*=1.-tracks*mix(.052,.10,dusty);
float stripe=band(shoulder-10.95,.092)*band(mod(d,9.)-2.,1.65);
base=mix(base,vec3(.91,.76,.55),stripe*(.74-dusty*.55)*fade);
bool solidCut=zone==13.||zone==17.;
float offset=solidCut?0.:bleed-min(wear,2.)*.19-tracks*1.6;
float cover=deposit(cut,offset,solidCut?.03:.17);
float dust=deposit(cut,offset+1.2,2.4);
vec3 soil=loose*(1.+facet*.21*fade-.18*edge);
soil*=1.-tracks*(solidCut?.02:.137);
float grit=step(.982,grain(floor(vec2(x*10.+d*1.8,d*8.+x*2.))))*fade;
soil*=1.+grit*.16;
if(solidCut)soil*=1.-.24*band(mod(d+.05,1.)-.05,.024)*fade;
base=mix(base,soil,solidCut?cover:max(cover,.32*dust));
bool soft=zone==1.||zone==9.||zone==14.;
float join=deposit(section,soft?bleed*.76:scatter*.14,soft?.24:.08);
if(!soft)join=max(join,.38*deposit(section,scatter*.65,1.35));
float row=floor(d);
float seam=band(mod(d+.5,1.)-.5,.023);
float joint=band(mod(x+mod(row,2.)*1.5+1.5,3.)-1.5,.018);
vec3 floorTint=district*(1.+facet*.08*fade);
if(soft){
 floorTint*=1.-.064*tracks+.052*sin(4.*d+3.*x)*fade;
}else{
 float panel=grain(vec2(floor((x+mod(row,2.)*1.5)/3.),row));
 floorTint*=1.+((panel-.5)*.135-.27*max(seam,joint))*fade;
 if(zone==8.||zone==16.){
  floorTint=district*(1.+(.16*(grain(vec2(row,3.))-.5)-.38*seam-.1*joint)*fade);
 }
 if(zone==2.)floorTint=mix(floorTint,vec3(.35,.31,.29),band(abs(shoulder-5.8)-1.9,.13));
 if(zone==5.)floorTint=mix(floorTint,vec3(.92),band(x,.27)*band(mod(d,15.)-4.,4.));
 if(zone==7.)floorTint=mix(floorTint,vec3(1.,.14,.015),seam*.72*fade);
 if(zone==13.)floorTint=mix(floorTint,vec3(.9,.53,.14),seam*joint*fade);
 floorTint*=1.-.34*band(section-.22,.12);
}
diffuseColor.rgb*=mix(base,floorTint,join);
`

export function roadFinish(course,cut,link){
 const [asphalt,soil,sector]=finishes[course.id]
 const {start,end}=link??course.sector
 const uniforms={
  paving:{value:new T.Color(asphalt)},loose:{value:new T.Color(soil)},district:{value:new T.Color(link?.tint??sector)},
  boundaries:{value:new T.Vector4(cut,cut+160,start,end)},zone:{value:link?(link.natural?14:-1):course.zone}
 }
 return function apply(material){
  material.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,uniforms)
   shader.vertexShader='varying vec2 roadUV;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nroadUV=uv;')
   shader.fragmentShader=common+shader.fragmentShader.replace('#include <map_fragment>',paint)
  }
  material.customProgramCacheKey=()=> 'apex-road-v1'
  return material
 }
}
