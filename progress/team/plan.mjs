import {mkdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs'
import {chromium} from 'playwright'
import {boxDimensions} from '../../../shooter/game-cache.js'
import assert from 'node:assert/strict'
const check=process.argv.includes('--check'),pack=check?'../shooter/public/worlds/nordkai':'output/zephyr'
const read=f=>JSON.parse(readFileSync(pack+'/'+f+'.json','utf8'))
const {world}=read('manifest')
assert.equal(world.id,check?'sh-nordkai':'sh-zephyr')
const spawns=read('markers').markers.filter(m=>m.kind==='spawn')
const boxes=read('colliders').colliders.map(c=>{
 const [x,y,z]=c.c,[w,h,d]=boxDimensions(c)
 return {id:c.id,x:x-w/2,z:z-d/2,w,d,lo:y-h/2,hi:y+h/2}
})
const A=spawns.filter(m=>m.position[2]>-21),B=spawns.filter(m=>m.position[2]<-21)
assert.equal(A.length,2);assert.equal(B.length,2)
const label=m=>m.id.match(/[ab][12]$/i)?.[0].toUpperCase()??((m.position[2]>-21?'A':'B')+(m.position[0]<0?'1':'2'))
for(const team of [A,B])team.sort((a,b)=>a.position[0]-b.position[0])
const eye=1.61
const hit=(a,b,h)=>{
 const [x,y,z]=a.position,[xx,yy,zz]=b.position
 const blocks=[]
 for(const c of boxes){
 let enter=0,exit=1
 for(const [v,delta,low,high] of [[x,xx-x,c.x,c.x+c.w],[z,zz-z,c.z,c.z+c.d],[y+h,yy-y,c.lo,c.hi]]){
 if(delta===0){if(v<low||v>high){exit=-1;break}continue}
 const s=(low-v)/delta,t=(high-v)/delta
 enter=Math.max(enter,Math.min(s,t));exit=Math.min(exit,Math.max(s,t))
 }
 if(enter<=exit)blocks.push({id:c.id,enter,exit})
 }
 return blocks.sort((a,b)=>a.enter-b.enter)
}
const lines=A.flatMap(a=>B.map(b=>({a,b,forward:hit(a,b,eye),back:hit(b,a,eye)})))
const blocked=lines.filter(l=>l.forward.length).length
const clearance=spawns.every(({position:[x,y,z]})=>!boxes.some(c=>x+.34>c.x&&x-.34<c.x+c.w&&z+.34>c.z&&z-.34<c.z+c.d&&c.hi>y+.001&&c.lo<y+1.8))
const lengths=lines.map(({a,b})=>Math.hypot(a.position[0]-b.position[0],a.position[2]-b.position[2]))
const meter=n=>n.toFixed(1).replace('.',',')+' m'
const trace=lines.map(({a,b,forward,back},i)=>({pair:label(a)+' ↔ '+label(b),distance:meter(lengths[i]),firstA:forward[0]?.id,firstB:back[0]?.id,cover:forward.length,crouched:hit(a,b,.99).length,head:hit(a,b,1.79).length}))
console.log(world,clearance);console.table(trace)
const W=1460,H=1080,orange='#ffb76a',white='#fffcf9',gray='#b3aac9',blue='#54e8d5',red='#ff6478',ink='#161420'
let drawing=''
const rect=(x,y,w,h,fill,r=0,other='')=>drawing+='<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+fill+'" '+other+'/>'
const text=(x,y,s,size=21,fill=white,weight=500)=>drawing+='<text x="'+x+'" y="'+y+'" fill="'+fill+'" font-size="'+size+'" font-weight="'+weight+'">'+s+'</text>'
const line=(x,y,X,Y,color,w=2,pattern='')=>drawing+='<line x1="'+x+'" y1="'+y+'" x2="'+X+'" y2="'+Y+'" stroke="'+color+'" stroke-width="'+w+'" stroke-dasharray="'+pattern+'"/>'
const circle=(x,y,r,k)=>drawing+='<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+k+'"/>'
rect(0,0,W,H,'#100f19')
text(54,50,'RIPTIDE    /    2 V 2       •       FORMA     R'+world.revision,20,orange,700)
text(52,119,world.name+'   /   Die Startlinien',52,white,700)
text(1040,52,'32 × 84 m    ·    '+boxes.length+' Kollisionskörper',20,gray)
text(1040,107,'4 Spieler    /    2 Teams',29,white,700)
const X=z=>60+(21-z)*10
for(const [i,y0] of [[0,214],[1,665]]){
 const Y=x=>y0+(16+x)*10
 text(58,y0-26,i?'02    Stege und Aufgänge':'01    Sicht auf Augenhöhe',27,white,700)
 if(i)text(574,y0-26,'Bodenebene abgedunkelt',18,gray)
 else text(640,y0-26,'Schnitthöhe  1,61 m',18,gray)
 rect(60,y0,840,320,'#292539')
 for(let j=0;j<=84;j+=4)line(60+j*10,y0,60+j*10,y0+320,'#443a53',1)
 for(let j=0;j<=32;j+=4)line(60,y0+j*10,900,y0+j*10,'#443a53',1)
 line(480,y0,480,y0+320,'#a398b7',1.8,'6 7')
 for(const pass of [0,1,2])for(const c of boxes){
 if(c.hi<=.001)continue
 const level=c.lo>eye?2:c.hi<eye?0:1
 if(level!==pass||(!i&&level===2))continue
 const stair=/stair|step|trepp|stuf/i.test(c.id)
 const col=i?(stair?orange:level===2?(c.lo>=2&&c.lo<=3.02?blue:'#74819c'):'#524b68'):(level===0?'#82789f':'#ddd8f4')
 rect(X(c.z+c.d),Y(c.x),c.d*10,c.w*10,col,0,'stroke="#28213c" stroke-width=".7"')
 }
 if(!i)for(const {a,b,forward,back} of lines){
 const x=X(a.position[2]),y=Y(a.position[0]),xx=X(b.position[2]),yy=Y(b.position[0])
 line(x,y,xx,yy,forward.length?'#e79b68':red,2,'5 6')
 for(const [cx,cy,dx,dy,hits,col] of [[x,y,xx,yy,forward,blue],[xx,yy,x,y,back,orange]]){
 if(!hits.length)continue
 const u=cx+(dx-cx)*hits[0].enter,v=cy+(dy-cy)*hits[0].enter
 line(cx,cy,u,v,col,3);circle(u,v,6,ink);circle(u,v,3,red)
 }
 }
 for(const m of spawns){
 const x=X(m.position[2]),y=Y(m.position[0]),color=A.includes(m)?blue:orange
 circle(x,y,12,ink);circle(x,y,8,color)
 text(x+(A.includes(m)?-40:15),y+6,label(m),15,white,700)
 }
}
rect(945,175,465,410,'#211d30',18)
text(976,224,'Sichtschutz beim Start',28,white,700)
text(976,269,'Paar',19,gray);text(1110,269,'Distanz',19,gray);text(1245,269,'Sichtlinie',19,gray)
trace.forEach((v,j)=>{
 const y=314+j*48
 line(976,y-31,1376,y-31,'#413952',1)
 text(976,y,v.pair);text(1110,y,v.distance)
 text(1245,y,v.cover?'blockiert':'offen',21,v.cover?blue:red,700)
})
text(976,535,blocked+' von 4 blockiert',31,blocked===4?blue:red,700)
rect(945,614,465,370,'#211d30',18)
text(976,663,'Kartenlegende',27,white,700)
;[['#ddd8f4','Hindernis auf Augenhöhe'],['#82789f','Niedrige Deckung'],[blue,'Erhöhte Plattform'],[orange,'Treppenstufen'],[red,'Erste Sichtblockade']].forEach(([k,s],j)=>{rect(977,701+j*44,18,18,k,3);text(1012,718+j*44,s,20)})
text(977,950,clearance?'Alle vier Startplätze frei':'Startposition prüfen',22,clearance?blue:red,700)
line(60,1031,160,1031,white,4);text(179,1038,'10 m',19)
text(318,1038,'Gestrichelt   /   Geprüfte Sichtlinien zwischen den Startpunkten',19,gray)
const browser=await chromium.launch({channel:'msedge'})
try{
 const page=await browser.newPage({viewport:{width:W,height:H}})
 await page.setContent('<style>body{margin:0;font-family:Segoe UI,sans-serif}</style><svg width="'+W+'" height="'+H+'">'+drawing+'</svg>')
 const png=await page.screenshot()
 if(!check){
 const dir='progress/team/feed/'
 mkdirSync(dir,{recursive:true})
 writeFileSync(dir+'plan-zephyr.tmp',png);renameSync(dir+'plan-zephyr.tmp',dir+'plan-zephyr.png')
 writeFileSync(dir+'plan.txt','Zephyr R'+world.revision+' · '+blocked+' von vier direkten Sichtlinien sind auf Augenhöhe blockiert. '+(clearance?'Alle vier Startplätze bieten Bewegungsfreiheit.':'Eine Startposition braucht mehr Platz.'))
 }
}finally{await browser.close()}
