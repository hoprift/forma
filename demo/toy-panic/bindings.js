import { session, hosted } from "./hoprift-session.js"
const definitions = {
    forward: ["Vorwärts", "KeyW"],
    left: ["Links", "KeyA"],
    back: ["Rückwärts", "KeyS"],
    right: ["Rechts", "KeyD"],
    jump: ["Springen", "Space"],
    sprint: ["Sprint", "ShiftLeft", "ShiftRight"],
    slide: ["Rutschen", "ControlLeft", "ControlRight"],
    prev: ["Vorherige Sicht", "ArrowLeft"],
    next: ["Nächste Sicht", "ArrowRight"],
    grab: ["Greifen", "Mouse0", "KeyG"],
    throw: ["Werfen", "Mouse2", "KeyR"],
    shake: ["Schütteln", "KeyH"],
    use: ["Interagieren", "KeyE"],
    skill: ["Fähigkeit", "KeyQ"],
    dead: ["Totstellen", "KeyF"],
    tear: ["Zerreißen", "KeyT"],
    mic: ["Mikrofon", "KeyV"],
}
const labels = {
    Mouse0: "Maus L",
    Mouse1: "Maus M",
    Mouse2: "Maus R",
    Mouse3: "Maus 4",
    Mouse4: "Maus 5",
    Space: "Leertaste",
    ShiftLeft: "Shift L",
    ShiftRight: "Shift R",
    ControlLeft: "Strg L",
    ControlRight: "Strg R",
    AltLeft: "Alt",
    AltRight: "AltGr",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    Backspace: "Rücktaste",
    Delete: "Entf",
    PageUp: "Bild ↑",
    PageDown: "Bild ↓",
    Home: "Pos 1",
    End: "Ende",
    CapsLock: "Feststell",
    Insert: "Einfg",
    KeyY: "Z",
    KeyZ: "Y",
    Minus: "ß",
    Slash: "−",
    Comma: ",",
    Period: ".",
    BracketLeft: "Ü",
    BracketRight: "+",
    Backslash: "#",
    Semicolon: "Ö",
    Quote: "Ä",
    Equal: "´",
    Backquote: "^",
}
const storageKey = "toypanic.bindings.v1"
const $ = (id) => document.getElementById(id)
const defaults = () => Object.fromEntries(Object.entries(definitions).map(([id, [, first, second = null]]) => [id, [first, second]]))
const allowed = (code) =>
    typeof code === "string" &&
    /^[A-Za-z][A-Za-z0-9]{0,30}$/.test(code) &&
    !["Escape", "Unidentified"].includes(code) &&
    !(hosted && ["F4", "F7", "F8", "F9"].includes(code))
function load() {
    try {
        const saved = JSON.parse(session.values.get(storageKey) ?? (!hosted ? localStorage.getItem("toy-panic.bindings.v1") : null))
        const seen = new Set()
        for (const id of Object.keys(definitions)) {
            const slot = saved[id]
            if (!Array.isArray(slot) || slot.length !== 2 || !slot[0]) return defaults()
            for (const code of slot) {
                if (code === null) continue
                if (!allowed(code) || seen.has(code)) return defaults()
                seen.add(code)
            }
        }
        return Object.fromEntries(Object.keys(definitions).map((id) => [id, saved[id]]))
    } catch {
        return defaults()
    }
}
let map = load(),
    pending = null,
    initialized = false
const display = (code) => labels[code] || code?.replace(/^(Key|Digit)/, "").replace(/^Numpad/, "Num ") || "+"
export function keyLabel(id) {
    return display(map[id]?.[0])
}
export function actionFor(code) {
    return (code && Object.keys(map).find((id) => map[id].includes(code))) || null
}
export function down(keys, id) {
    return !!map[id]?.some((code) => code && keys[code])
}

