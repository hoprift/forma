import { session, hosted, preferences, link, gameConnection } from "./hoprift-session.js"
import { nearbyBoxes } from "./kern.js"
import { createLineup } from "./lineup.js"
import { createTrain, getTrain } from "./train.js"
import { initBindings, actionFor, down, keyLabel, closeBindings } from "./bindings.js"
import * as T from "three"
import { createActor, createHand, createDecoy, pose, gripHand, gripPose, createScraps } from "./actors.js"

import { loadRoom, starSpawns } from "./room.js"
import { createObjects } from "./objects.js"
import { createAudio } from "./audio.js"
const $ = (id) => document.getElementById(id)
const roles = {
    teddy: ["Teddy", "Wurfschutz"],
    robot: ["Roboter", "Fernaktivierung"],
    monkey: ["Affe", "Klettern"],
    car: ["Flitzer", "Turbo"],
    dino: ["Dino", "Festbeißen"],
    soldier: ["Soldat", "Fallschirm"],
    bunny: ["Hase", "Supersprung"],
    clown: ["Clown", "Ablenkung"],
    kid: ["Das Kind", "Sprint"],
}
const canvas = $("view"),
    scene = new T.Scene(),
    camera = new T.PerspectiveCamera(61, 1, 0.022, 40),
    renderer = new T.WebGLRenderer({ canvas, antialias: true })
const V = T.Vector3,
    clamp = T.MathUtils.clamp
renderer.setPixelRatio(Math.min(1.5, devicePixelRatio))
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
function resize() {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(innerWidth, innerHeight, false)
}
resize()
window.addEventListener("resize", resize)
scene.background = new T.Color(0x191737)
scene.add(camera, new T.HemisphereLight(0xffebeb, 0xb7beff, 1.35))
function light(color, power, max, x, y, z) {
    const l = new T.PointLight(color, power, max)
    l.position.set(x, y, z)
    scene.add(l)
    return l
}
light(0xffa344, 14, 9, -4.95, 1.58, -1.45)
light(0x82bbff, 18, 10, 7.25, 2.95, 0)
const fill = light(0xffdbab, 0.62, 2, 1.45, 0.63, 1.1)
const key = new T.DirectionalLight(0xfff0d7, 1.32)
key.position.set(4, 8, 3)
key.castShadow = true
key.shadow.mapSize.set(2048, 2048)
Object.assign(key.shadow.camera, { top: 11, bottom: -11, left: -11, right: 11, near: 0.1, far: 23 })
key.shadow.normalBias = 0.006
key.shadow.bias = -0.00015
scene.add(key)
const hands = [-1, 1].map((side) => {
    const h = createHand(side)
    camera.add(h)
    h.visible = false
    return h
})
const updateTrain = createTrain(scene)
const objects = createObjects(scene),
    actors = new Map()
// Interpolate server samples instead of chasing each 20 Hz packet with a new burst of speed.
let previous = new Map(),
    sampleAt = 0,
    interval = 0.05
let mode = "queue",
    selected = 0,
    kind = "teddy",
    model,
    state,
    id,
    keys = {},
    yaw = 0,
    pitch = -0.23,
    muted = preferences.values.muted,
    mic = false,
    toastTimer
