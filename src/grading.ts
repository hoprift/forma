import * as T from 'three'
import { gradeGLSL, type EnvironmentProfile } from '@kern/runtime'

// Low and Medium use the existing material pass. High and Ultra retain linear
// highlights in a scene buffer and combine bloom, contact occlusion and grading.
export function createGrading(renderer:T.WebGLRenderer){
  const tone={value:new T.Vector3(1,1,1)}
  const size=new T.Vector2()
  const viewport={value:new T.Vector4()}
  const glow={value:0}, occlusion={value:0}
  const camera=new T.OrthographicCamera(-1,1,1,-1,0,1)
  const color={value:null as T.Texture|null}, depth={value:null as T.DepthTexture|null}
  const material=new T.ShaderMaterial({
    uniforms:{tone,color,depth,viewport,glow,occlusion},
    depthWrite:false,depthTest:false,toneMapped:false,
    vertexShader:`
      varying vec2 coord;
      void main(){ coord=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader:`
      uniform vec3 tone;
      uniform vec4 viewport;
      uniform sampler2D color, depth;
      uniform float glow, occlusion;
      varying vec2 coord;
      ${gradeGLSL}
      float distanceAt(vec2 xy){
        float nearZ=viewport.z,farZ=viewport.w;
        return nearZ*farZ/(farZ-texture2D(depth,xy).r*(farZ-nearZ));
      }
      void main(){
        vec4 center=texture2D(color,coord);
        vec3 halo=vec3(0.);
        float z=distanceAt(coord), shade=0.;
        vec2 axis=vec2(1.,0.);
        for(int i=0;i<8;i++){
          vec2 offset=axis*viewport.xy;
          vec3 sampleRgb=texture2D(color,coord+offset*(2.+float(i)*.83)).rgb;
          halo+=max(min(sampleRgb,vec3(3.))-.78,vec3(0.));
          float delta=z-distanceAt(coord+offset*clamp(42./z,1.,7.));
          shade+=smoothstep(.035,.18,delta)*(1.-smoothstep(.2,.8,delta));
          axis=mat2(-.7374,.6755,-.6755,-.7374)*axis;
        }
        vec3 rgb=center.rgb*(1.-occlusion*shade*.125)+glow*halo*.125;
        gl_FragColor=vec4(kernGrade(rgb,tone.x,tone.y,tone.z),center.a);
        #include <colorspace_fragment>
      }`
  })
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),material)
  quad.frustumCulled=false
  let target:T.WebGLRenderTarget|undefined
  const hooks=new Map<T.Material,()=>void>()
  function attach(mat:T.Material){
    if(!mat.toneMapped||hooks.has(mat))return
    const compile=mat.onBeforeCompile,key=mat.customProgramCacheKey
    const cacheKey=key.call(mat)
    mat.onBeforeCompile=function(shader,gl){
      compile.call(this,shader,gl)
      if(!shader.fragmentShader.includes('#include <colorspace_fragment>'))return
      shader.uniforms.kernTone=tone
      shader.fragmentShader='uniform vec3 kernTone;\n'+gradeGLSL+shader.fragmentShader.replace(
        '#include <colorspace_fragment>',`
          gl_FragColor.rgb=kernGrade(gl_FragColor.rgb,kernTone.x,kernTone.y,kernTone.z);
          #include <colorspace_fragment>`)
    }
    mat.customProgramCacheKey=()=>cacheKey+'-kern-tone'
    mat.needsUpdate=true
    function release(){
      mat.onBeforeCompile=compile
      mat.customProgramCacheKey=key
      mat.removeEventListener('dispose',release)
      hooks.delete(mat)
      mat.needsUpdate=true
    }
    hooks.set(mat,release)
    mat.addEventListener('dispose',release)
  }
  function visit(o:T.Object3D){
    const m=(o as T.Mesh).material
    if(Array.isArray(m))m.forEach(attach)
    else if(m)attach(m)
  }
  function clear(){
    hooks.forEach(release=>release())
    target?.dispose()
    target=undefined
    color.value=depth.value=null
  }
  return {
    applyProfile(p:EnvironmentProfile){
      tone.value.set(p.exposure,p.saturation,p.contrast)
      glow.value=p.bloom
      occlusion.value=p.ao
      if(!p.bloom&&!p.ao){
        if(target)clear()
      }else if(!target){
        clear()
        const hdr=renderer.extensions.has('EXT_color_buffer_float')
        target=new T.WebGLRenderTarget(1,1,{
          type:hdr?T.HalfFloatType:T.UnsignedByteType,
          depthTexture:new T.DepthTexture(1,1),samples:Math.min(2,renderer.capabilities.maxSamples),
        })
        color.value=target.texture
        depth.value=target.depthTexture
      }
    },
    render(scene:T.Scene,view:T.PerspectiveCamera){
      if(!target){
        scene.traverseVisible(visit)
        renderer.render(scene,view)
        return
      }
      renderer.getDrawingBufferSize(size)
      viewport.value.set(1/size.x,1/size.y,view.near,view.far)
      target.setSize(size.x,size.y)
      const prev=renderer.getRenderTarget()
      const reset=renderer.info.autoReset
      try{
        renderer.setRenderTarget(target)
        renderer.render(scene,view)
        renderer.setRenderTarget(prev)
        renderer.info.autoReset=false
        renderer.render(quad,camera)
      }finally{
        renderer.info.autoReset=reset
        renderer.setRenderTarget(prev)
      }
    },
    dispose(){
      clear()
      material.dispose()
      quad.geometry.dispose()
    }
  }
}
