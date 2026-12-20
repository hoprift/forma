import * as T from 'three'
import { lagoonShaders, lagoonDepth, lagoonGrid, type environmentProfile } from '@kern/runtime'

type Bed = { nx:number; nz:number; cell:number; origin:ArrayLike<number>; heights:ArrayLike<number> }

export function createLagoon(scene:T.Scene, terrain:Bed, level=0){
  const u = {
    eclipse:{value:0},plankton:{value:0},tide:{value:0},seaLevel:{value:level},
    waveStrength:{value:1},caustics:{value:0.6},reflection:{value:0.75},
    shallowColor:{value:new T.Color(0x60efcf)},deepColor:{value:new T.Color(0x1767ad)},
    clockTime:{value:0},daylight:{value:1},cloudiness:{value:0},haze:{value:.007},
    sunDirection:{value:new T.Vector3(.5,.8,-.4).normalize()},horizon:{value:new T.Color(0xc9f6fc)},
    zenith:{value:new T.Color(0x2586db)},sunTint:{value:new T.Color(0xfff3d9)},
  }
  function applyProfile(profile:ReturnType<typeof environmentProfile>){
    u.waveStrength.value=profile.waveStrength
    u.caustics.value=profile.caustics
    u.reflection.value=profile.reflection
    u.shallowColor.value.set(profile.shallowColor)
    u.deepColor.value.set(profile.deepColor)
  }
  const sky=new T.Mesh(new T.SphereGeometry(490,24,16),new T.ShaderMaterial({
    uniforms:u, side:T.BackSide, depthWrite:false,
    vertexShader:lagoonShaders.skyVertex,fragmentShader:lagoonShaders.skyFragment,
  }))
  const {nx,nz,cell,origin,heights}=terrain
  const seabed=new T.DataTexture(lagoonDepth(heights,level),nx,nz,T.RedFormat)
  seabed.minFilter=seabed.magFilter=T.LinearFilter
  seabed.needsUpdate=true
  const bounds=new T.Vector4(origin[0]-cell*.5,origin[1]-cell*.5,nx*cell,nz*cell)
  const grid=new T.PlaneGeometry(1,1,160,160).rotateX(-Math.PI/2)
  const pos=grid.getAttribute('position')
  for(let i=0;i<pos.count;i++)pos.setXYZ(i,lagoonGrid(pos.getX(i)),0,lagoonGrid(pos.getZ(i)))
  const sea=new T.Mesh(grid,new T.ShaderMaterial({
    uniforms:{...u,seabed:{value:seabed},bounds:{value:bounds}},side:T.DoubleSide,transparent:true,forceSinglePass:true,
    vertexShader:lagoonShaders.seaVertex,fragmentShader:lagoonShaders.seaFragment,
  }))
  sea.position.y=level
  sky.renderOrder=10
  sea.renderOrder=5
  scene.add(sky,sea)
  return {u,sky,sea,applyProfile,dispose(){
    scene.remove(sky,sea)
    seabed.dispose()
    for(const mesh of [sky,sea]){mesh.geometry.dispose();mesh.material.dispose()}
  }}
}
