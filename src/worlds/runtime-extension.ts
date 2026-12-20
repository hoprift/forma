import type { World, Vec3 } from "./schema"
import { elementBounds } from "./analyze"
import { TransformResolver } from "./transform"
import { Vector3 } from "three"
import type { Compiled } from "./kit"

export function interactiveData(w: World, c: Compiled) {
    const bounds = elementBounds(w),
        tr = new TransformResolver(w.groups)
    const bodies = Object.entries(w.bodies ?? {}).map(([id, b]) => {
        if (b.target && !Object.hasOwn(w.bodies ?? {}, b.target)) throw Error("Missing target behavior: " + b.target)
        if (![...w.groups, ...w.blocks, ...w.meshes].some((o) => o.id === id && o.dynamic)) throw Error("Missing dynamic element: " + id)
        const block = w.blocks.find((x) => x.id === id)
        const box = bounds.get("blocks:" + id) ?? bounds.get("meshes:" + id)
        const origin = box ? box.min.map((x, j) => (x + box.max[j]) / 2) : new Vector3().setFromMatrixPosition(tr.group(id)).toArray()
        const fragments: { center: Vec3; size: Vec3 }[] = []
        if (b.kind === "breakable") {
            if (!block || block.shape !== "box" || block.parent || block.rotation || block.quaternion)
                throw Error("Unsupported fracture shape: " + id)
            fragments.push({ center: [0, 0, 0], size: [...block.size] })
            while (fragments.length < b.pieces) {
                const f = fragments.shift()!,
                    j = f.size.indexOf(Math.max(...f.size))
                f.size[j] /= 2
                for (const sign of [-1, 1]) {
                    const center: Vec3 = [...f.center]
                    center[j] += (sign * f.size[j]) / 2
                    fragments.push({ center, size: [...f.size] })
                }
            }
        }
        const pivot =
            b.pivot ??
            (b.kind === "door" && block
                ? [origin[0] - (Math.cos(block.yaw) * block.size[0]) / 2, origin[1], origin[2] + (Math.sin(block.yaw) * block.size[0]) / 2]
                : origin)
        const members = new Set([id])
        for (let last = 0; last !== members.size;) {
            last = members.size
            for (const item of [...w.groups, ...w.blocks, ...w.meshes, ...w.colliders])
                if (item.parent && members.has(item.parent)) members.add(item.id)
        }
        return {
            id,
            ...b,
            pivot,
            origin,
            box,
            fragments,
            yaw: block?.yaw ?? 0,
            colliders: c.colliders.filter((k) => members.has(k.src) || members.has(k.id)).map((k) => k.id),
        }
    })
    return { bodies, audio: w.audioZones ?? {}, atmosphere: w.atmosphere }
}

