import { Watcher } from 'palka/events'

export interface Command {
    validate?(direction: 'execute' | 'undo'): void;
    execute(): void;
    undo(): void;
    // Commands of a group with a limit (History#setGroupLimit) are evicted oldest first.
    historyGroup?: string;
    // What stays in history when this command is evicted; null drops it.
    evict?(): Command | null;
    // The run of a model or script this command belongs to.
    run?: string;
    // Roughly how much it keeps alive, in points (History#weightLimit).
    weight?: number;
}

export interface Snapshotable<S> {
    captureSnapshot(): S;
    applySnapshot(snapshot: S): void;
}

type Snapshots = ReadonlyMap<Snapshotable<unknown>, unknown>

export class ChangeCommand implements Command {
    constructor(protected readonly before: Snapshots, protected readonly after: Snapshots) {}

    protected apply(target: Snapshotable<unknown>, snapshot: unknown): void {
        target.applySnapshot(snapshot)
    }

    execute(): void {
        for (const [target, snapshot] of this.after) this.apply(target, snapshot)
    }

    undo(): void {
        for (const [target, snapshot] of this.before) this.apply(target, snapshot)
    }
}

// Snapshots are detached, acyclic values. Models with custom semantics may
// supply a comparator when constructing their transaction.
export function snapshotsEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
    if (Array.isArray(a) || Array.isArray(b)) {
        return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
            a.every((value, i) => snapshotsEqual(value, b[i]))
    }
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every(key =>
        Object.prototype.hasOwnProperty.call(b, key) &&
        snapshotsEqual(Reflect.get(a, key), Reflect.get(b, key)))
}

export class Transaction {
    private phase: 'idle' | 'preview' | 'run' = 'idle'
    private before = new Map<Snapshotable<unknown>, unknown>()

    constructor(private readonly equal = snapshotsEqual) {}

    protected prepare(_targets: readonly Snapshotable<unknown>[]): void {}

    private assertManual(): void {
        if (this.phase === 'run') throw new Error('Transaction already active')
    }

    private capture(targets: readonly Snapshotable<unknown>[]): void {
        this.prepare(targets)
        this.before = new Map(targets.map(target => [target, target.captureSnapshot()]))
    }

    begin(targets: readonly Snapshotable<unknown>[]): void {
        this.assertManual()
        this.discard()
        this.phase = 'preview'
        try {
            this.capture(targets)
        } catch (error) {
            this.discard()
            throw error
        }
    }

    // Borrowed from history. Callers must treat nested values as immutable too.
    initialSnapshot<S>(target: Snapshotable<S>): Readonly<S> | undefined {
        return this.before.get(target) as Readonly<S> | undefined
    }

    protected change(before: Snapshots, after: Snapshots): Command {
        return new ChangeCommand(before, after)
    }

    private changes(): Command | null {
        const before = new Map<Snapshotable<unknown>, unknown>()
        const after = new Map<Snapshotable<unknown>, unknown>()
        for (const [target, initial] of this.before) {
            const current = target.captureSnapshot()
            if (this.equal(initial, current)) continue
            before.set(target, initial)
            after.set(target, current)
        }
        return before.size ? this.change(before, after) : null
    }

    /** Apply one synchronous edit. Pass null to compose the returned change yourself. */
    run<R>(history: Pick<History, 'record'> | null, targets: readonly Snapshotable<unknown>[],
           edit: () => R extends PromiseLike<unknown> ? never : R): Command | null {
        if (this.phase !== 'idle') throw new Error('Transaction already active')
        this.phase = 'run'
        try {
            this.capture(targets)
            let change: Command | null
            try {
                const result = edit()
                if (result != null && typeof (result as { then?: unknown }).then === 'function') {
                    throw new TypeError('Transaction.run requires a synchronous edit')
                }
                change = this.changes()
            } catch (error) {
                this.restorePreview()
                throw error
            }
            // A history listener may throw after the change is already on the stack.
            if (change) history?.record(change)
            return change
        } finally {
            // Let subclasses release resources only after the history handoff.
            this.phase = 'idle'
            this.discard()
        }
    }

    commit(history: Pick<History, 'record'>): void {
        this.assertManual()
        const change = this.changes()
        if (change) history.record(change)
        this.discard()
    }

    createChangeCommand(): Command | null {
        this.assertManual()
        const change = this.changes()
        this.discard()
        return change
    }

    restorePreview(): void {
        for (const [target, state] of this.before) target.applySnapshot(state)
    }

    cancel(): void {
        this.assertManual()
        this.restorePreview()
        this.discard()
    }

    discard(): void {
        this.assertManual()
        this.phase = 'idle'
        this.before.clear()
    }
}

export class MacroCommand<C extends Command = Command> implements Command {
    constructor(protected readonly commands: readonly C[]) {}

    /** Keep a single command's identity and use the calling subclass for groups. */
    static combine<T extends Command>(this: new (commands: readonly T[]) => Command,
                                      commands: readonly (T | null)[]): Command | null {
        const present = commands.filter((command): command is T => command !== null)
        if (!present.length) return null
        return present.length === 1 ? present[0] : new this(present)
    }

    validate(direction: 'execute' | 'undo'): void {
        for (const command of this.commands) command.validate?.(direction);
    }
    execute() {
        this.validate('execute');
        for (const cmd of this.commands) cmd.execute();
    }
    undo() {
        this.validate('undo');
        for (let i = this.commands.length - 1; i >= 0; i--) {
            this.commands[i].undo();
        }
    }
}

