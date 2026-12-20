import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {call} from '../../src/agents/ops.ts'
import {get,save,latestRevision} from '../../src/worlds/store.ts'
const id='sh-momiji',map='momiji',target={project:'riptide-shooter',map}
process.env.FORMA_PROJECTS=path.resolve('output/riptide-look/publish.json')
await call('game_register',{id:target.project,path:path.resolve('../shooter')})
const w=get(id,9),data=w.markers.find(m=>m.id==='leaves').data
data.revision=w.props.find(p=>p.ref.asset===data.asset).ref.revision
assert.equal(data.revision,4)
if(latestRevision(id)===9)save(w,9)
assert.deepEqual(get(id,10),{...w,revision:10})
const perf=await call('world_performance',{id,revision:10,measure:true})
const diff=await call('game_diff',{...target,to:10})
assert.equal(diff.from,9)
assert.deepEqual(Object.keys(diff.collections),['markers'])
assert.deepEqual(diff.collections.markers.changed,['leaves'])
assert.ok(perf.measured.triangles<400000)
fs.writeFileSync(import.meta.dirname+'/leaves.json',JSON.stringify({perf,diff},null,2))
console.log(await call('game_sync',{...target,revision:10,expectedPinned:9}))