// Shipped only with opted-in packs. The core loader remains available for legacy projects.
import {particleShader,precipitation} from "./weather"
export const runtimeExtension = (adaptive = false) => String.raw`
import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { loadWorld as load } from "./forma-base.js"
export * from "./forma-base.js"
export async function loadWorld(scene, base, options = {}) {
    const prefix = String(base).replace(/\/?$/, "/")
    const fetcher = options.assetCache?.fetcher(options.fetch) ?? options.fetch ?? globalThis.fetch
    if(options.assetCache)options={...options,fetch:fetcher}
    const data = await (await fetcher(prefix + "studio.json")).json()
    const world = await load(scene, base, options)
    const vec = (a) => new T.Vector3(...a),
        loader = new GLTFLoader()
    const states = new Map(),
        debris = [],
        sources = [],
        colliders = new Map(world.colliders.map((c) => [c.id, c]))
    for (const b of data.bodies) {
        const obj = world.group(b.id) ?? world.mesh(b.id)?.mesh
        if (!obj) {
            world.dispose()
            throw Error("Missing runtime body " + b.id)
        }
        obj.updateMatrix()
        const state = {
            ...b,
            obj,
            initial: obj.matrix.clone(),
            axis: vec(b.axis).normalize(),
            on: false,
            t: 0,
            velocity: new T.Vector3(),
            offset: new T.Vector3(),
            broken: false,
            shapes: b.colliders
                .map((id) => colliders.get(id))
                .filter(Boolean)
                .map((c) => ({
                    c,
                    center: vec(c.c),
                    yaw: c.yaw,
                    points: c.points?.map(vec),
                    rotation: c.q ? new T.Quaternion(...c.q) : new T.Quaternion().setFromEuler(new T.Euler(c.tilt ?? 0, c.yaw, 0, "YXZ")),
                })),
        }
        states.set(b.id, state)
    }
    function toggle(id, on, seen = new Set()) {
        const s = states.get(id)
        if (!s || s.broken || seen.has(id)) return false
        seen.add(id)
        s.on = on ?? !s.on
        if (s.target) toggle(s.target, s.on, seen)
        return true
    }
    function impulse(id, v) {
        const s = states.get(id)
        if (s?.kind !== "movable" || s.mass <= 0 || s.joint === "fixed") return false
        s.velocity.addScaledVector(vec(v), 1 / s.mass)
        return true
    }
    function damage(id, n) {
        const s = states.get(id)
        if (!s || s.broken || s.kind !== "breakable" || !(n > 0)) return false
        s.health -= n
        if (s.health > 0) return false
        s.obj.visible = false
        s.broken = true
        for (const { c } of s.shapes) {
            c.disabled = true
            c.trigger = true
        }
        for (const f of s.fragments) {
            const m = new T.Mesh(new T.BoxGeometry(...f.size.map((v) => v * 0.97)), s.obj.material.clone())
            const d = vec(f.center).applyAxisAngle(new T.Vector3(0, 1, 0), s.yaw)
            m.position.copy(vec(s.origin).add(d))
            m.rotation.y = s.yaw
            world.root.add(m)
            debris.push({ m, v: d.multiplyScalar(2).add(new T.Vector3(0, 2, 0)), half: f.size[1] / 2, time: 0 })
        }
        return true
    }
    const zones = Object.values(data.audio)
        .filter((z) => z.kind !== "source")
        .sort(
            (a, b) =>
                Number(a.kind === "outside") - Number(b.kind === "outside") ||
                a.size.reduce((n, v) => n * v, 1) - b.size.reduce((n, v) => n * v, 1),
        )
    const zoneAt = (p) => zones.find((z) => z.position.every((x, j) => Math.abs(x - p[j]) <= z.size[j] / 2))
    let listener,
        wet,
        convolver,
        ownsListener = false
    async function startAudio(camera, resolve = (clip) => prefix + clip) {
        if (listener) return
        listener = options.listener ?? new T.AudioListener()
        if (!options.listener) {
            camera.add(listener)
            ownsListener = true
        }
        const ctx = listener.context
        await ctx.resume()
        wet = ctx.createGain()
        wet.gain.value = 0
        convolver = ctx.createConvolver()
        const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 1.6), ctx.sampleRate)
        for (let j = 0; j < 2; j++) {
            const v = ir.getChannelData(j)
            for (let i = 0; i < v.length; i++) v[i] = (Math.random() * 2 - 1) * (1 - i / v.length) ** 3
        }
        convolver.buffer = ir
        convolver.connect(wet)
        wet.connect(listener.getInput())
        for (const z of Object.values(data.audio))
            if (z.kind === "source") {
                const buffer = await new T.AudioLoader().loadAsync(resolve(z.clip))
                if (disposed) return
                const s = new T.PositionalAudio(listener)
                s.setBuffer(buffer)
                s.position.copy(vec(z.position))
                s.setLoop(z.loop)
                s.setVolume(z.volume)
                s.setDistanceModel("linear")
                s.setMaxDistance(Math.max(1.1, ...z.size))
                s.setRefDistance(1)
                s.getOutput().connect(convolver)
                world.root.add(s)
                sources.push({ s, z })
                s.play()
            }
    }
    const release = (o) => {
        o.removeFromParent()
        o.traverse((m) => {
            if (m.isMesh) {
                m.geometry.dispose()
                m.material.map?.dispose()
                m.material.dispose()
                if (m.isInstancedMesh) m.dispose()
            }
        })
    }
    const wind = { value: 0 },
        at = data.atmosphere
    function prepare(root) {
        root.traverse((m) => {
            if (!m.isMesh) return
            if (m.userData.material === "foliage" && at?.wind) {
                const mat = m.material
                mat.onBeforeCompile = (shader) => {
                    shader.uniforms.wind = wind
                    shader.vertexShader =
                        "uniform float wind;\n" +
                        shader.vertexShader.replace(
                            "#include <begin_vertex>",
                            "#include <begin_vertex>\ntransformed.x += 0.035 * sin(position.x+wind+position.z) * sin(position.y*2.7);",
                        )
                }
                mat.needsUpdate = true
            }
        })
    }
    prepare(world.root)
    const effects=(options.environment===false?[]:at?.emitters??[]).map(e=>{
        const g=new T.BufferGeometry()
        g.setAttribute("position",new T.BufferAttribute(new Float32Array(288),3))
        const points=new T.Points(g,new T.ShaderMaterial({...${JSON.stringify(particleShader)},transparent:true,depthWrite:false,
            uniforms:{wind:{value:at.wind},t:{value:0},size:{value:e.scale},mode:{value:["smoke","embers","fireflies"].indexOf(e.kind)}}}))
        points.position.fromArray(e.position)
        points.frustumCulled=false
        world.root.add(points)
        return points
    })
    let rain
    if(options.environment!==false && (at?.weather==="rain" || at?.weather==="snow")){
        const g=new T.BufferGeometry()
        g.setAttribute("position",new T.BufferAttribute(new Float32Array(3600*3),3))
        rain=new T.Points(g,new T.ShaderMaterial({...${JSON.stringify(precipitation)},transparent:true,depthWrite:false,
            uniforms:{t:{value:0},wind:{value:at.wind},snow:{value:Number(at.weather==="snow")}}}))
        rain.frustumCulled=false
        world.root.add(rain)
    }
    const fog = []
    if (at?.mist && options.environment !== false) {
        const mist = new T.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: T.DoubleSide,
            uniforms: { opacity: { value: at.mist * 0.055 }, t: { value: 0 } },
            vertexShader:
                "varying vec3 p;void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}",
            fragmentShader:
                "varying vec3 p;uniform float opacity;uniform float t;void main(){float v=sin(.15*p.x+t+cos(.12*p.z))*cos(.12*p.z+t*.4);gl_FragColor=vec4(.74,.8,.86,opacity*(.55+.45*v));}",
        })
        for (let i = 0; i < 10; i++) {
            const m = new T.Mesh(new T.PlaneGeometry(150, 150), mist)
            m.rotation.x = -Math.PI / 2
            m.position.y = 0.12 + i * 0.32
            world.root.add(m)
            fog.push(m)
        }
    }
${adaptive ? `    const tiles = options.streaming ? data.tiles : [],
        policy = data.streaming,
        stream = { ...policy }