function choose(n) {
    selected = (n + 8) % 8
    kind = n === 8 ? "kid" : Object.keys(roles)[selected]
    const kid = kind === "kid"
    for (const k of ["kid", "toy"]) $(k).classList.toggle("selected", (k === "kid") === kid)
    $("prev").disabled = $("next").disabled = kid
    $("role").textContent = roles[kind][0]
    $("skill").textContent = "Q  ·  " + roles[kind][1]
    $("intro").textContent = kid
        ? "Fang die lebendigen Spielzeuge. Sperr sie ein oder reiß sie auseinander, bevor der Zug abfährt."
        : "Lade den Zug mit drei Batterien. Wenn das Kind kommt, stell dich tot!"
    if (model) scene.remove(model)
    model = createActor(kind)
    scene.add(model)
    model.position.set(1, 0.012, 0.58)
    model.traverse((o) => {
        if (o.isMesh) o.castShadow = true
    })
    model.scale.multiplyScalar(kid ? 0.195 : kind === "car" ? 1.25 : 1)
}
initBindings()
choose(Object.keys(roles).indexOf(preferences.values.skin))
$("name").value = session.player?.name || session.values.get("toypanic.name") || ""
$("prev").onclick = () => choose((selected + 7) % 8)
$("next").onclick = () => choose((selected + 1) % 8)
$("kid").onclick = () => choose(8)
$("toy").onclick = () => choose(0)
const roomParam = !hosted && new URLSearchParams(location.search).get("room")
$("room").value = roomParam || ""
function selectMode(value) {
    mode = value
    if (mode !== "solo" && kind === "kid") choose(0)
    for (const k of ["party", "solo", "queue"]) {
        $(k + "Mode").classList.toggle("selected", mode === k)
        $(k + "Mode").setAttribute("aria-pressed", String(mode === k))
    }
    $("soloRoles").hidden = mode !== "solo"
    $("codeField").hidden = $("room").disabled = mode !== "party"
    $("go").textContent =
        mode === "solo" ? "Solo starten  →" : mode === "party" ? ($("room").value ? "Party beitreten  →" : "Party erstellen  →") : "Spiel suchen  →"
    $("status").textContent =
        mode === "solo"
            ? "Nur du und Bots. Freie Rollenwahl."
            : mode === "party"
              ? "Code leer lassen für eine neue Party. Privat ab 4 Spielern."
              : "Ab 4 Spielern. Das Kind wird zufällig ausgelost."
}
let openSocial
const social = () => (openSocial ? openSocial() : toast("Hoprift verbindet …"))
for (const k of ["party", "solo", "queue"]) $(k + "Mode").onclick = () => (hosted && k === "party" ? social() : selectMode(k))
$("room").oninput = () => selectMode("party")
selectMode(roomParam ? "party" : "queue")
await loadRoom(scene).catch((e) => {
    $("status").textContent = "Zimmer konnte nicht geladen werden."
    throw e
})
const boxes = (await (await fetch("/room-data.json")).json()).map((b) =>
    new T.Box3(new V(b.x - b.w / 2, b.y, b.z - b.d / 2), new V(b.x + b.w / 2, b.y + b.h, b.z + b.d / 2)).expandByScalar(0.04)
)
$("go").disabled = false
function toast(s) {
    $("toast").hidden = false
    $("toast").textContent = s
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => ($("toast").hidden = true), 3300)
}
const { send, connect, close } = gameConnection()
const audio = createAudio(canvas, send)
const lineup = createLineup(scene, camera, roles, send, toast)
function clearRound() {
    session.screen("menu")
    if (id) {
        id = state = undefined
        keys = {}
        closeBindings()
        document.exitPointerLock()
        $("pause").hidden = true
        finishShot = lastGrip = watchId = closeUp = null
        closeViewActive = false
        broken.clear()
        for (const { mesh } of fragments) scene.remove(mesh)
        fragments.length = 0
        for (const g of actors.values()) scene.remove(g)
        actors.clear()
        if (!hosted) audio.voice(false)
        mic = false
        if (!hosted) $("mic").querySelector("span").textContent = "Mikrofon aus"
    }
    $("hud").hidden = true
}
function showLobby(msg) {
    clearRound()
    $("menu").hidden = true
    model.visible = false
    fill.visible = true
    if (!hosted && location.search !== "?room=" + msg.code) history.replaceState(null, "", "?room=" + msg.code)
    const skin = msg.players.find((p) => p.id === msg.id)?.kind
    if (skin && skin !== preferences.values.skin) preferences.set("skin", skin)
    lineup.show(msg)
    // Size changes during the hunt take effect when the original party returns.
    const expected = session.party.match?.size
    if (expected && msg.host === msg.id && expected !== msg.expected) send({ type: "resize", size: expected })
}
function lock() {
    canvas.requestPointerLock()?.catch(() => toast("Mit gedrückter mittlerer Maustaste umsehen."))
}
function leaveGame(failure) {
    close()
    clearRound()
    lineup.clear()
    session.party.close(!!failure)
    $("go").disabled = false
    $("menu").hidden = false
    fill.visible = true
    choose(Object.keys(roles).indexOf(preferences.values.skin))
    $("room").value = ""
    history.replaceState(null, "", location.pathname)
    selectMode("queue")
    if (failure) $("status").textContent = failure
}
$("join").onsubmit = (e) => {
    e.preventDefault()
    const name = session.player?.name || $("name").value.trim()
    if (!hosted) session.values.set("toypanic.name", name)
    if (kind !== "kid" && kind !== preferences.values.skin) preferences.set("skin", kind)
    join({ type: "join", mode, name, kind, room: $("room").value })
}
function join(request) {
    $("go").disabled = true
    audio.start()
    connect(
        request,
        (msg) => {
            if (msg.type === "signal") return audio.signal(msg)
            if (msg.type === "lobby") return showLobby(msg)
            if (msg.type === "joined") {
                session.screen("start")
                mode = request.mode
                lineup.clear()
                kind = msg.kind || request.kind
                yaw = kind === "kid" ? Math.PI : 0
                pitch = kind === "kid" ? -0.43 : -0.23
                $("room").value = msg.code
                if (msg.kind && !msg.solo) toast(kind === "kid" ? "Du bist das Kind!" : "Du spielst als " + roles[kind][0] + "!")
                id = msg.id
                $("menu").hidden = true
                $("hud").hidden = false
                model.visible = fill.visible = false
                if (msg.solo) history.replaceState(null, "", location.pathname)
                lock()
                return
            }
            const now = performance.now() / 1000
            previous = state && now - sampleAt < 0.2 ? new Map([...state.players, ...state.decoys].map((a) => [a.id, a])) : new Map()
            interval = clamp(msg.elapsed - state?.elapsed || 0.05, 0.025, 0.1)
            sampleAt = now
            if (msg.phase === "end" && state?.phase !== "end") session.screen("menu")
            if (msg.phase === "prep" && state?.phase === "end") session.screen("restart")
            state = msg
            state.train = getTrain(state.elapsed)
            const p = state.players.find((p) => p.id === id)
            if (p) {
                audio.update(state, id, actors.get(state.players[0].id)?.userData.steps)
                hud(p)
            }
        },
        leaveGame
    )
}
function pause(on) {
    if (!state?.winner) session.screen(on ? "pause" : "start")
    closeBindings()
    $("pause").hidden = !on
    keys = {}
    input()
    if (on) document.exitPointerLock()
    else lock()
}
$("resume").onclick = () => pause(false)
$("exit").onclick = () => leaveGame()
$("leaveParty").onclick = () => leaveGame()
$("mic").onclick = async () => {
    if (hosted) {
        if ($("pause").hidden) pause(true)
        return social()
    }
    mic = await audio.voice(!mic)
    ;($("mic").querySelector("span") || $("mic")).textContent = mic ? "Mikrofon an" : "Mikrofon aus"
    toast(mic ? "Sprachchat aktiv" : "Mikrofon aus oder nicht verfügbar")
}
$("sound").onclick = () => {
    audio.mute((muted = !muted))
    preferences.set("muted", muted)
    ;($("sound").querySelector("span") || $("sound")).textContent = muted ? "Ton aus" : "Ton an"
}

