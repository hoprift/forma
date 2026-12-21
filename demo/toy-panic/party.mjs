import { randomInt, randomBytes, randomUUID } from "node:crypto"
import { Game, kinds } from "./sim.mjs"

const minimum = 4
const maximum = kinds.length
const host = (party) => party.members.keys().next().value
const ready = (party) => [...party.members.values()].every((p) => p.id === host(party) || p.ready)

export class Matchmaker {
    parties = new Map()
    queue = new Set()
    matches = new Set()
    constructor(boxes, report) {
        this.report = report
        this.boxes = boxes
    }
    connect(id, send, snapshot = (raw) => send(JSON.parse(raw))) {
        const player = { id, send, snapshot, ready: false }
        return {
            receive: (msg) => {
                if (player.closed) return
                const party = player.party
                if (!party) {
                    if (msg.type === "join") this.join(player, msg)
                    return
                }
                const match = party.match
                if (match) {
                    if (msg.type === "input") match.game.input(id, msg)
                    if (msg.type === "signal") match.players.get(msg.to)?.send({ type: "signal", from: id, data: msg.data })
                    return
                }
                if (msg.type === "resize" && party.invite && id === host(party) && Number.isInteger(msg.size) && msg.size >= 1 && msg.size <= maximum) {
                    party.expected = msg.size
                    if (party.expected > party.members.size) this.queue.delete(party)
                    this.refresh(party)
                    return
                }
                if (this.queue.has(party)) {
                    if (msg.type === "cancel") {
                        this.queue.delete(party)
                        this.refresh(party)
                    }
                    return
                }
                if (msg.type === "skin" && kinds.includes(msg.kind) && msg.kind !== "kid") {
                    player.kind = msg.kind
                    player.ready = false
                    this.lobby(party)
                } else if (msg.type === "ready" && id !== host(party)) {
                    player.ready = msg.ready === true
                    this.lobby(party)
                } else if (host(party) === id && ready(party) && party.members.size >= party.expected) {
                    if (msg.type === "start" && party.members.size >= minimum) this.launch([party])
                    if (msg.type === "queue") {
                        this.queue.add(party)
                        this.refresh(party)
                    }
                }
            },
            close: () => {
                if (player.closed) return
                player.closed = true
                const party = player.party
                if (!party) return
                const match = party.match
                party.members.delete(id)
                this.queue.delete(party)
                if (!party.members.size) this.parties.delete(party.code)
                if (match) {
                    match.game.leave(id)
                    match.players.delete(id)
                    if (!match.players.size) this.matches.delete(match)
                    else if (!match.solo && match.players.size < minimum) this.finish(match, "Zu wenige Spieler. Ihr seid wieder in der Lobby.")
                } else this.refresh(party)
            },
        }
    }
    join(p, msg) {
        const solo = msg.mode === "solo"
        let code =
            msg.mode === "party"
                ? String(msg.room || "")
                      .toUpperCase()
                      .replace(/[^A-Z0-9]/g, "")
                      .slice(0, 8)
                : ""
        const social = msg.mode === "party" && msg.social === true
        const creating = !code
        if (!code) {
            do code = randomBytes(3).toString("hex").toUpperCase()
            while (this.parties.has(code))
        }
        const existing = this.parties.get(code)
        if ((social && !creating && (!existing?.invite || msg.invite !== existing.invite)) || (existing?.invite && !social))
            return p.send({ type: "error", message: "Hoprift-Einladung ungültig oder abgelaufen." })
        const party = existing || {
            code,
            members: new Map(),
            invite: social ? randomBytes(16).toString("hex") : null,
            expected: social && Number.isInteger(msg.size) && msg.size >= 1 && msg.size <= maximum ? msg.size : 1,
        }
        if (party.match || this.queue.has(party) || party.members.size >= maximum)
            return p.send({
                type: "error",
                message: party.match ? "Diese Party spielt bereits." : this.queue.has(party) ? "Diese Party sucht bereits ein Spiel." : "Die Party ist voll.",
            })
        p.name =
            String(msg.name || "")
                .trim()
                .slice(0, 16) || "Gast " + (party.members.size + 1)
        p.kind = kinds.includes(msg.kind) && (solo || msg.kind !== "kid") ? msg.kind : "teddy"
        p.party = party
        party.members.set(p.id, p)
        this.parties.set(code, party)
        if (social) p.send({ type: "welcome", code, invite: creating ? party.invite : undefined })
        if (solo) return this.launch([party], true)
        if (msg.mode === "queue") this.queue.add(party)
        this.refresh(party)
    }
    lobby(party, message = "") {
        const players = [...party.members.values()].map(({ id, name, kind, ready }) => ({ id, name, kind, ready }))
        const queued = this.queue.has(party)
        const waiting = queued ? [...this.queue].reduce((n, g) => n + g.members.size, 0) : 0
        for (const p of party.members.values())
            p.send({
                type: "lobby",
                id: p.id,
                code: party.code,
                host: host(party),
                players,
                queued,
                waiting,
                minimum,
                maximum,
                expected: party.expected,
                message,
            })
    }
    refresh(changed) {
        // Match whole parties in arrival order. Only the last party can
        // take the group over capacity, in which case it can play alone.
        let groups = [],
            count = 0
        for (const party of this.queue) {
            if (count + party.members.size > maximum) {
                this.launch([party])
                continue
            }
            groups.push(party)
            count += party.members.size
            if (count >= minimum) {
                this.launch(groups)
                groups = []
                count = 0
            }
        }
        if (!changed.match && !this.queue.has(changed)) this.lobby(changed)
        for (const party of this.queue) this.lobby(party)
    }
    launch(groups, solo = false) {
        const roster = groups.flatMap((g) => [...g.members.values()])
        if ((!solo && roster.length < minimum) || roster.length > maximum) return
        const code = groups.length === 1 ? groups[0].code : randomBytes(4).toString("hex").toUpperCase()
        const child = solo ? null : roster[randomInt(roster.length)]
        const game = new Game(this.boxes)
        const match = { game, groups, solo, players: new Map(), round: randomUUID() }
        this.matches.add(match)
        for (const party of groups) {
            this.queue.delete(party)
            party.match = match
        }
        for (const p of roster) {
            const kind = p === child ? "kid" : p.kind
            game.join(p.id, kind, p.name)
            match.players.set(p.id, p)
            p.send({ type: "joined", id: p.id, code, kind, solo })
        }
    }
    finish(match, message) {
        this.matches.delete(match)
        for (const party of match.groups) {
            party.match = null
            for (const p of party.members.values()) p.ready = false
            this.lobby(party, message)
        }
    }
    tick() {
        for (const match of this.matches) {
            const game = match.game
            if (!match.solo && game.phase === "end" && game.remaining <= 0.050001) {
                this.finish(match)
                continue
            }
            game.tick(1 / 40)
            game.tick(1 / 40)
            if (this.report && !match.solo && game.phase === "end" && !match.reported) {
                match.reported = true
                for (const player of game.players) {
                    if (player.bot) continue
                    const kid = player.kind === "kid"
                    const won = kid === (game.winner === "kid")
                    const objectives = kid ? game.players.slice(1).filter((t) => t.caged || t.eliminated).length : game.delivered
                    const score = (won ? 100 : 0) + Math.round((50 * objectives) / (kid ? 8 : 3))
                    this.report(player.id, { match_id: match.round, score, won })
                }
            }
            const state = JSON.stringify(game.snapshot(), (_, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v))
            for (const p of match.players.values()) p.snapshot(state)
        }
    }
}
