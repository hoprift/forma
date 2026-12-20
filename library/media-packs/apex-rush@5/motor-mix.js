import {handling} from '../fleet.js'
export const gt={idle:785,redline:5550}
const clamp=x=>Math.max(0,Math.min(1,x))
const thresholds=[0,17,30,44,59,handling.top]
export function engineRev(speed,gear,slip=0){
 if(gear===-1||speed<0)return clamp(Math.abs(speed)/12)
 // Network poses have speed but no gear.
 if(gear==null){
  gear=1
  while(gear<5&&speed>=thresholds[gear])gear++
 }
 const low=thresholds[gear-1],high=thresholds[gear]
 const fraction=clamp((speed-low)/(high-low))
 const rev=gear===1?fraction:.56+.44*fraction
 return clamp(rev+Math.abs(slip)*.11)+(gear===5?.09*clamp((speed-high)/(handling.nitroTop-high)):0)
}
export function mix([on,off],rev,load,volume,apply){
 const rpm=gt.idle+Math.max(0,Math.min(1.09,rev))*(gt.redline-gt.idle)
 const coast=(1-load)*clamp((rpm-900)/550)
 function blend(list,level){
  if(!level)return
  let hi=list.findIndex(l=>l.rpm>=rpm)
  if(hi<0)hi=list.length-1
  const b=list[hi],a=list[Math.max(0,hi-1)]
  const fraction=a===b?0:clamp((rpm-a.rpm)/(b.rpm-a.rpm))
  // The GT loops share the same crank phase, so linear fades keep peaks even.
  apply(a,level*(1-fraction))
  if(a!==b)apply(b,level*fraction)
 }
 blend(on,volume*(1-coast))
 blend(off,volume*coast)
 return rpm
}
