// From Forma: node --max-old-space-size=8192 --import tsx progress/castaway-props/sync.mts [--sync]
// The default stages r16 in output/ only. Never edit the game's pack directly.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {call} from '../../src/agents/ops.ts'
import {get,save,latestRevision} from '../../src/worlds/store.ts'

const args=process.argv.slice(2)
assert.ok(!args.length || (args.length===1 && args[0]==='--sync'),'Expected no arguments (preflight) or --sync')
const sync=args.length===1
const id='castaway', expectedPinned=15, revision=16
const target={project:id,map:id}
const root=path.resolve('../castaway')
const worlds=path.join(root,'forma/worlds')
const read=(file:string)=>JSON.parse(fs.readFileSync(file,'utf8'))
const pins=JSON.parse(fs.readFileSync(new URL('./pins.json',import.meta.url),'utf8'))
assert.ok(pins && typeof pins==='object' && !Array.isArray(pins))
const current=()=> {
  const map=read(path.join(root,'forma.config.json')).maps.find((m:{id:string})=>m.id===id)
  assert.deepEqual(map.world,{id,revision:expectedPinned})
  assert.equal(map.kern,true)
  assert.equal(map.pack,'public/world')
  const manifest=read(path.join(root,'public/world/manifest.json'))
  assert.equal(manifest.world.id,id)
  assert.equal(manifest.world.revision,expectedPinned)
}
current()
process.env.FORMA_LIBRARY=path.resolve('library')
process.env.FORMA_WORLDS=worlds
const base=get(id,expectedPinned)
const candidate=structuredClone(base)
const counts=new Map<string,number>()
for(const prop of candidate.props) {
  assert.ok(prop.ref)
  const {asset,mode,revision:previous}=prop.ref
  assert.equal(mode,'pinned')
  const next=pins[asset]
  assert.ok(Number.isSafeInteger(next) && next>Number(previous),'Expected a newer revision for '+asset+'@'+previous)
  assert.ok(fs.existsSync(path.resolve('library',asset+'.'+next+'.json')),'Missing revision for '+asset+'@'+next)
  prop.ref.revision=next
  counts.set(asset,(counts.get(asset)??0)+1)
}
assert.equal(counts.size,17)
assert.equal(candidate.props.length,11127)
console.log({placements:candidate.props.length,staticAssets:Object.fromEntries(counts),unusedPins:Object.keys(pins).filter(key=>!counts.has(key)).length})
// If a previous attempt left a saved revision, resume only the exact same candidate.
function checkHead() {
  const head=latestRevision(id)
  if(head===revision)assert.deepEqual(get(id,revision),{...candidate,revision})
  else assert.equal(head,expectedPinned)
  return head
}
checkHead()
fs.mkdirSync('output',{recursive:true})
const stage=fs.mkdtempSync(path.resolve('output/castaway-props-'))
console.log('Preflight folder:',stage)
process.env.FORMA_WORLDS=stage
process.env.FORMA_PROJECTS=path.join(stage,'projects.json')
fs.copyFileSync(path.join(worlds,'castaway.15.json'),path.join(stage,'castaway.15.json'))
fs.cpSync(path.join(worlds,'blobs'),path.join(stage,'blobs'),{recursive:true})
const draft=save(candidate,expectedPinned)
assert.deepEqual(draft,{...candidate,revision})
await call('game_register',{id,path:root})
const perf=await call('world_performance',{id,revision,measure:true}) as any
assert.ok(perf.measured?.triangles>0)
console.log('world_performance',JSON.stringify(perf))
fs.writeFileSync(path.join(stage,'perf.json'),JSON.stringify(perf,null,2))
const diff=await call('game_diff',{...target,to:revision}) as any
console.log('game_diff',JSON.stringify(diff))
fs.writeFileSync(path.join(stage,'diff.json'),JSON.stringify(diff,null,2))
assert.equal(diff.from,expectedPinned)
assert.equal(diff.to,revision)
assert.deepEqual(Object.keys(diff.collections),['props'])
assert.ok(!diff.other?.length && !diff.collections.props.added.length && !diff.collections.props.removed.length)
assert.deepEqual(diff.files.removed,[])
const allowed=new Set(['props.glb','world.json','manifest.json'])
assert.ok(diff.files.changed.includes('props.glb'))
assert.ok(diff.files.changed.every((file:string)=>allowed.has(file)),'Unexpected pack changes, review diff')
const opts={...target,revision,expectedPinned}
if(!sync) {
  console.log('game_sync (dry run)',await call('game_sync',{...opts,dryRun:true}))
} else {
  current()
  process.env.FORMA_WORLDS=worlds
  assert.deepEqual(get(id,expectedPinned),base)
  if(checkHead()===expectedPinned)assert.deepEqual(save(candidate,expectedPinned),draft)
  const result=await call('game_sync',opts) as any
  console.log('game_sync',result)
  assert.equal(result.errors,0)
  assert.equal(result.revision,revision)
  assert.deepEqual(read(path.join(root,'public/world/world.json')),JSON.parse(JSON.stringify(draft)))
}
