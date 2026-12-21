// Short, deterministic mono transients. The preview and the mixer share these samples.
export const contactRate=44100
export function renderContact(event,surface='concrete'){
  const rate=contactRate
  const samples=new Float32Array(Math.ceil(rate*(event==='impact'?.235:.39)))
  let seed=8123
  function layer(start,life,hz,level,noise=false,fall=0){
    let phase=0,low=0,slow=0
    const offset=Math.round(start*rate)
    const k=1-Math.exp(-2*Math.PI*hz/rate)
    for(let i=0;i<life*rate && offset+i<samples.length;i++){
      const t=i/rate,x=t/life
      let wave
      if(noise){
        seed=Math.imul(seed,1664525)+1013904223|0
        low+=(seed/2147483648-low)*k
        slow+=(low-slow)*k*.36
        wave=(low-slow)*Math.sqrt(4/k)
      }else{
        phase+=2*Math.PI*hz/rate*(1-fall*(1-Math.exp(-7*x)))
        wave=Math.sin(phase)
      }
      samples[offset+i]+=wave*level*Math.min(1,t*2400)*Math.exp(-5*x)*(1-x*x)
    }
  }
  if(event==='shieldBreak'){
    layer(0,.18,380,.32,false,.81)
    layer(0,.063,5400,.31,true)
    layer(.008,.22,1670,.11,false,.41)
    // Paired inharmonic glass modes scatter after the initial electrical snap.
    for(const [i,hz] of [3240,2310,4130,1850,2860,1440,3470,2090].entries()){
      const at=.005+i*i*.003,level=.14/(1+i*.24)
      layer(at,.15,hz,level)
      layer(at,.087,1.37*hz,level*.46)
      layer(at,.021,5900,level*.83,true)
    }
  }else if(event==='impact'){
    layer(0,.048,2400,.31,true)
    if(surface==='metal'){
      for(const hz of [1280,2120,3470,5560])layer(0,.22,hz,.14)
      layer(.008,.14,3900,.085,false,.59)
    }else if(surface==='wood'){
      layer(0,.118,390,.33,false,.23)
      layer(.002,.088,760,.17)
      for(const t of [.003,.019,.032,.069])layer(t,.038,3400,.14,true)
    }else if(surface==='snow'){
      layer(0,.16,365,.35,true)
      layer(.018,.19,2200,.13,true)
    }else{
      layer(0,.097,950,.31,true)
      for(const t of [.006,.028,.052,.095,.134])layer(t,.038,6100,.19/(1+t*25),true)
    }
  }else if(event==='land'){
    // Heel, trailing foot and fabric. Keep the low end mono and short.
    layer(0,.265,139,.39,false,.68)
    layer(0,.15,470,.31,true)
    layer(.048,.22,165,.23,true)
    layer(.083,.29,1700,.067,true)
    for(const t of [0,.052]){
      if(surface==='metal'){
        layer(t,.31,383,.093)
        layer(t,.13,1034,.073)
        layer(t,.072,4560,.14,true)
      }else if(surface==='snow'){
        for(let i=0;i<5;i++)layer(t+.018*i,.075,2200+i*320,.068,true)
      }else layer(t,.13,2400,.15,true)
    }
  }else throw Error('Unknown contact cue')
  return samples.map(x=>Math.tanh(x))
}
