export function coast(a,done){
 const add=(name,at,size,color,more={})=>{
  if(a.parts.length>=48)return
  done.push([a.parts.length,name,'assembly'])
  a.parts.push({type:'box',name,at,size,color,...more})
 }
 const both={mirror:true},body={group:'body'},chrome='#dff6ff',ink='#162447'
 if(a.name.startsWith('Coast Lowrider ')){
  add('Cockpit centre tunnel',[0,1.22,-.64],[.38,.22,1.09],2,{...body,finish:'chamfer'})
  add('Dash coaming',[0,1.26,.79],[2.12,.25,.34],2,{...body,finish:'chamfer'})
  add('Steering column',[-.54,1.36,.63],[.09,.39,.09],chrome,{...body,type:'cylinder',pitch:-.82})
  add('Steering wheel',[-.54,1.49,.49],[.43,.052,.43],ink,{...body,type:'cylinder',finish:'rim',pitch:-.82})
  add('Horn button',[-.54,1.52,.46],[.14,.06,.14],1,{...body,type:'cylinder',pitch:-.82})
  add('Door spear',[1.26,.98,-.28],[.055,.065,2.52],1,{...body,...both})
  add('Quarterlight mirror',[1.19,1.35,.93],[.27,.14,.17],0,{...body,...both,finish:'chamfer'})
  add('Seat piping',[-.78,1.42,.265],[.052,.44,.03],0,{...body,repeat:7,step:[.26,0,0]})
  add('Bonnet vents',[.57,1.145,1.66],[.45,.045,.074],ink,{...body,...both,repeat:4,step:[0,0,.15]})
 }
 if(a.name==='Coast Fuel Pump'){
  add('Meter bezel',[.694,2,0],[.045,.37,.98],chrome)
  add('Meter glass',[.72,2,0],[.025,.31,.89],ink)
  add('Readout',[.736,2,0.31],[.018,.17,.105],1,{repeat:5,step:[0,0,-.153]})
  add('Octane selector',[.616,1.64,.1],[.08,.125,.12],'#2ceac9',{repeat:3,step:[0,0,.16]})
  add('Hose return',[0,1.12,-.81],[.135,1.38,.13],ink,{finish:'chamfer'})
  add('Hose ferrule',[0,1.8,-.72],[.14,.13,.29],chrome)
  add('Nozzle',[0,.52,-.714],[.16,.19,.29],0)
 }
 if(a.name.startsWith('Coast Dancer ')){
  add('Sole stripe',[.29,.046,.071],[.279,.044,.412],0,both)
  for(const s of [-1,1])add('Festival wristband',[s*.995,1.808,.04],[.225,.083,.234],'#ffcc42',{roll:-s*.39,group:s>0?'right':'left',finish:'chamfer'})
 }
 if(a.name==='Coast Festival Deck'){
  add('Stage fascia',[0,4.14,5.55],[18.7,1.51,.163],ink,{finish:'panel'})
  add('Waveform',[0,4.14,5.65],[.23,1.28,.074],1,{repeat:2,step:[.48,0,0]})
  for(const [i,h] of [.36,.66,1.04,.79,.51,.22].entries())add('Equalizer',[1+i*1.33,4.14,5.65],[.76,h,.09],i%2?'#ff337c':'#43ebee',both)
 }
 if(a.name==='Coast Skytrain'){
  add('Destination board',[0,2.6,4.428],[2.1,.38,.07],ink,{finish:'chamfer'})
  add('Destination pixels',[-.78,2.6,4.47],[.11,.16,.03],'#ffbf3f',{repeat:12,step:[.14,0,0]})
  add('Centre coupler',[0,.38,4.18],[.65,.3,.43],ink,{finish:'chamfer'})
  add('Wipers',[.66,1.86,4.437],[.08,.73,.067],ink,{...both,roll:-.54})
 }
 if(/^Coast Ocean (Lilac|Lagoon|Mango|Sun|Pearl|Rose|Coral)$/.test(a.name)){
  const bay=a.parts.find(p=>p.name==='Tinted glazing')
  if(bay)for(const p of a.parts.filter(p=>p.name==='Tinted glazing')){
   const [x,y,z]=p.at
   add('Transom',[x+.16,y+.43,z],[.09,.093,p.size[2]*.94],2,{repeat:p.repeat,step:p.step})
  }
 }
}
