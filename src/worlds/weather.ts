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
