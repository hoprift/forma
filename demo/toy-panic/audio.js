export function createAudio(_canvas, send) {
    let ctx,
        bus,
        master,
        microphone,
        disposed = false,
        muted = false,
        request = 0
    let id,
        last,
        phase,
        delivered,
        next = 0,
        step = 0,
        stride = 0,
        rattle = 0
    const peers = new Map(),
        people = new Set()
    function start() {
        if (disposed || !window.AudioContext) return
        if (!ctx) {
            ctx = new AudioContext()
            bus = ctx.createGain()
            master = ctx.createGain()
            master.gain.value = muted ? 0 : 1
            master.connect(ctx.destination)
            const limiter = ctx.createDynamicsCompressor()
            bus.connect(limiter).connect(master)
        }
        ctx.resume().catch(() => {})
    }

    function post(to, data) {
        if (!disposed) send({ type: 'signal', to, data })
    }
    function drop(key) {
        const peer = peers.get(key)
        if (!peer) return
        peers.delete(key)
        peer.pc.close()
        peer.source?.disconnect()
        peer.pan.disconnect()
        peer.audio.srcObject = null
    }
    async function voice(on) {
        const ticket = ++request
        if (!on) {
            microphone?.getTracks().forEach((t) => t.stop())
            microphone = null
            for (const key of peers.keys()) drop(key)
            for (const key of people) post(key, { bye: true })
            people.clear()
            return false
        }
        if (microphone) return true
        if (disposed || !navigator.mediaDevices || !window.RTCPeerConnection) return false
        start()
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false })
            if (request !== ticket || disposed) {
                stream.getTracks().forEach((t) => t.stop())
                return false
            }
            microphone = stream
            stream.getAudioTracks()[0].onended = () => {
                if (microphone === stream) voice(false)
            }
            return true
        } catch {
            return false
        }
    }
    function connect(key) {
        const pc = new RTCPeerConnection()
        const gain = ctx.createGain(),
            pan = ctx.createStereoPanner()
        gain.gain.value = 0
        gain.connect(pan).connect(master)
        const audio = new Audio()
        audio.muted = true
        const peer = { pc, gain, pan, audio, ice: [] }
        peers.set(key, peer)
        pc.addTrack(microphone.getAudioTracks()[0], microphone)
        pc.ontrack = ({ track }) => {
            if (track.kind !== 'audio' || peers.get(key) !== peer) return
            const stream = new MediaStream([track])
            audio.srcObject = stream
            audio.play().catch(() => {})
            peer.source = ctx.createMediaStreamSource(stream)
            peer.source.connect(gain)
        }
        pc.onicecandidate = ({ candidate }) => {
            if (candidate && peers.get(key) === peer) post(key, { ice: candidate })
        }
        pc.onconnectionstatechange = () => {
            if (pc.connectionState === 'failed' && peers.get(key) === peer) {
                drop(key)
                people.delete(key)
            }
        }
        return peer
    }
    async function signal({ from, data }) {
        if (!microphone || !data || !people.has(from)) return
        if (data.bye) return drop(from)
        try {
            if (data.hello) {
                if (peers.has(from)) return
                if (String(id) > String(from)) {
                    post(from, { ready: true })
                    return
                }
            }
            if (data.hello || data.ready) {
                if (peers.has(from) || String(id) > String(from)) return
                const { pc } = connect(from)
                await pc.setLocalDescription(await pc.createOffer())
                post(from, { sdp: pc.localDescription })
                return
            }
            if (data.sdp?.type === 'offer' && String(id) > String(from)) {
                drop(from)
                connect(from)
            }
            const peer = peers.get(from)
            if (!peer) return
            const { pc, ice } = peer
            if (data.ice) {
                if (pc.remoteDescription) await pc.addIceCandidate(data.ice)
                else if (ice.length < 32) ice.push(data.ice)
            } else if (data.sdp) {
                await pc.setRemoteDescription(data.sdp)
                for (const candidate of ice.splice(0)) await pc.addIceCandidate(candidate)
                if (data.sdp.type === 'offer') {
                    await pc.setLocalDescription(await pc.createAnswer())
                    post(from, { sdp: pc.localDescription })
                }
            }
        } catch {
            drop(from)
        }
    }

    function tone(hz, duration, level, delay = 0, end = hz, type = 'sine', position = 0) {
        const t = ctx.currentTime + delay,
            osc = ctx.createOscillator(),
            gain = ctx.createGain(),
            pan = ctx.createStereoPanner()
        osc.type = type
        osc.frequency.setValueAtTime(hz, t)
        osc.frequency.exponentialRampToValueAtTime(end, t + duration)
        gain.gain.setValueAtTime(0, t)
        gain.gain.linearRampToValueAtTime(level, t + 0.009)
        gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
        pan.pan.value = position
        osc.connect(gain).connect(pan).connect(bus)
        osc.start(t)
        osc.stop(t + duration + 0.01)
        osc.onended = () => {
            osc.disconnect()
            gain.disconnect()
            pan.disconnect()
        }
    }
    function chime(notes) {
        notes.forEach((hz, i) => {
            tone(hz, 0.86, 0.12, i * 0.123)
            tone(hz * 2.01, 0.26, 0.028, i * 0.123)
        })
    }
    // Generate short material samples once. The wider bands are skin/fibres,
    // the low bands are the floor and the puff of air from the stuffing.
    const samples = new Map()
    const torn = new Set()
    const movement = new Map([
        ['double', 0.15],
        ['slide', 0.118],
        ['mantle', 0.18],
        ['wall', 0.21],
    ])
    const motions = new Map()
    const breaks = new Map([
        ['bunny', 'down'],
        ['monkey', 'down'],
        ['robot', 'tin'],
        ['car', 'tin'],
        ['soldier', 'plastic'],
        ['dino', 'plastic'],
        ['clown', 'spring'],
    ])
    let train,
        railTravel = 0
    function material(name, level, position) {
        const key = name + Math.floor(Math.random() * 5)
        let buffer = samples.get(key)
        if (!buffer) {
            const rate = ctx.sampleRate
            const duration =
                { rip: 0.48, down: 0.63, tin: 0.55, plastic: 0.36, spring: 0.49, rail: 0.31, sprint: 0.29, slide: 0.58, mantle: 0.35, double: 0.3, wall: 0.24 }[
                    name
                ] ?? 0.27
            buffer = ctx.createBuffer(1, Math.ceil(rate * duration), rate)
            const data = buffer.getChannelData(0)
            function burst(delay, attack, decay, low, high, strength) {
                let bass = 0,
                    mid = 0,
                    smooth = 0
                const a = 1 - Math.exp((-2 * Math.PI * low) / rate)
                const b = 1 - Math.exp((-2 * Math.PI * high) / rate)
                const scale = strength * Math.sqrt(rate / high)
                const start = Math.floor(delay * rate)
                for (let i = start; i < Math.min(data.length, start + (attack + decay * 7) * rate); i++) {
                    const t = (i - start) / rate
                    mid += b * (Math.random() * 2 - 1 - mid)
                    smooth += b * (mid - smooth)
                    bass += a * (smooth - bass)
                    const envelope = t < attack ? t / attack : Math.exp((attack - t) / decay)
                    data[i] += (smooth - bass) * scale * envelope
                }
            }
            // Short damped resonances give hard pieces a different timbre from stuffing.
            function ring(delay, hz, decay, level, drift = 0) {
                for (let i = Math.ceil(delay * rate); i < data.length; i++) {
                    const t = i / rate - delay
                    data[i] += level * Math.min(t * 1200, 1) * Math.exp(-t / decay) * Math.sin(2 * Math.PI * (hz * t + drift * t * t))
                }
            }
            if (name === 'rail') {
                burst(0, 0.026, 0.057, 95, 420, 0.39)
                burst(0.003, 0.002, 0.014, 260, 1160, 0.51)
                burst(0.068, 0.003, 0.018, 190, 1010, 0.34)
                ring(0.07, 673, 0.026, 0.12)
                burst(0.024, 0.033, 0.052, 800, 2850, 0.084)
            } else if (name === 'sprint') {
                burst(0, 0.009, 0.034, 90, 340, 0.45)
                burst(0.009, 0.051, 0.041, 310, 1220, 0.38)
                burst(0.042, 0.041, 0.028, 960, 3120, 0.18)
            } else if (name === 'tin') {
                burst(0, 0.002, 0.021, 140, 1750, 0.69)
                for (const hz of [502, 1039, 1577, 2950]) ring(0.003, hz, 0.068, 0.14)
                for (const t of [0.09, 0.168, 0.218]) {
                    burst(t, 0.001, 0.012, 1100, 5400, 0.15)
                    ring(t, 1520 + Math.random() * 800, 0.032, 0.18)
                }
            } else if (name === 'plastic') {
                burst(0, 0.001, 0.014, 300, 3400, 0.58)
                for (const t of [0.009, 0.052, 0.105, 0.148, 0.188, 0.226]) {
                    burst(t, 0.001, 0.007, 460, 4030, 0.43 - t)
                    ring(t, 630 + Math.random() * 510, 0.012, 0.34 - t)
                }
            } else if (name === 'spring') {
                burst(0, 0.004, 0.03, 250, 1950, 0.52)
                ring(0.018, 503, 0.074, 0.29, -390)
                ring(0.021, 713, 0.05, 0.1, -437)
                burst(0.09, 0.023, 0.047, 260, 1260, 0.24)
            } else if (name === 'rip' || name === 'down') {
                burst(0, 0.068, 0.071, 640, 3900, 0.14)
                for (let j = 0; j < 19; j++)
                    burst(
                        0.01 + j * 0.008 + Math.random() * 0.006,
                        0.0006,
                        0.002 + Math.random() * 0.006,
                        450,
                        1800 + Math.random() * 3700,
                        0.09 + Math.random() * 0.21
                    )
                burst(0.159, 0.006, 0.026, 95, 360, 0.68)
                burst(0.173, 0.02, 0.046, 170, 1350, 0.23)
                if (name === 'down') {
                    burst(0.113, 0.066, 0.073, 720, 3280, 0.28)
                    for (let j = 0; j < 10; j++) burst(0.19 + j * 0.03, 0.011, 0.021, 480, 2060, 0.13 - j * 0.01)
                }
            } else if (name === 'double') {
                // Two quick flutters of fabric in the air.
                burst(0, 0.028, 0.03, 180, 850, 0.55)
                burst(0.027, 0.043, 0.039, 670, 2700, 0.4)
            } else if (name === 'slide') {
                burst(0, 0.014, 0.1, 95, 550, 0.31)
                burst(0.018, 0.056, 0.099, 540, 2150, 0.32)
                for (let j = 0; j < 12; j++) burst(0.01 + j * 0.029 + Math.random() * 0.01, 0.01, 0.024, 250, 1240, 0.22 * (1 - j / 12))
            } else if (name === 'mantle') {
                // Hands on the ledge, then the soft pull over its edge.
                burst(0, 0.005, 0.017, 130, 620, 0.43)
                burst(0.044, 0.005, 0.015, 155, 740, 0.35)
                burst(0.055, 0.078, 0.042, 350, 1960, 0.24)
                burst(0.194, 0.013, 0.024, 80, 330, 0.52)
            } else if (name === 'wall') {
                burst(0, 0.003, 0.024, 72, 322, 0.54)
                burst(0.006, 0.007, 0.015, 780, 2780, 0.28)
                burst(0.026, 0.026, 0.031, 310, 1170, 0.26)
            } else {
                const plush = name === 'rug'
                // Heel, then the softer roll onto the ball of the foot.
                burst(0, 0.009, 0.035, 50, plush ? 135 : 185, plush ? 0.53 : 0.69)
                burst(0.006, 0.005, 0.015, 210, plush ? 530 : 1060, plush ? 0.095 : 0.2)
                burst(0.038 + Math.random() * 0.014, 0.012, 0.02, 82, 290, 0.24)
                burst(0.047, 0.018, 0.026, 510, plush ? 1600 : 2450, 0.052)
            }
            const peak = data.reduce((m, x) => Math.max(m, Math.abs(x)), 0.001)
            for (let i = 0; i < data.length; i++) data[i] /= peak
            samples.set(key, buffer)
        }
        const source = ctx.createBufferSource(),
            gain = ctx.createGain(),
            pan = ctx.createStereoPanner()
        source.buffer = buffer
        source.playbackRate.value = 0.94 + Math.random() * 0.12
        gain.gain.value = level * (0.87 + 0.13 * Math.random())
        pan.pan.value = position
        source.connect(gain).connect(pan).connect(bus)
        source.onended = () => {
            source.disconnect()
            gain.disconnect()
            pan.disconnect()
        }
        source.start()
    }
    function update(state, myId, kidSteps) {
        if (!ctx || disposed) return
        id = myId
        const players = state.players
        const me = players.find((p) => p.id === id)
        if (!me) return
        const distance = (p) => Math.hypot(me.x - p.x, me.y - p.y, me.z - p.z)
        const pan = (p) => ((p.x - me.x) * Math.cos(me.yaw) - (p.z - me.z) * Math.sin(me.yaw)) / Math.max(0.5, distance(p))
        const now = ctx.currentTime
        if (microphone) {
            for (const key of people)
                if (!players.some((p) => p.id === key && !p.bot)) {
                    drop(key)
                    people.delete(key)
                }
            for (const p of players) {
                if (p.bot || p.id === id) continue
                if (!people.has(p.id)) {
                    people.add(p.id)
                    post(p.id, { hello: true })
                }
                const peer = peers.get(p.id)
                if (!peer) continue
                peer.gain.gain.setTargetAtTime(Math.max(0, 1 - distance(p) / 6) ** 2, now, 0.04)
                peer.pan.pan.setTargetAtTime(pan(p), now, 0.04)
            }
        }

        const panic = state.phase === 'panic'
        const kid = players.find((p) => p.kind === 'kid')
        const near = kid ? 1 - Math.min(1, distance(kid) / 6) : 0
        if (phase !== state.phase) {
            phase = state.phase
            step = 0
            next = now + 0.8
            if (phase === 'prep') chime([392, 523, 659, 784])
            if (phase === 'hunt') {
                tone(347, 1.3, 0.09, 0, 124, 'triangle')
                tone(103, 1, 0.6, 0.48, 30)
            }
            if (panic) {
                tone(628, 1, 0.17, 0, 698, 'triangle')
                tone(791, 0.96, 0.11, 0.08, 880)
            }
            if (phase === 'end') chime(state.winner === 'kid' ? [440, 349, 311, 220] : [392, 523, 659, 784, 1047])
        }
        if (delivered < state.delivered) chime([659, 988, 1318])
        delivered = state.delivered
        if (now >= next && phase !== 'end') {
            // Detuned music box, with a faster heartbeat as the child approaches.
            const note = [659, 0, 988, 784, 0, 740, 587, 0, 523, 0, 784, 659, 0, 494, 0, 0][step % 16]
            if (note) {
                tone(note, 1.25, 0.042)
                tone(note * 2.008, 0.41, 0.014)
                tone(note * 3.93, 0.11, 0.007)
            }
            if (step % 4 === 0) tone([82, 73, 65, 62][(step / 4) % 4], 2.65, 0.074)
            if (phase !== 'prep' && me !== kid && step % 2 === 0 && near > 0.15) {
                tone(99, 0.22, 0.33 * near, 0, 38)
                tone(83, 0.18, 0.18 * near, 0.17, 40)
            }
            next = now + (panic ? 0.19 : phase === 'prep' ? 0.41 : 0.51 - 0.23 * near)
            step++
        }
        if (kid && last?.kid && phase !== 'prep' && phase !== 'end') {
            const travel = Math.hypot(last.kid.x - kid.x, last.kid.z - kid.z)
            const speed = travel / Math.max(0.016, now - last.now)
            const before = stride
            stride = kidSteps ?? stride + travel / (0.3 + 0.64 * Math.min(1, speed / 2.4))
            if (Math.floor(stride) > Math.floor(before) && travel < 1.6 && Math.abs(kid.y - last.kid.y) < 0.045) {
                const rug = Math.hypot(kid.x, kid.z) < 2.75 && kid.y < 0.08
                material(rug ? 'rug' : 'wood', (rug ? 0.29 : 0.41) * (0.82 * near + 0.18), pan(kid))
            }
        } else stride = kidSteps ?? 0
        // Pace wheel joints by distance so a parked train stays quiet.
        const engine = state.train
        if (engine && train && phase !== 'end') {
            const delta = Math.hypot(engine.x - train.x, engine.z - train.z)
            railTravel = delta < 1.6 ? railTravel + delta : 0
            if (railTravel >= 0.68) {
                railTravel %= 0.68
                const axle = { x: engine.x, y: 0.22, z: engine.z }
                const volume = 0.16 * Math.max(0, 1 - distance(axle) / 8) ** 2
                if (volume > 0.002) material('rail', volume, pan(axle))
            }
        } else railTravel = 0
        train = engine && { x: engine.x, z: engine.z }
        for (const key of motions.keys()) if (!players.some((p) => p.id === key)) motions.delete(key)
        for (const p of players) {
            const prev = motions.get(p.id)
            const level = movement.get(p.motion)
            const start = prev && (p.motion !== prev.motion || p.motionTime < prev.time - 0.015)
            const sprint = prev && p.sprinting && !prev.sprinting
            if (((level && start) || sprint) && !p.torn && !p.caged && !p.heldBy && phase !== 'end') {
                const volume = p === me ? 1 : 0.55 * Math.max(0, 1 - distance(p) / 4) ** 2
                if (volume > 0.01) material(sprint ? 'sprint' : p.motion, volume * (sprint ? 0.19 : level), pan(p))
            }
            motions.set(p.id, { motion: p.motion, time: p.motionTime, sprinting: p.sprinting })
        }
        for (const p of [...players, ...(state.decoys ?? [])]) {
            if (!(p.torn > 0)) torn.delete(p.id)
            else if (!torn.has(p.id)) {
                torn.add(p.id)
                if (last) material(breaks.get(p.kind) ?? 'rip', 0.6 / (1 + 0.24 * distance(p)), pan(p))
            }
        }
        if (last) {
            if (!last.heldBy && me.heldBy) tone(225, 0.29, 0.16, 0, 967, 'triangle')
            if (!last.holding && me.holding) tone(654, 0.2, 0.13, 0, 264)
            if (me.dead && !last.dead) tone(310, 0.22, 0.125, 0, 65)
            if (me.caged !== last.caged) chime(me.caged ? [311, 233, 165] : [494, 659, 988])
            if (me.cooldown > last.cooldown + 0.1) tone(410, 0.33, 0.13, 0, 1230)
            if (now > rattle && (me.shake || (me.heldBy && kid?.shake))) {
                tone(760, 0.093, 0.083, 0, 330, 'triangle')
                rattle = now + 0.125
            }
        }
        last = { ...me, now, kid: kid && { x: kid.x, y: kid.y, z: kid.z } }
    }
    return {
        start,
        voice,
        signal,
        update,
        mute(on) {
            muted = on
            master?.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.015)
        },
        dispose() {
            if (disposed) return
            voice(false)
            disposed = true
            ctx?.close()
        },
    }
}
