import fs from 'node:fs'
import assert from 'node:assert/strict'
const dir='../shooter/public/worlds/pelagos/'
const boxes=JSON.parse(fs.readFileSync(dir+'colliders.json')).colliders
const hit=(x,y,z,r,h)=>boxes.find(({c:[a,b,c],s:[u,v,w]})=>Math.abs(x-a)<u/2+r&&Math.abs(z-c)<w/2+r&&b+v/2>y+.001&&b-v/2<y+h-.001)
for(let {c:[a,b,c],s} of boxes)assert(boxes.some(o=>o.c[0]===-a&&o.c[1]===b&&o.c[2]===-c&&String(o.s)===String(s)))
for(const sign of [-1,1]){
 for(let x of [-9,0,9])assert(!hit(x,0,17*sign,.3,1.8))
 for(let i=0;i<12;i++){
 let h=(i+1)*.25,z=sign*(8.9-i*.6)
 assert(hit(sign*8,h-.01,z,0,.01))
 assert(!hit(sign*8,h,z,.28,1.8))
 }
 for(let x=0;x<=8;x+=.1)assert(!hit(sign*x,3,0,.28,1.8))
 for(let z=0;z<6;z+=.1)assert(!hit(0,0,sign*z,.28,1.8))
 for(let z=0;z<18;z+=.1)assert(!hit((z>10?14.6:11)*sign,0,z*sign,.28,1.8))
 for(let x=11;x<14.6;x+=.1)assert(!hit(x*sign,0,10*sign,.28,1.8))
 assert(hit(0,1.61,sign*9.7,0,.02))
}
for(const f of fs.readdirSync(dir))assert(fs.readFileSync(dir+f).equals(fs.readFileSync('output/pelagos/'+f)))
console.log(boxes.length,'colliders, rotational symmetry, spawns, LOS, stairs, bridge, underpass, flank and pack equality passed')
