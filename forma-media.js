import { Vector3, Quaternion, QuaternionKeyframeTrack, AnimationClip, AnimationMixer } from "three"

// Directions in character space. Capture the bind pose once, before playing any action.
export function humanoidClip(root, key, motion, names = {}) {
    const tracks = []
    const used = new Set()
    const n = motion.thigh.length
    const times = Array.from({ length: 2 * n + 1 }, (_, i) => (motion.duration * i) / (2 * n))
    root.updateWorldMatrix(true, true)
    const inverse = root.getWorldQuaternion(new Quaternion()).invert()
    const point = (node) => root.worldToLocal(node.getWorldPosition(new Vector3()))
    function resolve(role, alias) {
        const matches = []
        root.traverse((node) => {
            const name = node.name.replace(/^mixamorig:?/i, "").toLowerCase()
            if (names[role] !== undefined ? node.name === names[role] : name === role.toLowerCase() || name === alias.toLowerCase()) matches.push(node)
        })
        if (matches.length !== 1 || used.has(matches[0])) throw Error("Missing, ambiguous or reused joint " + role)
        used.add(matches[0])
        return matches[0]
    }
    for (const side of ["left", "right"]) {
        function sample(values, i) {
            const f = (i / 2 + (side === "right" ? n / 2 : 0)) % n
            const a = Math.floor(f)
            return ((values[a] + (values[(a + 1) % n] - values[a]) * (f - a)) * Math.PI) / 180
        }
        function chain(roles, aliases, upper, lower) {
            const [a, b, c] = roles.map((r, i) => resolve(side + r, side + aliases[i]))
            function segment(node, end) {
                let p = end.parent
                while (p && p !== node) p = p.parent
                if (!p) throw Error("Invalid joint hierarchy at " + node.name)
                const rest = point(end).sub(point(node))
                if (rest.lengthSq() < 1e-12) throw Error("Zero length at " + node.name)
                rest.normalize()
                const basis = inverse.clone().multiply(node.parent.getWorldQuaternion(new Quaternion()))
                const down = new Quaternion().setFromUnitVectors(rest, new Vector3(0, -1, 0))
                tracks.push(new QuaternionKeyframeTrack(node.uuid + ".quaternion", times, new Float32Array(times.length * 4)))
                const track = tracks.at(-1)
                return (angle, parentDelta, i) => {
                    const target = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -angle).multiply(down)
                    const localDelta = parentDelta.clone().invert().multiply(target)
                    const rotation = basis.clone().invert().multiply(localDelta).multiply(basis).multiply(node.quaternion)
                    rotation.toArray(track.values, i * 4)
                    return parentDelta.clone().multiply(localDelta)
                }
            }
            const top = segment(a, b),
                bottom = segment(b, c)
            times.forEach((_, i) => {
                const angle = sample(upper, i)
                bottom(angle + sample(lower, i), top(angle, new Quaternion(), i), i)
            })
        }
        chain(["UpperLeg", "LowerLeg", "Foot"], ["UpLeg", "Leg", "Foot"], motion.thigh, motion.shin)
        chain(["UpperArm", "LowerArm", "Hand"], ["Arm", "ForeArm", "Hand"], motion.arm, motion.forearm)
    }
    return new AnimationClip(key, motion.duration, tracks)
}

export function createMedia(manifest, base) {
    const sounds = new Map()
    function soundURL(key) {
        if (typeof manifest[key] !== "string") throw Error("Unknown sound " + key)
        return base + manifest[key]
    }
    function buffer(ctx, key) {
        if (!sounds.has(key)) {
            const url = soundURL(key)
            sounds.set(
                key,
                fetch(url)
                    .then((r) => {
                        if (!r.ok) throw Error("Cannot load " + url)
                        return r.arrayBuffer()
                    })
                    .then((bytes) => ctx.decodeAudioData(bytes))
                    .catch((e) => {
                        sounds.delete(key)
                        throw e
                    })
            )
        }
        return sounds.get(key)
    }
    async function play(ctx, key, destination = ctx.destination) {
        const audio = await buffer(ctx, key)
        const source = ctx.createBufferSource()
        source.buffer = audio
        source.connect(destination)
        source.start()
        return source
    }
    function bind(root, key, { names, onCue } = {}) {
        const m = manifest[key]
        if (!m?.thigh) throw Error("Unknown motion " + key)
        const clip = humanoidClip(root, key, m, names)
        const mixer = new AnimationMixer(root)
        mixer.clipAction(clip).play()
        let phase = 0,
            stopped = false
        const cues = [...m.cues].sort((a, b) => a.phase - b.phase)
        return {
            update(seconds, rate = 1) {
                const dt = seconds * rate
                if (!Number.isFinite(dt) || dt > 86400 || seconds < 0 || rate < 0) throw Error("Invalid time")
                if (stopped || !dt) return
                mixer.update(dt)
                const end = phase + dt / m.duration
                // Drop stale contacts after suspension.
                for (let cycle = Math.max(0, Math.floor(end) - 1); cycle <= Math.floor(end); cycle++) {
                    for (const cue of cues) {
                        const t = cycle + cue.phase
                        if (t >= phase && t < end && t >= end - 1) onCue?.(cue)
                    }
                }
                phase = end % 1
            },
            stop() {
                stopped = true
                mixer.stopAllAction()
                mixer.uncacheRoot(root)
            },
        }
    }
    return { bind, play, buffer, soundURL }
}

export async function loadMedia(base) {
    if (!base.endsWith("/")) base += "/"
    const response = await fetch(base + "media.json")
    if (!response.ok) throw Error("Cannot load media manifest")
    return createMedia(await response.json(), base)
}
