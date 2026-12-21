import { gameSession, partyConnection, partyEndpoint, partyTicket, parsePartyMessage, sendPartyPacket } from "./vendor/hoprift-sdk/game.js"
import { networkLink, retryDelay } from "@kern/runtime"

export const session = await gameSession("toypanic")()
export const hosted = session.supports("multiplayer")
export const preferences = session.settings.create({
    sound: { muted: true },
    toy: { skin: { default: "teddy", options: ["teddy", "robot", "monkey", "car", "dino", "soldier", "bunny", "clown"] } },
})
export const link = networkLink()

// Both entry points use the same SDK protocol. Only Hoprift issues an
// authenticated WebSocket ticket. Local debug never calls a platform API.
export function gameConnection() {
    const transport = partyConnection({ attempts: 4, windowMs: 10000, delay: retryDelay })
    let socket,
        generation = 0
    function send(data) {
        return sendPartyPacket(socket, data, link.encode, data.type === "input" ? 64000 : Infinity)
    }
    function close() {
        generation++
        transport.close()
        socket = null
    }
    function connect(request, receive, fail) {
        close()
        link.reset()
        const current = generation
        let admitted = false
        const dial = async () => {
            const lost = (code) => {
                if (current !== generation) return
                socket = null
                if (code === 4003) return fail("Dein Konto spielt bereits in einem anderen Tab.")
                if (admitted || code === 4002) return fail("Verbindung zum Spiel verloren.")
                transport.reconnect(dial, () => fail("Spielserver nicht erreichbar. Bitte erneut versuchen."))
            }
            try {
                const access = hosted ? await partyTicket() : null
                if (current !== generation) return
                if (hosted && !access.ticket) {
                    if ([401, 403].includes(access.status)) return fail("Bitte erneut über Hoprift anmelden.")
                    return lost()
                }
                socket = transport.connect(partyEndpoint(), {
                    protocol: access?.ticket,
                    idle: 15000,
                    ping: () => send({ type: "ping", at: performance.now() }),
                    open: () => send(request),
                    message(e) {
                        const msg = parsePartyMessage(link, e)
                        if (msg.type === "pong") {
                            link.pong(performance.now() - msg.at)
                            return
                        }
                        if (msg.type === "error") return fail(msg.message)
                        if (!admitted) {
                            admitted = true
                            transport.accepted()
                        }
                        if (msg.type === "welcome") {
                            const match = session.party.match
                            if (msg.invite) match?.ready(msg.code + ":" + msg.invite)
                            else match?.joined()
                            return
                        }
                        receive(msg)
                    },
                    disconnect: lost,
                })
            } catch {
                lost()
            }
        }
        void dial()
    }
    return { send, connect, close }
}