let ignoreUnlockUntil = 0
document.addEventListener("pointerlockchange", () => {
    // Chromium reserves Escape while locked. Focus changes and Tab must not open the menu.
    if (id && !document.pointerLockElement && document.hasFocus() && !document.hidden && performance.now() > ignoreUnlockUntil) pause(true)
})
window.onblur = () => {
    ignoreUnlockUntil = performance.now() + 250
    keys = {}
    input()
}
function press(code, e) {
    if (!id) return
    const action = actionFor(code)
    if (code === "Tab" && $("pause").hidden) {
        e.preventDefault()
        ignoreUnlockUntil = performance.now() + 180
    }
    if (e.repeat) return
    if (code === "Escape") {
        e.preventDefault()
        if (!$("bindings").hidden) closeBindings()
        else pause($("pause").hidden)
        return
    }
    if (!action || !$("pause").hidden) return
    e.preventDefault()
    if (action === "mic") return $("mic").click()
    if (finishShot) return
    if (watchId && (action === "next" || action === "prev")) {
        const me = state.players.find((a) => a.id === id)
        chooseView(me, action === "next" ? 1 : -1)
        hud(me)
        return
    }
    keys[code] = true
    input()
}
window.onkeydown = (e) => press(e.code, e)
window.onkeyup = (e) => {
    delete keys[e.code]
    input()
}
window.onmousemove = (e) => {
    if (!id || !$("pause").hidden || (!document.pointerLockElement && !(e.buttons & 4))) return
    yaw -= e.movementX * 0.0024
    pitch = clamp(pitch - e.movementY * 0.0024, -1.46, kind === "kid" ? 1.32 : 0.55)
}
canvas.oncontextmenu = (e) => e.preventDefault()
window.onmousedown = (e) => {
    if (!id || !$("pause").hidden) return
    if (!document.pointerLockElement && e.button === 0) lock()
    press("Mouse" + e.button, e)
}
window.onmouseup = (e) => {
    delete keys["Mouse" + e.button]
    input()
}
function input() {
    if (!id) return
    const dx = +down(keys, "right") - down(keys, "left"),
        dz = +down(keys, "back") - down(keys, "forward"),
        c = Math.cos(yaw),
        s = Math.sin(yaw)
    send({
        type: "input",
        x: dx * c + dz * s,
        z: dz * c - dx * s,
        yaw,
        pitch,
        jump: down(keys, "jump"),
        sprint: down(keys, "sprint"),
        slide: down(keys, "slide"),
        dead: down(keys, "dead"),
        grab: down(keys, "grab"),
        throw: down(keys, "throw"),
        shake: down(keys, "shake"),
        tear: down(keys, "tear"),
        use: down(keys, "use"),
        skill: down(keys, "skill"),
    })
}
setInterval(input, 40)
const marks = Array.from({ length: 2 }, () => {
    let m = document.createElement("span")
    m.className = "tag"
    $("markers").append(m)
    return m
})
function hud(p) {
    const kid = p.kind === "kid",
        n = Math.ceil(state.remaining),
        prep = state.phase === "prep",
        panic = state.phase === "panic"
    const view = chooseView(p)
    const watching = observing(p) && !finishShot
    $("spectate").hidden = !watching || !!state.winner
    $("watchName").textContent = watching ? (view.bot ? roles[view.kind][0] + " · " + view.name : view.name) : ""
    $("bottom").hidden = watching || !!p.heldBy
    const captive = state.players.filter((a) => a.caged).length
    $("timer").textContent = Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0")
    $("mission").textContent = state.winner
        ? "Runde vorbei"
        : prep
          ? kid
              ? "Gleich geht’s los"
              : "Versteck dich!"
          : kid
            ? "Fang die Spielzeuge"
            : panic
              ? "Bleib am Zug!"
              : p.holding?.startsWith("bat")
                ? "Zum Zug!"
                : "Sammle Batterien"
    if (watching && !state.winner) $("mission").textContent = p.caged ? "In der Kiste" : "Ausgeschieden"
    $("dot").hidden = !kid || !!p.holding
    $("power").textContent = state.delivered + "/3"
    $("caught").textContent = captive + state.players.filter((a) => a.torn).length + "/8"
    $("timer").classList.toggle("urgent", n <= 10)
    $("notice").textContent = state.winner
        ? ((state.winner === "kid") === kid ? "Gewonnen!" : "Verloren!") + (mode === "solo" ? " Neue Runde in " : " Lobby in ") + n + " s"
        : p.torn > 0
          ? ""
          : p.tear > 0
            ? "Zerreißen · " + Math.round(p.tear * 100) + " %"
            : p.caged
              ? ""
              : p.heldBy
                ? ""
                : state.message || (p.dead ? "Totgestellt" : "")
    if (p.heldBy) $("mission").textContent = "Gefangen!"
    if (finishShot) {
        $("mission").textContent = "Zerrissen!"
        $("notice").textContent = ""
        $("bottom").hidden = true
    }
    $("ability").textContent = roles[kind][1] + (p.cooldown ? "  " + Math.ceil(p.cooldown) + " s" : "")
    const near = (x, z, r) => Math.hypot(p.x - x, p.z - z) < r
    let hint = kid ? (prep ? "" : "grab Greifen") : "dead Totstellen"
    if (p.sprinting && !kid) hint = "slide Rutschen"
    if (p.holding) hint = kid && near(-4, -3, 1.65) ? "use Einsperren" : "throw Werfen"
    if (!kid && captive && near(-4, -3, 1.28)) hint = "use Befreien"
    else if (!kid && !p.holding && state.batteries.some((b) => !b.delivered && !b.heldBy && near(b.x, b.z, 0.85))) hint = "use Aufheben"
    if (p.torn || p.caged || p.heldBy || p.dead || state.winner) hint = ""
    const [key, label] = hint.split(" ")
    const html = key ? "<kbd>" + keyLabel(key) + "</kbd>" + label + (kid && p.holding ? " <kbd>" + keyLabel("tear") + "</kbd>Zerreißen" : "") : ""
    if ($("action").dataset.hint !== html) {
        $("action").dataset.hint = html
        $("action").innerHTML = html
    }
    $("online").textContent =
        "Raum " +
        $("room").value.toUpperCase() +
        " · " +
        state.players.filter((a) => !a.bot).length +
        " online · " +
        (link.stats().samples ? Math.round(link.stats().rtt) + " ms · " : "") +
        state.players
            .filter((a) => !a.bot)
            .map((a) => a.name)
            .join(", ")
    $("pause").dataset.role = kid ? "kid" : "toy"
}
function markers(p) {
    const goals = []
    if (!p.caged && !p.heldBy && !p.torn) {
        if (p.kind === "kid") {
            if (p.holding) goals.push([-4, -3, "Kiste"])
        } else {
            if (p.holding?.startsWith("bat") || state.phase === "panic") goals.push([4, -3, "Zug"])
            else {
                const closest = state.batteries
                    .filter((b) => !b.delivered && !b.heldBy)
                    .sort((a, b) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(p.x - b.x, p.z - b.z))[0]
                if (closest) goals.push([closest.x, closest.z, "⚡", closest.y])
            }
            if (state.players.some((a) => a.caged)) goals.push([-4, -3, "Hilfe!"])
        }
    }
    marks.forEach((m, i) => {
        m.hidden = !goals[i]
        if (m.hidden) return
        let [x, z, title] = goals[i],
            d = Math.hypot(x - p.x, z - p.z),
            v = new V(x, title === "⚡" ? goals[i][3] + 0.64 : 1.26, z).project(camera)
        let a = v.x,
            b = v.y
        if (v.z > 1) {
            a = a > 0 ? -2 : 2
            b = 0
        }
        m.style.left = clamp(50 + a * 50, 6, 94) + "%"
        m.style.top = clamp(50 - b * 50, 15, 84) + "%"
        m.hidden = d < 0.85
        m.textContent = (a < -0.95 ? "◀ " : "") + (title === "⚡" && Math.abs(a) < 0.95 ? "" : title + " ") + d.toFixed(1) + " m" + (a > 0.95 ? " ▶" : "")
    })
}
const ray = new T.Ray(),
    hit = new V(),
    aim = new V(),
    dest = new V()