export class History extends Watcher {
    protected commands: Command[] = [];
    protected index: number = -1;
    public limit: number = 0;
    // Oldest commands go once all of them keep more than this many points alive (0 = no limit).
    public weightLimit: number = 0;
    private groupLimits: Map<string, number> = new Map();

    protected allowed(command: Command, direction: 'execute' | 'undo'): boolean {
        try { command.validate?.(direction); }
        catch (error) {
            this.fire('conflict', error);
            return false;
        }
        return true;
    }

    execute(command: Command): void {
        command.validate?.('execute');
        command.execute();
        this.append(command, 'execute');
    }

    record(command: Command): void {
        this.append(command, 'record');
    }

    protected append(command: Command, event: 'execute' | 'record', entry = command): void {
        if (this.index < this.commands.length - 1) {
            this.commands = this.commands.slice(0, this.index + 1);
        }
        this.commands.push(entry);
        this.index++;

        this.trim();
        if (command.historyGroup) this.enforceGroupLimit(command.historyGroup);
        this.fire(event, command);
        this.fire('change');
    }

    // Drops the oldest commands past the limits; the newest one always stays
    trim(): void {
        if (this.limit > 0 && this.commands.length > this.limit) {
            this.commands.shift();
            this.index--;
        }
        if (this.weightLimit <= 0) return;
        let weight = this.commands.reduce((sum, command) => sum + (command.weight ?? 0), 0);
        while (weight > this.weightLimit && this.index > 0) {
            weight -= this.commands.shift()!.weight ?? 0;
            this.index--;
        }
    }

    // The command undo would take back
    get current(): Command | null {
        const entry = this.commands[this.index];
        return entry ?? null;
    }

    hasRun(run: string): boolean {
        return this.commands.slice(0, this.index + 1).some(command => command.run === run);
    }

    // Undoes the commands of a run. False, with nothing done, unless they are the last ones:
    // whatever came after them was built on them.
    undoRun(run: string): boolean {
        let from = this.index;
        while (from >= 0 && this.commands[from].run === run) from--;
        if (from === this.index || this.commands.slice(0, from + 1).some(command => command.run === run)) return false;
        if (this.commands.slice(from + 1, this.index + 1).some(command => !this.allowed(command, 'undo'))) return false;
        while (this.index > from) if (!this.undo()) return false;
        return true;
    }

    // Redoes the commands of a run. False, with nothing done, unless they are the next ones:
    // anything else means the person edited after the run was taken back.
    redoRun(run: string): boolean {
        let to = this.index + 1;
        while (to < this.commands.length && this.commands[to].run === run) to++;
        if (to === this.index + 1 || this.commands.slice(to).some(command => command.run === run)) return false;
        if (this.commands.slice(this.index + 1, to).some(command => !this.allowed(command, 'execute'))) return false;
        while (this.index < to - 1) if (!this.redo()) return false;
        return true;
    }

    undo(): boolean {
        if (this.index < 0 || !this.allowed(this.commands[this.index], 'undo')) return false;
        this.commands[this.index].undo();
        this.resetPending();
        this.index--;
        this.fire('undo');
        this.fire('change');
        return true;
    }

    redo(): boolean {
        if (this.index >= this.commands.length - 1 || !this.allowed(this.commands[this.index + 1], 'execute')) return false;
        this.commands[this.index + 1].execute();
        this.resetPending();
        this.index++;
        this.fire('redo');
        this.fire('change');
        return true;
    }

    // Takes `command` back and forgets it, so there is nothing to redo: a gesture cancelled with
    // Esc leaves no trace. Does nothing unless it is the last command.
    rollback(command: Command): void {
        const entry = this.commands[this.index];
        if (this.current !== command || !this.allowed(entry, 'undo')) return;
        entry.undo();
        this.resetPending();
        this.commands.length = this.index;
        this.index--;
        this.fire('undo');
        this.fire('change');
    }

    // Keeps at most limit commands of the group (0 = no limit). Evicted ones are replaced by
    // what their evict() returns, or dropped; other commands are not affected.
    setGroupLimit(group: string, limit: number): void {
        this.groupLimits.set(group, limit);
        this.enforceGroupLimit(group);
    }

    private enforceGroupLimit(group: string): void {
        const limit = this.groupLimits.get(group) ?? 0;
        if (limit <= 0) return;
        let count = this.commands.filter(c => c.historyGroup === group).length;
        while (count > limit) {
            const k = this.commands.findIndex(c => c.historyGroup === group);
            const evicted = this.commands[k];
            const replacement = evicted.evict ? evicted.evict() : null;
            if (replacement) {
                this.onReplace(evicted, replacement);
                this.commands[k] = replacement;
            } else {
                this.commands.splice(k, 1);
                if (k <= this.index) this.index--;
            }
            count--;
        }
    }

    protected resetPending(): void {}
    protected onReplace(_previous: Command, _replacement: Command): void {}

    get canUndo(): boolean {
        return this.index >= 0;
    }

    get canRedo(): boolean {
        return this.index < this.commands.length - 1;
    }

    clear(): void {
        this.resetPending();
        this.commands = [];
        this.index = -1;
        this.fire('clear');
        this.fire('change');
    }
}
