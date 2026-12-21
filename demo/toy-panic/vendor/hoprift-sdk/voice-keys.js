// Capture in the focused document only while the user is in voice.
export function bindVoiceKeys(send) {
    const controller = new AbortController()
    const options = {capture:true, signal:controller.signal}
    let held = false
    function release() {
        if (!held) return
        held = false
        send('release')
    }
    window.addEventListener('keydown', e => {
        if (!e.isTrusted || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing ||
            e.target?.isContentEditable || e.target?.closest?.('input,textarea,select,[role=textbox]')) return
        if (!['F7','F8','F9'].includes(e.code)) return
        e.preventDefault()
        e.stopImmediatePropagation()
        if (e.repeat) return
        if (e.code === 'F7') { held=true; send('press') }
        if (e.code === 'F8') send('toggle')
        if (e.code === 'F9') send('output')
    }, options)
    window.addEventListener('keyup', e => { if(e.isTrusted && e.code === 'F7') release() }, options)
    window.addEventListener('blur',release,options)
    window.addEventListener('pagehide',release,options)
    document.addEventListener('visibilitychange',()=>{if(document.hidden)release()},options)
    return () => { controller.abort(); release() }
}
