export type VoiceAction = 'press'|'release'|'toggle'|'output'
export function bindVoiceKeys(send:(action:VoiceAction)=>void):()=>void