// View-space rig. Both hands and the toy share the same transform even while turning.
const foreground = new T.Scene(),
    eye = new T.PerspectiveCamera(70, 1, 0.012, 3)
const keyGrip = new T.DirectionalLight(0xffe6be, 1.8)
keyGrip.position.set(1, 3, 2)
foreground.add(new T.HemisphereLight(0xfff0df, 0xb3b4ff, 1.7), keyGrip)
const grasp = new T.Group()
foreground.add(grasp, ...hands)
let displayToy,
    gripAmount = 0,
    releaseAge = 1,
    releasePull = 0,
    tension = 0
const restWrist = new T.Quaternion(),
    wristAngles = new T.Euler(),
    wristTarget = new V()
function viewHands(p, t, dt) {
    const item = p.holding && [...state.players, ...state.decoys].find((a) => a.id === p.holding)
    if (item && displayToy?.name !== item.kind) {
        if (displayToy) grasp.remove(displayToy)
        displayToy = createActor(item.kind)
        grasp.add(displayToy)
    }
    const walk = Math.min(1, (actors.get(p.id)?.userData.velocity || 0) / 2.4)
    if (item) {
        releaseAge = 0
        releasePull = tension
    } else releaseAge += dt
    const ripped = !item && releasePull > 0.88
    const pull = item ? tension : releasePull
    const g = (gripAmount = T.MathUtils.damp(gripAmount, item ? 1 : 0, item ? 21 : ripped ? 6 : 14, dt))
    const shape = gripPose(displayToy?.name || "teddy", pull)
    const base = displayToy?.name === "car" ? -0.115 : -0.16
    const shake = p.shake ? Math.sin(23 * t) : 0
    const brace = Math.sin(Math.PI * pull)
    const spread = ripped ? 0.125 * (1 - Math.exp(-releaseAge * 27)) : 0
    // One rigid carry frame for the toy, both palms and their curled fingers.
    grasp.position.set(
        0.03 * (1 - pull) + 0.036 * shake,
        -0.048 - 0.19 * (1 - g) - 0.012 * brace + 0.009 * shake,
        -0.438 - 0.055 * (1 - g) - 0.024 * brace - 0.044 * pull
    )
    grasp.rotation.set(0.035, -0.08 * (1 - pull), -0.1 * (1 - pull) + 0.11 * shake)
    if (displayToy) {
        displayToy.visible = !!item
        displayToy.position.set(0, base, 0)
        if (item) pose(displayToy, { time: t, dt, held: true, tear: pull, shake: p.shake })
    }
    hands.forEach((h, i) => {
        const side = i ? 1 : -1
        h.visible = true
        const reach = item ? T.MathUtils.smoothstep(g, 0, 0.62) : g
        const sideOffset = shape.width + spread
        wristTarget
            .set(side * sideOffset, base + shape.height, shape.depth)
            .applyQuaternion(grasp.quaternion)
            .add(grasp.position)
        h.position.set(
            side * (0.21 + spread),
            -0.17 + 0.004 * Math.sin(t * 2 + i),
            -0.255 + side * 0.014 * walk * Math.cos((actors.get(p.id)?.userData.steps || 0) * Math.PI)
        )
        h.position.lerp(wristTarget, reach)
        restWrist.setFromEuler(wristAngles.set(0.05, side * 0.21, 0))
        h.quaternion.copy(restWrist).slerp(grasp.quaternion, reach)
        gripHand(h, T.MathUtils.smoothstep(g, 0.12, 0.87), displayToy?.name || "teddy", pull)
    })
    eye.aspect = camera.aspect
    eye.updateProjectionMatrix()
    renderer.autoClear = false
    renderer.clearDepth()
    renderer.render(foreground, eye)
    renderer.autoClear = true
}
let finishShot = null,
    lastGrip = null
