import { chromium } from "playwright"
import { Game } from "./sim.mjs"
import fs from "node:fs"
import assert from "node:assert/strict"
process.chdir(import.meta.dirname)
const browser = await chromium.launch({ channel: "msedge", args: ["--enable-unsafe-swiftshader"] })
try {
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", (e) => errors.push(String(e)))
    // Run the real world transforms at controlled frame rates without a GPU readback.
    await page.route("http://127.0.0.1:4321/game.js", (route) =>
        route.fulfill({
            contentType: "text/javascript",
            body: fs.readFileSync("game.js", "utf8").replace(
                "renderer.setAnimationLoop(frame)",
                `
    renderer.render=()=>{}
    window.exercise=(snapshot,hz)=>{
      id="tester";state=snapshot;kind='teddy';yaw=0;pitch=-.23
      const me=state.players[1],kid=state.players[0]
      let ms=last*1000
      const step=()=>{ms+=1000/hz;frame(ms)}
      const anchor=()=>camera.position.clone().sub(actors.get(id).position)
      Object.assign(me,{x:.4,y:0,z:1.55})
      for(let n=0;n<hz;n++)step()
      const initial=anchor(),axis=camera.getWorldDirection(new V()),fov=camera.fov
      let slideDrift=0, angleDrift=0, zoom=0, gripDrift=0
      for(let n=0;n<hz;n++){
        me.motionTime=n/hz
        me.motion=me.motionTime<.62?'slide':'run'
        me.sprinting=n>hz*.6
        me.z-=1.4/hz
        step()
        slideDrift=Math.max(slideDrift,initial.distanceTo(anchor()))
        angleDrift=Math.max(angleDrift,axis.distanceTo(camera.getWorldDirection(new V())))
        zoom=Math.max(zoom,Math.abs(camera.fov-fov))
      }
      Object.assign(me,{x:2,z:-4.3,motion:"slide"})
      step()
      let prevZ=camera.position.z,prevY=camera.position.y
      for(let n=0;n<hz;n++){
         me.z-=2/hz;step()
         if(camera.position.z>prevZ+.001||Math.abs(camera.position.y-prevY)>.14||!actors.get(id).visible)throw Error('Tunnel camera jumped at '+me.z)
         prevZ=camera.position.z;prevY=camera.position.y
      }
      Object.assign(kid,{x:0,y:0,z:-2,yaw:Math.PI,holding:me.id})
      Object.assign(me,{x:0,y:.7,z:-1.404,heldBy:kid.id})
      for(let n=0;n<hz;n++){
         kid.tear=n/hz;step()
         const held=actors.get(me.id).position
         gripDrift=Math.max(gripDrift,Math.abs(held.y-.7))
      }
      const end=camera.position.clone()
      state.phase="hunt";me.torn=1;me.heldBy=null;kid.holding=null
      step()
      if(camera.position.distanceTo(end)>.04)throw Error('Camera popped at release')
      if(fragments.some(part=>!part.detail&&part.v.y>.05))throw Error('Body launched up at release')
      if(!finishShot)throw Error("Missing shot")
      for(let n=0;n<2*hz;n++)step()
      return {slideDrift,angleDrift,zoom,gripDrift}
    }`
            ),
        })
    )
    await page.goto("http://127.0.0.1:4321")
    await page.waitForFunction(() => !!window.exercise, null, { timeout: 8000 })
    const game = new Game(JSON.parse(fs.readFileSync("room-data.json")))
    game.join("tester", "teddy", "Mika")
    for (const hz of [30, 60, 144]) {
        const results = await page.evaluate(([snap, hz]) => window.exercise(snap, hz), [game.snapshot(), hz])
        console.log(hz, results)
        for (const v of Object.values(results)) assert.ok(v < 0.001)
    }
    assert.deepEqual(errors, [])
} finally {
    await browser.close()
}