` : `    const tiles = options.streaming ? data.tiles : [],
        stream = data.streaming
`}    const loaded = new Map(),
        prop = world.prop.bind(world)
    world.prop = (id) => {
        const item = loaded.get(id)
        if (!item) return prop(id)
        const matrix = new T.Matrix4()
        if (item.mesh.isInstancedMesh) item.mesh.getMatrixAt(item.index, matrix)
        else matrix.copy(item.mesh.matrixWorld)
        return { ...item, matrix }
    }
    function drop(tile) {
        for (const id of tile.ids ?? []) loaded.delete(id)
        tile.ids = []
        if (tile.root) release(tile.root)
        tile.root = null
    }
    const pending = new Set()
    let disposed = false
    const queue=[]
    const priority=new Map()
${adaptive ? `    const streamingStats={plannedBytes:0,plannedTriangles:0,plannedDraws:0,skipped:0,plans:0}
    const localCamera=new T.Vector3(), plannedCamera=new T.Vector3(NaN,NaN,NaN)
    // Only the optional tile layer adapts. Simulation, resident geometry and colliders stay intact.
    const adaptive = options.streaming && policy && (options.adaptiveStreaming ?? true)
    const tiers = [
        {radius:.55, lod:.45, parallel:1, mb:12, triangles:90000, draws:90},
        {radius:.8, lod:.75, parallel:2, mb:32, triangles:240000, draws:180},
        {radius:1, lod:1, parallel:4, mb:80, triangles:600000, draws:360},
    ]
    const positive = (v, fallback) => Number.isFinite(v) && v > 0 ? v : fallback
    const device = globalThis.navigator
    const cores = positive(device?.hardwareConcurrency, 6)
    const memory = positive(device?.deviceMemory, 6)
    const detected = device?.connection?.saveData || cores <= 4 || memory <= 4 ? 0 : cores >= 8 && memory >= 8 ? 2 : 1
    const ceiling = [0,1,2].includes(adaptive?.tier) ? adaptive.tier : detected
    const target = 1 / T.MathUtils.clamp(positive(adaptive?.targetFPS,60), 15, 144)
    let elapsed = 0, samples = 0, pressure = 0
    function setTier(index) {
        const tier = tiers[index]
        stream.radius = policy.radius * tier.radius
        stream.near = policy.near * tier.lod
        stream.far = policy.far * tier.lod
        stream.parallel = Math.min(policy.parallel ?? 4, tier.parallel)
        stream.budgetMB = Math.min(policy.budgetMB ?? Infinity, tier.mb)
        Object.assign(streamingStats, {
            tier:index, parallel:stream.parallel, radius:stream.radius,
            maxBytes:stream.budgetMB * 1048576,
            maxTriangles:Math.min(positive(adaptive.triangles,Infinity),tier.triangles),
            maxDraws:Math.min(positive(adaptive.drawCalls,Infinity),tier.draws)
        })
        plannedCamera.set(NaN,NaN,NaN)
    }
    if (adaptive) setTier(ceiling)
    function sample(seconds) {
        // Ignore pauses, identical timestamps and clock resets.
        if (!(seconds > 0 && seconds <= .25)) return
        elapsed += seconds
        samples++
        if (elapsed < 1) return
        const average = elapsed / samples
        streamingStats.frameMs = average * 1000
        elapsed = samples = 0
        pressure = average > target * 1.2 ? Math.max(0,pressure)+1 :
            average <= target * 1.04 ? Math.min(0,pressure)-1 : 0
        if (pressure >= 2 || pressure <= -6) {
            const next = T.MathUtils.clamp(streamingStats.tier - Math.sign(pressure),0,ceiling)
            if (next !== streamingStats.tier) setTier(next)
            pressure = 0
        }
    }
