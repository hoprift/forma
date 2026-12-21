import { createActor, pose } from "./actors.js"
const $ = (id) => document.getElementById(id)
export function createLineup(scene, camera, roles, send, toast) {
    const models = new Map(),
        toys = Object.keys(roles).filter((k) => k !== "kid")
    let lobby, me
    const cycle = (direction) => send({ type: "skin", kind: toys[(toys.indexOf(me.kind) + direction + toys.length) % toys.length] })
    $("skinPrev").onclick = () => cycle(-1)
    $("skinNext").onclick = () => cycle(1)
    $("ready").onclick = () => send({ type: "ready", ready: !me.ready })
    $("partySearch").onclick = () => send({ type: "queue" })
    $("cancelSearch").onclick = () => send({ type: "cancel" })
    $("privateStart").onclick = () => send({ type: "start" })
    $("leaveParty").onclick = () => location.assign(location.pathname)
    $("invite").onclick = async () => {
        try {
            await navigator.clipboard.writeText(location.origin + location.pathname + "?room=" + lobby.code)
            toast("Einladungslink kopiert!")
        } catch {
            toast("Teile den Partycode " + lobby.code)
        }
    }
    function clear() {
        for (const { model } of models.values()) scene.remove(model)
        models.clear()
        lobby = null
        $("party").hidden = true
    }
    function show(msg) {
        lobby = msg
        const { id, code, host, players, queued, waiting, minimum, maximum } = msg
        const leader = host === id,
            count = players.length
        const arriving = Math.max(0, (msg.expected || 1) - count)
        const missing = arriving + players.filter((p) => p.id !== host && !p.ready).length
        me = players.find((p) => p.id === id)
        $("party").hidden = false
        $("partyCode").textContent = code
        $("partyCount").textContent = count + " / " + maximum + " Spieler"
        $("invite").disabled = queued
        $("skinName").textContent = roles[me.kind][0]
        $("skinNext").disabled = $("skinPrev").disabled = queued
        $("privateStart").hidden = $("partySearch").hidden = !leader || queued
        $("privateStart").disabled = !!missing || count < minimum
        $("partySearch").disabled = !!missing
        $("cancelSearch").hidden = !queued
        $("ready").hidden = leader || queued
        $("ready").textContent = me.ready ? "Bereit ✓" : "Bereit melden"
        $("ready").setAttribute("aria-pressed", String(me.ready))
        $("partyTitle").textContent = queued
            ? "Spielsuche · " + waiting + " / " + minimum
            : arriving
              ? "Warte auf " + arriving + " aus der Party"
              : missing
                ? "Noch " + missing + " nicht bereit"
                : count < minimum
                  ? "Privat ab " + minimum + " Spielern"
                  : "Alle bereit!"
        $("partyHint").textContent = queued
            ? "Deine Party bleibt zusammen."
            : !leader && !me.ready
              ? "Wähle dein Spielzeug und melde dich bereit."
              : "Das Kind wird beim Start ausgelost."
        if (msg.message) toast(msg.message)
        for (const [key, slot] of models)
            if (!players.some((p) => p.id === key && p.kind === slot.kind)) {
                scene.remove(slot.model)
                models.delete(key)
            }
        const labels = $("lineupLabels")
        labels.replaceChildren()
        labels.style.setProperty("--members", count)
        for (const p of players) {
            if (!models.has(p.id)) {
                const model = createActor(p.kind)
                const baseScale = model.scale.x * (p.kind === "car" ? 1.25 : 1)
                model.traverse((o) => {
                    if (o.isMesh) o.castShadow = true
                })
                scene.add(model)
                models.set(p.id, { model, kind: p.kind, baseScale })
            }
            const label = document.createElement("div"),
                name = document.createElement("b"),
                status = document.createElement("small")
            label.className = p.id === id ? "mine" : ""
            name.textContent = (p.id === host ? "★ " : "") + p.name
            label.title = p.name + " · " + roles[p.kind][0]
            status.textContent = (p.id === id ? "Du · " : "") + (p.id === host ? "Host" : p.ready ? "Bereit ✓" : "Wartet")
            label.append(name, status)
            labels.append(label)
        }
    }
    function draw(t, dt) {
        const n = lobby.players.length,
            aspect = camera.aspect
        // Keep the entire row inside the rails, including the outermost guests.
        const scale = Math.min(1, 5 / n)
        const span = Math.max(0.99 * aspect * scale, 0.48 * Math.max(n, 2.4) * scale)
        const height = span / aspect
        camera.position.set(-0.08, 0.165 * scale + height * 0.12, 1.25)
        camera.lookAt(-0.08, 0.165 * scale, 0.25)
        camera.fov = (2 * Math.atan(height / 2) * 180) / Math.PI
        camera.updateProjectionMatrix()
        const spacing = Math.min(span / (n + 0.25), 0.52 * scale)
        const labels = $("lineupLabels")
        labels.style.width = (100 * n * spacing) / span + "%"
        labels.style.top = 51 + (15.5 * scale) / height + "%"
        lobby.players.forEach((p, i) => {
            const { model, baseScale } = models.get(p.id)
            model.scale.setScalar(baseScale * scale)
            const x = (i - (n - 1) / 2) * spacing
            model.position.set(-0.08 + x, 0.015, 0.25)
            model.rotation.y = -0.58 * x + 0.07 * Math.sin(t * 1.8 + i)
            pose(model, { time: t + 0.7 * i, dt, speed: 0 })
        })
    }
    return {
        show,
        clear,
        draw,
        get active() {
            return !!lobby
        },
    }
}