const fragments = [],
    broken = new Set()
function tearApart(a) {
    const group = createScraps(a.kind, true)
    const local = a.id === id
    if (local) {
        // Stay with the captured toy for one beat before selecting a teammate.
        finishShot = {
            age: 0,
            focus: new V(a.x, a.y + 0.15, a.z),
            origin: camera.position.clone(),
            pieces: [],
            grip: lastGrip,
            kind: a.kind,
            startFov: camera.fov,
            forward: camera.getWorldDirection(new V()),
        }
        $("spectate").hidden = true
        $("bottom").hidden = true
    }
    group.position.set(a.x, a.y, a.z)
    group.rotation.y = a.yaw + Math.PI
    if (local && lastGrip) {
        group.rotation.y = lastGrip.yaw + Math.PI
        group.position.set(0, 0.7, 0.596).applyAxisAngle(up, lastGrip.yaw).add(lastGrip.position)
        finishShot.focus.copy(group.position)
        finishShot.focus.y += 0.15
    }
    scene.add(group)
    group.updateMatrixWorld()
    for (const child of [...group.children]) {
        const side = Math.sign(child.position.x)
        scene.attach(child)
        const detail = child.name.startsWith("detail")
        const v = child.position.clone().sub(group.position)
        v.y -= 0.13
        const partIndex = fragments.length
        const phi = partIndex * 2.39996
        if (detail) {
            v.set(Math.cos(phi), Math.sin(phi * 2.1) * 0.86, Math.sin(phi))
                .normalize()
                .multiplyScalar(1.6 + Math.random() * 1.7)
            v.y = 0.45 + v.y * 0.54
        } else {
            v.normalize().multiplyScalar(1.12)
            v.y = Math.min(0.04, v.y * 0.24)
            if (side) v.addScaledVector(new V(side, 0, 0).applyAxisAngle(up, group.rotation.y), 0.56)
        }
        // Keep the most recognisable pieces in the shot.
        if (child.name === "head") {
            v.x *= 0.4
            v.z *= 0.4
            v.y = 0.035
        }
        if (local) {
            finishShot.pieces.push(child)

            if (detail) child.scale.multiplyScalar(1.45)
        }
        fragments.push({
            mesh: child,
            v,
            detail,
            local,
            original: child.scale.clone(),
            life: detail ? 1.95 : 2.6,
            spin: child.name === "head" ? 1.5 : (Math.random() - 0.5) * (detail ? 25 : 10),
        })
    }
    scene.remove(group)
}
function updateParts(frameDt) {
    for (let i = fragments.length - 1; i >= 0; i--) {
        const part = fragments[i],
            { mesh, v } = part
        const dt = frameDt * (part.local && finishShot ? (finishShot.age < 0.15 ? 0.22 : finishShot.age < 1.1 ? 0.42 : 0.8) : 1)
        part.life -= dt
        if (part.detail) v.multiplyScalar(Math.exp(-dt * 1.65))
        if (part.life <= 0) {
            scene.remove(mesh)
            fragments.splice(i, 1)
            continue
        }
        const prev = mesh.position.y
        v.y -= 9 * dt
        mesh.position.addScaledVector(v, dt)
        let floor = part.detail ? 0.012 : 0.045
        for (const b of boxes)
            if (prev >= b.max.y && mesh.position.x > b.min.x && mesh.position.x < b.max.x && mesh.position.z > b.min.z && mesh.position.z < b.max.z)
                floor = Math.max(floor, b.max.y)
        if (mesh.position.y < floor) {
            mesh.position.y = floor
            v.multiplyScalar(0.63)
            v.y *= -0.5
            part.spin *= 0.6
        }
        mesh.rotateX(part.spin * dt)
        mesh.rotateZ(part.spin * 0.6 * dt)
        if (part.life < 0.48) mesh.scale.copy(part.original).multiplyScalar(part.life / 0.48)
    }
}
function createSecrets() {
    const outline = new T.Shape()
    for (let i = 0; i < 10; i++) {
        const theta = (i * Math.PI) / 5,
            r = i % 2 ? 0.066 : 0.136
        outline[i ? "lineTo" : "moveTo"](Math.sin(theta) * r, Math.cos(theta) * r)
    }
    outline.closePath()
    const geometry = new T.ExtrudeGeometry(outline, { depth: 0.028, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 2 })
    const gold = new T.MeshStandardMaterial({ color: 0xffbd34, emissive: 0x9c4600, roughness: 0.43 })
    const spots = starSpawns.map(([x, y, z]) => {
        const star = new T.Mesh(geometry, gold)
        star.position.set(x, y + 0.22, z)
        scene.add(star)
        return { star, y, taken: false }
    })
    let round
    return (p, time) => {
        if (round !== state.phase && state.phase === "prep") for (const s of spots) s.taken = false
        round = state.phase
        for (const s of spots) {
            const { star, y } = s
            star.visible = !s.taken
            if (!star.visible) continue
            star.rotation.y = time * 2
            star.position.y = y + 0.22 + 0.033 * Math.sin(time * 3)
            if (p.kind === "kid" || p.torn || p.caged || p.heldBy || Math.abs(p.y - y) > 0.4 || Math.hypot(star.position.x - p.x, star.position.z - p.z) > 0.41)
                continue
            s.taken = true
            const count = spots.filter((s) => s.taken).length
            toast(count === spots.length ? "★ Alle fünf Geheimnisse gefunden!" : "★ Versteck entdeckt · " + count + " / " + spots.length)
        }
    }
}
const secrets = createSecrets()

