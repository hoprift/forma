type SharedName = 'graphics'|'cap'|'targetFps'|'showFps'|'hud'|'language'|'muted'|'music'|'master'|'world'|'effects'
export interface SettingRule {
    default?: unknown
    shared?: SharedName
    min?: number
    max?: number
    integer?: boolean
    options?: readonly unknown[]
    validate?(value: any): boolean
    encode?(value: any): unknown
    decode?(value: any): unknown
    label?: string
    type?: string
}
export const commonSettings: Record<SharedName, SettingRule>
export interface SettingsFactory {
    create(categories: Record<string, Record<string, boolean | SettingRule>>,
        options?: {key?: string; migrate?(saved: Record<string, any>): Record<string, any>}): {
        values: Record<string, any>
        rules: Map<string, SettingRule & {category: string}>
        set(name: string, value: unknown): boolean
        save(): boolean
        reset(category?: string): boolean
        override(name: string, enabled?: boolean): boolean
        onChange(listener: (values: Record<string, any>, changed: string[]) => void): () => boolean
    }
}
export function standaloneSettings(game: string): SettingsFactory
export function inputCode(event: KeyboardEvent | MouseEvent | WheelEvent): string
export function keyLabel(code: string, labels?: Record<string, string>): string
export function hotkeys<T extends Record<string, string | string[]>>(defaults: T,
    options?: {held?: string[]; fallback?: string[]}): {
    default: T
    validate(value: unknown): boolean
    restore(saved?: Partial<T>): T
    action(map: T, code: string): string | undefined
    bind(map: T, action: string, code: string, index?: number): false | 'assigned' | 'swapped'
}

export function settingsMenu<K extends string=string,F=SettingRule & {key:string},R=boolean>(options?:{
    preferences?:ReturnType<SettingsFactory['create']>
    aliases?:Record<string,K>
    sections?:readonly (K|{id:K;fields?:readonly F[]})[]
    extra?:Partial<Record<K,readonly F[]>>
    reset?:(id:K)=>R
}):{ids:K[];readonly active:K;readonly fields:F[];select(id:K,buttons?:Iterable<Element>,panels?:Iterable<HTMLElement>):K;
    read(field:HTMLInputElement|HTMLSelectElement):string|number|boolean
    bind(field:HTMLInputElement|HTMLSelectElement,changed?:(key:string,saved:boolean)=>void):()=>void
    reset(id?:K):R|undefined}
export function captureBinding(event:KeyboardEvent|MouseEvent|WheelEvent,cancel:()=>void,accept:(code:string)=>void,invalid?:()=>void):void