const instructions = "Taste wählen und neu drücken. Belegte Tasten tauschen. Rechtsklick löscht die Zweittaste."
function refresh(note = instructions) {
    $("bindingNote").textContent = note
    for (const button of $("bindingList").querySelectorAll("button")) {
        const { id, slot } = button.dataset
        const code = map[id][slot]
        button.textContent = display(code)
        button.classList.toggle("empty", !code)
        button.setAttribute("aria-label", definitions[id][0] + (slot === "0" ? " · Haupttaste " : " · Zweittaste ") + (code ? display(code) : "hinzufügen"))
    }
    for (const cap of document.querySelectorAll("[data-key]")) {
        const ids = cap.dataset.key.split(" ")
        const keys = ids.map(keyLabel)
        cap.textContent = keys.join(keys.every((k) => k.length === 1) && keys.length === 4 ? "" : " ")
    }
}
function save(note) {
    try {
        if (!session.values.set(storageKey, JSON.stringify(map))) throw Error("Storage unavailable")
    } catch {
        note += " Nur für diese Sitzung gespeichert."
    }
    refresh(note)
}
function stopCapture() {
    pending = null
    $("listen").hidden = true
}
function assign(code) {
    if (code === "Escape") {
        stopCapture()
        refresh()
        return
    }
    if (!allowed(code)) return
    const { id, slot } = pending
    const other = actionFor(code)
    const previous = map[id][slot]
    const note = definitions[id][0] + " · " + display(code)
    if (other && !previous) {
        stopCapture()
        refresh(display(code) + " ist bereits für „" + definitions[other][0] + "“ belegt. Zum Tauschen ein belegtes Feld wählen.")
        return
    }
    if (other) map[other][map[other].indexOf(code)] = previous
    map[id][slot] = code
    stopCapture()
    save(note + (other && previous !== code ? " · Getauscht mit „" + definitions[other][0] + "“" : " · Gespeichert"))
}
export function closeBindings() {
    stopCapture()
    $("bindings").hidden = true
    $("pause-title").textContent = "Spielmenü"
}
export function initBindings() {
    if (initialized) return
    initialized = true
    // Key locations use event.code. Display the local keyboard legend when supported.
    navigator.keyboard
        ?.getLayoutMap?.()
        .then((layout) => {
            for (const [code, text] of layout) {
                if (/^Key[A-Z]$/.test(code) && /^\p{L}$/u.test(text)) labels[code] = text.toUpperCase()
            }
            refresh($("bindingNote").textContent)
        })
        .catch(() => {})
    const list = $("bindingList")
    for (const [title, actions] of [
        ["Bewegung & Kamera", Object.keys(map).slice(0, 9)],
        ["Aktionen & Ton", Object.keys(map).slice(9)],
    ]) {
        const column = document.createElement("div")
        column.className = "binding-column"
        const header = document.createElement("h3")
        header.textContent = title
        column.append(header)
        for (const id of actions) {
            const row = document.createElement("div")
            row.className = "binding-row"
            row.textContent = definitions[id][0]
            for (const slot of [0, 1]) {
                const button = document.createElement("button")
                Object.assign(button.dataset, { id, slot })
                if (slot === 1)
                    button.oncontextmenu = (e) => {
                        e.preventDefault()
                        if (!pending && map[id][1]) {
                            map[id][1] = null
                            save(definitions[id][0] + " · Zweittaste entfernt")
                        }
                    }
                button.onclick = () => {
                    pending = { id, slot }
                    $("listenTitle").textContent = definitions[id][0]
                    $("listen").hidden = false
                }
                row.append(button)
            }
            column.append(row)
        }
        list.append(column)
    }
    $("openBindings").onclick = () => {
        $("bindings").hidden = false
        $("pause-title").textContent = "Tastenbelegung"
        $("pause").scrollTop = 0
        refresh()
        $("backBindings").focus()
    }
    $("backBindings").onclick = () => {
        closeBindings()
        $("openBindings").focus()
    }
    $("resetBindings").onclick = () => {
        map = defaults()
        save("Standardbelegung wiederhergestellt.")
    }
    const captured = new Set()
    window.addEventListener(
        "keyup",
        (e) => {
            if (!captured.delete(e.code)) return
            e.preventDefault()
            e.stopImmediatePropagation()
        },
        true
    )
    window.addEventListener(
        "keydown",
        (e) => {
            if (e.repeat && captured.has(e.code)) {
                e.preventDefault()
                e.stopImmediatePropagation()
                return
            }
            if (!pending) return
            e.preventDefault()
            e.stopImmediatePropagation()
            captured.add(e.code)
            if (!e.repeat) assign(e.code)
        },
        true
    )
    // Keep the capture overlay mounted until release so clicks cannot activate a menu button.
    let mouse = null,
        suppressClick = false
    window.addEventListener(
        "mousedown",
        (e) => {
            suppressClick = false
            if (!pending) return
            e.preventDefault()
            e.stopImmediatePropagation()
            mouse = e.button
            suppressClick = true
        },
        true
    )
    window.addEventListener(
        "mouseup",
        (e) => {
            if (!pending || mouse !== e.button) return
            e.preventDefault()
            e.stopImmediatePropagation()
            mouse = null
            assign("Mouse" + e.button)
        },
        true
    )
    for (const event of ["click", "auxclick", "contextmenu"]) {
        window.addEventListener(
            event,
            (e) => {
                if (suppressClick && (e.detail || event !== "click")) {
                    e.preventDefault()
                    e.stopImmediatePropagation()
                } else if (event === "contextmenu" && !$("bindings").hidden) e.preventDefault()
            },
            true
        )
    }
    window.addEventListener("blur", () => {
        captured.clear()
        mouse = null
        suppressClick = false
        stopCapture()
    })
    refresh()
}