// The hand-held view is an exterior two-shot. Pick the clearest side of the
// child and keep it until a wall blocks that line of sight.
let closeViewActive = false,
    shotSide = 1,
    closeUp = null
const center = new V(),
    offset = new V(),
    candidate = new V(),
    best = new V(),
    up = new V(0, 1, 0)
function boom(origin, dir, length) {
    ray.set(origin, dir)
    for (const box of nearbyBoxes(boxes, origin.x, origin.y, origin.z, length)) {
        if (box.containsPoint(origin)) continue
        if (ray.intersectBox(box, hit)) length = Math.min(length, Math.max(0, hit.distanceTo(origin) - 0.045))
    }
    for (const [axis, lo, hi] of [
        ["x", -8.86, 8.86],
        ["z", -7.86, 7.86],
        ["y", 0.07, 4.68],
    ]) {
        if (Math.abs(dir[axis]) < 1e-5) continue
        length = Math.min(length, Math.max(0, ((dir[axis] > 0 ? hi : lo) - origin[axis]) / dir[axis]))
    }
    return length
}
function captureView(holder, toy, dt) {
    const h = actors.get(holder.id).position
    const facing = Math.atan2(h.x - toy.x, h.z - toy.z)
    const pull = tension
    lastGrip = { position: h.clone(), yaw: actors.get(holder.id).rotation.y }
    center.copy(h).lerp(toy, 0.65 + 0.29 * pull)
    center.y = h.y + 1.11 - 0.21 * pull
    let score = -Infinity,
        next = shotSide
    for (const angle of [1.01, -1.01, 1.35, -1.35, 0.55, -0.55, 0, 1.75, -1.75]) {
        const side = Math.sign(angle) || shotSide
        offset
            .set(0, 0.32 + 0.3 * pull, -1)
            .applyAxisAngle(up, facing + angle)
            .normalize()
        if (closeViewActive && side !== shotSide) continue
        const d = boom(center, offset, 1.93 - 0.8 * pull)
        candidate.copy(center).addScaledVector(offset, Math.max(d, 1.26 - 0.25 * pull))
        const value = d - (side === shotSide ? 0 : 0.19) - Math.abs(Math.abs(angle) - 1.01) * 0.24
        if (value > score) {
            best.copy(candidate)
            score = value
            next = side
        }
    }
    if (!closeViewActive) {
        shotSide = next
        camera.position.copy(best)
    } else {
        // Do not jump from one shoulder to the other at a wall.
        camera.position.lerp(best, 1 - Math.exp(-dt * 12))
    }
    closeViewActive = true
    camera.lookAt(center)
}
let watchId,
    watchYaw = 0,
    watchPitch = -0.24
