import { schema, preset } from '../../catalog.ts'
import { build } from '../../model.ts'
import { Vector3 } from 'three'

// Branch forks and canopies in normalized tree space. Loft rings rotate independently
// to break the repeated edges that are particularly visible at grove scale.
const types = {
    5: ['#77432c', '#146044', '#54ac46', '#20864b', '#92c940', 6, .59, .24, .26],
    7: ['#884a30', '#166149', '#79b638', '#309446', '#b6d945', 5, .61, .26, .24],
    8: ['#69342a', '#135e47', '#56b538', '#1d904d', '#a8ce37', 5, .54, .31, .23],
    11:['#77412b', '#22613d', '#87be42', '#46a24e', '#bfd845', 5, .54, .31, .21],
    13:['#995b32', '#104e42', '#409254', '#267653', '#76b34b'],
    14:['#733e31', '#1f6942', '#f77491', '#bb3471', '#ffd2a0', 6, .55, .28, .23],
    15:['#76462a', '#425f32', '#9abb3f', '#648e39', '#d2ce4a', 6, .78, .14, .26],
}
const tau = Math.PI * 2
const polar = (a,r,y) => [Math.sin(a)*r, y, Math.cos(a)*r]
const bounds = a => build(a).geometry.boundingBox.getSize(new Vector3())
export function design(index, original, latest) {
    const size = bounds(original)
    const [wood,dark,tip,mid,bright,count,y0,dy,r] = types[index]
    const cypress=index===13, liana=index===5, flat=index===15, blossom=index===14
    function grow(distant) {
        const parts=[]
        function loft(name,color,rings,n=6,phase=0) {
            const v=[], f=[]
            for(const [x,y,z,rx,rz=rx,twist=0] of rings){
                const start=v.length
                for(let j=0;j<n;j++){
                    const angle=phase+tau*j/n+twist
                    v.push([x+Math.sin(angle)*rx,y,z+Math.cos(angle)*rz])
                    if(start){
                        const a=start+j,b=start+(j+1)%n
                        f.push([a-n,b-n,a],[a,b-n,b])
                    }
                }
            }
            f.push(Array.from({length:n},(_,i)=>n-1-i),Array.from({length:n},(_,i)=>v.length-n+i))
            parts.push({type:'mesh',name,id:'bough'+parts.length,at:[0,0,0],color,mesh:{v,f}})
        }
        // A crown is wider on the shaded lower tier, with a folded, offset sunlit cap.
        function crown(name,c,x,y,z,w,h,d,a) {
            const offset=w*.13*Math.cos(a*3)
            const rings=[
                [x,y-h,z,w*.32,d*.34],
                [x-offset,y-h*.13,z,w,d,.28],
                [x+offset,y+h*.54,z,w*.77,d*.74,.56],
                [x+2*offset,y+h,z-.13*d,w*.31,d*.36,.36]
            ]
            if(distant || name==="New growth" || name==="Sunward fan") rings.splice(2,1)
            loft(name,c,rings,distant?4:5,a)
        }
        const thickness=distant && [11,14,15].includes(index)?.066:cypress?.101:flat?.034:liana?.054:.048
        const lean=flat?.066:cypress?.015:.024
        const fork=cypress?.24:y0-dy*.81
        loft('Flared heartwood',0,[
            [0,0,0,thickness*1.52],[lean*.4,.116,0,thickness*.97],
            [-lean,fork*.64,0,thickness*.83],[lean,fork,0,thickness*.72],
            [0,fork+.18,0,thickness*.34]
        ],distant?5:7)
        if(!distant) for(let j=0;j<5;j++){
            const angle=tau*j/5+index
            loft('Buttress root',j%2?'#603225':'#95512b',[
                [...polar(angle,thickness*1.73,0),thickness*.78],
                [...polar(angle,thickness*.8,.065),thickness*.67],
                [lean*.25,.184,0,thickness*.54]
            ],4,angle)
        }
        if(cypress) {
            for(let k=0;k<4;k++){
                const w=[.445,.482,.398,.282][k], y=.156+k*.18
                loft('Upright scale sprays',[1,mid,'#308257',2][k],[
                    [0,y,0,w*.71],[0,y+.073,0,w,w,.21],[.04,y+.231,0,w*.67,w*.69,.51],
                    [-.015,y+(k===3?.304:.367),0,.027]
                ],distant?5:8,k*.7)
                if(!distant) for(let j=0;j<3;j++){
                    const a=k*1.33+j*tau/3
                    loft('Rising spur',j===0?1:j===1?mid:2,[
                        [...polar(a,w*.65,y+.02),w*.25],
                        [...polar(a,w*.84,y+.117),w*.36],
                        [...polar(a,w*.57,y+.262),.018]
                    ],4,a)
                }
            }
        } else {
            const cy=flat?.86:index===11?.69:.719
            crown('Inner shade',1,0,y0,0,.319,dy*1.05,.34,.15)
            crown('Leading crown',blossom?2:mid,0,cy,0,.286,1-cy,.293,.48)
            if(!distant) crown('Young flush',blossom?bright:2,-.038,.947,.036,.163,.067,.175,.1)
            for(let j=0;j<count;j++){
                const a=tau*j/count+index*.71
                const y=y0+Math.sin(4*a+.24)*dy*.39
                const [x,,z]=polar(a,.293,y)
                const branchY=y-dy*.12
                const elbow=polar(a-.28,.14,(fork*.74+branchY)*.5)
                if(!distant) loft('Scaffold limb',j%3===0?'#693522':0,[
                    [-lean*.55,fork*(.69+.014*j),0,thickness*.65],[...elbow,thickness*.46],[x,branchY,z,thickness*.28]
                ],distant?4:5,a)
                if(!distant) crown('Shade canopy',blossom?3===j?1:mid:j%2?mid:1,x,y,z,r,dy*.79,r*.9,a)
                crown('Sunward fan',j%3===0&&!blossom?mid:2,x*.938,y+dy*(distant?.25:.57),z*.938,r*(distant?1:.88),dy*(distant?1:.69),r*(distant?.9:.81),a+.21)
                if(!distant){
                    crown('New growth',blossom||j%3===1?bright:2,x*1.28,y+dy*.84,z*1.28,r*.443,dy*.351,r*.411,a+.71)
                    if(blossom) for(let k=-1;k<=1;k+=2)
                        crown('Blossom spray',k===1?'#ffadc0':'#ed4681',x*1.44+.041*k,y+dy*.257,z*1.44-.042*k,.077,.068,.07,a)
                }
                if(!distant && liana && j%2===0){
                    const bottom=.15+.12*(j%3)
                    loft('Trailing vine','#65842e',[[1.31*x,bottom,1.31*z,.004],[1.33*x+.018,bottom+.128,1.35*z,.007],[1.35*x,y,1.37*z,.008]],4,a)
                    if(!distant)for(let k=0;k<4;k++){
                        const t=bottom+.046*k
                        const dx=k%2?.022:-.022
                        loft('Vine leaf',k%2?2:mid,[[1.31*x+dx,t,1.32*z,.002],[1.32*x+dx*.7,t+.023,1.34*z,.019],[1.33*x,t+.044,1.35*z,.004]],4,a)
                    }
                }
            }
        }
        const asset=schema.parse({...preset('assembly'),name:original.name,colors:[wood,dark,tip],parts,
            sunlight:.825,bakedLight:distant?undefined:.78,lodError:distant?({5:.060,7:.062,8:.048,11:.042,13:.030,14:.060,15:.032}[index]):.023})
        const fit=size.clone().divide(bounds(asset))
        for(const p of asset.parts)for(const v of p.mesh.v){v[0]*=fit.x;v[1]*=fit.y;v[2]*=fit.z}
        return asset
    }
    return schema.parse({...grow(false),distanceModel:grow(true)})
}







