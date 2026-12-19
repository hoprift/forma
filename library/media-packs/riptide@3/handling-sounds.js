import {rate} from './weapon-sounds.js'

// Release, seat and close, as fractions of each weapon's reload animation.
const timing = (release,seat,close) => [release,seat,close]
export const reloadBeats = [
  timing(.22,.60,.79), timing(.24,.64,.83), timing(.26,.68,.86), timing(.22,.72,.90), timing(.19,.64,.84),
  null, // Bayonet
  timing(.19,.58,.79), timing(.23,.68,.85), timing(.19,.63,.83), timing(.18,.57,.77),
  timing(.105,.56,.83), timing(.115,.55,.846), timing(.115,.51,.833)
]

// Freeze the takes from switch B and the three SCAR impacts. Render once at
// the preview sample rate so scheduling never changes their pitch or decay.
export function renderHandling(){
  let seed = 1887748460
  const random = () => (seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 4294967296
  const samples = new Float64Array(Math.ceil(.32*rate))
  // Preserve the original sample rounding when trimming the preview silence.
  let origin = .103
  function finish(){
    const pcm = Float32Array.from(samples, x => .89*Math.tanh(4.1*x))
    samples.fill(0)
    return pcm
  }
  function strike(time,pitch,volume,hardness,tail=1){
    const start = Math.round((origin+time)*rate)-Math.round(origin*rate)
    // Each group of resonances dies away independently after contact.
    function resonate(hz,count,level,life){
      for(let m=0;m<count;m++){
        const f = hz*pitch*(.69+.66*(m+random())/count)
        const tau = life*(.7+random()*.65)*tail
        const decay = Math.exp(-1/(rate*tau))
        const step = 2*Math.PI*f/rate
        let amp = volume*level/Math.sqrt(count)*(random()<.37?-1:1)
        for(let j=0;j<tau*rate*7 && j+start<samples.length;j++){
          samples[j+start] += amp*Math.sin(j*step)
          amp *= decay
        }
      }
    }
    resonate(225,5,.068,.011)
    resonate(465,7,.055,.008)
    resonate(893,9,.044,.005)
    resonate(1670,11,.026*hardness,.004)
    resonate(3120,14,.021*hardness,.002)
    resonate(4850,13,.009*hardness,.0012)
  }
  function clack(t,p,v,h,tail=1){
    strike(t,p*1.21,.56*v,h*1.25,.48)
    strike(t+.0035,p,v,h,tail)
    strike(t+.0092,p*.89,.33*v,h*.6,.72*tail)
  }
  const pitch = .79
  clack(0,pitch,.61,.94)
  strike(.016,1.02*pitch,.12,.7,.42)
  strike(.024,1.02*pitch,.09,.7,.42)
  strike(.030,1.02*pitch,.07,.7,.42)
  strike(.035,1.02*pitch,.059,.7,.42)
  strike(.055,.84*pitch,.28,.59,1.85)
  for(let j=0;j<18;j++){
    strike(.058+j*.008+random()*.006,pitch*(.7+random()*.42),.042*Math.exp(-j*.19),.25,1.5)
  }
  const draw = finish()
  seed = 2172808164
  const [releaseAt,seatAt,closeAt] = reloadBeats[2].map(beat => .04+beat*1.48)
  origin = releaseAt
  clack(0,1.18,.78,.82,.86)
  strike(.021,1,.19,.82,.65)
  const release = finish()
  origin = seatAt
  clack(0,.83,1.12,.82*.68,1.21)
  strike(.014,.94,.27,.82,.7)
  const seat = finish()
  origin = closeAt-.022
  strike(0,1.1,.28,.82,.67)
  clack(.022,1.03,.92,.82*1.35,1.15)
  strike(.034,.8,.22,.82,.9)
  return {draw, reload:[release,seat,finish()]}
}