function observing(p) {
    return !!(p?.caged || p?.eliminated || p?.torn)
}
function chooseView(p, delta = 0) {
    if (!observing(p)) {
        watchId = null
        return p
    }
    const team = state.players.filter((a) => a.kind !== "kid" && a.id !== p.id && !observing(a))
    if (!team.length) {
        watchId = null
        return state.players[0]
    }
    const current = team.findIndex((a) => a.id === watchId)
    const target = team[((current < 0 ? 0 : current) + delta + team.length) % team.length]
    if (watchId !== target.id) {
        watchYaw = target.yaw
        watchPitch = -0.24
    }
    watchId = target.id
    return target
}
const followRig = { id: null, reach: 1.04, hidden: false }
function follow(p, pos, t, dt) {
    if (finishShot) {
        const shot = finishShot
        shot.age += dt
        if (shot.age > 1.75 || state.phase === "prep") {
            lastGrip = null
            finishShot = null
            hud(state.players.find((a) => a.id === id))
        } else {
            const child = actors.get(state.players[0].id)
            if (shot.grip) {
                child.position.copy(shot.grip.position)
                child.rotation.y = shot.grip.yaw
                pose(child, { time: t, dt: 0, grab: true, holdingKind: shot.kind, tear: 1, pullApart: 1 - Math.exp(-shot.age * 8) })
            }
            closeUp = [child, ...shot.pieces]
            const u = shot.age / 1.75
            // Continue from the exact last grip camera. No upward kick or new orbit.
            center.copy(shot.focus)
            center.y -= 0.53 * u * u
            camera.position.copy(shot.origin).addScaledVector(shot.forward, -0.82 * u)
            offset.copy(shot.origin).addScaledVector(shot.forward, shot.origin.distanceTo(shot.focus))
            camera.lookAt(offset.lerp(center, T.MathUtils.smoothstep(u, 0, 0.5)))
            camera.fov = shot.startFov + u * 10
            camera.updateProjectionMatrix()
            return
        }
    }
    const watching = p.id !== id,
        kid = p.kind === "kid"
    const holder = p.heldBy && state.players.find((a) => a.id === p.heldBy && a.kind === "kid")
    closeUp = null
    if (holder) {
        closeUp = [actors.get(holder.id), actors.get(p.id)]
        captureView(holder, pos, dt)
        return
    }
    closeViewActive = false
    if (watching) {
        const diff = p.yaw - watchYaw
        watchYaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-dt * 5))
    }
    camera.rotation.set(watching ? watchPitch : pitch, watching ? watchYaw : yaw, 0, "YXZ")
    camera.position.copy(pos)
    if (kid && !watching) {
        camera.position.y += 1.58
        return
    }
    const length = kid ? 2.45 : 1.04
    // Keep the pivot, mouse heading and lens identical through the whole slide.
    // Lower the sightline only when a real low ceiling spans the camera path.
    camera.getWorldDirection(aim).negate()
    let pivot = kid ? 1.12 : 0.195
    if (!kid && aim.y > 0) {
        let ceiling = 1
        for (const box of boxes) {
            const dy = box.min.y - pos.y
            if (dy < 0.12 || dy > 0.83) continue
            const ex = pos.x + aim.x * length,
                ez = pos.z + aim.z * length
            const dx = Math.max(0, box.min.x - Math.max(ex, pos.x), Math.min(ex, pos.x) - box.max.x)
            const dz = Math.max(0, box.min.z - Math.max(ez, pos.z), Math.min(ez, pos.z) - box.max.z)
            const near = 1 - T.MathUtils.smoothstep(Math.hypot(dx, dz), 0.03, 0.55)
            if (near > 0) ceiling = Math.min(ceiling, T.MathUtils.lerp(1, dy - 0.04, near))
        }
        pivot = Math.min(pivot, Math.max(0.105, ceiling * 0.72))
        const rise = clamp((ceiling - pivot) / length, 0, 0.999)
        if (aim.y > rise) {
            aim.y = 0
            aim.normalize().multiplyScalar(Math.sqrt(1 - rise * rise))
            aim.y = rise
        }
    }
    center.copy(pos)
    center.y += pivot
    const limit = boom(center, aim, length)
    if (followRig.id !== p.id) {
        followRig.id = p.id
        followRig.reach = limit
        followRig.hidden = false
    }
    // Move in immediately to avoid walls, ease out after clearing them.
    const d = (followRig.reach = Math.min(limit, T.MathUtils.damp(followRig.reach, limit, 9, dt)))
    camera.position.copy(center).addScaledVector(aim, d)
    const threshold = kid ? 0.65 : 0.205
    followRig.hidden = d < threshold + (followRig.hidden ? 0.075 : 0)
    if (followRig.hidden) actors.get(p.id).visible = false
    camera.lookAt(offset.copy(camera.position).sub(aim))
}

