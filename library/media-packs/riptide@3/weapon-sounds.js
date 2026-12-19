// Same seeded synthesis for the sound studies and individual in-game cues.
export const reloadOffsets=[1.78,1.71,1.43]
export const rate=44100
export function renderCue(id,event,right=false){
  const offset=event==='reload'?reloadOffsets[id]:0
  const seconds={shot:[.62,1.1,1.2][id],switch:.35,reload:[1.75,1.95,2.1][id],preview:4}[event]
  const n=Math.ceil(rate*seconds)
  const l=new Float32Array(n),r=new Float32Array(n)
  let seed=812+id
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2147483648-1)
  function layer(t,len,level,pan,signal,attack=.001){
    const start=Math.round((t-offset)*rate)
    for(let i=0;i<len*rate&&i+start<n;i++){
      const s=i/rate,x=s/len
      const a=signal(s,x)*level*Math.min(1,s/attack)*Math.exp(-5*x)*(1-x*x)
      l[start+i]+=a*Math.sqrt(1-pan)
      r[start+i]+=a*Math.sqrt(1+pan)
    }
  }
  function tone(t,hz,end,len,amp,pan=0){
    let phase=0
    layer(t,len,amp,pan,(s,x)=>{
      phase+=2*Math.PI*(end+(hz-end)*Math.exp(-11*x))/rate
      return Math.sin(phase)+.12*Math.sin(3*phase)
    })
  }
  function air(t,hz,len,amp,pan=0,attack,soften=false){
    let low=0,base=0,smooth=0
    layer(t,len,amp,pan,(s,x)=>{
      const f=1-Math.exp(-6.28*hz*(1-.82*x)/rate)
      low+=f*(noise()-low)
      base+=f*.21*(low-base)
      const sample=(low-base)*Math.sqrt(4/f)
      if(!soften)return sample
      smooth+=f*(sample-smooth)
      return smooth
    },attack)
  }
  function click(t,hz,level,p=0){
    air(t,hz*5,.066,level,p)
    tone(t,hz,hz*.57,.074,level*.48,p)
    tone(t+.007,hz*2.7,hz*2.62,.105,.13*level,-p)
  }
  function shot(t,p){
    const [pitch,hz,len,power]=[[99,2850,.155,.61],[78,2450,.32,.72],[56,3100,.7,1.08]][id]
    const jitter=1+noise()*.05
    if(id===2){
      air(t,hz*jitter,.092,power,p)
      air(t+.004,1050,len*.76,power*.94,p)
      tone(t+.002,pitch*4*jitter,pitch,len*.68,.69*power)
      tone(t+.012,pitch*1.35,pitch*.78,len,.55*power)
    }else{
      // Short pitch drop and a darker noise tail like the other firearms.
      air(t,hz*jitter,.075,power*.77,p,.001,true)
      air(t+.005,850,len*.81,power*.88,p,.002,true)
      tone(t,pitch*5*jitter,pitch*1.35,.067,.49*power)
      tone(t+.009,pitch*1.55,pitch*.74,len*.76,.69*power)
      if(id===0)click(t+.034,730,.14,.19)
      else{
        tone(t+.024,480,155,.085,.12,.14)
        click(t+.285,590,.15,.14)
      }
    }
    if(id===2)for(let k=0;k<8;k++)air(t+.004*k,2200+310*k,.18,.43,(k%2?1:-1)*.52)
    for(const side of [-1,1]){
      air(t+(side<0?.069:.113),1200,len+.16,.32*power,side*.77,.008,id!==2)
      air(t+.172+side*.022,640,len+.25,.19*power,side*.52,.028,id!==2)
    }
  }
  if(event==='shot'){
    shot(0,id===2?(right?.14:-.14):0)
  }else if(event==='switch'){
    air(.035,1700,.29,.15,.19,.055)
    click(.12,710,.25)
    click(.22,370,.35)
  }else{
    if(event==='preview'){
      air(.035,1700,.29,.15,.19,.055)
      click(.12,710,.25)
      click(.22,370,.35)
    }
    if(id===0){
      if(event==='preview')for(const t of [.5,1.24])for(let i=0;i<3;i++)shot(t+i*.064,0)
      click(1.94,620,.4)
      air(2.01,2100,.32,.24,-.25,.04)
      click(2.15,310,.27,-.32)
      air(2.56,1500,.37,.31,.12,.083)
      click(2.76,430,.64)
      click(3.13,860,.46)
      click(3.24,360,.56)
    }else if(id===1){
      if(event==='preview'){shot(.46,0);shot(1.2,0)}
      click(1.96,485,.49,-.23)
      for(let i=0;i<6;i++){
        const t=2.11+i*.056
        click(t,1360+noise()*280,.17,-.38)
        tone(t+.11,3200+noise()*750,3050,.21,.057,noise()*.7)
      }
      click(2.78,730,.45)
      for(let i=0;i<6;i++)click(2.97+i*.042,890,.17,-.17)
      click(3.36,360,.63)
    }else{
      if(event==='preview'){shot(.51,-.14);shot(.83,.14)}
      click(1.65,284,.57)
      air(1.68,810,.35,.3,-.13,.047)
      for(const side of [-1,1]){
        const t=1.99+side*.039
        click(t,1460,.32,side*.49)
        air(t,3900,.21,.19,side*.7)
        click(t+.51+side*.137,670,.44,side*.22)
      }
      air(3.04,980,.27,.39,.2,.08)
      click(3.18,244,.8)
      click(3.22,590,.52)
    }
  }
  for(const data of [l,r]){
    for(let i=0;i<n;i++)data[i]=.78735*Math.tanh(data[i]*.79)
  }
  return [l,r]
}