` : `    const streamingStats={plannedBytes:0,skipped:0,plans:0}
    const localCamera=new T.Vector3(), plannedCamera=new T.Vector3(NaN,NaN,NaN)
`}    const ordered=tiles.map((tile,index)=>({tile,index,center:vec(tile.center),corners:tile.corners.map(vec),range:0,d:0}))
    const walls=stream?.occlusion?data.walls.map(b=>new T.Box3(vec(b.min),vec(b.max))):[]
    const ray=new T.Ray(),hit=new T.Vector3()
    function obstructed(box,target,limit){
        ray.origin.copy(localCamera)
        ray.direction.subVectors(target,localCamera).normalize()
        return ray.intersectBox(box,hit) && hit.distanceToSquared(localCamera)<limit*limit
    }
    function occluded(item){
        for(const box of walls){
            if(box.containsPoint(localCamera)||!obstructed(box,item.center,item.range))continue
            let blocked=true
            for(const target of item.corners){
                if(!obstructed(box,target,target.distanceTo(localCamera))){blocked=false;break}
            }
            if(blocked)return true
        }
        return false
    }
    async function readTile(url){
        if(!options.fetch)return loader.loadAsync(url)
        const response=await fetcher(url)
        if(!response.ok)throw Error("Cannot load "+url+" ("+response.status+")")
        return loader.parseAsync(await response.arrayBuffer(),url.slice(0,url.lastIndexOf("/")+1))
    }
    function pump(){
        while(!disposed && queue.length && pending.size < (stream?.parallel ?? 4)){
            const tile=queue.shift()
            if(!tile.busy)request(tile,tile.wanted)
        }
    }
    function request(tile, level) {
        tile.wanted = level
        if (level < 0) {
            if (tile.root) drop(tile)
            tile.level = -1
            return
        }
        if (tile.level === level || tile.busy || tile.failed === level) return
        tile.busy = true
        const task = readTile(prefix + tile.files[level])
            .then((g) => {
                if (disposed || tile.wanted !== level) {
                    release(g.scene)
                    return
                }
                drop(tile)
                g.scene.traverse((mesh) => {
                    if (mesh.isMesh)
                        mesh.userData.ids?.forEach((id, index) => {
                            loaded.set(id, { mesh, index })
                            tile.ids.push(id)
                        })
                })
                prepare(g.scene)
                g.scene.traverse((m) => {
                    if (m.isMesh) {
                        m.castShadow = options.shadows !== false && m.userData.cast !== false
                        m.receiveShadow = options.shadows !== false && m.userData.receive !== false
                    }
                })
                world.root.add(g.scene)
                tile.root = g.scene
                tile.level = level
            })
            .catch((e) => {
                tile.failed = level
                ;(options.onStreamError ?? console.error)(e)
            })
            .finally(() => {
                tile.busy = false
                pending.delete(task)
                if (!disposed && tile.wanted !== level && tile.wanted>=0 && !queue.includes(tile)) queue.push(tile)
                pump()
            })
        pending.add(task)
    }
    const update = world.update.bind(world),
        dispose = world.dispose.bind(world)
    let last
${adaptive ? `    world.update = (camera, time = performance.now() / 1000) => {
        if (disposed) return
        if (adaptive) sample(time - last)
` : `    world.update = (camera, time = performance.now() / 1000) => {
        if (disposed) return
`}        const dt = Math.max(0, Math.min(0.1, time - (last ?? time)))
        last = time
        const p = world.root.worldToLocal(camera.getWorldPosition(localCamera))
        if(rain){rain.position.copy(p);rain.material.uniforms.t.value=time}
        for(const points of effects)points.material.uniforms.t.value=time
        wind.value = time * (at?.wind ?? 0)
        for (const m of fog) {
            m.position.x = p.x
            m.position.z = p.z
            m.material.uniforms.t.value = time * 0.12
        }
        if (wet) {
            const z = zoneAt(p.toArray())
            wet.gain.setTargetAtTime(z?.reverb ?? 0, listener.context.currentTime, 0.12)
            for (const { s, z: src } of sources) s.setVolume(src.volume * (z?.volume ?? 1))
        }
        for (const s of states.values()) {
            if (s.broken || s.kind === "fixed" || s.joint === "fixed") continue
            s.t = T.MathUtils.clamp(s.t + (s.on ? dt : -dt) * 2, 0, 1)
            const d = s.t * s.travel,
                hinge = s.joint === "hinge" || s.kind === "door"
            const transform = new T.Matrix4()
            if (s.kind === "movable" && s.mass > 0 && s.joint !== "hinge") {
                s.velocity.y -= 9.81 * dt
                s.offset.addScaledVector(s.velocity, dt)
                if (s.joint === "slider") {
                    s.offset.projectOnVector(s.axis).clampLength(0, Math.abs(s.travel))
                    s.velocity.projectOnVector(s.axis)
                } else if (s.box && s.offset.y + s.box.min[1] < 0) {
                    s.offset.y = -s.box.min[1]
                    s.velocity.y = Math.abs(s.velocity.y) * s.bounce
                    s.velocity.x *= Math.exp(-s.friction * dt * 9)
                    s.velocity.z *= Math.exp(-s.friction * dt * 9)
                }
                transform.makeTranslation(s.offset)
            } else if (hinge) {
                const a = vec(s.pivot)
                transform
                    .makeTranslation(a)
                    .multiply(new T.Matrix4().makeRotationAxis(s.axis, d))
                    .multiply(new T.Matrix4().makeTranslation(a.negate()))
            } else if (s.kind !== "switch") transform.makeTranslation(s.axis.clone().multiplyScalar(d))
            transform.clone().multiply(s.initial).decompose(s.obj.position, s.obj.quaternion, s.obj.scale)
            s.obj.updateMatrix()
            for (const { c, center, yaw, points, rotation } of s.shapes) {
                c.c = center.clone().applyMatrix4(transform).toArray()
                if (points) c.points = points.map((v) => v.clone().applyMatrix4(transform).toArray())
                if (hinge) {
                    c.yaw = yaw + d * s.axis.y
                    if (c.q || Math.abs(s.axis.y) < 0.99999)
                        c.q = new T.Quaternion().setFromRotationMatrix(transform).multiply(rotation).toArray()
                }
            }
        }
        for (const f of debris) {
            f.time += dt
            f.v.y -= dt * 9.81
            f.m.position.addScaledVector(f.v, dt)
            if (f.m.position.y < f.half) {
                f.m.position.y = f.half
                f.v.multiplyScalar(0.45)
                f.v.y = Math.abs(f.v.y)
            }
        }
        while (debris.length && debris[0].time > 8) release(debris.shift().m)
        // Tile visibility depends on the camera position, not its rotation.
        if(!ordered.length || plannedCamera.equals(p))return update(camera,time)
        plannedCamera.copy(p)
        streamingStats.plans++
        queue.length=0
${adaptive ? `        streamingStats.plannedBytes=streamingStats.plannedTriangles=streamingStats.plannedDraws=streamingStats.skipped=0
` : `        streamingStats.plannedBytes=streamingStats.skipped=0
`}        const budget=(stream?.budgetMB ?? Infinity)*1048576
        for(const item of ordered){
            item.d=p.distanceTo(item.center)
            item.range=item.d-item.tile.r
        }
        // Only a finite budget or a constrained request queue needs near-first sorting.
        if(stream.budgetMB)ordered.sort((a,b)=>a.range-b.range||a.index-b.index)
        for(const item of ordered){
            const {tile,d}=item
            let hidden=item.range>stream.radius || (stream.occlusion && d>tile.r*2 && occluded(item))
            let level=Math.min(tile.files.length-1,d>stream.far?2:d>stream.near?1:0)
            if(!hidden && tile.bytes){
${adaptive ? `                while(level<tile.files.length && (
                    streamingStats.plannedBytes+tile.bytes[level]>budget ||
                    (adaptive && (streamingStats.plannedTriangles+(tile.triangles?.[level] ?? 0)>streamingStats.maxTriangles ||
                        streamingStats.plannedDraws+(tile.draws?.[level] ?? 0)>streamingStats.maxDraws))
                )) level++
                if(level===tile.files.length){hidden=true;streamingStats.skipped++}
                else {
                    streamingStats.plannedBytes+=tile.bytes[level]
                    streamingStats.plannedTriangles+=tile.triangles?.[level] ?? 0
                    streamingStats.plannedDraws+=tile.draws?.[level] ?? 0
                }
` : `                while(level<tile.files.length && streamingStats.plannedBytes+tile.bytes[level]>budget)level++
                if(level===tile.files.length){hidden=true;streamingStats.skipped++}
                else streamingStats.plannedBytes+=tile.bytes[level]
`}            }
            if(hidden)request(tile,-1)
            else{
                tile.wanted=level
                if(tile.level!==level && !tile.busy && tile.failed!==level){priority.set(tile,item.range);queue.push(tile)}
            }
        }
        if(!stream.budgetMB && queue.length>1)queue.sort((a,b)=>priority.get(a)-priority.get(b))
        pump()
        return update(camera, time)
    }
    world.studio = {
        toggle,
        damage,
        impulse,
        states,
        zoneAt,
        startAudio,
        tiles,
        streamingStats,
        invalidateStreaming:()=>plannedCamera.set(NaN,NaN,NaN),
        ready: async () => {
            while (pending.size) await Promise.all([...pending])
        },
    }
    world.dispose = () => {
        disposed = true
        if(rain){rain.removeFromParent();rain.geometry.dispose();rain.material.dispose()}
        for(const points of effects){points.removeFromParent();points.geometry.dispose();points.material.dispose()}
        loaded.clear()
        for (const { s } of sources) {
            if (s.isPlaying) s.stop()
            s.disconnect()
            s.removeFromParent()
        }
        if (ownsListener) listener.removeFromParent()
        wet?.disconnect()
        convolver?.disconnect()
        dispose()
    }
    return world
}
`