let last = 0
function frame(ms) {
    const t = ms / 1000,
        dt = Math.min(0.1, t - last)
    last = t
    if (lineup.active) {
        lineup.draw(t, dt)
        updateTrain({ elapsed: t }, dt)
        objects({ phase: "prep", remaining: 10, players: [], batteries: [], delivered: 0 }, t)
    } else if (!state) {
        camera.position.set(1, 0.213, 1.055)
        camera.lookAt(innerWidth < 760 ? 1 : 1 - 0.108 * camera.aspect, innerWidth < 760 ? 0.03 : 0.153, 0.58)
        camera.fov = innerWidth < 760 ? 82 : 55
        camera.updateProjectionMatrix()
        model.rotation.y = -0.14 + 0.24 * Math.sin(t)
        pose(model, { time: t, dt, speed: 0.28 })
        updateTrain({ elapsed: t }, dt)
        objects({ phase: "prep", remaining: 10, players: [], batteries: [], delivered: 0 }, t)
    } else {
        const me = state.players.find((a) => a.id === id)
        const view = me && chooseView(me)
        const fov = kind === "kid" ? 78 : view?.heldBy && state.players[0].id === view.heldBy ? 49 : 67
        camera.fov = T.MathUtils.damp(camera.fov, fov, 12, dt)
        camera.updateProjectionMatrix()
        const holder = state.players[0]
        const item = holder.holding && [...state.players, ...state.decoys].find((a) => a.id === holder.holding)
        const targetPull = clamp(holder.tear || 0, 0, 1)
        tension = item ? T.MathUtils.damp(tension, targetPull, 28, dt) : 0
        const live = new Set()
        for (const a of [...state.players, ...state.decoys]) {
            const prop = a.id.startsWith("decoy") && !a.heldBy
            live.add(a.id)
            let g = actors.get(a.id)
            if (!g || g.userData.prop !== prop || g.userData.kind !== a.kind) {
                if (g) scene.remove(g)
                g = prop ? createDecoy(a.kind) : createActor(a.kind)
                Object.assign(g.userData, { prop, kind: a.kind })
                actors.set(a.id, g)
                scene.add(g)
                g.position.set(a.x, a.y, a.z)
                g.traverse((o) => {
                    if (o.isMesh) o.castShadow = true
                })
            }
            const before = previous.get(a.id)
            dest.set(a.x, a.y, a.z)
            if (
                before &&
                before.heldBy === a.heldBy &&
                before.caged === a.caged &&
                before.torn === a.torn &&
                Math.hypot(a.x - before.x, a.y - before.y, a.z - before.z) < 0.75
            ) {
                const mix = clamp((t - sampleAt) / interval, 0, 1)
                dest.set(before.x, before.y, before.z).lerp(a, mix)
            }
            const distance = g.position.distanceTo(dest)
            const travel = Math.hypot(g.position.x - dest.x, g.position.z - dest.z)
            const rate = travel / Math.max(0.001, dt)
            const smooth = T.MathUtils.damp(g.userData.velocity || 0, distance > 0.8 ? 0 : Math.min(5, rate), 12, dt)
            const speed = (g.userData.velocity = smooth < 0.035 ? 0 : smooth)
            g.position.copy(dest)
            const facing = a.climbYaw ?? (a.id === id && !a.heldBy ? yaw : a.yaw)
            g.rotation.y = Math.PI + facing
            g.visible = !(a.id === id && a.kind === "kid") && !a.caged && !a.torn && !(kind === "kid" && a.heldBy === id)
            if (a.torn) {
                if (!broken.has(a.id) && g.userData.seen) tearApart(a)
                broken.add(a.id)
            } else broken.delete(a.id)
            g.userData.seen = true
            if (!prop)
                pose(g, {
                    motion: a.motion,
                    sprinting: a.sprinting,
                    lowClearance:
                        a.motion === "slide" &&
                        boxes.some(
                            (b) =>
                                b.min.y > a.y + 0.11 &&
                                b.min.y < a.y + 0.31 &&
                                Math.abs(a.x - clamp(a.x, b.min.x, b.max.x)) < 0.2 &&
                                Math.abs(a.z - clamp(a.z, b.min.z, b.max.z)) < 0.2
                        ),
                    motionTime: a.motionTime,
                    vx: a.vx,
                    vy: a.vy,
                    vz: a.vz,
                    time: t,
                    dt,
                    speed,
                    holdingKind: a.kind === "kid" ? item?.kind : undefined,
                    tear: a.kind === "kid" || a.heldBy === holder.id ? tension : 0,
                    dead: a.dead,
                    held: !!a.heldBy,
                    grab: !!a.holding,
                    shake: a.shake,
                })
        }
        for (const [k, g] of actors)
            if (!live.has(k)) {
                scene.remove(g)
                actors.delete(k)
            }
        const child = state.players[0],
            held = actors.get(child.holding)
        if (held) {
            const body = actors.get(child.id)
            const bearing = Math.atan2(held.position.x - body.position.x, held.position.z - body.position.z)
            body.rotation.y = bearing
            held.rotation.y = bearing + Math.PI
            held.position.set(0, 0.7, 0.596).applyAxisAngle(up, bearing).add(body.position)
        }
        updateParts(dt)
        updateTrain(state, dt)
        objects(state, t)
        const p = state.players.find((a) => a.id === id)
        if (p) {
            follow(view, actors.get(view.id).position, t, dt)
            camera.updateMatrixWorld()
            markers(p)
            $("markers").hidden = !!finishShot
            secrets(p, t)
        }
    }
    if (closeUp) {
        // Draw the two characters together beyond the room depth buffer in tight corners.
        for (const actor of closeUp) actor.traverse((o) => o.layers.set(1))
        renderer.render(scene, camera)
        const background = scene.background
        scene.background = null
        camera.layers.set(1)
        scene.traverse((o) => {
            if (o.isLight) o.layers.enable(1)
        })
        renderer.autoClear = false
        renderer.clearDepth()
        renderer.render(scene, camera)
        renderer.autoClear = true
        camera.layers.set(0)
        scene.background = background
        for (const actor of closeUp) actor.traverse((o) => o.layers.set(0))
    } else renderer.render(scene, camera)
    if (state && kind === "kid") viewHands(state.players[0], t, dt)
}
audio.mute(muted)
if (muted) $("sound").querySelector("span").textContent = "Ton aus"
session.screen("menu")
if (hosted) {
    $("hopriftHome").hidden = $("cloudStatus").hidden = false
    $("name").readOnly = true
    $("name").placeholder = "Hoprift"
    const profileTimer = setInterval(() => {
        if (session.player?.name) {
            $("name").value = session.player.name
            clearInterval(profileTimer)
        }
    }, 250)
    $("hopriftHome").onclick = () => session.returnToLobby()
    $("invite").onclick = social
    document.body.classList.add("hosted")
    $("invite").replaceChildren("Hoprift-Party", $("partyCode"))
    $("partyCode").hidden = true
    $("invite").title = "Freunde einladen"
    $("mic").querySelector("span").textContent = "Party-Voice"
    session.cloud.subscribe((status) => {
        $("cloudStatus").textContent =
            { local: "Lokal gespeichert", synced: "Mit Hoprift synchronisiert", saving: "Speichert …", retrying: "Offline · Speichern ausstehend" }[status] ||
            "Hoprift · " + status
    })
    session.party.mount({
        busy: () => $("go").disabled,
        leave: () => leaveGame(),
        socialReady: (open) => {
            openSocial = open
        },
        resize: (size) => send({ type: "resize", size }),
        voicePosition: () => {
            const player = state?.players.find((p) => p.id === id)
            if (player && !state.winner && session.party.match) return { x: player.x, y: player.y, z: player.z }
        },
        enter(match) {
            const [room, invite] = match.room?.split(":") || []
            join({ type: "join", mode: "party", social: true, room, invite, size: match.size, name: match.name, kind: preferences.values.skin })
        },
    })
}
renderer.setAnimationLoop(frame)
