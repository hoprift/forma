/**
 * Central undo/redo stack for immutable document states (asset recipes, scenes).
 *
 * A transaction (begin → many updates → commit) produces exactly one undo step. This is used for
 * gizmo drags and slider scrubbing. cancel() restores the state from before begin().
 */
export class History<T> {
    private past: T[] = []
    private future: T[] = []
    private pending: T | undefined
    private listeners = new Set<() => void>()
    constructor(
        private state: T,
        private limit = 120
    ) {}
    get current() {
        return this.state
    }
    get canUndo() {
        return this.past.length > 0 || this.pending !== undefined
    }
    get canRedo() {
        return this.future.length > 0
    }
    get inTransaction() {
        return this.pending !== undefined
    }
    get depth() {
        return { undo: this.past.length, redo: this.future.length }
    }
    subscribe(fn: () => void) {
        this.listeners.add(fn)
        return () => void this.listeners.delete(fn)
    }
    private emit() {
        for (const fn of this.listeners) fn()
    }
    /** Replace the whole history, e.g. when another asset is opened. */
    reset(state: T) {
        this.state = state
        this.past = []
        this.future = []
        this.pending = undefined
        this.emit()
    }
    /** Apply a change. Inside a transaction only the state changes, the undo step is created on commit. */
    set(next: T) {
        if (Object.is(next, this.state)) return
        if (this.pending === undefined) {
            this.past.push(this.state)
            if (this.past.length > this.limit) this.past.shift()
            this.future = []
        }
        this.state = next
        this.emit()
    }
    begin() {
        if (this.pending === undefined) this.pending = this.state
    }
    commit() {
        if (this.pending === undefined) return
        const before = this.pending
        this.pending = undefined
        if (!Object.is(before, this.state) && JSON.stringify(before) !== JSON.stringify(this.state)) {
            this.past.push(before)
            if (this.past.length > this.limit) this.past.shift()
            this.future = []
        }
        this.emit()
    }
    cancel() {
        if (this.pending === undefined) return
        this.state = this.pending
        this.pending = undefined
        this.emit()
    }
    undo() {
        if (this.pending !== undefined) return this.cancel()
        const prev = this.past.pop()
        if (prev === undefined) return
        this.future.push(this.state)
        this.state = prev
        this.emit()
    }
    redo() {
        if (this.pending !== undefined) this.commit()
        const next = this.future.pop()
        if (next === undefined) return
        this.past.push(this.state)
        this.state = next
        this.emit()
    }
}
