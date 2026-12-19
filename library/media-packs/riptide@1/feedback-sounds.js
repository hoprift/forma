// Pre-render short, bright cues that stay audible over weapon transients.
export const feedbackRate=48000
const tau=2*Math.PI

export function renderFeedback(){
  return {
    hits:[23,67,81,43].map((seed,run)=>impact(seed,run,false)),
    kill:impact(71,0,true)
  }
}

function impact(seed,run,kill){
  const rate=feedbackRate
  const samples=new Float32Array(Math.round(rate*(kill ? .58 : .2)))
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2147483648-1)
  const speed=1+.025*random()+.025*run
  const damping=1+.05*run
  const level=kill ? 1.08 : 1/(1+.025*run)

  // Excite a damped resonator with noise, or use a pure tone for the body.
  function layer(delay,attack,decay,gain,hz,bandwidth=0){
    const start=Math.round(delay*rate)
    const angle=tau*hz*speed/rate
    const radius=Math.exp(-Math.PI*bandwidth/rate)
    const b=2*Math.cos(angle)*radius
    const scale=bandwidth ? Math.sqrt(4*Math.PI*bandwidth/rate)*Math.sin(angle) : 1
    let prev=0,older=0
    for(let i=0;i<rate*decay*8 && start+i<samples.length;i++){
      const t=i/rate
      const envelope=(1-Math.exp(-t/attack))*Math.exp(-t*damping/decay)
      const value=bandwidth ? b*prev-radius*radius*older+random() : Math.sin(angle*i)
      older=prev
      prev=value
      samples[start+i]+=gain*envelope*value*scale*level
    }
  }
  // A dry snap followed by a metallic tick just past the shot's attack.
  layer(0,.0004,.008,.32,4560,2100)
  layer(.001,.0006,.014,.28,2180,820)
  layer(.002,.001,.018,.2,820,390)
  layer(.004,.0016,.018,.14,324)
  layer(.012,.0006,.011,.24,3240,1100)
  layer(.013,.001,.024,.24,1760)
  layer(.013,.001,.016,.14,3690)
  if(kill){
    layer(.015,.005,.045,.18,224)
    layer(.056,.001,.016,.27,3520,1320)
    layer(.058,.002,.024,.19,1420,420)
    layer(.06,.003,.04,.13,406)
    layer(.063,.003,.042,.15,2480)
  }
  function accent(t,hz,decay){
    if(t<0)return 0
    const a=Math.exp(-t/decay),p=tau*hz*t
    return (1-Math.exp(-t/.004))*a*(Math.sin(p)+.33*Math.sin(p*.5)+.19*a*Math.sin(2.03*p))
  }
  for(let i=0;i<samples.length;i++){
    const t=i/rate
    const chime=kill ? .26*accent(t-.014,987.77,.052)+.26*accent(t-.058,1174.66,.058) : 0
    samples[i]=.51*Math.tanh(1.55*(samples[i]+chime))
  }
  return samples
}
