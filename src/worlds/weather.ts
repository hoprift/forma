import * as T from "three"

export const precipitation = {
    vertexShader: `
    uniform float t, wind, snow;
    float hash(float n){ return fract(sin(n)*43758.5453); }
    void main(){
        float id=float(gl_VertexID)+1.;
        float fall=mix(13.,2.,snow);
        vec3 p=vec3(hash(id*7.),hash(id*5.),hash(id*3.));
        p.y=fract(p.y-t*fall/18.);
        p.x=fract(p.x+t*wind*.032+snow*.02*sin(t+id));
        vec4 mv=modelViewMatrix*vec4((p-.5)*vec3(36.,18.,36.),1.);
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(60./max(1.,-mv.z),2.,10.);
    }`,
    fragmentShader: `
    uniform float snow;
    void main(){
        vec2 uv=gl_PointCoord-.5;
        float d=length(uv*vec2(mix(4.,1.,snow),1.));
        gl_FragColor=vec4(.88,.93,1.,(1.-smoothstep(.2,.5,d))*mix(.45,.86,snow));
    }`,
}
export function weatherPoints(kind: string, wind: number) {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute("position", new T.BufferAttribute(new Float32Array(3600 * 3), 3))
    const material = new T.ShaderMaterial({
        ...precipitation,
        transparent: true,
        depthWrite: false,
        uniforms: { t: { value: 0 }, wind: { value: wind }, snow: { value: Number(kind === "snow") } },
    })
    const points = new T.Points(geometry, material)
    points.frustumCulled = false
    return points
}

export const particleShader = {
    vertexShader: `
    uniform float t, wind, mode, size;
    varying float alpha;
    float hash(float n){return fract(sin(n)*43758.5453);}
    void main(){
        float id=float(gl_VertexID)+1.;
        float age=fract(hash(id)+t*(mode==1.? .56:.22));
        float a=hash(id*5.)*6.283;
        vec3 p=vec3(cos(a),0.,sin(a))*(.12+age*.64)*hash(3.*id);
        p.y=age*3.;
        p.x+=wind*age*age+sin(age*4.+a)*age*.23;
        alpha=sin(age*3.14159);
        if(mode==2.){
            p=vec3(3.*sin(a+t*.12),1.2+.65*cos(id+t),3.*cos(id+t*.17));
            alpha=pow(.5+.5*sin(id+t*2.),3.);
        }
        vec4 mv=modelViewMatrix*vec4(p*size,1.);
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(size*(mode==0.?100.+age*250.:28.)/max(1.,-mv.z),1.,96.);
    }`,
    fragmentShader: `
    uniform float mode;
    varying float alpha;
    void main(){
        vec3 color=mode==0.?vec3(.62,.63,.66):mode==1.?vec3(1.,.44,.09):vec3(.88,1.,.31);
        float falloff=1.-smoothstep(.0,.5,length(gl_PointCoord-.5));
        gl_FragColor=vec4(color,alpha*falloff*(mode==0.?.12:1.));
    }`,
}
export function particles(at: import("./schema").World["atmosphere"]) {
    return (at?.emitters ?? []).map((e) => {
        const g = new T.BufferGeometry()
        g.setAttribute("position", new T.BufferAttribute(new Float32Array(96 * 3), 3))
        const m = new T.ShaderMaterial({
            ...particleShader,
            transparent: true,
            depthWrite: false,
            uniforms: {
                wind: { value: at?.wind ?? 0 },
                t: { value: 0 },
                size: { value: e.scale },
                mode: { value: ["smoke", "embers", "fireflies"].indexOf(e.kind) },
            },
        })
        const points = new T.Points(g, m)
        points.position.fromArray(e.position)
        points.frustumCulled = false
        return points
    })
}
