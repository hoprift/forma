// The same three ascending voices as the drift meter. Keep the top note
// audible above the tires even when two gates fall within one visual frame.
const stages=[[],[523],[659,988],[784,1175,1568]]
const styles={wall:[1046,1319],switch:[988,784,988],pass:[659,1319]}
const moments={
 chainBreak:[392,587,784],driftPass:[659,988,1319],lateLead:[784,988,1175,1568],
 nearMiss:[1175,880],slingshot:[494,988],doublePass:[587,740,1175],
 comeback:[440,554,659,880],photoFinish:[1568,1568],cleanLap:[523,784,1046]
}
const medals=[[],[392,523,659],[523,659,784,1046],[523,784,988,1175,1568],[659,988,1319,1568,1976,2637]]
export function scoreNotes(event,value){
 switch(event){
  case 'stage':return stages[value]
  case 'driftStyle':return styles[value]
  case 'moment':return moments[value]
  case 'medal':return medals[typeof value==='number'?value:['','bronze','silver','gold','diamond'].indexOf(value)]
 }
}

// Band centre, tread modulation per metre, strength. Use the actual lane
// material on split roads, with the wet tire hiss taking precedence.
const textures={
 asphalt:[124,.64,.155],sand:[225,1.3,.19],stone:[175,2.4,.225],
 grass:[345,.88,.13],wet:[2750,1.15,.095],ice:[3350,.52,.06],steel:[610,2.1,.135]
}
const lanes={
 KIES:'stone',SCHOTTER:'stone',KALKSTEIN:'stone',EISSEE:'ice',STAHL:'steel',
 WALDWEG:'grass',SAVANNE:'grass',STROH:'grass',TEPPICH:'grass',
 FLUT:'wet',SCHLAMM:'wet',WATTSAND:'wet'
}
export function tireTexture(finish,lane){
 return textures[finish==='wet'?'wet':lane?lanes[lane]||'sand':finish]||textures.asphalt
}

export function passStrength(lateral,relative){
 // A door-to-door duel should not sound like a stationary object flying past.
 return (.27+.73*Math.min(1,Math.abs(relative)/19))*(1-.65*Math.min(1,Math.abs(lateral)/6))
}
