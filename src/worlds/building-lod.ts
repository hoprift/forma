import type { World } from "./schema"
import type { Compiled, Solid } from "./kit"

export function buildingLevels(w: World, c: Compiled) {
    const buildings = w.buildings.filter((b) => b.style)
    if (!buildings.length) return
    const owner = new Map<string, string>(),
        details = new Map(w.blocks.map((b) => [b.id, b.detail]))
    for (const b of buildings) owner.set(b.id, b.id)
    for (const item of [...w.rooms, ...w.modules, ...w.blocks]) if (item.building && owner.has(item.building)) owner.set(item.id, item.building)
    for (const p of w.props) if (p.room && owner.has(p.room)) owner.set(p.id, owner.get(p.room)!)
    const mid: Solid[] = [],
        far: Solid[] = []
    for (const s of c.solids) {
        if (!owner.has(s.src)||w.bodies?.[s.src]) continue
        if (s.role === "roof") {
            far.push(s)
            mid.push(s)
            continue
        }
        if (s.role === "frame" || s.role === "furniture" || ["trim", "gutter"].includes(details.get(s.src) ?? "")) continue
        mid.push(s)
    }
    const ranges = buildings.map((b) => {
        const [width, depth] = b.size
        const height = b.storeys * b.storeyHeight
        const x = b.min[0] + width / 2,
            z = b.min[1] + depth / 2
        far.push({ src: b.id, kind: "box", mat: b.facade, role: "wall", level: 0, c: [x, b.y + height / 2, z], yaw: 0, s: [width, height, depth] })
        const radius = Math.hypot(width, depth, height) / 2
        return { id: b.id, center: [x, b.y + height / 2, z], near: radius + 25, far: radius + 70 }
    })
    return { owner, ranges, mid, far }
}

// Only styled packs get a loader adapter. Legacy runtime files remain byte-identical.
export const buildingLoader = `
import { loadWorld as loadBase } from "./forma-world-core.js"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
export * from "./forma-world-core.js"
export async function loadWorld(scene,base,options={}){
 const world=await loadBase(scene,base,options)
 if(options.buildingLod===false)return world
 const groups=new Map(world.manifest.buildingLods.map(b=>[b.id,{...b,meshes:[[],[],[]]}]))
 function register(root,level){
  root.traverse(o=>{
   const g=groups.get(o.userData.buildingLod)
   if(!g||!o.isMesh)return
   g.meshes[level].push(o)
   if(level){
    o.visible=false
    o.castShadow=o.receiveShadow=options.shadows!==false
   }
  })
 }
 register(world.root,0)
 const loader=new GLTFLoader()
 try{
  for(const level of [1,2]){
   const file="buildings-"+level+".glb"
   const result=await loader.loadAsync(String(base).replace(/\\/?$/,"/")+file)
   register(result.scene,level)
   world.root.add(result.scene)
  }
 }catch(e){world.dispose();throw e}
 const update=world.update.bind(world)
 world.update=(camera,time)=>{
  const p=camera.getWorldPosition(camera.position.clone())
  world.root.worldToLocal(p)
  for(const g of groups.values()){
   const d=Math.hypot(...g.center.map((v,i)=>v-p.getComponent(i)))
   const next=d>g.far?2:d>g.near?1:0
   if(g.active===next)continue
   g.active=next
   g.meshes.forEach((meshes,i)=>{for(const m of meshes)m.visible=i===next})
  }
  return update(camera,time)
 }
 return world
}
`
